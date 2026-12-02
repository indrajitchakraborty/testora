import crypto from 'node:crypto';
import { createEphemeralGovernanceSession, DEFAULT_GOVERNANCE_POLICY } from './security-governance.mjs';

const activeBridges = new Map();

function pruneExpiredBridges() {
  const now = Date.now();
  for (const [id, entry] of activeBridges.entries()) {
    if (entry.expiresAt <= now) {
      activeBridges.delete(id);
    }
  }
}

export function registerLlmBridgeSession(
  llmConfig,
  { ttlMs = 120000, systemPromptOverride = '', userPromptOverride = '', jsonMode = false, zeroRetention = true } = {}
) {
  pruneExpiredBridges();
  const id = crypto.randomBytes(12).toString('hex');
  activeBridges.set(id, {
    llmConfig,
    systemPromptOverride: systemPromptOverride || '',
    userPromptOverride: userPromptOverride || '',
    jsonMode: Boolean(jsonMode),
    zeroRetention: zeroRetention !== false,
    createdAt: Date.now(),
    expiresAt: Date.now() + ttlMs,
    calls: 0,
    lastError: null,
  });
  return id;
}

export function releaseLlmBridgeSession(id) {
  if (id) activeBridges.delete(id);
}

export function getBridgeCallCount(id) {
  return activeBridges.get(id)?.calls || 0;
}

export function getBridgeLastError(id) {
  return activeBridges.get(id)?.lastError || null;
}

function extractTextFromContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part?.type === 'text' && typeof part.text === 'string') return part.text;
        if (typeof part?.text === 'string') return part.text;
        if (part?.type === 'input_text' && typeof part.text === 'string') return part.text;
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function getAuxiliaryStubReply(extractedSystem = '', extractedUser = '') {
  const sys = String(extractedSystem || '').toLowerCase();
  const usr = String(extractedUser || '').toLowerCase();
  if (sys.includes('title generator') || sys.includes('generate a brief title')) {
    return 'Testora Automation Run';
  }
  if (sys.includes('managed memory extraction') || usr.includes('memory extraction')) {
    return '{"memories":[]}';
  }
  return null;
}

function applyBridgeOverrides(entry, extractedSystem, extractedUser) {
  const stub = getAuxiliaryStubReply(extractedSystem, extractedUser);
  if (stub !== null) {
    return { stubReply: stub, systemPrompt: '', userPrompt: '', jsonMode: false };
  }
  // Replace bulky CLI coding-agent preambles with Testora's exact task prompt when supplied
  const systemPrompt = entry.systemPromptOverride || extractedSystem || 'You are a helpful AI assistant.';
  const userPrompt = entry.userPromptOverride || extractedUser || 'Respond cleanly.';
  return {
    stubReply: null,
    systemPrompt,
    userPrompt,
    jsonMode: entry.jsonMode,
  };
}

