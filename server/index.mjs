import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  REPORTS_DIR,
  ROOT_DIR,
  ensureDataDirs,
  inspectPlaywrightEnvironment,
  resolveBrowserExecutable,
  listAllSkills,
  saveCustomSkill,
  deleteCustomSkill,
  resolveSelectedSkill,
} from './playwright-env.mjs';
import {
  connectAndInspectMcp,
  runPlaywrightMcpSession,
  killProcessTree,
} from './mcp-client.mjs';
import {
  launchPlaywrightBrowserSession,
  planWebSteps,
  parseWebStepsDeterministic,
  runPlaywrightCliSession,
} from './web-runner.mjs';
import {
  generateRunReports,
  generateRunHtmlReportOnly,
  generateRunPdfReportOnly,
  generateApiRunReports,
  generateApiRunHtmlReportOnly,
  generateApiRunPdfReportOnly,
  generateApiChainReports,
  generateApiChainHtmlReportOnly,
  generateBatchReports,
  generateBatchHtmlReportOnly,
  getReportFilePath,
  getStepScreenshotPath,
} from './report-generator.mjs';
import {
  AI_AGENT_CATALOG,
  inspectAvailableAiAgents,
  runAiCliAgent,
} from './ai-agents.mjs';
import { mountLlmBridgeRoutes } from './llm-bridge.mjs';
import { getReaStatus, runReaDoctor, sharedReaClient } from './rea-client.mjs';
import { formatInspectionForPrompt, inspectWebsiteWithPlaywrightAndRea } from './website-inspector.mjs';
import { generateGroundedTestCases } from './test-case-generator.mjs';
import {
  DEFAULT_GOVERNANCE_POLICY,
  ZERO_RETENTION_SYSTEM_DIRECTIVE,
  autoVaultIssuedSecrets,
  createEphemeralGovernanceSession,
  decryptVaultEntriesForExecution,
  encryptLlmConfigForStorage,
  evaluateHighRiskExposureDecision,
  mergeApiEnvironmentsForStorage,
  mergeVaultForStorage,
  normalizeGovernancePolicy,
  normalizeVaultPlaceholder,
  replaceTokensWithVaultPlaceholders,
  resolveLlmConfig,
  sanitizeStateForClient,
  sanitizeVaultForClient,
  scanPromptForSensitivePreview,
} from './security-governance.mjs';
import {
  executeApiChain,
  executeSingleApiTest,
  generateApiDraftFromPrompt,
  inspectApiWithRea,
  probeApiEndpointWithPlaywright,
} from './api-runner.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(DATA_DIR, 'testora-state.json');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const BUILT_IN_PROVIDERS = [
  {
    id: 'openai',
    name: 'OpenAI',
    kind: 'openai-compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
    defaultModel: 'gpt-4o-mini',
    placeholderKey: 'sk-...',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    kind: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    requiresApiKey: true,
    defaultModel: 'claude-3-5-sonnet-latest',
    placeholderKey: 'sk-ant-...',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    kind: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    requiresApiKey: true,
    defaultModel: 'gemini-2.5-flash',
    placeholderKey: 'AIza...',
  },
  {
    id: 'groq',
    name: 'Groq',
    kind: 'openai-compatible',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    requiresApiKey: true,
    defaultModel: 'llama-3.3-70b-versatile',
    placeholderKey: 'gsk_...',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    kind: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    requiresApiKey: true,
    defaultModel: 'openai/gpt-4o-mini',
    placeholderKey: 'sk-or-...',
  },
  {
    id: 'together',
    name: 'Together AI',
    kind: 'openai-compatible',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    requiresApiKey: true,
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    placeholderKey: 'tgp_v1_...',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    kind: 'openai-compatible',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    requiresApiKey: true,
    defaultModel: 'mistral-small-latest',
    placeholderKey: '...',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'openai-compatible',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    requiresApiKey: true,
    defaultModel: 'deepseek-chat',
    placeholderKey: 'sk-...',
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    kind: 'ollama',
    defaultBaseUrl: 'http://localhost:11434/v1',
    requiresApiKey: false,
    defaultModel: 'llama3.2',
    placeholderKey: 'Optional for local Ollama',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    kind: 'openai-compatible',
    defaultBaseUrl: '',
    requiresApiKey: false,
    defaultModel: '',
    placeholderKey: 'sk-... (optional if local)',
  },
];

const DEFAULT_LLM_CONFIG = {
  providerId: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: '',
  availableModels: [],
  lastVerifiedAt: null,
  status: 'unconfigured',
};

const DEFAULT_STATE = {
  lastApproach: null,
  webProjects: [],
  webTests: [],
  webTestCases: [],
  webTestCaseFolders: [],
  webSuites: [],
  webRuns: [],
  webBatchRuns: [],
  mcpServers: [],
  apiProjects: [],
  apiTests: [],
  apiCollections: [],
  apiEnvironments: [],
  apiRuns: [],
  apiChains: [],
  apiChainRuns: [],
  activeApiEnvironmentId: '',
  llmConfig: DEFAULT_LLM_CONFIG,
  governancePolicy: DEFAULT_GOVERNANCE_POLICY,
  credentialVault: [],
  preferences: {
    compactDensity: false,
    autoSaveTests: true,
    defaultBrowser: 'Chromium',
    defaultExecutionMode: 'Headless',
    defaultTimeoutMs: 15000,
    maxRetries: 2,
    selectedCliSkillId: '',
  },
};

/* -------------------------------------------------------------------------- */
/*                               STATE HELPERS                                */
/* -------------------------------------------------------------------------- */

let stateLockChain = Promise.resolve();

function withStateLock(fn) {
  const next = stateLockChain.then(fn, fn);
  stateLockChain = next.catch(() => {});
  return next;
}

async function ensureStateFile() {
  await ensureDataDirs();
  try {
    await fs.access(STATE_FILE);
  } catch {
    await fs.writeFile(STATE_FILE, JSON.stringify(DEFAULT_STATE, null, 2), 'utf8');
  }
}

async function readState() {
  await ensureStateFile();
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      webTestCases: Array.isArray(parsed.webTestCases) ? parsed.webTestCases : [],
      webTestCaseFolders: Array.isArray(parsed.webTestCaseFolders) ? parsed.webTestCaseFolders : [],
      webSuites: Array.isArray(parsed.webSuites) ? parsed.webSuites : [],
      webBatchRuns: Array.isArray(parsed.webBatchRuns) ? parsed.webBatchRuns : [],
      llmConfig: { ...DEFAULT_LLM_CONFIG, ...(parsed.llmConfig || {}) },
      governancePolicy: normalizeGovernancePolicy(parsed.governancePolicy),
      credentialVault: Array.isArray(parsed.credentialVault) ? parsed.credentialVault : [],
      preferences: { ...DEFAULT_STATE.preferences, ...(parsed.preferences || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function compactRunScreenshotsForPersistence(webRuns = []) {
  return webRuns.map((run) => ({
    ...run,
    screenshotDataUrl: undefined,
    steps: Array.isArray(run.steps)
      ? run.steps.map((s) => ({ ...s, screenshotDataUrl: undefined }))
      : [],
    assertions: Array.isArray(run.assertions)
      ? run.assertions.map((a) => ({ ...a, screenshotDataUrl: undefined }))
      : [],
  }));
}

async function writeStateUnlocked(nextState) {
  await ensureStateFile();
  const merged = {
    ...DEFAULT_STATE,
    ...nextState,
    webTestCases: Array.isArray(nextState?.webTestCases) ? nextState.webTestCases : [],
    webTestCaseFolders: Array.isArray(nextState?.webTestCaseFolders) ? nextState.webTestCaseFolders : [],
    webSuites: Array.isArray(nextState?.webSuites) ? nextState.webSuites : [],
    webRuns: compactRunScreenshotsForPersistence(nextState?.webRuns || []).slice(0, 120),
    webBatchRuns: (nextState?.webBatchRuns || []).slice(0, 60),
    llmConfig: { ...DEFAULT_LLM_CONFIG, ...(nextState?.llmConfig || {}) },
    governancePolicy: normalizeGovernancePolicy(nextState?.governancePolicy),
    credentialVault: Array.isArray(nextState?.credentialVault) ? nextState.credentialVault : [],
    preferences: { ...DEFAULT_STATE.preferences, ...(nextState?.preferences || {}) },
  };
  const tempPath = `${STATE_FILE}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(merged, null, 2), 'utf8');
  await fs.rename(tempPath, STATE_FILE);
  return merged;
}

function writeState(nextState) {
  return withStateLock(() => writeStateUnlocked(nextState));
}

function mergeByIdNewestFirst(primary = [], secondary = [], limit = 60) {
  const seen = new Set();
  const out = [];
  for (const item of [...primary, ...secondary]) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  out.sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
  return out.slice(0, limit);
}

/* -------------------------------------------------------------------------- */
/*                             LLM PROVIDER CLIENT                            */
/* -------------------------------------------------------------------------- */

function getProviderPreset(providerId) {
  return BUILT_IN_PROVIDERS.find((p) => p.id === providerId) || BUILT_IN_PROVIDERS[BUILT_IN_PROVIDERS.length - 1];
}

function normalizeBaseUrl(url, fallback) {
  const chosen = (url || fallback || '').trim().replace(/\/+$/, '');
  return chosen;
}

async function fetchProviderModels({ providerId, baseUrl, apiKey }) {
  const preset = getProviderPreset(providerId);
  const cleanBase = normalizeBaseUrl(baseUrl, preset.defaultBaseUrl);
  if (!cleanBase) {
    throw new Error('Base URL is required to fetch models.');
  }
  if (preset.requiresApiKey && !apiKey?.trim()) {
    throw new Error(`API key is required for ${preset.name}.`);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    if (preset.kind === 'gemini') {
      const url = `${cleanBase}/models?key=${encodeURIComponent(apiKey.trim())}`;
      const resp = await fetch(url, { signal: controller.signal });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error?.message || `HTTP ${resp.status} ${resp.statusText}`);
      }
      const models = (data.models || [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => ({
          id: String(m.name || '').replace(/^models\//, ''),
          label: m.displayName || String(m.name || '').replace(/^models\//, ''),
        }))
        .filter((m) => m.id)
        .sort((a, b) => a.id.localeCompare(b.id));
      return models;
    }

    if (preset.kind === 'anthropic') {
      const resp = await fetch(`${cleanBase}/models`, {
        headers: {
          'x-api-key': apiKey.trim(),
          'anthropic-version': '2023-06-01',
        },
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error?.message || `HTTP ${resp.status} ${resp.statusText}`);
      }
      return (data.data || [])
        .map((m) => ({ id: m.id, label: m.display_name || m.id }))
        .sort((a, b) => a.id.localeCompare(b.id));
    }

    // OpenAI-compatible (OpenAI, Groq, OpenRouter, Together, Mistral, DeepSeek, Ollama, Custom)
    const headers = {};
    if (apiKey?.trim()) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }

    let resp = await fetch(`${cleanBase}/models`, { headers, signal: controller.signal });
    if (!resp.ok && preset.kind === 'ollama') {
      // Fallback to native Ollama /api/tags
      const rootOrigin = cleanBase.replace(/\/v1$/, '');
      const tagResp = await fetch(`${rootOrigin}/api/tags`, { signal: controller.signal });
      if (tagResp.ok) {
        const tagData = await tagResp.json().catch(() => ({}));
        return (tagData.models || [])
          .map((m) => ({ id: m.name, label: m.name }))
          .sort((a, b) => a.id.localeCompare(b.id));
      }
    }

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error?.message || data?.message || `HTTP ${resp.status} ${resp.statusText}`);
    }

    const list = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
    return list
      .map((m) => ({
        id: typeof m === 'string' ? m : m.id || m.name,
        label: typeof m === 'string' ? m : m.name || m.id,
      }))
      .filter((m) => m.id)
      .sort((a, b) => a.id.localeCompare(b.id));
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Timed out waiting for provider models endpoint.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function callLlmChat({
  llmConfig,
  systemPrompt,
  userPrompt,
  temperature = 0.1,
  timeoutMs = 25000,
  jsonMode = false,
  zeroRetention = true,
}) {
  const cfg = llmConfig || {};
  const preset = getProviderPreset(cfg.providerId || 'openai');
  const cleanBase = normalizeBaseUrl(cfg.baseUrl, preset.defaultBaseUrl);
  const model = (cfg.model || '').trim();
  const apiKey = (cfg.apiKey || '').trim();

  if (!cleanBase || !model) {
    throw new Error('LLM provider Base URL and Model must be configured.');
  }
  if (preset.requiresApiKey && !apiKey) {
    throw new Error(`API key is required for ${preset.name}.`);
  }

  const effectiveSystemPrompt =
    zeroRetention && !String(systemPrompt || '').includes('[DATA GOVERNANCE')
      ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n${systemPrompt || ''}`.trim()
      : systemPrompt;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(20000, Number(timeoutMs) || 25000));

  try {
    if (preset.kind === 'gemini') {
      const url = `${cleanBase}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = { temperature };
      if (jsonMode) {
        generationConfig.responseMimeType = 'application/json';
      }
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: effectiveSystemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error?.message || `Gemini HTTP ${resp.status}`);
      }
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      return text.trim();
    }

    if (preset.kind === 'anthropic') {
      const resp = await fetch(`${cleanBase}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          temperature,
          system: effectiveSystemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error?.message || `Anthropic HTTP ${resp.status}`);
      }
      const text = (data?.content || []).map((b) => b.text || '').join('');
      return text.trim();
    }

    // OpenAI-compatible chat completions
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }
    if (cfg.providerId === 'openrouter') {
      headers['HTTP-Referer'] = 'http://localhost:4173';
      headers['X-Title'] = 'Testora';
    }

    const bodyPayload = {
      model,
      temperature,
      messages: [
        { role: 'system', content: effectiveSystemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (zeroRetention && (cfg.providerId === 'openai' || cleanBase.includes('api.openai.com'))) {
      bodyPayload.store = false;
    }

    const resp = await fetch(`${cleanBase}/chat/completions`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(bodyPayload),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error?.message || data?.message || `HTTP ${resp.status} ${resp.statusText}`);
    }
    const text = data?.choices?.[0]?.message?.content || '';
    return String(text).trim();
  } finally {
    clearTimeout(timeout);
  }
}

function withNormalizedBaseUrl(llmConfig) {
  if (!llmConfig || typeof llmConfig !== 'object') return llmConfig;
  const preset = getProviderPreset(llmConfig.providerId);
  return {
    ...llmConfig,
    baseUrl: normalizeBaseUrl(llmConfig.baseUrl, preset.defaultBaseUrl),
  };
}

function isLlmReady(llmConfig) {
  if (!llmConfig || llmConfig.status === 'unconfigured' || !llmConfig.model?.trim()) return false;
  const preset = getProviderPreset(llmConfig.providerId);
  if (!normalizeBaseUrl(llmConfig.baseUrl, preset.defaultBaseUrl)) return false;
  if (preset.requiresApiKey && !llmConfig.apiKey?.trim()) return false;
  return true;
}

const LLM_NOT_CONFIGURED_ERROR =
  'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before running prompt-based tests or AI generation.';

function sendLlmNotConfigured(res, detail) {
  return res.status(400).json({
    ok: false,
    code: 'LLM_NOT_CONFIGURED',
    error: detail || LLM_NOT_CONFIGURED_ERROR,
  });
}

function unwrapJsonArrayCandidate(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    for (const key of ['steps', 'actions', 'plan', 'items', 'data', 'testCases', 'test_cases', 'cases']) {
      if (Array.isArray(parsed[key])) return parsed[key];
    }
    if (parsed.kind) return [parsed];
  }
  return null;
}

function extractJsonArray(text) {
  const raw = String(text || '').trim();
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const cleaned = withoutThink.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

  try {
    const direct = unwrapJsonArrayCandidate(JSON.parse(cleaned));
    if (direct) return direct;
  } catch {
    // scan for JSON array/object inside mixed prose
  }

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch !== '[' && ch !== '{') continue;
    const close = ch === '[' ? ']' : '}';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let j = i; j < cleaned.length; j++) {
      const c = cleaned[j];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (c === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (c === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (c === ch) depth++;
      else if (c === close) {
        depth--;
        if (depth === 0) {
          const slice = cleaned.slice(i, j + 1);
          try {
            const parsed = unwrapJsonArrayCandidate(JSON.parse(slice));
            if (parsed && parsed.length > 0) return parsed;
          } catch {
            // keep scanning
          }
          break;
        }
      }
    }
  }

  throw new Error(`Response did not contain a valid JSON action array (${raw.slice(0, 80)}...)`);
}

/* -------------------------------------------------------------------------- */
/*                       REAL PLAYWRIGHT WEB EXECUTION                        */
/* -------------------------------------------------------------------------- */

// Live in-memory execution registries for SSE streaming & cancellation
const liveWebExecutions = new Map();
const liveWebBatches = new Map();

function pruneLiveRegistries() {
  const cutoffMs = Date.now() - 30 * 60 * 1000;
  for (const [id, entry] of liveWebExecutions.entries()) {
    if (entry.run?.status !== 'Running' && entry.subscribers.size === 0) {
      const doneAt = entry.run?.completedAt ? new Date(entry.run.completedAt).getTime() : 0;
      if ((doneAt && doneAt < cutoffMs) || liveWebExecutions.size > 80) {
        liveWebExecutions.delete(id);
      }
    }
  }
  for (const [id, entry] of liveWebBatches.entries()) {
    if (entry.batch?.status !== 'Running' && entry.subscribers.size === 0) {
      const doneAt = entry.batch?.completedAt ? new Date(entry.batch.completedAt).getTime() : 0;
      if ((doneAt && doneAt < cutoffMs) || liveWebBatches.size > 40) {
        liveWebBatches.delete(id);
      }
    }
  }
}

function compactRunForStream(run) {
  if (!run) return run;
  return {
    ...run,
    screenshotDataUrl: undefined,
    steps: Array.isArray(run.steps)
      ? run.steps.map((s) => (s.screenshotDataUrl ? { ...s, screenshotDataUrl: undefined } : s))
      : [],
    assertions: Array.isArray(run.assertions)
      ? run.assertions.map((a) => (a.screenshotDataUrl ? { ...a, screenshotDataUrl: undefined } : a))
      : [],
  };
}

function emitRunEvent(execState) {
  const compact = compactRunForStream(execState.run);
  const payload = JSON.stringify(compact);
  for (const res of execState.subscribers) {
    try {
      res.write(`data: ${payload}\n\n`);
    } catch {
      // ignore closed client
    }
  }
  if (execState.onUpdate) {
    try {
      execState.onUpdate(compact);
    } catch {
      // ignore
    }
  }
}

function emitPreviewFrame(execState) {
  if (execState?.run?.executionMode === 'Headless') return;
  for (const res of execState.subscribers) {
    try {
      res.write(`event: preview\ndata: ${execState.previewFrameId}\n\n`);
    } catch {
      // ignore closed client
    }
  }
}

function emitBatchEvent(batchState) {
  const payload = JSON.stringify(batchState.batch);
  for (const res of batchState.subscribers) {
    try {
      res.write(`data: ${payload}\n\n`);
    } catch {
      // ignore closed client
    }
  }
}

async function executeWebRunAsync(execState, params) {
  const {
    url,
    browser,
    executionStrategy = 'Individual',
    executionMode,
    engine,
    aiAgentId = 'builtin-llm',
    mcpServer,
    cliSkillId,
    instructions,
    assertions = [],
    llmConfig,
    timeoutMs = 15000,
    maxRetries = 2,
    skipStatePersist = false,
    skipTestStatusUpdate = false,
    sharedPlanPromise = null,
    sharedInspectionPromise = null,
    sharedGovernanceSession = null,
    enableReaInspection = true,
    stateSnapshot = null,
    emitPreviewFrame = () => {},
  } = params;
  const { run, logs } = execState;
  const startedAtPerf = performance.now();
  const effectiveEmitPreview = executionMode === 'Headed' ? emitPreviewFrame : () => {};

  const currentState = stateSnapshot || (await readState());
  const activeLlm = await resolveLlmConfig(llmConfig, currentState.llmConfig);
  const governancePolicy = normalizeGovernancePolicy(currentState.governancePolicy);
  const ownsGovernanceSession = !sharedGovernanceSession;
  const governanceSession =
    sharedGovernanceSession ||
    createEphemeralGovernanceSession(
      governancePolicy,
      await decryptVaultEntriesForExecution(currentState.credentialVault || [])
    );
  // Pre-scan instructions & url so session knows all raw secrets from the start
  if (ownsGovernanceSession) {
    governanceSession.sanitizeForLlm(instructions || '');
    governanceSession.sanitizeForLlm(url || '');
  }

  const selectedSkill =
    engine === 'playwright-cli'
      ? await resolveSelectedSkill(cliSkillId || currentState.preferences?.selectedCliSkillId)
      : null;

  if (engine === 'playwright-cli' && selectedSkill) {
    run.skillId = selectedSkill.id;
    run.skillUsed = `${selectedSkill.name} (${selectedSkill.source === 'custom' ? 'User Uploaded' : 'Default Installed'})`;
  }

  let effectiveMcpServer = mcpServer;
  if (engine === 'playwright-mcp' && !effectiveMcpServer) {
    effectiveMcpServer =
      currentState.mcpServers.find((s) => s.status === 'Connected') ||
      currentState.mcpServers[0] ||
      null;
  }

  const agentMeta = AI_AGENT_CATALOG.find((a) => a.id === aiAgentId) || AI_AGENT_CATALOG[0];
  run.aiAgentId = agentMeta.id;
  run.aiAgentName = agentMeta.name;
  if (isLlmReady(activeLlm)) {
    run.llmProvider = activeLlm.providerId;
    run.llmModel = activeLlm.model;
  }

  if (agentMeta.id !== 'builtin-llm') {
    logs.push(
      `[${new Date().toISOString()}] Processing test instructions with AI Agent: ${agentMeta.name}${
        isLlmReady(activeLlm) ? ` (via Application LLM ${activeLlm.providerId}/${activeLlm.model})` : ''
      }...`
    );
    emitRunEvent(execState);
  }

  const browserSessionPromise =
    engine === 'playwright-cli'
      ? launchPlaywrightBrowserSession({
          execState,
          browser,
          executionMode,
          timeoutMs,
          selectedSkill,
          emitRunEvent,
          emitPreviewFrame: effectiveEmitPreview,
        })
      : null;
  execState.browserSessionPromise = browserSessionPromise;
  if (browserSessionPromise) void browserSessionPromise.catch(() => {});

  let plan;
  let siteInspection = null;
  try {
    try {
      const inspectionPromise =
        sharedInspectionPromise ||
        (enableReaInspection
          ? inspectWebsiteWithPlaywrightAndRea({
              url,
              timeoutMs: 18000,
              includeRea: true,
              includeSecurityAudit: governancePolicy.reaSecurityAudit !== false,
              logs,
            })
          : Promise.resolve(null));

      if (!sharedPlanPromise) {
        siteInspection = await inspectionPromise.catch(() => null);
        if (siteInspection) {
          run.inspectionSummary = {
            reachable: siteInspection.reachable,
            finalUrl: governanceSession.maskTextForStorage(siteInspection.finalUrl || ''),
            statusCode: siteInspection.statusCode,
            title: siteInspection.title,
            formsCount: siteInspection.dom?.forms?.length || 0,
            inputsCount: siteInspection.dom?.inputs?.length || 0,
            buttonsCount: siteInspection.dom?.buttons?.length || 0,
            linksCount: siteInspection.dom?.links?.length || 0,
            screenshotUrl: siteInspection.screenshotUrl || null,
          };
          if (siteInspection.reaAnalysis) {
            run.reaAnalysis = {
              connected: siteInspection.reaAnalysis.connected,
              durationMs: siteInspection.reaAnalysis.durationMs,
              toolsUsed: siteInspection.reaAnalysis.toolsUsed || [],
              evidenceIds: siteInspection.reaAnalysis.evidenceIds || [],
              accessibilityNodeCount: siteInspection.reaAnalysis.pageInspection?.accessibilityNodeCount ?? null,
              networkRequestCount: siteInspection.reaAnalysis.pageInspection?.networkRequestCount ?? 0,
              endpointCandidates: siteInspection.reaAnalysis.bundleAnalysis?.endpointCandidates?.slice(0, 10) || [],
              securityAudit: siteInspection.securityAudit || null,
              error: siteInspection.reaAnalysis.error || null,
            };
          }
          logs.push(
            `[${new Date().toISOString()}] Site Inspection: ${run.inspectionSummary.finalUrl} (${run.inspectionSummary.inputsCount} inputs, ${run.inspectionSummary.buttonsCount} buttons, ${run.inspectionSummary.linksCount} links) · REA: ${
              run.reaAnalysis?.connected
                ? `Connected (${run.reaAnalysis.toolsUsed.join(', ')})`
                : run.reaAnalysis?.error || 'Unavailable'
            }${siteInspection.securityAudit ? ` · Security Risk: ${siteInspection.securityAudit.riskLevel}` : ''}`
          );
          emitRunEvent(execState);

          const highRiskDecision = evaluateHighRiskExposureDecision(governancePolicy, siteInspection);
          if (!highRiskDecision.allowed) {
            const err = new Error(highRiskDecision.error);
            err.code = highRiskDecision.code;
            throw err;
          }
        }
        const inspectionContext = siteInspection?.reachable
          ? formatInspectionForPrompt(siteInspection, governanceSession)
          : '';
        plan = await planWebSteps({
          instructions,
          assertions,
          baseUrl: url,
          llmConfig: activeLlm,
          selectedSkill,
          engine,
          browser,
          executionMode,
          timeoutMs,
          maxRetries,
          mcpServerName: effectiveMcpServer?.name || '',
          mcpTools: engine === 'playwright-mcp' ? effectiveMcpServer?.tools || [] : [],
          aiAgentId,
          inspectionContext,
          governanceSession,
          governancePolicy,
          isLlmReady,
          callLlmChat,
          extractJsonArray,
        });
      } else {
        const [resolvedInspection, resolvedPlan] = await Promise.all([
          inspectionPromise.catch(() => null),
          sharedPlanPromise,
        ]);
        siteInspection = resolvedInspection;
        plan = resolvedPlan;
        if (siteInspection) {
          run.inspectionSummary = {
            reachable: siteInspection.reachable,
            finalUrl: governanceSession.maskTextForStorage(siteInspection.finalUrl || ''),
            statusCode: siteInspection.statusCode,
            title: siteInspection.title,
            formsCount: siteInspection.dom?.forms?.length || 0,
            inputsCount: siteInspection.dom?.inputs?.length || 0,
            buttonsCount: siteInspection.dom?.buttons?.length || 0,
            linksCount: siteInspection.dom?.links?.length || 0,
            screenshotUrl: siteInspection.screenshotUrl || null,
          };
          if (siteInspection.reaAnalysis) {
            run.reaAnalysis = {
              connected: siteInspection.reaAnalysis.connected,
              durationMs: siteInspection.reaAnalysis.durationMs,
              toolsUsed: siteInspection.reaAnalysis.toolsUsed || [],
              evidenceIds: siteInspection.reaAnalysis.evidenceIds || [],
              accessibilityNodeCount: siteInspection.reaAnalysis.pageInspection?.accessibilityNodeCount ?? null,
              networkRequestCount: siteInspection.reaAnalysis.pageInspection?.networkRequestCount ?? 0,
              endpointCandidates: siteInspection.reaAnalysis.bundleAnalysis?.endpointCandidates?.slice(0, 10) || [],
              securityAudit: siteInspection.securityAudit || null,
              error: siteInspection.reaAnalysis.error || null,
            };
          }
        }
      }
      if (plan?.understanding) {
        run.aiPlanSummary = governanceSession.maskTextForStorage(plan.understanding);
      }
      run.governance = governanceSession.getSummary({
        localFallbackUsed: Boolean(plan?.localFallbackUsed),
        reaSecurityFindingsCount: siteInspection?.securityAudit?.findings?.length || 0,
      });
      logs.push(
        `[${new Date().toISOString()}] Governance Audit: mode=${run.governance.mode}, zeroRetention=${run.governance.zeroRetentionMode}, redactedSecrets=${run.governance.redactedCount}, llmReceivedSecrets=false`
      );
    } catch (err) {
      const browserSession = await browserSessionPromise?.catch(() => null);
      const browserInstance = browserSession?.browserInstance || execState.browserInstance;
      if (browserSession?.previewStreamer) {
        await browserSession.previewStreamer.stop().catch(() => {});
      }
      if (browserInstance?.isConnected()) await browserInstance.close().catch(() => {});
      execState.browserInstance = null;
      execState.previewFrame = null;
      execState.previewFrameType = null;
      throw err;
    }
    const plannedSteps = Array.isArray(plan.steps) ? plan.steps.map((s) => ({ ...s })) : [];
    const runtimeSteps = Array.isArray(plan.runtimeSteps)
      ? plan.runtimeSteps.map((s) => ({ ...s }))
      : plannedSteps.map((s) => governanceSession.rehydrateStepForRuntime(s));
    const { planner, agentName, bridgeCalls, agentFallbackError } = plan;

    if (bridgeCalls > 0) {
      run.bridgeCalls = bridgeCalls;
    }

    if (agentFallbackError) {
      run.aiAgentFallbackReason = governanceSession.maskTextForStorage(agentFallbackError);
      logs.push(
        governanceSession.maskTextForStorage(
          `[${new Date().toISOString()}] AI Agent "${agentMeta.name}" notice: ${agentFallbackError} — using ${
            planner === 'llm' ? `Application LLM (${activeLlm.providerId}/${activeLlm.model})` : 'Natural-language parser'
          }.`
        )
      );
    }
    logs.push(
      `[${new Date().toISOString()}] Action planner: ${
        planner === 'agent'
          ? `AI Agent (${agentName || agentMeta.name}${bridgeCalls ? ` · ${activeLlm.providerId}/${activeLlm.model}` : ''})`
          : planner === 'llm'
            ? `LLM (${activeLlm.providerId}/${activeLlm.model})`
            : plan?.localFallbackUsed
              ? 'Local-Only Governed Parser (no external LLM)'
              : 'Natural-language parser'
      } (${plannedSteps.length} steps${assertions.length ? `, ${assertions.filter((a) => a.enabled !== false).length} assertions` : ''})`
    );

    run.steps = plannedSteps.map((s) => ({
      stepNumber: s.stepNumber,
      action: s.action,
      status: 'Pending',
      durationMs: 0,
      ...(s.expected ? { expected: s.expected } : {}),
      ...(run.skillUsed ? { skillUsed: run.skillUsed } : {}),
    }));
    emitRunEvent(execState);

    if (engine === 'playwright-mcp') {
      if (!effectiveMcpServer) {
        const msg =
          'No Playwright MCP server selected or configured. Configure and connect one under Playwright MCP or switch to Playwright CLI.';
        run.steps[0].status = 'Failed';
        run.steps[0].error = msg;
        run.steps[0].detail = msg;
        for (let j = 1; j < run.steps.length; j++) run.steps[j].status = 'Skipped';
        run.errors.push(msg);
        logs.push(`[${new Date().toISOString()}] ERROR: ${msg}`);
      } else {
        await runPlaywrightMcpSession({
          execState,
          mcpServer: effectiveMcpServer,
          plannedSteps,
          runtimeSteps,
          assertions,
          targetUrl: url,
          browser,
          executionMode,
          timeoutMs,
          maxRetries,
          governanceSession,
          emitRunEvent,
          emitPreviewFrame: effectiveEmitPreview,
        });
      }
    } else {
      await runPlaywrightCliSession({
        execState,
        plannedSteps,
        runtimeSteps,
        assertions,
        targetUrl: url,
        browser,
        executionMode,
        timeoutMs,
        maxRetries,
        selectedSkill,
        browserSessionPromise,
        governanceSession,
        emitRunEvent,
        emitPreviewFrame: effectiveEmitPreview,
      });
    }

    run.durationMs = Math.max(50, Math.round(performance.now() - startedAtPerf));
    run.completedAt = new Date().toISOString();
    const anyAssertionFailed = (run.assertions || []).some((a) => !a.passed);
    if (execState.stopped) {
      run.status = 'Stopped';
    } else {
      run.status = run.steps.some((s) => s.status === 'Failed') || anyAssertionFailed ? 'Failed' : 'Passed';
    }
    logs.push(`[${run.completedAt}] Execution finished with status: ${run.status} (${run.durationMs}ms)`);

    // Scrub all run text fields before HTML/PDF reporting & persistence
    const maskedRun = governanceSession.maskRunForStorage(run);
    Object.assign(run, maskedRun);

    // Generate instant HTML report before completing SSE stream; render PDF in background
    try {
      const reportFiles = await generateRunHtmlReportOnly(run);
      run.reportFiles = reportFiles;
      logs.push(`[${new Date().toISOString()}] Generated HTML report (${reportFiles.htmlUrl})`);
    } catch (err) {
      logs.push(`[${new Date().toISOString()}] Report generation warning: ${err?.message || 'Failed to generate report.'}`);
    }

    if (!skipStatePersist) {
      // Persist final run & test/test-case status BEFORE closing SSE stream so /api/state is always consistent
      await withStateLock(async () => {
        const latestState = await readState();
        const updatedRuns = [run, ...latestState.webRuns.filter((r) => r.id !== run.id)].slice(0, 120);
        const updatedTests = skipTestStatusUpdate
          ? latestState.webTests
          : latestState.webTests.map((t) =>
              t.id === run.testId ? { ...t, lastStatus: run.status, lastExecutedAt: run.completedAt } : t
            );
        const updatedTestCases = skipTestStatusUpdate
          ? latestState.webTestCases || []
          : (latestState.webTestCases || []).map((tc) =>
              tc.id === run.testId
                ? { ...tc, lastStatus: run.status, lastExecutedAt: run.completedAt, lastRunId: run.id }
                : tc
            );
        await writeStateUnlocked({
          ...latestState,
          webRuns: updatedRuns,
          webTests: updatedTests,
          webTestCases: updatedTestCases,
        });
      });
    }

    emitRunEvent(execState);

    for (const sub of execState.subscribers) {
      try {
        sub.write('event: done\ndata: {}\n\n');
        sub.end();
      } catch {
        // ignore
      }
    }
    execState.subscribers.clear();

    // Render PDF report asynchronously so it never blocks execution completion or parallel workers
    void generateRunPdfReportOnly(run)
      .then(async (pdfReportFiles) => {
        run.reportFiles = pdfReportFiles;
        if (!skipStatePersist) {
          await withStateLock(async () => {
            const latestState = await readState();
            const updatedRuns = latestState.webRuns.map((r) =>
              r.id === run.id ? { ...r, reportFiles: pdfReportFiles } : r
            );
            await writeStateUnlocked({ ...latestState, webRuns: updatedRuns });
          });
        }
      })
      .catch(() => {});
  } finally {
    if (ownsGovernanceSession) {
      governanceSession.destroy();
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                               EXPRESS ROUTES                               */
/* -------------------------------------------------------------------------- */

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));
mountLlmBridgeRoutes(app, { callLlmChat });

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'testora-server', timestamp: new Date().toISOString() });
});