function extractAnthropicPrompt(body = {}) {
  const systemPrompt = extractTextFromContent(body.system) || 'You are a helpful AI assistant.';
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const userPrompt = msgs
    .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${extractTextFromContent(m.content)}`)
    .filter(Boolean)
    .join('\n\n');
  return {
    systemPrompt,
    userPrompt: userPrompt || 'Respond cleanly.',
    temperature: typeof body.temperature === 'number' ? body.temperature : 0.1,
    stream: Boolean(body.stream),
  };
}

function extractOpenAiPrompt(body = {}) {
  let systemPrompt = body.instructions || '';
  const userParts = [];

  if (Array.isArray(body.messages)) {
    for (const m of body.messages) {
      const txt = extractTextFromContent(m.content);
      if (!txt) continue;
      if (m.role === 'system' || m.role === 'developer') {
        systemPrompt = systemPrompt ? `${systemPrompt}\n${txt}` : txt;
      } else {
        userParts.push(`${m.role === 'assistant' ? 'Assistant' : 'User'}: ${txt}`);
      }
    }
  } else if (typeof body.input === 'string') {
    userParts.push(body.input);
  } else if (Array.isArray(body.input)) {
    for (const item of body.input) {
      const txt = extractTextFromContent(item.content ?? item.text ?? '');
      if (txt) userParts.push(`${item.role || 'user'}: ${txt}`);
    }
  }

  return {
    systemPrompt: systemPrompt || 'You are a helpful AI assistant.',
    userPrompt: userParts.join('\n\n') || 'Respond cleanly.',
    temperature: typeof body.temperature === 'number' ? body.temperature : 0.1,
    stream: Boolean(body.stream),
  };
}

function extractGeminiPrompt(body = {}) {
  const systemPrompt =
    extractTextFromContent(body.systemInstruction?.parts) || 'You are a helpful AI assistant.';
  const contents = Array.isArray(body.contents) ? body.contents : [];
  const userPrompt = contents
    .map((c) => {
      const role = c.role === 'model' ? 'Assistant' : 'User';
      const text = extractTextFromContent(c.parts);
      return text ? `${role}: ${text}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
  const temp = body.generationConfig?.temperature;
  return {
    systemPrompt,
    userPrompt: userPrompt || 'Respond cleanly.',
    temperature: typeof temp === 'number' ? temp : 0.1,
  };
}

async function resolveBridgeReply(entry, raw, callLlmChat) {
  const { stubReply, systemPrompt, userPrompt, jsonMode } = applyBridgeOverrides(
    entry,
    raw.systemPrompt,
    raw.userPrompt
  );
  if (stubReply !== null) {
    entry.calls = Math.max(0, entry.calls - 1);
    return { text: stubReply, userPrompt: raw.userPrompt || '' };
  }

  // Deduplicate redundant/auxiliary probes from CLI agents (e.g., Claude Code dual calls)
  // within a single overridden prompt session so upstream RPM quota isn't wasted.
  const canReuseOverride = Boolean(entry.systemPromptOverride && entry.userPromptOverride);
  if (canReuseOverride && entry.overridePromise) {
    entry.calls = Math.max(0, entry.calls - 1);
    const text = await entry.overridePromise;
    return { text, userPrompt };
  }

  const zeroRetention = entry.zeroRetention !== false;
  // Defense-in-depth scrub before any external upstream LLM call
  const guardSession = createEphemeralGovernanceSession(DEFAULT_GOVERNANCE_POLICY, []);
  const safeSystemPrompt = guardSession.sanitizeForLlm(systemPrompt);
  const safeUserPrompt = guardSession.sanitizeForLlm(userPrompt);
  guardSession.destroy();

  const remainingMs = Math.max(45000, Math.min(entry.expiresAt - Date.now(), 95000));
  const pending = callLlmChat({
    llmConfig: entry.llmConfig,
    systemPrompt: safeSystemPrompt,
    userPrompt: safeUserPrompt,
    temperature: raw.temperature,
    timeoutMs: remainingMs,
    jsonMode,
    zeroRetention,
  });

  if (canReuseOverride) {
    entry.overridePromise = pending;
    try {
      const text = await pending;
      entry.lastError = null;
      return { text, userPrompt };
    } catch (err) {
      entry.overridePromise = null;
      entry.lastError = err?.message || 'LLM bridge upstream error.';
      throw err;
    }
  }

  try {
    const text = await pending;
    entry.lastError = null;
    return { text, userPrompt };
  } catch (err) {
    entry.lastError = err?.message || 'LLM bridge upstream error.';
    throw err;
  }
}

function bridgeErrorStatus(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('api key') ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('not configured') ||
    /\((400|401|403|404|429)\)/.test(msg)
  ) {
    return 400;
  }
  return 502;
}

export function mountLlmBridgeRoutes(app, { callLlmChat }) {
  // 1. Anthropic Messages API (Claude Code)
  app.post('/api/llm-bridge/:bridgeId/v1/messages/count_tokens', (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    const rawLen = JSON.stringify(req.body || {}).length;
    res.json({ input_tokens: Math.max(10, Math.ceil(rawLen / 4)) });
  });

  app.post('/api/llm-bridge/:bridgeId/v1/messages', async (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    entry.calls += 1;

    try {
      const raw = extractAnthropicPrompt(req.body);
      const { text, userPrompt } = await resolveBridgeReply(entry, raw, callLlmChat);

      const msgId = `msg_${crypto.randomBytes(8).toString('hex')}`;
      const model = entry.llmConfig.model || 'testora-llm';

      if (raw.stream) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        const sendEvt = (evt, payload) => {
          res.write(`event: ${evt}\ndata: ${JSON.stringify(payload)}\n\n`);
        };
        sendEvt('message_start', {
          type: 'message_start',
          message: {
            id: msgId,
            type: 'message',
            role: 'assistant',
            model,
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 100, output_tokens: 1 },
          },
        });
        sendEvt('content_block_start', {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        });
        sendEvt('content_block_delta', {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text },
        });
        sendEvt('content_block_stop', { type: 'content_block_stop', index: 0 });
        sendEvt('message_delta', {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: Math.max(1, Math.ceil(text.length / 4)) },
        });
        sendEvt('message_stop', { type: 'message_stop' });
        res.end();
        return;
      }

      res.json({
        id: msgId,
        type: 'message',
        role: 'assistant',
        model,
        content: [{ type: 'text', text }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: {
          input_tokens: Math.max(10, Math.ceil(userPrompt.length / 4)),
          output_tokens: Math.max(1, Math.ceil(text.length / 4)),
        },
      });
    } catch (err) {
      const status = bridgeErrorStatus(err);
      res.status(status).json({
        type: 'error',
        error: {
          type: status === 400 ? 'invalid_request_error' : 'api_error',
          message: err?.message || 'LLM bridge upstream error.',
        },
      });
    }
  });

  // 2. OpenAI-Compatible API (Codex, Qwen, OpenCode, Copilot)
  app.get('/api/llm-bridge/:bridgeId/v1/models', (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    const id = entry.llmConfig.model || 'testora-llm';
    res.json({
      object: 'list',
      data: [{ id, object: 'model', owned_by: 'testora' }],
      models: [
        {
          slug: id,
          display_name: id,
          base_instructions: entry.systemPromptOverride || 'You are a helpful AI assistant.',
          supported_reasoning_levels: [],
          default_reasoning_level: 'low',
          shell_type: 'default',
          visibility: 'list',
          supported_in_api: true,
          priority: 1,
          input_modalities: ['text'],
          supports_parallel_tool_calls: false,
        },
      ],
    });
  });

  app.post('/api/llm-bridge/:bridgeId/v1/chat/completions', async (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    entry.calls += 1;

    try {
      const raw = extractOpenAiPrompt(req.body);
      const { text, userPrompt } = await resolveBridgeReply(entry, raw, callLlmChat);
      const id = `chatcmpl_${crypto.randomBytes(8).toString('hex')}`;
      const created = Math.floor(Date.now() / 1000);
      const model = entry.llmConfig.model || 'testora-llm';
      const usage = {
        prompt_tokens: Math.max(10, Math.ceil(userPrompt.length / 4)),
        completion_tokens: Math.max(1, Math.ceil(text.length / 4)),
        total_tokens: Math.max(11, Math.ceil((userPrompt.length + text.length) / 4)),
      };

      if (raw.stream) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.write(
          `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }],
          })}\n\n`
        );
        res.write(
          `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            usage,
          })}\n\n`
        );
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      res.json({
        id,
        object: 'chat.completion',
        created,
        model,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: text },
            finish_reason: 'stop',
          },
        ],
        usage,
      });
    } catch (err) {
      res.status(bridgeErrorStatus(err)).json({ error: { message: err?.message || 'LLM bridge upstream error.' } });
    }
  });

  app.post('/api/llm-bridge/:bridgeId/v1/responses', async (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    entry.calls += 1;

    try {
      const raw = extractOpenAiPrompt(req.body);
      const { text } = await resolveBridgeReply(entry, raw, callLlmChat);
      const respId = `resp_${crypto.randomBytes(8).toString('hex')}`;
      const msgId = `msg_${crypto.randomBytes(8).toString('hex')}`;
      const model = entry.llmConfig.model || 'testora-llm';
      const responseObj = {
        id: respId,
        object: 'response',
        created_at: Math.floor(Date.now() / 1000),
        status: 'completed',
        model,
        output: [
          {
            id: msgId,
            type: 'message',
            status: 'completed',
            role: 'assistant',
            content: [{ type: 'output_text', text, annotations: [] }],
          },
        ],
        output_text: text,
      };

      if (raw.stream) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        const emit = (type, payload) => {
          res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`);
        };
        emit('response.created', { response: { ...responseObj, status: 'in_progress', output: [] } });
        emit('response.output_item.added', {
          output_index: 0,
          item: { id: msgId, type: 'message', status: 'in_progress', role: 'assistant', content: [] },
        });
        emit('response.output_text.delta', { item_id: msgId, output_index: 0, content_index: 0, delta: text });
        emit('response.output_text.done', { item_id: msgId, output_index: 0, content_index: 0, text });
        emit('response.output_item.done', { output_index: 0, item: responseObj.output[0] });
        emit('response.completed', { response: responseObj });
        res.end();
        return;
      }

      res.json(responseObj);
    } catch (err) {
      res.status(bridgeErrorStatus(err)).json({ error: { message: err?.message || 'LLM bridge upstream error.' } });
    }
  });

  // 3. Google Gemini REST API (Gemini CLI)
  app.get('/api/llm-bridge/:bridgeId/v1beta/models', (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    const name = `models/${entry.llmConfig.model || 'gemini-2.5-flash'}`;
    res.json({
      models: [
        { name, displayName: entry.llmConfig.model || 'testora-llm', supportedGenerationMethods: ['generateContent', 'streamGenerateContent'] },
      ],
    });
  });

  app.get('/api/llm-bridge/:bridgeId/v1beta/models/{*modelAction}', (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    res.json({
      name: `models/${req.params.modelAction || 'gemini-2.5-flash'}`,
      displayName: entry.llmConfig.model || 'testora-llm',
      supportedGenerationMethods: ['generateContent', 'streamGenerateContent'],
    });
  });

  app.post('/api/llm-bridge/:bridgeId/v1beta/models/{*modelAction}', async (req, res) => {
    const entry = activeBridges.get(req.params.bridgeId);
    if (!entry) return res.status(401).json({ error: { message: 'Invalid or expired bridge session.' } });
    entry.calls += 1;

    try {
      const raw = extractGeminiPrompt(req.body);
      const { text, userPrompt } = await resolveBridgeReply(entry, raw, callLlmChat);

      const payload = {
        candidates: [
          {
            content: { role: 'model', parts: [{ text }] },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: {
          promptTokenCount: Math.max(10, Math.ceil(userPrompt.length / 4)),
          candidatesTokenCount: Math.max(1, Math.ceil(text.length / 4)),
          totalTokenCount: Math.max(11, Math.ceil((userPrompt.length + text.length) / 4)),
        },
      };

      const actionStr = Array.isArray(req.params.modelAction)
        ? req.params.modelAction.join('/')
        : String(req.params.modelAction || '');
      const isStream = actionStr.includes('streamGenerateContent');
      if (isStream) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
        res.end();
        return;
      }

      res.json(payload);
    } catch (err) {
      const status = bridgeErrorStatus(err);
      res.status(status).json({ error: { code: status, message: err?.message || 'LLM bridge upstream error.' } });
    }
  });
}