app.get('/api/state', async (_req, res) => {
  const state = await readState();
  const safeState = await sanitizeStateForClient({
    ...state,
    webRuns: compactRunScreenshotsForPersistence(state.webRuns || []),
  });
  res.json(safeState);
});

app.put('/api/state', async (req, res) => {
  const body = req.body || {};
  const saved = await withStateLock(async () => {
    const current = await readState();
    const nextLlm = body.llmConfig
      ? await encryptLlmConfigForStorage(body.llmConfig, current.llmConfig)
      : current.llmConfig;
    const nextVault = Array.isArray(body.credentialVault)
      ? await mergeVaultForStorage(body.credentialVault, current.credentialVault || [])
      : current.credentialVault || [];
    const nextEnvs = Array.isArray(body.apiEnvironments)
      ? await mergeApiEnvironmentsForStorage(body.apiEnvironments, current.apiEnvironments || [])
      : current.apiEnvironments || [];
    const nextPolicy = body.governancePolicy
      ? normalizeGovernancePolicy(body.governancePolicy)
      : normalizeGovernancePolicy(current.governancePolicy);

    const merged = {
      ...current,
      ...body,
      llmConfig: nextLlm,
      governancePolicy: nextPolicy,
      credentialVault: nextVault,
      apiEnvironments: nextEnvs,
      // Keep webRuns and webBatchRuns server-authoritative so stale client snapshots never drop runs or resurrect deleted runs
      webRuns: current.webRuns || [],
      webBatchRuns: current.webBatchRuns || [],
    };
    return writeStateUnlocked(merged);
  });
  res.json(await sanitizeStateForClient(saved));
});

app.post('/api/state/reset', async (_req, res) => {
  const next = await writeState(structuredClone(DEFAULT_STATE));
  res.json(await sanitizeStateForClient(next));
});

/* ----------------------- SECURITY & GOVERNANCE APIs ----------------------- */

app.post('/api/governance/scan-prompt', async (req, res) => {
  const { text = '', policy = null } = req.body || {};
  const state = await readState();
  const effectivePolicy = normalizeGovernancePolicy(policy || state.governancePolicy);
  const scan = scanPromptForSensitivePreview(String(text || ''), effectivePolicy);
  res.json({
    ok: true,
    policy: effectivePolicy,
    ...scan,
  });
});

app.post('/api/governance/policy', async (req, res) => {
  const nextPolicy = normalizeGovernancePolicy(req.body?.policy || req.body || {});
  const saved = await withStateLock(async () => {
    const current = await readState();
    return writeStateUnlocked({
      ...current,
      governancePolicy: nextPolicy,
    });
  });
  res.json({ ok: true, governancePolicy: saved.governancePolicy });
});

app.post('/api/governance/vault', async (req, res) => {
  const { action = 'save', entry = null, id = '' } = req.body || {};
  const saved = await withStateLock(async () => {
    const current = await readState();
    const existing = Array.isArray(current.credentialVault) ? current.credentialVault : [];
    let nextVault = existing;

    if (action === 'delete' && id) {
      nextVault = existing.filter((v) => v.id !== id);
    } else if (entry && (entry.name || entry.placeholder)) {
      const entryId = entry.id || `vault_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
      const placeholder = normalizeVaultPlaceholder(entry.placeholder || entry.name);
      const filtered = existing.filter((v) => v.id !== entryId);
      const mergedItem = {
        id: entryId,
        name: String(entry.name || placeholder).trim(),
        placeholder,
        category: entry.category || 'credential',
        description: String(entry.description || '').trim(),
        value: entry.value,
      };
      nextVault = await mergeVaultForStorage([mergedItem, ...filtered], existing);
    }

    return writeStateUnlocked({
      ...current,
      credentialVault: nextVault,
    });
  });

  const safe = await sanitizeStateForClient(saved);
  res.json({ ok: true, credentialVault: safe.credentialVault });
});

app.post('/api/governance/protect-text', async (req, res) => {
  const { text = '', url = '' } = req.body || {};
  const result = await withStateLock(async () => {
    const current = await readState();
    const policy = normalizeGovernancePolicy(current.governancePolicy);
    const decryptedVault = await decryptVaultEntriesForExecution(current.credentialVault || []);
    const session = createEphemeralGovernanceSession(policy, decryptedVault);
    try {
      session.sanitizeForLlm(String(text || ''));
      session.sanitizeForLlm(String(url || ''));
      const { nextVault, secToVaultMap, rawToVaultMap } = await autoVaultIssuedSecrets(
        session,
        current.credentialVault || []
      );
      if (secToVaultMap.size > 0) {
        await writeStateUnlocked({
          ...current,
          credentialVault: nextVault,
        });
      }
      return {
        protectedText: replaceTokensWithVaultPlaceholders(String(text || ''), secToVaultMap, rawToVaultMap),
        protectedUrl: replaceTokensWithVaultPlaceholders(String(url || ''), secToVaultMap, rawToVaultMap),
        protectedCount: secToVaultMap.size,
        credentialVault: await sanitizeVaultForClient(nextVault),
      };
    } finally {
      session.destroy();
    }
  });
  res.json({ ok: true, ...result });
});

/* ------------------------------ LLM ENDPOINTS ----------------------------- */

app.get('/api/llm/providers', (_req, res) => {
  res.json({ providers: BUILT_IN_PROVIDERS });
});

app.post('/api/llm/models', async (req, res) => {
  const { providerId, baseUrl, apiKey } = req.body || {};
  try {
    const state = await readState();
    const resolved = await resolveLlmConfig({ providerId, baseUrl, apiKey }, state.llmConfig);
    const models = await fetchProviderModels({
      providerId: resolved.providerId || providerId,
      baseUrl: resolved.baseUrl || baseUrl,
      apiKey: resolved.apiKey,
    });
    res.json({ ok: true, models, count: models.length });
  } catch (err) {
    res.status(400).json({ ok: false, error: err?.message || 'Failed to fetch models.' });
  }
});

app.post('/api/llm/test', async (req, res) => {
  const startedAt = performance.now();
  try {
    const state = await readState();
    const resolved = await resolveLlmConfig(req.body || {}, state.llmConfig);
    const reply = await callLlmChat({
      llmConfig: resolved,
      systemPrompt: 'You are a connectivity check. Reply briefly.',
      userPrompt: 'Reply with OK.',
      temperature: 0,
      zeroRetention: true,
    });
    res.json({
      ok: true,
      latencyMs: Math.round(performance.now() - startedAt),
      reply: reply.slice(0, 120),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'LLM connection failed.',
    });
  }
});

app.get('/api/agents/status', async (_req, res) => {
  const state = await readState();
  const resolvedLlm = await resolveLlmConfig(null, state.llmConfig);
  const result = await inspectAvailableAiAgents(resolvedLlm);
  res.json(result);
});

app.post('/api/agents/test', async (req, res) => {
  const { agentId = 'builtin-llm', llmConfig = null } = req.body || {};
  const startedAt = performance.now();
  const state = await readState();
  const activeLlm = withNormalizedBaseUrl(await resolveLlmConfig(llmConfig, state.llmConfig));
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);

  if (!agentId || agentId === 'builtin-llm') {
    if (!isLlmReady(activeLlm)) {
      if (governancePolicy.mode === 'local-only') {
        return res.json({
          ok: true,
          agentId: 'builtin-llm',
          latencyMs: Math.round(performance.now() - startedAt),
          reply: 'Local-Only mode active: built-in deterministic parser is ready (no external LLM calls).',
        });
      }
      return sendLlmNotConfigured(
        res,
        'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before testing or running AI agents.'
      );
    }
    try {
      const reply = await callLlmChat({
        llmConfig: activeLlm,
        systemPrompt: 'You are a connectivity check. Reply briefly.',
        userPrompt: 'Reply with OK.',
        temperature: 0,
      });
      return res.json({
        ok: true,
        agentId: 'builtin-llm',
        llmProvider: activeLlm.providerId,
        llmModel: activeLlm.model,
        latencyMs: Math.round(performance.now() - startedAt),
        reply: reply.slice(0, 120),
      });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err?.message || 'Built-in LLM check failed.' });
    }
  }

  if (!isLlmReady(activeLlm)) {
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model so this AI agent can route through your configured LLM.'
    );
  }

  try {
    const { output, agent, bridgeCalls, llmModel, llmProvider } = await runAiCliAgent({
      agentId,
      systemPrompt: 'Connectivity verification.',
      userPrompt: 'Reply with ONLY the word READY.',
      llmConfig: activeLlm,
      timeoutMs: 60000,
    });
    res.json({
      ok: true,
      agentId: agent.id,
      agentName: agent.name,
      bridgeCalls,
      llmProvider,
      llmModel,
      latencyMs: Math.round(performance.now() - startedAt),
      reply: output.slice(0, 160),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      agentId,
      latencyMs: Math.round(performance.now() - startedAt),
      error: err?.message || 'Agent check failed.',
    });
  }
});

app.post('/api/enhance-prompt', async (req, res) => {
  const {
    workspace,
    prompt,
    url,
    method,
    llmConfig,
    agentId = '',
    engine = '',
    mcpServerId = '',
    cliSkillId = '',
    browser = '',
    executionMode = '',
    includeRea = true,
  } = req.body || {};
  const trimmed = (prompt || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'Prompt cannot be empty.' });
  }

  const state = await readState();
  const activeLlm = withNormalizedBaseUrl(await resolveLlmConfig(llmConfig, state.llmConfig));
  const effectiveAgentId = agentId || state.preferences?.selectedAiAgentId || 'builtin-llm';
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const decryptedVault = await decryptVaultEntriesForExecution(state.credentialVault || []);
  const governanceSession = createEphemeralGovernanceSession(governancePolicy, decryptedVault);

  try {
    const sanitizedDraft = governanceSession.sanitizeForLlm(trimmed);
    const sanitizedUrl = governanceSession.sanitizeForLlm(url || '');
    const govDecision = governanceSession.evaluateDecision();

    if (!govDecision.allowed) {
      return res.status(400).json({
        ok: false,
        code: govDecision.code || 'GOVERNANCE_BLOCKED',
        error: govDecision.error,
        governance: governanceSession.getSummary(),
      });
    }

    if (govDecision.forceLocalDeterministic) {
      if (workspace !== 'api') {
        const localSteps = parseWebStepsDeterministic(trimmed, String(url || '').trim() || 'https://example.com');
        const enhanced = localSteps.map((s, idx) => `${idx + 1}. ${s.action}`).join('\n');
        return res.json({
          enhanced,
          source: 'local-governed',
          governance: governanceSession.getSummary({ localFallbackUsed: true }),
        });
      }
      const lines = sanitizedDraft
        .split(/\r?\n+|;+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const enhancedApi =
        lines.length > 1
          ? lines.map((l, i) => `${i + 1}. ${l.replace(/^\d+[.)]\s*/, '')}`).join('\n')
          : `1. Send ${method || 'GET'} request to ${sanitizedUrl || 'target endpoint'}\n2. Verify response status is 2xx\n3. Validate: ${sanitizedDraft}`;
      return res.json({
        enhanced: governanceSession.resolveEphemeralSecTokensOnly(enhancedApi),
        source: 'local-governed',
        governance: governanceSession.getSummary({ localFallbackUsed: true }),
      });
    }

    if (!isLlmReady(activeLlm)) {
      return sendLlmNotConfigured(
        res,
        'LLM is not configured in Settings. Configure your AI provider, API key (if required), and model to enhance prompts with AI.'
      );
    }

    let engineContext = '';
    let reaContext = '';
    if (workspace !== 'api') {
      const effectiveEngine = engine || 'playwright-cli';
      const effectiveBrowser = browser || state.preferences?.defaultBrowser || 'Chromium';
      const effectiveMode = executionMode || state.preferences?.defaultExecutionMode || 'Headless';
      if (effectiveEngine === 'playwright-mcp') {
        const mcpSrv =
          (mcpServerId && state.mcpServers.find((s) => s.id === mcpServerId)) ||
          state.mcpServers.find((s) => s.status === 'Connected') ||
          state.mcpServers[0];
        const toolNames = (mcpSrv?.tools || []).map((t) => t.name).slice(0, 25);
        engineContext = `\nExecution Engine: Playwright MCP${mcpSrv ? ` (${mcpSrv.name})` : ''}\nBrowser: ${effectiveBrowser} (${effectiveMode})${
          toolNames.length ? `\nAvailable MCP tools: ${toolNames.join(', ')}` : ''
        }`;
      } else {
        const skill = await resolveSelectedSkill(cliSkillId || state.preferences?.selectedCliSkillId);
        engineContext = `\nExecution Engine: Playwright CLI\nBrowser: ${effectiveBrowser} (${effectiveMode})${
          skill ? `\nSelected CLI Skill: ${skill.name} (${skill.source})` : ''
        }`;
      }

      const rawUrl = String(url || '').trim();
      if (includeRea !== false && /^https?:\/\//i.test(rawUrl)) {
        try {
          const siteInspection = await inspectWebsiteWithPlaywrightAndRea({
            url: rawUrl,
            timeoutMs: 12000,
            includeRea: true,
            includeSecurityAudit: governancePolicy.reaSecurityAudit !== false,
          });
          const highRiskDecision = evaluateHighRiskExposureDecision(governancePolicy, siteInspection);
          if (!highRiskDecision.allowed) {
            return res.status(400).json({
              ok: false,
              code: highRiskDecision.code,
              error: highRiskDecision.error,
              governance: governanceSession.getSummary({
                reaSecurityFindingsCount: siteInspection?.securityAudit?.findings?.length || 0,
              }),
            });
          }
          if (siteInspection?.reachable) {
            reaContext = `\n\n=== REA + PLAYWRIGHT TARGET WEBSITE EVIDENCE ===\n${formatInspectionForPrompt(siteInspection, governanceSession).slice(0, 3200)}`;
          }
        } catch {
          // Graceful fallback if target URL isn't reachable yet during draft prompt authoring
        }
      }
    }

    const zeroRetention = governancePolicy.zeroRetentionMode !== false;
    let apiProbeContext = '';
    if (workspace === 'api') {
      const rawUrl = String(url || '').trim();
      const upperMethod = String(method || 'GET').toUpperCase();
      if (/^https?:\/\//i.test(rawUrl) && ['GET', 'HEAD'].includes(upperMethod)) {
        const probe = await probeApiEndpointWithPlaywright({
          url: rawUrl,
          method: upperMethod,
          governancePolicy,
          decryptedVault,
          timeoutMs: 5000,
        }).catch(() => null);
        if (probe) {
          apiProbeContext = `\n\n=== LIVE PLAYWRIGHT API RESPONSE SAMPLE (REDACTED) ===\nObserved Schema: ${probe.schemaSummary}\nSample Preview:\n${probe.samplePreview}`;
        }
      }
    }

    const systemPrompt =
      workspace === 'api'
        ? `${zeroRetention ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n` : ''}You refine natural-language API test instructions into clear, numbered validation steps (HTTP method, status code, latency threshold, and ONLY the actual JSON fields observed in the response sample if one is provided). Never invent example resource names like posts/comments/users unless they appear in the observed JSON keys. Preserve any {{SEC_*}} or {{VAULT_*}} placeholders verbatim. Return only the refined instructions.`
        : `${zeroRetention ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n` : ''}You refine natural-language web E2E test instructions into clear, line-by-line browser automation steps (open URL, fill inputs, click buttons, verify visible UI state) grounded in any observed REA/DOM controls and compatible with the chosen execution engine and settings. Preserve any {{SEC_*}} or {{VAULT_*}} placeholders verbatim. Return only the refined step-by-step instructions.${engineContext}${reaContext}`;
    const userPrompt = `Target: ${method ? `${method} ` : ''}${sanitizedUrl}\nDraft instructions:\n${sanitizedDraft}${apiProbeContext}`;

    if (effectiveAgentId && effectiveAgentId !== 'builtin-llm') {
      try {
        const { output, agent, bridgeCalls, llmModel, llmProvider } = await runAiCliAgent({
          agentId: effectiveAgentId,
          systemPrompt,
          userPrompt,
          llmConfig: isLlmReady(activeLlm) ? activeLlm : null,
          zeroRetention,
          timeoutMs: 60000,
        });
        if (output) {
          return res.json({
            // Keep {{VAULT_*}} placeholders intact and never return decrypted vault secrets to the client
            enhanced: governanceSession.resolveEphemeralSecTokensOnly(output),
            source: 'agent',
            agentId: agent.id,
            agentName: agent.name,
            bridgeCalls,
            llmProvider,
            llmModel,
            governance: governanceSession.getSummary(),
          });
        }
        return res.status(400).json({ error: `${agent.name} returned an empty response.` });
      } catch (err) {
        return res.status(400).json({ error: err?.message || `AI Agent "${effectiveAgentId}" failed.` });
      }
    }

    if (isLlmReady(activeLlm)) {
      try {
        const enhanced = await callLlmChat({
          llmConfig: activeLlm,
          systemPrompt,
          userPrompt,
          zeroRetention,
        });
        if (enhanced) {
          return res.json({
            // Keep {{VAULT_*}} placeholders intact and never return decrypted vault secrets to the client
            enhanced: governanceSession.resolveEphemeralSecTokensOnly(enhanced),
            source: 'llm',
            providerId: activeLlm.providerId,
            model: activeLlm.model,
            governance: governanceSession.getSummary(),
          });
        }
        return res.status(400).json({ error: 'Configured LLM returned an empty enhancement response.' });
      } catch (err) {
        return res.status(400).json({ error: err?.message || 'Configured LLM failed to enhance prompt.' });
      }
    }

    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider and model to enhance prompts with AI.'
    );
  } finally {
    governanceSession.destroy();
  }
});

/* ---------------------------- REA INTEGRATION ----------------------------- */

app.get('/api/rea/status', async (req, res) => {
  const forceRefresh = req.query.refresh === '1';
  const status = await getReaStatus({ forceRefresh });
  res.json(status);
});

app.post('/api/rea/doctor', async (req, res) => {
  const client = String(req.body?.client || 'antigravity').trim();
  const report = await runReaDoctor({ client, timeoutMs: 20000 });
  if (report.ok) {
    await getReaStatus({ forceRefresh: true }).catch(() => {});
  }
  res.json(report);
});

app.post('/api/web-tests/inspect', async (req, res) => {
  const body = req.body || {};
  const url = String(body.url || '').trim();
  if (!url) {
    return res.status(400).json({ error: 'Website URL is required for inspection.' });
  }
  const state = await readState();
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const includeRea = body.includeRea !== false;
  const timeoutMs = Number(body.timeoutMs) || 22000;
  const logs = [];
  const inspection = await inspectWebsiteWithPlaywrightAndRea({
    url,
    timeoutMs,
    includeRea,
    includeSecurityAudit: governancePolicy.reaSecurityAudit !== false,
    logs,
  });
  res.json({ ...inspection, logs });
});

app.post('/api/web-suites/analyze-rea', async (req, res) => {
  const body = req.body || {};
  const rawUrls = Array.isArray(body.urls) ? body.urls : [];
  const uniqueUrls = Array.from(
    new Set(
      rawUrls
        .map((u) => String(u || '').trim())
        .filter((u) => {
          try {
            new URL(u);
            return true;
          } catch {
            return false;
          }
        })
    )
  ).slice(0, 5);

  if (uniqueUrls.length === 0) {
    return res.status(400).json({ error: 'At least one valid target URL in the test suite is required for REA analysis.' });
  }

  const startedAtPerf = performance.now();
  const state = await readState();
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const timeoutMs = Number(body.timeoutMs) || 22000;
  const toolsUsed = new Set();
  const evidenceIds = new Set();
  const endpointCandidates = new Set();
  let accessibilityNodesTotal = 0;
  let networkRequestsTotal = 0;
  let webMcpToolsCount = 0;
  let anyConnected = false;
  const errors = [];

  for (const url of uniqueUrls) {
    const logs = [];
    try {
      const inspection = await inspectWebsiteWithPlaywrightAndRea({
        url,
        timeoutMs,
        includeRea: true,
        includeSecurityAudit: governancePolicy.reaSecurityAudit !== false,
        logs,
      });
      const rea = inspection?.reaAnalysis;
      if (rea?.connected) anyConnected = true;
      for (const tool of rea?.toolsUsed || []) toolsUsed.add(tool);
      for (const evId of rea?.evidenceIds || []) evidenceIds.add(evId);
      for (const ep of rea?.bundleAnalysis?.endpointCandidates || []) endpointCandidates.add(ep);
      accessibilityNodesTotal += Number(rea?.pageInspection?.accessibilityNodeCount || 0);
      networkRequestsTotal += Number(rea?.pageInspection?.networkRequestCount || 0);
      webMcpToolsCount += Array.isArray(rea?.webMcpTools) ? rea.webMcpTools.length : 0;
      if (rea?.error) errors.push(`${url}: ${rea.error}`);
      else if (inspection?.error) errors.push(`${url}: ${inspection.error}`);
    } catch (err) {
      errors.push(`${url}: ${err?.message || 'REA inspection failed'}`);
    }
  }

  const analyzedAt = new Date().toISOString();
  const durationMs = Math.round(performance.now() - startedAtPerf);
  const toolsArr = Array.from(toolsUsed);
  const evidenceArr = Array.from(evidenceIds);
  const endpointsArr = Array.from(endpointCandidates).slice(0, 30);

  res.json({
    connected: anyConnected,
    analyzedAt,
    durationMs,
    urlsChecked: uniqueUrls,
    toolsUsed: toolsArr,
    evidenceIds: evidenceArr,
    endpointCandidates: endpointsArr,
    accessibilityNodesTotal,
    networkRequestsTotal,
    webMcpToolsCount,
    summary: anyConnected
      ? `REA inspected ${uniqueUrls.length} URL(s) with ${toolsArr.length} tool(s), captured ${evidenceArr.length} evidence artifact(s), ${accessibilityNodesTotal} a11y nodes, and ${endpointsArr.length} endpoint candidate(s).`
      : `Completed Playwright inspection for ${uniqueUrls.length} URL(s). REA MCP was unavailable (${errors[0] || 'offline'}).`,
    error: errors.length > 0 ? errors.join(' | ') : null,
  });
});

app.post('/api/web-tests/generate-cases', async (req, res) => {
  const body = req.body || {};
  const url = String(body.url || '').trim();
  if (!url) {
    return res.status(400).json({ error: 'Website URL is required to generate test cases.' });
  }
  const state = await readState();
  const prefs = state.preferences || {};
  const activeLlm = await resolveLlmConfig(body.llmConfig, state.llmConfig);
  const aiAgentId = body.aiAgentId || prefs.selectedAiAgentId || 'builtin-llm';
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const decryptedVaultEntries = await decryptVaultEntriesForExecution(state.credentialVault || []);

  if (governancePolicy.mode !== 'local-only' && !isLlmReady(activeLlm)) {
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure your AI provider, API key (if required), and model before generating test cases with REA (or switch Governance Mode to Local-Only).'
    );
  }

  const result = await generateGroundedTestCases({
    url,
    prompt: body.prompt || '',
    functionality: body.functionality || 'General',
    categories: Array.isArray(body.categories) ? body.categories : ['Positive', 'Negative', 'Boundary', 'Validation'],
    inspection: body.inspection || null,
    includeRea: body.includeRea !== false,
    timeoutMs: Number(body.timeoutMs) || 75000,
    aiAgentId,
    llmConfig: activeLlm,
    requireLlm: governancePolicy.mode !== 'local-only',
    governancePolicy,
    decryptedVaultEntries,
    existingVault: state.credentialVault || [],
    isLlmReady,
    callLlmChat,
    extractJsonArray,
  });

  if (!result.ok) {
    const status =
      result.code === 'LLM_NOT_CONFIGURED' ||
      result.code === 'GOVERNANCE_BLOCKED' ||
      result.code === 'GOVERNANCE_HIGH_RISK_BLOCKED'
        ? 400
        : 422;
    return res.status(status).json(result);
  }

  let sanitizedVault = null;
  if (Array.isArray(result.updatedVault)) {
    const saved = await withStateLock(async () => {
      const latest = await readState();
      const mergedVault = await mergeVaultForStorage(result.updatedVault, latest.credentialVault || []);
      return writeStateUnlocked({ ...latest, credentialVault: mergedVault });
    });
    sanitizedVault = await sanitizeVaultForClient(saved.credentialVault || []);
  }

  const { updatedVault: _omitVault, ...publicResult } = result;
  res.json({
    ...publicResult,
    ...(sanitizedVault ? { credentialVault: sanitizedVault } : {}),
  });
});

/* -------------------------- PLAYWRIGHT ENDPOINTS -------------------------- */

app.get('/api/playwright/status', async (req, res) => {
  const forceRefresh = req.query.refresh === '1';
  const status = await inspectPlaywrightEnvironment({ forceRefresh });
  res.json(status);
});

app.get('/api/playwright/skills', async (_req, res) => {
  const data = await listAllSkills();
  res.json(data);
});

app.post('/api/playwright/skills', async (req, res) => {
  try {
    const { name, filename, content, description } = req.body || {};
    const skill = await saveCustomSkill({ name, filename, content, description });
    res.json({ ok: true, skill });
  } catch (err) {
    res.status(400).json({ ok: false, error: err?.message || 'Could not save custom skill.' });
  }
});

app.delete('/api/playwright/skills/:id', async (req, res) => {
  try {
    await deleteCustomSkill(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(404).json({ ok: false, error: err?.message || 'Skill not found.' });
  }
});

app.post('/api/playwright/skills/delete', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter(Boolean) : [];
  if (ids.length === 0) return res.status(400).json({ ok: false, error: 'No skill IDs provided.' });
  const deleted = [];
  const failed = [];
  for (const id of ids) {
    try {
      await deleteCustomSkill(id);
      deleted.push(id);
    } catch (err) {
      failed.push({ id, error: err?.message || 'Delete failed' });
    }
  }
  res.json({ ok: deleted.length > 0, deleted, failed });
});

app.post('/api/playwright/test-mcp', async (req, res) => {
  const { command, args = [], env = {}, timeoutMs = 25000 } = req.body || {};
  const parsedArgs = Array.isArray(args)
    ? args
    : String(args || '')
        .split(/\s+/)
        .filter(Boolean);
  const result = await connectAndInspectMcp(command, parsedArgs, env, timeoutMs);
  res.json(result);
});

/* ---------------------------- WEB RUN STREAMING --------------------------- */

function createWebRunRecord({
  runId,
  batchId,
  workerIndex,
  testId,
  testName,
  projectId,
  projectName,
  engine,
  browser,
  executionStrategy = 'Individual',
  executionMode,
  targetUrl,
}) {
  const startedAt = new Date().toISOString();
  return {
    id: runId,
    ...(batchId ? { batchId } : {}),
    ...(workerIndex ? { workerIndex } : {}),
    testId,
    testName,
    projectId,
    projectName,
    engine,
    browser,
    executionStrategy,
    executionMode,
    targetUrl,
    status: 'Running',
    durationMs: 0,
    startedAt,
    steps: [
      {
        stepNumber: 1,
        action: `Open ${targetUrl}`,
        status: 'Running',
        durationMs: 0,
        startedAt,
      },
    ],
    assertions: [],
    logs: [
      `[${startedAt}] Starting web execution "${testName}" (${engine} · ${browser} · ${executionMode}${
        workerIndex ? ` · Worker #${workerIndex}` : ''
      })`,
    ],
    console: [],
    errors: [],
  };
}

function findSavedWebTarget(state, testId) {
  if (!testId) return null;
  const wt = (state.webTests || []).find((t) => t.id === testId);
  if (wt) return wt;
  const tc = (state.webTestCases || []).find((c) => c.id === testId);
  if (!tc) return null;
  return {
    ...tc,
    name: `${tc.caseCode}: ${tc.title}`.slice(0, 100),
    instructions: [
      ...(tc.steps || []),
      tc.expectedResult && !(tc.steps || []).some((s) => /verify|assert|confirm|expect/i.test(s))
        ? `Verify ${tc.expectedResult}`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

app.post('/api/execute-web/start', async (req, res) => {
  const state = await readState();
  const prefs = state.preferences || {};
  const body = req.body || {};
  const savedTest = findSavedWebTarget(state, body.testId);

  const testId = body.testId || savedTest?.id || '';
  const testName = body.testName || savedTest?.name || 'Untitled Web Test';
  const projectId = body.projectId || savedTest?.projectId || '';
  const projectName = body.projectName || 'Web Project';
  const url = body.url || savedTest?.websiteUrl || '';
  const browser = body.browser || savedTest?.browser || prefs.defaultBrowser || 'Chromium';
  if (!['Chromium', 'Firefox', 'WebKit'].includes(browser)) {
    return res.status(400).json({ error: `Unsupported browser: ${browser}` });
  }
  const executionStrategy = body.executionStrategy || savedTest?.executionStrategy || 'Individual';
  if (!['Individual', 'Parallel'].includes(executionStrategy)) {
    return res.status(400).json({ error: `Unsupported execution strategy: ${executionStrategy}` });
  }
  const executionMode = body.executionMode || savedTest?.executionMode || prefs.defaultExecutionMode || 'Headless';
  if (!['Headed', 'Headless'].includes(executionMode)) {
    return res.status(400).json({ error: `Unsupported browser mode: ${executionMode}` });
  }
  const engine = body.engine || savedTest?.engine || 'playwright-cli';
  const aiAgentId = body.aiAgentId || savedTest?.aiAgentId || prefs.selectedAiAgentId || 'builtin-llm';
  const mcpServerId = body.mcpServerId ?? savedTest?.mcpServerId ?? null;
  const cliSkillId = body.cliSkillId || savedTest?.cliSkillId || prefs.selectedCliSkillId || '';
  const instructions = body.instructions ?? savedTest?.instructions ?? '';
  const assertions = Array.isArray(body.assertions) ? body.assertions : savedTest?.assertions || [];
  const activeLlm = await resolveLlmConfig(body.llmConfig, state.llmConfig);
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const effectiveTimeout = Number(body.timeoutMs || savedTest?.timeoutMs || prefs.defaultTimeoutMs) || 15000;
  const effectiveRetries = body.maxRetries ?? savedTest?.maxRetries ?? prefs.maxRetries ?? 2;

  const targetUrl = String(url).trim();
  if (!targetUrl) {
    return res.status(400).json({ error: 'Website URL is required.' });
  }

  try {
    new URL(targetUrl);
  } catch {
    return res.status(400).json({ error: `Invalid Website URL: ${targetUrl}` });
  }

  const preflightSession = createEphemeralGovernanceSession(governancePolicy, []);
  preflightSession.sanitizeForLlm(instructions || '');
  preflightSession.sanitizeForLlm(targetUrl);
  const preflightDecision = preflightSession.evaluateDecision();
  const maskedDisplayUrl = preflightSession.maskTextForStorage(targetUrl);
  preflightSession.destroy();

  if (!preflightDecision.allowed) {
    return res.status(400).json({
      ok: false,
      code: preflightDecision.code || 'GOVERNANCE_BLOCKED',
      error: preflightDecision.error,
    });
  }

  if (governancePolicy.mode !== 'local-only' && String(instructions || '').trim() && !isLlmReady(activeLlm)) {
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before running prompt-based web tests (or switch Governance Mode to Local-Only).'
    );
  }

  const mcpServer = mcpServerId
    ? state.mcpServers.find((s) => s.id === mcpServerId)
    : state.mcpServers.find((s) => s.status === 'Connected') || state.mcpServers[0] || null;
  const executionKey = crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        testId,
        projectId,
        testName,
        targetUrl,
        browser,
        executionStrategy,
        executionMode,
        engine,
        aiAgentId,
        mcpServerId,
        cliSkillId,
        instructions,
        assertions,
        effectiveTimeout,
        effectiveRetries,
      ])
    )
    .digest('hex');
  const existingExecution = [...liveWebExecutions.values()].find(
    (execution) =>
      execution.executionKey === executionKey && execution.run.status === 'Running'
  );
  if (existingExecution) {
    return res.json({
      runId: existingExecution.run.id,
      run: existingExecution.run,
      duplicate: true,
    });
  }

  const runId = `wrun_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

  const run = createWebRunRecord({
    runId,
    testId,
    testName,
    projectId,
    projectName,
    engine,
    browser,
    executionStrategy,
    executionMode,
    targetUrl: maskedDisplayUrl,
  });

  const execState = {
    run,
    executionKey,
    logs: run.logs,
    subscribers: new Set(),
    stopped: false,
    browserInstance: null,
    mcpProcess: null,
    previewFrame: null,
    previewFrameType: null,
    previewFrameId: 0,
  };
  liveWebExecutions.set(runId, execState);

  // Run asynchronously while SSE streams progress
  executeWebRunAsync(execState, {
    url: targetUrl,
    browser,
    executionStrategy,
    executionMode,
    engine,
    aiAgentId,
    mcpServer,
    cliSkillId,
    instructions,
    assertions,
    llmConfig: activeLlm,
    timeoutMs: effectiveTimeout,
    maxRetries: effectiveRetries,
    enableReaInspection: body.enableReaInspection !== false,
    emitPreviewFrame,
  }).catch(async (err) => {
    const browserSession = await execState.browserSessionPromise?.catch(() => null);
    const browserInstance = browserSession?.browserInstance || execState.browserInstance;
    if (browserInstance?.isConnected()) await browserInstance.close().catch(() => {});
    execState.browserInstance = null;
    execState.previewFrame = null;
    execState.previewFrameType = null;
    execState.run.status = 'Failed';
    execState.run.errors.push(err?.message || 'Execution crashed.');
    execState.run.completedAt = new Date().toISOString();
    emitRunEvent(execState);
    for (const subscriber of execState.subscribers) {
      subscriber.write('event: done\ndata: {}\n\n');
      subscriber.end();
    }
    execState.subscribers.clear();
  });

  res.json({ runId, run });
});

app.get('/api/execute-web/stream/:runId', (req, res) => {
  const execState = liveWebExecutions.get(req.params.runId);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  if (!execState) {
    res.write('event: done\ndata: {}\n\n');
    res.end();
    return;
  }

  res.write(`data: ${JSON.stringify(compactRunForStream(execState.run))}\n\n`);
  if (execState.run.status !== 'Running') {
    res.write('event: done\ndata: {}\n\n');
    res.end();
    return;
  }

  execState.subscribers.add(res);
  req.on('close', () => {
    execState.subscribers.delete(res);
  });
});

app.get('/api/execute-web/preview/:runId', (req, res) => {
  const execState = liveWebExecutions.get(req.params.runId);
  if (execState?.run?.executionMode === 'Headless') {
    res.setHeader('X-Preview-Frame-Id', '0');
    return res.sendStatus(204);
  }
  const frame = execState?.previewFrame;
  res.setHeader('X-Preview-Frame-Id', String(execState?.previewFrameId || 0));
  if (!frame) return res.sendStatus(204);
  res.setHeader('Content-Type', execState.previewFrameType || 'image/jpeg');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Length', frame.length);
  res.end(frame);
});

async function stopLiveExecutionState(execState, reason = 'Stop requested by user.') {
  if (!execState) return;
  execState.stopped = true;
  execState.logs.push(`[${new Date().toISOString()}] ${reason}`);
  if (execState.browserInstance) {
    await execState.browserInstance.close().catch(() => {});
  } else if (execState.browserSessionPromise) {
    const sess = await execState.browserSessionPromise.catch(() => null);
    if (sess?.previewStreamer) await sess.previewStreamer.stop().catch(() => {});
    if (sess?.browserInstance) await sess.browserInstance.close().catch(() => {});
  }
  if (execState.mcpProcess) {
    await killProcessTree(execState.mcpProcess);
  }
}

app.post('/api/execute-web/stop/:runId', async (req, res) => {
  const execState = liveWebExecutions.get(req.params.runId);
  await stopLiveExecutionState(execState);
  res.json({ ok: true });
});

app.post('/api/execute-web/stop-parallel', async (req, res) => {
  const runIds = Array.isArray(req.body?.runIds) ? req.body.runIds : [];
  await Promise.all(
    runIds.map((id) => stopLiveExecutionState(liveWebExecutions.get(id), 'Stop all requested by user.'))
  );
  res.json({ ok: true });
});

app.post('/api/execute-web/start-parallel', async (req, res) => {
  const state = await readState();
  const prefs = state.preferences || {};
  const body = req.body || {};
  const savedTest = findSavedWebTarget(state, body.testId);

  const testId = body.testId || savedTest?.id || '';
  const testName = body.testName || savedTest?.name || 'Untitled Web Test';
  const projectId = body.projectId || savedTest?.projectId || '';
  const projectName = body.projectName || 'Web Project';
  const url = body.url || savedTest?.websiteUrl || '';
  const rawBrowsers = Array.isArray(body.browsers)
    ? body.browsers
    : savedTest?.browsers?.length
      ? savedTest.browsers
      : [body.browser || savedTest?.browser || prefs.defaultBrowser || 'Chromium'];
  const browsers = Array.from(new Set(rawBrowsers.filter(Boolean)));

  if (browsers.length === 0) {
    return res.status(400).json({ error: 'Select at least one browser for parallel execution.' });
  }
  const invalidBrowser = browsers.find((b) => !['Chromium', 'Firefox', 'WebKit'].includes(b));
  if (invalidBrowser) {
    return res.status(400).json({ error: `Unsupported browser: ${invalidBrowser}` });
  }

  const executionMode = body.executionMode || savedTest?.executionMode || prefs.defaultExecutionMode || 'Headless';
  if (!['Headed', 'Headless'].includes(executionMode)) {
    return res.status(400).json({ error: `Unsupported browser mode: ${executionMode}` });
  }
  const engine = body.engine || savedTest?.engine || 'playwright-cli';
  const aiAgentId = body.aiAgentId || savedTest?.aiAgentId || prefs.selectedAiAgentId || 'builtin-llm';
  const mcpServerId = body.mcpServerId ?? savedTest?.mcpServerId ?? null;
  const cliSkillId = body.cliSkillId || savedTest?.cliSkillId || prefs.selectedCliSkillId || '';
  const instructions = body.instructions ?? savedTest?.instructions ?? '';
  const assertions = Array.isArray(body.assertions) ? body.assertions : savedTest?.assertions || [];
  const activeLlm = await resolveLlmConfig(body.llmConfig, state.llmConfig);
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const effectiveTimeout = Number(body.timeoutMs || savedTest?.timeoutMs || prefs.defaultTimeoutMs) || 15000;
  const effectiveRetries = body.maxRetries ?? savedTest?.maxRetries ?? prefs.maxRetries ?? 2;

  const targetUrl = String(url).trim();
  if (!targetUrl) {
    return res.status(400).json({ error: 'Website URL is required.' });
  }
  try {
    new URL(targetUrl);
  } catch {
    return res.status(400).json({ error: `Invalid Website URL: ${targetUrl}` });
  }

  const decryptedVault = await decryptVaultEntriesForExecution(state.credentialVault || []);
  const sharedGovernanceSession = createEphemeralGovernanceSession(governancePolicy, decryptedVault);
  sharedGovernanceSession.sanitizeForLlm(instructions || '');
  sharedGovernanceSession.sanitizeForLlm(targetUrl);
  const parallelDecision = sharedGovernanceSession.evaluateDecision();
  const maskedParallelUrl = sharedGovernanceSession.maskTextForStorage(targetUrl);

  if (!parallelDecision.allowed) {
    sharedGovernanceSession.destroy();
    return res.status(400).json({
      ok: false,
      code: parallelDecision.code || 'GOVERNANCE_BLOCKED',
      error: parallelDecision.error,
    });
  }

  if (governancePolicy.mode !== 'local-only' && String(instructions || '').trim() && !isLlmReady(activeLlm)) {
    sharedGovernanceSession.destroy();
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before running prompt-based web tests (or switch Governance Mode to Local-Only).'
    );
  }

  const mcpServer = mcpServerId
    ? state.mcpServers.find((s) => s.id === mcpServerId)
    : state.mcpServers.find((s) => s.status === 'Connected') || state.mcpServers[0] || null;
  const selectedSkill =
    engine === 'playwright-cli'
      ? await resolveSelectedSkill(cliSkillId || prefs.selectedCliSkillId)
      : null;

  const parallelGroupKey = crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        testId,
        projectId,
        testName,
        targetUrl,
        [...browsers].sort(),
        executionMode,
        engine,
        aiAgentId,
        mcpServerId,
        cliSkillId,
        instructions,
        assertions,
        effectiveTimeout,
        effectiveRetries,
      ])
    )
    .digest('hex');

  const existingGroupExecutions = [...liveWebExecutions.values()].filter(
    (ex) => ex.parallelGroupKey === parallelGroupKey && ex.run.status === 'Running'
  );
  if (existingGroupExecutions.length > 0) {
    const groupRuns = [...liveWebExecutions.values()]
      .filter((ex) => ex.parallelGroupKey === parallelGroupKey)
      .map((ex) => ({ runId: ex.run.id, run: compactRunForStream(ex.run) }));
    return res.json({
      parallelGroupId: existingGroupExecutions[0].parallelGroupId || parallelGroupKey.slice(0, 12),
      runs: groupRuns,
      duplicate: true,
    });
  }

  const parallelGroupId = `wgrp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const enableReaInspection = body.enableReaInspection !== false;

  // Inspect website once (Playwright DOM + REA CDP) and plan steps ONCE across all parallel browsers
  const sharedInspectionPromise =
    enableReaInspection
      ? inspectWebsiteWithPlaywrightAndRea({
          url: targetUrl,
          timeoutMs: 18000,
          includeRea: true,
          includeSecurityAudit: governancePolicy.reaSecurityAudit !== false,
        })
      : Promise.resolve(null);
  void sharedInspectionPromise.catch(() => {});

  const sharedPlanPromise = (async () => {
    const siteInspection = await sharedInspectionPromise.catch(() => null);
    const highRiskDecision = evaluateHighRiskExposureDecision(governancePolicy, siteInspection);
    if (!highRiskDecision.allowed) {
      const err = new Error(highRiskDecision.error);
      err.code = highRiskDecision.code;
      throw err;
    }
    const inspectionContext = siteInspection?.reachable
      ? formatInspectionForPrompt(siteInspection, sharedGovernanceSession)
      : '';
    return planWebSteps({
      instructions,
      assertions,
      baseUrl: targetUrl,
      llmConfig: activeLlm,
      selectedSkill,
      engine,
      browser: browsers.join(', '),
      executionMode,
      timeoutMs: effectiveTimeout,
      maxRetries: effectiveRetries,
      mcpServerName: mcpServer?.name || '',
      mcpTools: engine === 'playwright-mcp' ? mcpServer?.tools || [] : [],
      aiAgentId,
      inspectionContext,
      governanceSession: sharedGovernanceSession,
      governancePolicy,
      isLlmReady,
      callLlmChat,
      extractJsonArray,
    });
  })();
  void sharedPlanPromise.catch(() => {});

  const startedEntries = browsers.map((browser, index) => {
    const runId = `wrun_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const run = createWebRunRecord({
      runId,
      workerIndex: index + 1,
      testId,
      testName,
      projectId,
      projectName,
      engine,
      browser,
      executionStrategy: 'Parallel',
      executionMode,
      targetUrl: maskedParallelUrl,
    });
    const execState = {
      run,
      parallelGroupId,
      parallelGroupKey,
      logs: run.logs,
      subscribers: new Set(),
      stopped: false,
      browserInstance: null,
      mcpProcess: null,
      previewFrame: null,
      previewFrameType: null,
      previewFrameId: 0,
    };
    liveWebExecutions.set(runId, execState);
    return { runId, browser, run, execState };
  });

  // Launch and run every selected browser concurrently in complete isolation
  void Promise.allSettled(
    startedEntries.map(async ({ browser, execState }) => {
      try {
        await executeWebRunAsync(execState, {
          url: targetUrl,
          browser,
          executionStrategy: 'Parallel',
          executionMode,
          engine,
          aiAgentId,
          mcpServer,
          cliSkillId,
          instructions,
          assertions,
          llmConfig: activeLlm,
          timeoutMs: effectiveTimeout,
          maxRetries: effectiveRetries,
          skipTestStatusUpdate: true,
          sharedPlanPromise,
          sharedInspectionPromise,
          sharedGovernanceSession,
          enableReaInspection,
          stateSnapshot: state,
          emitPreviewFrame,
        });
      } catch (err) {
        const browserSession = await execState.browserSessionPromise?.catch(() => null);
        const browserInstance = browserSession?.browserInstance || execState.browserInstance;
        if (browserSession?.previewStreamer) {
          await browserSession.previewStreamer.stop().catch(() => {});
        }
        if (browserInstance?.isConnected()) await browserInstance.close().catch(() => {});
        execState.browserInstance = null;
        execState.previewFrame = null;
        execState.previewFrameType = null;
        execState.run.status = execState.stopped ? 'Stopped' : 'Failed';
        execState.run.errors.push(err?.message || `${browser} execution failed.`);
        execState.run.completedAt = new Date().toISOString();
        await withStateLock(async () => {
          const latestState = await readState();
          const updatedRuns = [
            execState.run,
            ...(latestState.webRuns || []).filter((r) => r.id !== execState.run.id),
          ].slice(0, 120);
          await writeStateUnlocked({ ...latestState, webRuns: updatedRuns });
        }).catch(() => {});
        emitRunEvent(execState);
        for (const subscriber of execState.subscribers) {
          try {
            subscriber.write('event: done\ndata: {}\n\n');
            subscriber.end();
          } catch {
            // ignore
          }
        }
        execState.subscribers.clear();
      }
    })
  ).then(async () => {
    if (!testId) return;
    const runs = startedEntries.map((e) => e.execState.run);
    const anyFailed = runs.some((r) => r.status === 'Failed');
    const anyStopped = runs.some((r) => r.status === 'Stopped');
    const aggregateStatus = anyFailed ? 'Failed' : anyStopped ? 'Stopped' : 'Passed';
    const latestCompleted = runs
      .map((r) => r.completedAt)
      .filter(Boolean)
      .sort()
      .pop() || new Date().toISOString();
    await withStateLock(async () => {
      const latestState = await readState();
      const updatedTests = latestState.webTests.map((t) =>
        t.id === testId ? { ...t, lastStatus: aggregateStatus, lastExecutedAt: latestCompleted } : t
      );
      const latestRunId = runs[runs.length - 1]?.id;
      const updatedTestCases = (latestState.webTestCases || []).map((tc) =>
        tc.id === testId
          ? {
              ...tc,
              lastStatus: aggregateStatus,
              lastExecutedAt: latestCompleted,
              ...(latestRunId ? { lastRunId: latestRunId } : {}),
            }
          : tc
      );
      await writeStateUnlocked({
        ...latestState,
        webTests: updatedTests,
        webTestCases: updatedTestCases,
      });
    });
  }).finally(() => {
    sharedGovernanceSession.destroy();
  });

  res.json({
    parallelGroupId,
    runs: startedEntries.map(({ runId, run }) => ({ runId, run })),
  });
});

app.get('/api/runs/:runId', async (req, res) => {
  const live = liveWebExecutions.get(req.params.runId);
  if (live) return res.json(live.run);
  const state = await readState();
  const saved = state.webRuns.find((r) => r.id === req.params.runId);
  if (!saved) return res.status(404).json({ error: 'Run not found.' });
  res.json(saved);
});

/* ----------------------- BATCH / PARALLEL WEB EXECUTION ------------------- */

function recomputeBatchCounters(batch) {
  let passed = 0;
  let failed = 0;
  let stopped = 0;
  let running = 0;
  let queued = 0;
  let cumulative = 0;
  for (const item of batch.items) {
    if (item.status === 'Passed') passed++;
    else if (item.status === 'Failed') failed++;
    else if (item.status === 'Stopped') stopped++;
    else if (item.status === 'Running') running++;
    else queued++;
    cumulative += item.durationMs || 0;
  }
  batch.passedTests = passed;
  batch.failedTests = failed;
  batch.stoppedTests = stopped;
  batch.runningTests = running;
  batch.queuedTests = queued;
  batch.cumulativeDurationMs = cumulative;
}

async function executeWebBatchAsync(batchState, resolvedItems, options) {
  const { batch } = batchState;
  const startedAtPerf = performance.now();
  const { llmConfig, stateSnapshot } = options;
  const prefs = stateSnapshot.preferences || {};
  const completedRuns = [];

  // Pre-warm unique browser executable lookups once before launching concurrent workers
  const uniqueBrowsers = Array.from(
    new Set(resolvedItems.map(({ test }) => test.browser || prefs.defaultBrowser || 'Chromium'))
  );
  await Promise.all(uniqueBrowsers.map((b) => resolveBrowserExecutable(b).catch(() => null)));

  const activeLlm = await resolveLlmConfig(llmConfig, stateSnapshot.llmConfig);
  const governancePolicy = normalizeGovernancePolicy(stateSnapshot.governancePolicy);
  const decryptedVault = await decryptVaultEntriesForExecution(stateSnapshot.credentialVault || []);
  const batchGovernanceSession = createEphemeralGovernanceSession(governancePolicy, decryptedVault);
  for (const { test } of resolvedItems) {
    batchGovernanceSession.sanitizeForLlm(test.instructions || '');
    batchGovernanceSession.sanitizeForLlm(test.websiteUrl || '');
  }

  try {
    const planCache = new Map();
    const inspectionCache = new Map();

    const getOrCreateInspectionPromise = (url) => {
      if (options.useReaAnalysis === false) return Promise.resolve(null);
      const key = String(url || '').trim();
      if (!key) return Promise.resolve(null);
      if (!inspectionCache.has(key)) {
        const p = inspectWebsiteWithPlaywrightAndRea({
          url: key,
          timeoutMs: 18000,
          includeRea: true,
          includeSecurityAudit: governancePolicy.reaSecurityAudit !== false,
        });
        void p.catch(() => {});
        inspectionCache.set(key, p);
      }
      return inspectionCache.get(key);
    };

    const getOrCreatePlanPromise = async ({
      test,
      browser,
      executionMode,
      engine,
      aiAgentId,
      mcpServer,
      cliSkillId,
      timeoutMs,
      maxRetries,
    }) => {
      const cacheKey = JSON.stringify([
        test.id || test.name,
        test.websiteUrl,
        test.instructions || '',
        engine,
        aiAgentId,
        cliSkillId,
        mcpServer?.id || '',
        test.assertions || [],
      ]);
      if (!planCache.has(cacheKey)) {
        const selectedSkill =
          engine === 'playwright-cli' ? await resolveSelectedSkill(cliSkillId) : null;
        const siteInspection = await getOrCreateInspectionPromise(test.websiteUrl).catch(() => null);
        const highRiskDecision = evaluateHighRiskExposureDecision(governancePolicy, siteInspection);
        if (!highRiskDecision.allowed) {
          const err = new Error(highRiskDecision.error);
          err.code = highRiskDecision.code;
          throw err;
        }
        const inspectionContext = siteInspection?.reachable
          ? formatInspectionForPrompt(siteInspection, batchGovernanceSession)
          : '';
        const p = planWebSteps({
          instructions: test.instructions || '',
          assertions: test.assertions || [],
          baseUrl: test.websiteUrl,
          llmConfig: activeLlm,
          selectedSkill,
          engine,
          browser,
          executionMode,
          timeoutMs,
          maxRetries,
          mcpServerName: mcpServer?.name || '',
          mcpTools: engine === 'playwright-mcp' ? mcpServer?.tools || [] : [],
          aiAgentId,
          inspectionContext,
          governanceSession: batchGovernanceSession,
          governancePolicy,
          isLlmReady,
          callLlmChat,
          extractJsonArray,
        });
        void p.catch(() => {});
        planCache.set(cacheKey, p);
      }
      return planCache.get(cacheKey);
    };

  let cursor = 0;
  const workerCount = batch.mode === 'sequential' ? 1 : Math.max(1, Math.min(batch.concurrency, resolvedItems.length));

  const runWorker = async (workerIdx) => {
    while (true) {
      if (batchState.stopped) break;
      const idx = cursor++;
      if (idx >= resolvedItems.length) break;

      const { test, projectName } = resolvedItems[idx];
      const item = batch.items[idx];
      const runId = `wrun_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const browser = test.browser || prefs.defaultBrowser || 'Chromium';
      const executionMode = test.executionMode || prefs.defaultExecutionMode || 'Headless';
      const engine = test.engine || 'playwright-cli';
      const aiAgentId = test.aiAgentId || prefs.selectedAiAgentId || 'builtin-llm';
      const mcpServer = test.mcpServerId
        ? stateSnapshot.mcpServers.find((s) => s.id === test.mcpServerId)
        : stateSnapshot.mcpServers.find((s) => s.status === 'Connected') || stateSnapshot.mcpServers[0] || null;
      const cliSkillId = test.cliSkillId || prefs.selectedCliSkillId || '';
      const timeoutMs = Number(test.timeoutMs || prefs.defaultTimeoutMs) || 15000;
      const maxRetries = test.maxRetries ?? prefs.maxRetries ?? 2;

      const run = createWebRunRecord({
        runId,
        batchId: batch.id,
        workerIndex: workerIdx,
        testId: test.id,
        testName: test.name,
        projectId: test.projectId,
        projectName,
        engine,
        browser,
        executionMode,
        targetUrl: test.websiteUrl,
      });

      const syncItemFromRun = (r) => {
        item.runId = r.id;
        item.workerIndex = workerIdx;
        item.executionMode = r.executionMode || item.executionMode;
        item.status = r.status === 'Running' ? 'Running' : r.status;
        item.startedAt = r.startedAt;
        item.completedAt = r.completedAt;
        item.durationMs = r.durationMs || 0;
        item.stepsTotal = r.steps?.length || 0;
        item.stepsPassed = (r.steps || []).filter((s) => s.status === 'Passed').length;
        item.stepsFailed = (r.steps || []).filter((s) => s.status === 'Failed').length;
        item.assertionsTotal = r.assertions?.length || 0;
        item.assertionsPassed = (r.assertions || []).filter((a) => a.passed).length;
        item.assertionsFailed = (r.assertions || []).filter((a) => !a.passed).length;
        const lastShotStep = [...(r.steps || [])].reverse().find((s) => s.screenshotUrl);
        if (r.latestScreenshotUrl || lastShotStep?.screenshotUrl) {
          item.latestScreenshotUrl = r.latestScreenshotUrl || lastShotStep.screenshotUrl;
        }
        if (r.errors?.length) item.error = r.errors[0];
        batch.durationMs = Math.max(50, Math.round(performance.now() - startedAtPerf));
        recomputeBatchCounters(batch);
        emitBatchEvent(batchState);
      };

      const execState = {
        run,
        logs: run.logs,
        subscribers: new Set(),
        stopped: false,
        browserInstance: null,
        mcpProcess: null,
        previewFrame: null,
        previewFrameType: null,
        previewFrameId: 0,
        onUpdate: syncItemFromRun,
      };
      liveWebExecutions.set(runId, execState);
      batchState.activeExecStates.set(runId, execState);
      syncItemFromRun(run);

      try {
        const sharedPlanPromise = getOrCreatePlanPromise({
          test,
          browser,
          executionMode,
          engine,
          aiAgentId,
          mcpServer,
          cliSkillId,
          timeoutMs,
          maxRetries,
        });
        await executeWebRunAsync(execState, {
          url: test.websiteUrl,
          browser,
          executionStrategy: batch.mode === 'parallel' ? 'Parallel' : 'Individual',
          executionMode,
          engine,
          aiAgentId,
          mcpServer,
          cliSkillId,
          instructions: test.instructions || '',
          assertions: test.assertions || [],
          llmConfig,
          timeoutMs,
          maxRetries,
          enableReaInspection: options.useReaAnalysis !== false,
          skipStatePersist: true,
          sharedPlanPromise,
          sharedInspectionPromise: getOrCreateInspectionPromise(test.websiteUrl),
          sharedGovernanceSession: batchGovernanceSession,
          stateSnapshot,
          emitPreviewFrame,
        });
      } catch (err) {
        run.status = 'Failed';
        run.errors.push(err?.message || 'Worker execution error');
        run.completedAt = new Date().toISOString();
      } finally {
        batchState.activeExecStates.delete(runId);
        syncItemFromRun(run);
        completedRuns.push(run);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, (_, i) => runWorker(i + 1)));

  // Mark any remaining queued items as Stopped if user stopped batch early
  for (const item of batch.items) {
    if (item.status === 'Queued') {
      item.status = 'Stopped';
    }
  }

  batch.durationMs = Math.max(50, Math.round(performance.now() - startedAtPerf));
  batch.completedAt = new Date().toISOString();
  recomputeBatchCounters(batch);
  if (batchState.stopped) {
    batch.status = 'Stopped';
  } else if (batch.failedTests > 0) {
    batch.status = 'Failed';
  } else {
    batch.status = 'Passed';
  }

  // Sort completedRuns back into original item order for report generation
  const orderedRuns = batch.items
    .map((it) => completedRuns.find((r) => r.id === it.runId))
    .filter(Boolean);

    // Aggregate REA evidence & analysis across all suite runs
    const reaTools = new Set();
    const reaEvidence = new Set();
    let runsWithRea = 0;
    let endpointCandidatesCount = 0;
    let reaSecurityFindingsCount = 0;
    for (const r of orderedRuns) {
      if (r.reaAnalysis?.connected) runsWithRea++;
      for (const t of r.reaAnalysis?.toolsUsed || []) reaTools.add(t);
      for (const ev of r.reaAnalysis?.evidenceIds || []) reaEvidence.add(ev);
      endpointCandidatesCount += Array.isArray(r.reaAnalysis?.endpointCandidates)
        ? r.reaAnalysis.endpointCandidates.length
        : 0;
      reaSecurityFindingsCount += Array.isArray(r.reaAnalysis?.securityAudit?.findings)
        ? r.reaAnalysis.securityAudit.findings.length
        : 0;
    }
    if (options.useReaAnalysis !== false && runsWithRea > 0) {
      batch.reaSummary = {
        enabled: true,
        toolsUsed: Array.from(reaTools),
        evidenceIds: Array.from(reaEvidence),
        runsWithRea,
        endpointCandidatesCount,
      };
    }

    batch.governance = batchGovernanceSession.getSummary({
      localFallbackUsed: orderedRuns.some((r) => r.governance?.localFallbackUsed),
      reaSecurityFindingsCount,
    });

    try {
      batch.reportFiles = await generateBatchHtmlReportOnly(batch, orderedRuns);
    } catch {
      // non-fatal report warning
    }

    // Atomically persist batch + all completed individual runs + updated test/case/suite statuses BEFORE sending SSE done event
    await withStateLock(async () => {
      const latestState = await readState();
      const updatedRuns = mergeByIdNewestFirst(orderedRuns, latestState.webRuns || [], 120);
      const updatedBatches = mergeByIdNewestFirst([batch], latestState.webBatchRuns || [], 60);
      const runByTestId = new Map();
      for (const r of orderedRuns) {
        const prev = runByTestId.get(r.testId);
        if (!prev || r.status === 'Failed' || (r.status === 'Stopped' && prev.status === 'Passed')) {
          runByTestId.set(r.testId, r);
        }
      }
      const updatedTests = latestState.webTests.map((t) => {
        const r = runByTestId.get(t.id);
        return r ? { ...t, lastStatus: r.status, lastExecutedAt: r.completedAt } : t;
      });
      const updatedTestCases = (latestState.webTestCases || []).map((tc) => {
        const r = runByTestId.get(tc.id);
        return r
          ? { ...tc, lastStatus: r.status, lastExecutedAt: r.completedAt, lastRunId: r.id }
          : tc;
      });
      const updatedSuites = (latestState.webSuites || []).map((s) =>
        batch.suiteId && s.id === batch.suiteId
          ? {
              ...s,
              lastBatchId: batch.id,
              lastStatus: batch.status,
              lastExecutedAt: batch.completedAt,
              updatedAt: batch.completedAt || s.updatedAt,
            }
          : s
      );
      await writeStateUnlocked({
        ...latestState,
        webRuns: updatedRuns,
        webBatchRuns: updatedBatches,
        webTests: updatedTests,
        webTestCases: updatedTestCases,
        webSuites: updatedSuites,
      });
    });

    emitBatchEvent(batchState);
    for (const sub of batchState.subscribers) {
      try {
        sub.write('event: done\ndata: {}\n\n');
        sub.end();
      } catch {
        // ignore
      }
    }
    batchState.subscribers.clear();

    // Render batch PDF asynchronously in background
    void generateBatchReports(batch, orderedRuns)
      .then(async (pdfReportFiles) => {
        batch.reportFiles = pdfReportFiles;
        await withStateLock(async () => {
          const latestState = await readState();
          const updatedBatches = (latestState.webBatchRuns || []).map((b) =>
            b.id === batch.id ? { ...b, reportFiles: pdfReportFiles } : b
          );
          await writeStateUnlocked({ ...latestState, webBatchRuns: updatedBatches });
        });
      })
      .catch(() => {});
  } finally {
    batchGovernanceSession.destroy();
  }
}

app.post('/api/execute-web-batch/start', async (req, res) => {
  const state = await readState();
  const body = req.body || {};
  const mode = body.mode === 'sequential' ? 'sequential' : 'parallel';
  const requestedTests = Array.isArray(body.tests) ? body.tests : [];
  const testIds = Array.isArray(body.testIds) ? body.testIds : [];

  const resolvedTests = [];
  if (requestedTests.length > 0) {
    for (const t of requestedTests) {
      if (t && t.websiteUrl) resolvedTests.push(t);
    }
  } else {
    for (const tid of testIds) {
      const found = findSavedWebTarget(state, tid);
      if (found) resolvedTests.push(found);
    }
  }

  if (resolvedTests.length === 0) {
    return res.status(400).json({ error: 'Select at least one valid web test to run.' });
  }

  const invalid = resolvedTests.find((t) => {
    try {
      new URL(String(t.websiteUrl || '').trim());
      return false;
    } catch {
      return true;
    }
  });
  if (invalid) {
    return res.status(400).json({ error: `Test "${invalid.name}" has an invalid Website URL.` });
  }

  const activeLlm = await resolveLlmConfig(body.llmConfig, state.llmConfig);
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const batchCheckSession = createEphemeralGovernanceSession(governancePolicy, []);
  for (const t of resolvedTests) {
    batchCheckSession.sanitizeForLlm(t.instructions || '');
    batchCheckSession.sanitizeForLlm(t.websiteUrl || '');
  }
  const batchDecision = batchCheckSession.evaluateDecision();
  batchCheckSession.destroy();

  if (!batchDecision.allowed) {
    return res.status(400).json({
      ok: false,
      code: batchDecision.code || 'GOVERNANCE_BLOCKED',
      error: batchDecision.error,
    });
  }

  const promptBasedTest = resolvedTests.find((t) => String(t.instructions || '').trim().length > 0);
  if (governancePolicy.mode !== 'local-only' && promptBasedTest && !isLlmReady(activeLlm)) {
    return sendLlmNotConfigured(
      res,
      `LLM is not configured in Settings. Test "${promptBasedTest.name}" uses prompt instructions and cannot run until an AI provider and model are configured (or switch Governance Mode to Local-Only).`
    );
  }

  const batchBrowsers = Array.isArray(body.browsers)
    ? Array.from(new Set(body.browsers.map(String).filter(Boolean)))
    : null;
  if (batchBrowsers && batchBrowsers.length > 0) {
    const invalidBrowser = batchBrowsers.find((b) => !['Chromium', 'Firefox', 'WebKit'].includes(b));
    if (invalidBrowser) {
      return res.status(400).json({ error: `Unsupported browser: ${invalidBrowser}` });
    }
  }
  const batchBrowserMode =
    body.browserMode === 'Headed' || body.browserMode === 'Headless' ? body.browserMode : null;

  const resolvedItems = [];
  for (const test of resolvedTests) {
    const proj = state.webProjects.find((p) => p.id === test.projectId);
    const projectName = proj?.name || 'Web Project';
    const targetBrowsers =
      batchBrowsers && batchBrowsers.length > 0
        ? batchBrowsers
        : test.executionStrategy === 'Parallel' && Array.isArray(test.browsers) && test.browsers.length > 0
          ? Array.from(new Set(test.browsers))
          : [test.browser || state.preferences?.defaultBrowser || 'Chromium'];
    for (const browser of targetBrowsers) {
      resolvedItems.push({
        test: {
          ...test,
          browser,
          ...(batchBrowserMode ? { executionMode: batchBrowserMode } : {}),
        },
        projectName,
      });
    }
  }

  const requestedConcurrency = Number(body.concurrency) || resolvedItems.length;
  const concurrency =
    mode === 'sequential' ? 1 : Math.max(1, Math.min(requestedConcurrency, resolvedItems.length, 6));
  pruneLiveRegistries();
  const batchId = `wbatch_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const startedAt = new Date().toISOString();
  const suiteId = body.suiteId ? String(body.suiteId).trim() : undefined;
  const useReaAnalysis = body.useReaAnalysis !== false;

  const batch = {
    id: batchId,
    ...(suiteId ? { suiteId } : {}),
    name:
      (body.name && String(body.name).trim()) ||
      `${mode === 'parallel' ? 'Parallel' : 'Sequential'} Suite (${resolvedItems.length} runs)`,
    mode,
    ...(batchBrowserMode ? { browserMode: batchBrowserMode } : {}),
    concurrency,
    status: 'Running',
    startedAt,
    durationMs: 0,
    cumulativeDurationMs: 0,
    totalTests: resolvedItems.length,
    passedTests: 0,
    failedTests: 0,
    stoppedTests: 0,
    runningTests: 0,
    queuedTests: resolvedItems.length,
    items: resolvedItems.map(({ test, projectName }) => ({
      testId: test.id,
      testName: test.name,
      projectName,
      websiteUrl: test.websiteUrl,
      browser: test.browser || state.preferences?.defaultBrowser || 'Chromium',
      executionMode: test.executionMode || state.preferences?.defaultExecutionMode || 'Headless',
      engine: test.engine || 'playwright-cli',
      status: 'Queued',
      durationMs: 0,
      stepsTotal: 0,
      stepsPassed: 0,
      stepsFailed: 0,
      assertionsTotal: (test.assertions || []).filter((a) => a.enabled !== false).length,
      assertionsPassed: 0,
      assertionsFailed: 0,
    })),
  };

  const batchState = {
    batch,
    subscribers: new Set(),
    activeExecStates: new Map(),
    stopped: false,
  };
  liveWebBatches.set(batchId, batchState);

  executeWebBatchAsync(batchState, resolvedItems, {
    llmConfig: activeLlm,
    stateSnapshot: state,
    useReaAnalysis,
  }).catch((err) => {
    batch.status = 'Failed';
    batch.completedAt = new Date().toISOString();
    batch.error = err?.message || 'Batch execution crashed.';
    emitBatchEvent(batchState);
  });

  res.json({ batchId, batch });
});

app.get('/api/execute-web-batch/stream/:batchId', (req, res) => {
  const batchState = liveWebBatches.get(req.params.batchId);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  if (!batchState) {
    res.write('event: done\ndata: {}\n\n');
    res.end();
    return;
  }

  res.write(`data: ${JSON.stringify(batchState.batch)}\n\n`);
  if (batchState.batch.status !== 'Running') {
    res.write('event: done\ndata: {}\n\n');
    res.end();
    return;
  }

  batchState.subscribers.add(res);
  req.on('close', () => {
    batchState.subscribers.delete(res);
  });
});

app.post('/api/execute-web-batch/stop/:batchId', async (req, res) => {
  const batchState = liveWebBatches.get(req.params.batchId);
  if (!batchState) return res.json({ ok: true });
  batchState.stopped = true;
  const stopPromises = [];
  for (const execState of batchState.activeExecStates.values()) {
    execState.stopped = true;
    execState.logs.push(`[${new Date().toISOString()}] Stop requested by batch abort.`);
    if (execState.browserInstance) {
      stopPromises.push(execState.browserInstance.close().catch(() => {}));
    }
    if (execState.mcpProcess) {
      stopPromises.push(killProcessTree(execState.mcpProcess));
    }
  }
  await Promise.all(stopPromises);
  res.json({ ok: true });
});

/* ----------------------------- REPORT ENDPOINTS --------------------------- */

app.get('/api/batch-reports/:batchId/html', async (req, res) => {
  try {
    let filePath;
    try {
      filePath = await getReportFilePath(req.params.batchId, 'html');
    } catch {
      const state = await readState();
      const batch = (state.webBatchRuns || []).find((b) => b.id === req.params.batchId);
      if (!batch) return res.status(404).json({ error: 'Batch report not found.' });
      const runs = batch.items.map((it) => state.webRuns.find((r) => r.id === it.runId)).filter(Boolean);
      await generateBatchReports(batch, runs);
      filePath = await getReportFilePath(req.params.batchId, 'html');
    }
    if (req.query.download === '1') {
      return res.download(filePath, `${req.params.batchId}-suite-report.html`);
    }
    res.sendFile(filePath);
  } catch (err) {
    res.status(404).json({ error: err?.message || 'Batch HTML report not found.' });
  }
});

app.get('/api/batch-reports/:batchId/pdf', async (req, res) => {
  try {
    let filePath;
    try {
      filePath = await getReportFilePath(req.params.batchId, 'pdf');
    } catch {
      const state = await readState();
      const batch = (state.webBatchRuns || []).find((b) => b.id === req.params.batchId);
      if (!batch) return res.status(404).json({ error: 'Batch PDF report not found.' });
      const runs = batch.items.map((it) => state.webRuns.find((r) => r.id === it.runId)).filter(Boolean);
      await generateBatchReports(batch, runs);
      filePath = await getReportFilePath(req.params.batchId, 'pdf');
    }
    if (req.query.download === '1') {
      return res.download(filePath, `${req.params.batchId}-suite-report.pdf`);
    }
    res.type('application/pdf').sendFile(filePath);
  } catch (err) {
    res.status(404).json({ error: err?.message || 'Batch PDF report not found.' });
  }
});

async function ensureRunReportGenerated(runId) {
  const state = await readState();
  const webRun = (state.webRuns || []).find((r) => r.id === runId);
  if (webRun) return generateRunReports(webRun);
  const apiRun = (state.apiRuns || []).find((r) => r.id === runId);
  if (apiRun) return generateApiRunReports(apiRun);
  const chainRun = (state.apiChainRuns || []).find((c) => c.id === runId);
  if (chainRun) return generateApiChainReports(chainRun);
  return null;
}

app.get('/api/reports/:runId/html', async (req, res) => {
  try {
    let filePath;
    try {
      filePath = await getReportFilePath(req.params.runId, 'html');
    } catch {
      const generated = await ensureRunReportGenerated(req.params.runId);
      if (!generated) return res.status(404).json({ error: 'Report not found.' });
      filePath = await getReportFilePath(req.params.runId, 'html');
    }
    if (req.query.download === '1') {
      return res.download(filePath, `${req.params.runId}-report.html`);
    }
    res.sendFile(filePath);
  } catch (err) {
    res.status(404).json({ error: err?.message || 'HTML report not found.' });
  }
});

app.get('/api/reports/:runId/pdf', async (req, res) => {
  try {
    let filePath;
    try {
      filePath = await getReportFilePath(req.params.runId, 'pdf');
    } catch {
      const generated = await ensureRunReportGenerated(req.params.runId);
      if (!generated) return res.status(404).json({ error: 'Report not found.' });
      filePath = await getReportFilePath(req.params.runId, 'pdf');
    }
    if (req.query.download === '1') {
      return res.download(filePath, `${req.params.runId}-report.pdf`);
    }
    res.type('application/pdf').sendFile(filePath);
  } catch (err) {
    res.status(404).json({ error: err?.message || 'PDF report not found.' });
  }
});

app.get('/api/reports/:runId/screenshots/:step', async (req, res) => {
  try {
    const filePath = await getStepScreenshotPath(req.params.runId, req.params.step);
    res.type('image/png').sendFile(filePath);
  } catch {
    res.status(404).json({ error: 'Screenshot not found.' });
  }
});

app.post('/api/reports/:runId/regenerate', async (req, res) => {
  try {
    const reportFiles = await ensureRunReportGenerated(req.params.runId);
    if (!reportFiles) return res.status(404).json({ error: 'Run not found.' });
    await withStateLock(async () => {
      const latest = await readState();
      await writeStateUnlocked({
        ...latest,
        webRuns: (latest.webRuns || []).map((r) => (r.id === req.params.runId ? { ...r, reportFiles } : r)),
        apiRuns: (latest.apiRuns || []).map((r) => (r.id === req.params.runId ? { ...r, reportFiles } : r)),
        apiChainRuns: (latest.apiChainRuns || []).map((c) =>
          c.id === req.params.runId ? { ...c, reportFiles } : c
        ),
      });
    });
    res.json({ ok: true, reportFiles });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Failed to regenerate report.' });
  }
});

app.post('/api/web-runs/delete', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter(Boolean) : [];
  if (ids.length === 0) return res.status(400).json({ ok: false, error: 'No run IDs provided.' });
  const idSet = new Set(ids);
  const next = await withStateLock(async () => {
    const current = await readState();
    const filtered = (current.webRuns || []).filter((r) => !idSet.has(r.id));
    return writeStateUnlocked({ ...current, webRuns: filtered });
  });
  for (const id of ids) {
    liveWebExecutions.delete(id);
    const dir = path.join(REPORTS_DIR, path.basename(id));
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  res.json({ ok: true, deletedCount: ids.length, remainingCount: next.webRuns.length });
});

app.post('/api/web-batch-runs/delete', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter(Boolean) : [];
  if (ids.length === 0) return res.status(400).json({ ok: false, error: 'No suite run IDs provided.' });
  const idSet = new Set(ids);
  const next = await withStateLock(async () => {
    const current = await readState();
    const filtered = (current.webBatchRuns || []).filter((b) => !idSet.has(b.id));
    return writeStateUnlocked({ ...current, webBatchRuns: filtered });
  });
  for (const id of ids) {
    liveWebBatches.delete(id);
    const dir = path.join(REPORTS_DIR, path.basename(id));
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  res.json({ ok: true, deletedCount: ids.length, remainingCount: next.webBatchRuns.length });
});

/* ------------------------------ API EXECUTION ----------------------------- */

async function saveVaultEntryServerSide(entry) {
  let savedEntry = null;
  await withStateLock(async () => {
    const current = await readState();
    const existing = Array.isArray(current.credentialVault) ? current.credentialVault : [];
    const placeholder = normalizeVaultPlaceholder(entry.placeholder || entry.name);
    const existingByPlaceholder = existing.find(
      (v) => normalizeVaultPlaceholder(v.placeholder || v.name) === placeholder
    );
    const entryId =
      existingByPlaceholder?.id || `vault_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const filtered = existing.filter((v) => v.id !== entryId);
    const mergedItem = {
      id: entryId,
      name: String(entry.name || placeholder).trim(),
      placeholder,
      category: entry.category || 'credential',
      description: String(entry.description || '').trim(),
      value: entry.value,
    };
    const nextVault = await mergeVaultForStorage([mergedItem, ...filtered], existing);
    await writeStateUnlocked({ ...current, credentialVault: nextVault });
    savedEntry = { id: entryId, name: mergedItem.name, placeholder };
  });
  return savedEntry;
}

const liveApiExecutions = new Map();

function emitApiRunEvent(execState) {
  const payload = JSON.stringify(execState.run);
  for (const sub of execState.subscribers) {
    try {
      sub.write(`data: ${payload}\n\n`);
    } catch {
      // ignore closed stream
    }
  }
}

app.post('/api/execute-api/start', async (req, res) => {
  const {
    testId = '',
    name = 'API Test',
    projectId = '',
    environmentId = '',
    method = 'GET',
    url = '',
    endpoint = '',
    params = [],
    headers = [],
    auth = { type: 'none' },
    bodyType = 'json',
    rawSubType = 'text',
    body = '',
    formData = [],
    graphqlQuery = '',
    graphqlVariables = '',
    instructions = '',
    assertions = [],
    extractions = [],
    variables = {},
    llmConfig = null,
    aiAgentId = '',
    timeoutMs = 15000,
    followRedirects = true,
    ignoreHttpsErrors = false,
  } = req.body || {};

  const state = await readState();
  const activeLlm = withNormalizedBaseUrl(await resolveLlmConfig(llmConfig, state.llmConfig));
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const effectiveAgentId = aiAgentId || state.preferences?.selectedAiAgentId || 'builtin-llm';

  if (
    governancePolicy.mode !== 'local-only' &&
    String(instructions || '').trim() &&
    !isLlmReady(activeLlm)
  ) {
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before running an API test with prompt instructions.'
    );
  }

  const project = (state.apiProjects || []).find((p) => p.id === projectId) || null;
  const env =
    (environmentId && (state.apiEnvironments || []).find((e) => e.id === environmentId)) ||
    (state.activeApiEnvironmentId &&
      (state.apiEnvironments || []).find((e) => e.id === state.activeApiEnvironmentId)) ||
    null;

  const agentMeta = AI_AGENT_CATALOG.find((a) => a.id === effectiveAgentId) || AI_AGENT_CATALOG[0];
  const pwEnv = await inspectPlaywrightEnvironment().catch(() => null);
  const runId = `arun_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const startedAt = new Date().toISOString();

  const initialRun = {
    id: runId,
    testId: testId || `quick_${Date.now()}`,
    testName: name,
    projectId: projectId || project?.id || '',
    projectName: project?.name || 'API Project',
    environmentName: env?.name,
    status: 'Running',
    startedAt,
    durationMs: 0,
    aiAgentId: effectiveAgentId,
    aiAgentName: agentMeta?.name || effectiveAgentId,
    llmProvider: isLlmReady(activeLlm) ? activeLlm.providerId : undefined,
    llmModel: isLlmReady(activeLlm) ? activeLlm.model : undefined,
    engineInfo: pwEnv
      ? {
          engine: 'Playwright APIRequestContext',
          playwrightCoreVersion: pwEnv.playwrightCoreVersion || null,
          playwrightCorePath: pwEnv.playwrightCorePath || null,
          playwrightGlobalVersion: pwEnv.playwrightGlobalVersion || null,
          playwrightGlobalPath: pwEnv.playwrightGlobalPath || null,
          cliVersion: pwEnv.cliVersion || null,
          nodeVersion: pwEnv.nodeVersion || process.version,
          platform: pwEnv.platform || `${process.platform} (${process.arch})`,
        }
      : null,
    steps: [
      {
        stepNumber: 1,
        action: 'Resolve environment variables & encrypted Vault secrets',
        status: 'Running',
        durationMs: 0,
        toolUsed: 'Governance Vault',
        startedAt,
      },
      {
        stepNumber: 2,
        action: 'Initialize local Playwright APIRequestContext',
        status: 'Pending',
        durationMs: 0,
        toolUsed: 'playwright-core',
      },
      {
        stepNumber: 3,
        action: `Execute ${String(method || 'GET').toUpperCase()} request via Playwright`,
        status: 'Pending',
        durationMs: 0,
        toolUsed: 'APIRequestContext.fetch',
      },
      {
        stepNumber: 4,
        action: 'Evaluate AI instructions & response assertions',
        status: 'Pending',
        durationMs: 0,
        toolUsed: agentMeta?.name || effectiveAgentId,
      },
      {
        stepNumber: 5,
        action: 'REA security audit & zero-leak secret redaction',
        status: 'Pending',
        durationMs: 0,
        toolUsed: 'REA Security',
      },
    ],
    request: {
      method: String(method || 'GET').toUpperCase(),
      url: endpoint || url,
      headers: {},
      body: '',
    },
    response: {
      statusCode: 0,
      statusText: 'Running...',
      durationMs: 0,
      sizeBytes: 0,
      headers: {},
      cookies: {},
      body: '',
      isJson: false,
    },
    assertions: [],
    extractedVariables: [],
    governance: null,
    reaSecurityAudit: null,
    logs: [`[${startedAt}] Starting Playwright API execution (${pwEnv?.playwrightCoreVersion ? `v${pwEnv.playwrightCoreVersion}` : 'local'})...`],
    error: null,
  };

  const execState = {
    run: initialRun,
    subscribers: new Set(),
    stopped: false,
    apiContext: null,
    startedPerf: performance.now(),
  };
  liveApiExecutions.set(runId, execState);

  (async () => {
    try {
      const decryptedVault = await decryptVaultEntriesForExecution(state.credentialVault || []);
      const result = await executeSingleApiTest({
        test: {
          name,
          method,
          endpoint: endpoint || url,
          params,
          headers,
          auth,
          bodyType,
          rawSubType,
          body,
          formData,
          graphqlQuery,
          graphqlVariables,
          instructions,
          assertions,
          extractions,
          timeoutMs,
          followRedirects,
          ignoreHttpsErrors,
        },
        project,
        environment: env,
        extraVariables: variables,
        decryptedVault,
        governancePolicy,
        llmConfig: activeLlm,
        agentId: effectiveAgentId,
        callLlmChat,
        extractJsonArray,
        saveToVaultFn: saveVaultEntryServerSide,
        onContextCreated: (ctx) => {
          execState.apiContext = ctx;
        },
        isAborted: () => execState.stopped,
        onProgress: (prog) => {
          execState.run = {
            ...execState.run,
            durationMs: Math.round(performance.now() - execState.startedPerf),
            ...(prog.steps ? { steps: prog.steps } : {}),
            ...(prog.logs ? { logs: prog.logs } : {}),
            ...(prog.engineInfo ? { engineInfo: prog.engineInfo } : {}),
            ...(prog.request ? { request: prog.request } : {}),
            ...(prog.response ? { response: prog.response } : {}),
            ...(prog.assertions ? { assertions: prog.assertions } : {}),
            ...(prog.extractedVariables ? { extractedVariables: prog.extractedVariables } : {}),
            ...(prog.reaSecurityAudit ? { reaSecurityAudit: prog.reaSecurityAudit } : {}),
          };
          emitApiRunEvent(execState);
        },
      });

      const completedAt = new Date().toISOString();
      const durationMs = Math.max(20, Math.round(performance.now() - execState.startedPerf));
      if (!result.ok && !result.aborted) {
        execState.run = {
          ...execState.run,
          status: 'Failed',
          completedAt,
          durationMs,
          error: result.error || 'Invalid API configuration.',
          governance: result.governance || execState.run.governance,
          logs: [...(execState.run.logs || []), `[${completedAt}] ERROR: ${result.error || 'Execution blocked'}`],
        };
      } else {
        const finalStatus = execState.stopped || result.aborted || result.status === 'stopped'
          ? 'Stopped'
          : result.status === 'passed'
            ? 'Passed'
            : 'Failed';
        execState.run = {
          ...execState.run,
          status: finalStatus,
          completedAt,
          durationMs,
          aiAgentId: result.aiAgentId || effectiveAgentId,
          aiAgentName: result.aiAgentName || execState.run.aiAgentName,
          llmProvider: result.llmProvider || execState.run.llmProvider,
          llmModel: result.llmModel || execState.run.llmModel,
          bridgeCalls: result.bridgeCalls,
          engineInfo: result.engineInfo || execState.run.engineInfo,
          steps: result.steps || execState.run.steps,
          request: result.request || execState.run.request,
          response: result.response || execState.run.response,
          assertions: result.assertions || [],
          extractedVariables: result.extractedVariables || [],
          governance: result.governance || null,
          reaSecurityAudit: result.reaSecurityAudit || null,
          logs: result.logs || execState.run.logs,
          error: result.error || null,
        };
      }

      try {
        execState.run.reportFiles = await generateApiRunHtmlReportOnly(execState.run);
      } catch {
        // ignore report generation error
      }

      await withStateLock(async () => {
        const latest = await readState();
        const updatedRuns = [execState.run, ...(latest.apiRuns || []).filter((r) => r.id !== runId)].slice(0, 120);
        const updatedTests = (latest.apiTests || []).map((t) =>
          t.id === execState.run.testId
            ? { ...t, lastStatus: execState.run.status, lastExecutedAt: completedAt }
            : t
        );
        await writeStateUnlocked({ ...latest, apiRuns: updatedRuns, apiTests: updatedTests });
      });

      emitApiRunEvent(execState);
      for (const sub of execState.subscribers) {
        try {
          sub.write('event: done\ndata: {}\n\n');
          sub.end();
        } catch {
          // ignore
        }
      }
      execState.subscribers.clear();

      void generateApiRunPdfReportOnly(execState.run)
        .then(async (pdfReportFiles) => {
          execState.run.reportFiles = pdfReportFiles;
          await withStateLock(async () => {
            const latest = await readState();
            await writeStateUnlocked({
              ...latest,
              apiRuns: (latest.apiRuns || []).map((r) =>
                r.id === runId ? { ...r, reportFiles: pdfReportFiles } : r
              ),
            });
          });
        })
        .catch(() => {});
    } catch (err) {
      const completedAt = new Date().toISOString();
      execState.run = {
        ...execState.run,
        status: execState.stopped ? 'Stopped' : 'Failed',
        completedAt,
        durationMs: Math.round(performance.now() - execState.startedPerf),
        error: err?.message || 'Playwright API execution crashed.',
      };
      emitApiRunEvent(execState);
      for (const sub of execState.subscribers) {
        try {
          sub.write('event: done\ndata: {}\n\n');
          sub.end();
        } catch {
          // ignore
        }
      }
      execState.subscribers.clear();
    }
  })();

  res.json({ runId, run: initialRun });
});

app.get('/api/execute-api/stream/:runId', (req, res) => {
  const execState = liveApiExecutions.get(req.params.runId);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  if (!execState) {
    res.write('event: done\ndata: {}\n\n');
    res.end();
    return;
  }

  res.write(`data: ${JSON.stringify(execState.run)}\n\n`);
  if (execState.run.status !== 'Running') {
    res.write('event: done\ndata: {}\n\n');
    res.end();
    return;
  }

  execState.subscribers.add(res);
  req.on('close', () => {
    execState.subscribers.delete(res);
  });
});

app.post('/api/execute-api/stop/:runId', async (req, res) => {
  const execState = liveApiExecutions.get(req.params.runId);
  if (!execState) return res.json({ ok: true });
  execState.stopped = true;
  if (execState.apiContext) {
    await execState.apiContext.dispose().catch(() => {});
  }
  res.json({ ok: true });
});

app.post('/api/execute-api', async (req, res) => {
  const {
    method = 'GET',
    url = '',
    endpoint = '',
    name = 'API Test',
    projectId = '',
    environmentId = '',
    params = [],
    headers = [],
    auth = { type: 'none' },
    bodyType = 'json',
    rawSubType = 'text',
    body = '',
    formData = [],
    graphqlQuery = '',
    graphqlVariables = '',
    instructions = '',
    assertions = [],
    extractions = [],
    variables = {},
    llmConfig = null,
    aiAgentId = '',
    timeoutMs = 15000,
    followRedirects = true,
    ignoreHttpsErrors = false,
  } = req.body || {};

  const state = await readState();
  const activeLlm = withNormalizedBaseUrl(await resolveLlmConfig(llmConfig, state.llmConfig));
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const effectiveAgentId = aiAgentId || state.preferences?.selectedAiAgentId || 'builtin-llm';

  if (
    governancePolicy.mode !== 'local-only' &&
    String(instructions || '').trim() &&
    !isLlmReady(activeLlm)
  ) {
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before running an API test with prompt instructions.'
    );
  }

  const project = (state.apiProjects || []).find((p) => p.id === projectId) || null;
  const env =
    (environmentId && (state.apiEnvironments || []).find((e) => e.id === environmentId)) ||
    (state.activeApiEnvironmentId &&
      (state.apiEnvironments || []).find((e) => e.id === state.activeApiEnvironmentId)) ||
    null;

  const decryptedVault = await decryptVaultEntriesForExecution(state.credentialVault || []);
  const result = await executeSingleApiTest({
    test: {
      name,
      method,
      endpoint: endpoint || url,
      params,
      headers,
      auth,
      bodyType,
      rawSubType,
      body,
      formData,
      graphqlQuery,
      graphqlVariables,
      instructions,
      assertions,
      extractions,
      timeoutMs,
      followRedirects,
      ignoreHttpsErrors,
    },
    project,
    environment: env,
    extraVariables: variables,
    decryptedVault,
    governancePolicy,
    llmConfig: activeLlm,
    agentId: effectiveAgentId,
    callLlmChat,
    extractJsonArray,
    saveToVaultFn: saveVaultEntryServerSide,
  });

  if (!result.ok) {
    return res.status(result.status || 400).json({
      ok: false,
      code: result.code,
      error: result.error,
      governance: result.governance,
    });
  }

  const latestState = await readState();
  const safeVault = await sanitizeVaultForClient(latestState.credentialVault || []);

  res.json({
    status: result.status,
    aiAgentId: result.aiAgentId,
    aiAgentName: result.aiAgentName,
    llmProvider: result.llmProvider,
    llmModel: result.llmModel,
    bridgeCalls: result.bridgeCalls,
    engineInfo: result.engineInfo || null,
    steps: result.steps || [],
    request: result.request,
    response: result.response,
    assertions: result.assertions,
    extractedVariables: result.extractedVariables,
    governance: result.governance,
    reaSecurityAudit: result.reaSecurityAudit,
    logs: result.logs,
    error: result.error,
    credentialVault: safeVault,
  });
});

app.post('/api/execute-api-chain', async (req, res) => {
  const { chain = null, chainId = '', environmentId = '', aiAgentId = '', llmConfig = null } =
    req.body || {};

  const state = await readState();
  const targetChain =
    chain || (chainId ? (state.apiChains || []).find((c) => c.id === chainId) : null);
  if (!targetChain || !Array.isArray(targetChain.steps) || targetChain.steps.length === 0) {
    return res.status(400).json({ error: 'API Chain must include at least one step.' });
  }

  const activeLlm = withNormalizedBaseUrl(await resolveLlmConfig(llmConfig, state.llmConfig));
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const effectiveAgentId =
    aiAgentId || targetChain.aiAgentId || state.preferences?.selectedAiAgentId || 'builtin-llm';

  const testsById = new Map((state.apiTests || []).map((t) => [t.id, t]));
  const chainHasPrompts =
    Boolean(String(targetChain.instructions || '').trim()) ||
    targetChain.steps.some((st) => {
      if (st.enabled === false) return false;
      const t = testsById.get(st.testId);
      return Boolean(String(t?.instructions || '').trim());
    });
  if (governancePolicy.mode !== 'local-only' && chainHasPrompts && !isLlmReady(activeLlm)) {
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before running an API chain with AI prompts.'
    );
  }
  const project = (state.apiProjects || []).find((p) => p.id === targetChain.projectId) || null;
  const resolvedEnvId = environmentId || targetChain.environmentId || state.activeApiEnvironmentId;
  const env = resolvedEnvId
    ? (state.apiEnvironments || []).find((e) => e.id === resolvedEnvId) || null
    : null;

  const decryptedVault = await decryptVaultEntriesForExecution(state.credentialVault || []);
  const result = await executeApiChain({
    chain: targetChain,
    testsById,
    project,
    environment: env,
    decryptedVault,
    governancePolicy,
    llmConfig: activeLlm,
    agentId: effectiveAgentId,
    callLlmChat,
    extractJsonArray,
    saveToVaultFn: saveVaultEntryServerSide,
  });

  if (!result.ok) {
    return res.status(400).json({
      ok: false,
      code: result.code,
      error: result.error,
    });
  }

  try {
    result.chainRun.reportFiles = await generateApiChainHtmlReportOnly(result.chainRun);
  } catch {
    // ignore report error
  }
  void generateApiChainReports(result.chainRun).catch(() => {});

  const latestState = await readState();
  const safeVault = await sanitizeVaultForClient(latestState.credentialVault || []);
  res.json({ ok: true, chainRun: result.chainRun, credentialVault: safeVault });
});

app.post('/api/api-tests/ai-draft', async (req, res) => {
  const { prompt = '', baseUrl = '', aiAgentId = '', llmConfig = null } = req.body || {};
  if (!String(prompt || '').trim()) {
    return res.status(400).json({ error: 'Describe what API request you want to build.' });
  }

  const state = await readState();
  const activeLlm = withNormalizedBaseUrl(await resolveLlmConfig(llmConfig, state.llmConfig));
  const governancePolicy = normalizeGovernancePolicy(state.governancePolicy);
  const effectiveAgentId = aiAgentId || state.preferences?.selectedAiAgentId || 'builtin-llm';

  if (governancePolicy.mode !== 'local-only' && !isLlmReady(activeLlm)) {
    return sendLlmNotConfigured(
      res,
      'LLM is not configured in Settings. Configure an AI provider and model to generate API tests from natural language (or switch Governance Mode to Local-Only).'
    );
  }

  const decryptedVault = await decryptVaultEntriesForExecution(state.credentialVault || []);
  const result = await generateApiDraftFromPrompt({
    prompt,
    baseUrl,
    llmConfig: activeLlm,
    agentId: effectiveAgentId,
    governancePolicy,
    decryptedVault,
    callLlmChat,
  });

  if (!result.ok) {
    return res.status(400).json({ ok: false, code: result.code, error: result.error });
  }
  res.json(result);
});

app.post('/api/api-tests/inspect-rea', async (req, res) => {
  const { url = '', openApiJson = '', timeoutMs = 20000 } = req.body || {};
  const result = await inspectApiWithRea({
    targetUrl: url,
    openApiJsonText: openApiJson,
    timeoutMs: Number(timeoutMs) || 20000,
    sharedReaClient,
    inspectWebsiteWithPlaywrightAndRea,
  });
  res.json(result);
});

// Serve built frontend when dist/ exists
try {
  await fs.access(DIST_DIR);
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} catch {
  // dist not built yet
}

const PORT = Number(process.env.PORT || 4173);
const httpServer = app.listen(PORT, () => {
  console.log(`Testora server listening on http://localhost:${PORT}`);
  // Pre-warm Playwright browser detection & REA MCP server cache in background
  void inspectPlaywrightEnvironment().catch(() => {});
  void getReaStatus().catch(() => {});
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    sharedReaClient.close().catch(() => {});
    httpServer.close(() => process.exit(0));
  });
}
