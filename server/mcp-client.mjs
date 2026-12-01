import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { TMP_DIR, ensureDataDirs } from './playwright-env.mjs';
import { saveStepScreenshotFile } from './report-generator.mjs';
import { buildAssertionLabel, matchAssertionValue } from './assertion-utils.mjs';

const execFileAsync = promisify(execFile);

export async function killProcessTree(child) {
  if (!child || child.killed) return;
  const pid = child.pid;
  try {
    child.stdin?.end();
  } catch {
    // ignore
  }
  if (process.platform === 'win32' && pid) {
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        timeout: 4000,
        windowsHide: true,
      });
      return;
    } catch {
      // fall through to kill()
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    try {
      child.kill();
    } catch {
      // ignore
    }
  }
}

const HTML_TAG_SELECTOR_RE =
  /^(?:a|article|aside|button|canvas|code|dd|details|dialog|div|dl|dt|em|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|i|iframe|img|input|label|legend|li|main|menu|nav|ol|option|p|pre|section|select|small|span|strong|summary|svg|table|tbody|td|textarea|tfoot|th|thead|tr|ul|video)$/i;

export function isSelectorLike(text = '') {
  const clean = String(text || '').trim();
  if (!clean) return false;
  if (
    /^[.#\[]/.test(clean) ||
    /^[a-z0-9*-]+\[/i.test(clean) ||
    /^[a-z0-9*-]+[.#]/i.test(clean) ||
    /^xpath=/i.test(clean) ||
    clean.includes('>>') ||
    /:(?:has(?:-text)?|nth-child|nth-of-type|first-child|last-child|first-of-type|last-of-type|not|visible|checked|disabled|enabled)\b/i.test(clean) ||
    /\s*[>+~]\s*/.test(clean)
  ) {
    return true;
  }
  const parts = clean.split(/\s+/);
  if (parts.length === 1 && HTML_TAG_SELECTOR_RE.test(parts[0])) {
    return true;
  }
  if (
    parts.length >= 2 &&
    parts.length <= 6 &&
    parts.every((p) => HTML_TAG_SELECTOR_RE.test(p.replace(/[.#\[].*$/, '')))
  ) {
    return true;
  }
  return false;
}

function isTransientMcpError(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (!msg) return false;
  if (msg.includes('http 4') || msg.includes('http 5') || msg.includes('not found in mcp') || msg.includes('expected text')) {
    return false;
  }
  return (
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('not attached') ||
    msg.includes('intercepts pointer') ||
    msg.includes('execution context') ||
    msg.includes('target closed') ||
    msg.includes('stale') ||
    msg.includes('ref ')
  );
}

function buildEffectiveMcpArgs(command, rawArgs = [], browser = 'Chromium', executionMode = 'Headless', runId = '') {
  const joined = `${command} ${(rawArgs || []).join(' ')}`.toLowerCase();
  const isPlaywrightMcp = joined.includes('@playwright/mcp') || joined.includes('playwright-mcp');
  if (!isPlaywrightMcp) return { args: [...(rawArgs || [])], tempProfileDir: null };

  // Normalize --headless and --browser flags so Headed/Headless and selected browser are strictly respected
  const args = [];
  const srcArgs = [...(rawArgs || [])];
  for (let i = 0; i < srcArgs.length; i++) {
    const a = srcArgs[i];
    if (a === '--headless' || a.startsWith('--headless=')) {
      continue;
    }
    if (browser && a === '--browser') {
      i += 1; // skip paired browser value
      continue;
    }
    if (browser && a.startsWith('--browser=')) {
      continue;
    }
    args.push(a);
  }

  if (executionMode === 'Headless') {
    args.push('--headless');
  }

  // Always isolate browser profile per run so parallel MCP runs never lock the same user-data-dir
  let tempProfileDir = null;
  const userDataIdx = args.findIndex((a) => a === '--user-data-dir' || a.startsWith('--user-data-dir='));
  const hasIsolated = args.some((a) => a === '--isolated');
  if (userDataIdx !== -1 && runId) {
    tempProfileDir = path.join(TMP_DIR, `mcp-profile-${path.basename(runId)}`);
    if (args[userDataIdx].startsWith('--user-data-dir=')) {
      args[userDataIdx] = `--user-data-dir=${tempProfileDir}`;
    } else if (args[userDataIdx + 1]) {
      args[userDataIdx + 1] = tempProfileDir;
    }
  } else if (!hasIsolated && userDataIdx === -1) {
    args.push('--isolated');
  }

  if (browser) {
    const lower = String(browser).toLowerCase();
    if (lower === 'firefox') args.push('--browser', 'firefox');
    else if (lower === 'webkit') args.push('--browser', 'webkit');
    else args.push('--browser', 'chromium');
  }
  return { args, tempProfileDir };
}

function buildTargetToolArgs(tool, resolved, extra = {}) {
  const props = tool?.inputSchema?.properties || {};
  const payload = { ...extra };
  if ('ref' in props) {
    payload.ref = resolved.target;
  } else if ('target' in props) {
    payload.target = resolved.target;
  } else if ('selector' in props) {
    payload.selector = resolved.target;
  } else {
    payload.ref = resolved.target;
  }
  if ('element' in props && resolved.description) {
    payload.element = resolved.description;
  }
  return payload;
}

function extractMcpText(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  const blocks = Array.isArray(result.content) ? result.content : [];
  const texts = blocks
    .filter((b) => b && (b.type === 'text' || typeof b.text === 'string'))
    .map((b) => b.text || '');
  return texts.join('\n') || JSON.stringify(result);
}

function assertMcpToolSuccess(toolName, result) {
  if (result && result.isError) {
    const errText = extractMcpText(result).trim() || `MCP tool ${toolName} returned an error.`;
    throw new Error(errText);
  }
  return result;
}

function createMcpRpcSession(command, args, env, timeoutMs = 25000) {
  const isExePath = /\.exe$/i.test(String(command || '').trim());
  const useShell = process.platform === 'win32' && !isExePath;
  const safeCommand =
    useShell && /\s/.test(command) && !command.startsWith('"') ? `"${command}"` : command;
  const safeArgs = useShell
    ? (args || []).map((a) =>
        /[\s]/.test(String(a)) && !String(a).startsWith('"') ? `"${String(a)}"` : String(a)
      )
    : args;

  const child = spawn(safeCommand, safeArgs, {
    cwd: TMP_DIR,
    env: { ...process.env, ...env },
    shell: useShell,
    windowsHide: true,
  });

  let msgId = 1;
  const pending = new Map();
  let stdoutBuffer = '';
  let stderrText = '';
  let exited = false;
  let exitCode = null;

  child.stderr.on('data', (chunk) => {
    stderrText += chunk.toString('utf8');
    if (stderrText.length > 8000) {
      stderrText = stderrText.slice(-8000);
    }
  });

  child.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk.toString('utf8');
    const lines = stdoutBuffer.split('\n');
    stdoutBuffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const msg = JSON.parse(trimmed);
        if (msg.id != null && pending.has(msg.id)) {
          const entry = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message || 'MCP server returned JSON-RPC error.'));
          } else {
            entry.resolve(msg.result);
          }
        }
      } catch {
        // wait for full JSON line
      }
    }
  });

  child.on('exit', (code) => {
    exited = true;
    exitCode = code;
    for (const [, entry] of pending) {
      entry.reject(new Error(stderrText.trim() || `MCP server exited with code ${code}.`));
    }
    pending.clear();
  });

  const notify = (method, params = {}) => {
    if (exited) return;
    try {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    } catch {
      // ignore
    }
  };

  const rpc = (method, params = {}, callTimeoutMs = timeoutMs) =>
    new Promise((resolve, reject) => {
      if (exited) {
        reject(new Error(stderrText.trim() || `MCP server exited with code ${exitCode}.`));
        return;
      }
      const id = msgId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${callTimeoutMs}ms.`));
      }, callTimeoutMs);

      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });

      try {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });

  return {
    child,
    rpc,
    notify,
    getStderr: () => stderrText.trim(),
  };
}

async function listAllMcpTools(rpc, callTimeoutMs) {
  const tools = [];
  let cursor = undefined;
  for (let page = 0; page < 10; page++) {
    const resp = await rpc('tools/list', cursor ? { cursor } : {}, callTimeoutMs);
    const batch = Array.isArray(resp?.tools) ? resp.tools : [];
    for (const tool of batch) {
      if (tool?.name) {
        tools.push({
          name: tool.name,
          description: tool.description || '',
          inputSchema: tool.inputSchema || {},
        });
      }
    }
    if (!resp?.nextCursor) break;
    cursor = resp.nextCursor;
  }
  return tools;
}

export async function connectAndInspectMcp(command, args = [], env = {}, timeoutMs = 25000) {
  if (!command || !String(command).trim()) {
    return { status: 'Connection Failed', detail: 'Command is required.', tools: [] };
  }

  await ensureDataDirs();
  const effectiveTimeout = Math.max(8000, Math.min(Number(timeoutMs) || 25000, 60000));
  const session = createMcpRpcSession(command.trim(), args, env, effectiveTimeout);

  try {
    const initResult = await session.rpc(
      'initialize',
      {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'testora', version: '1.0.0' },
      },
      effectiveTimeout
    );

    session.notify('notifications/initialized', {});
    const tools = await listAllMcpTools(session.rpc, effectiveTimeout);

    const serverName = initResult?.serverInfo?.name || 'MCP Server';
    const serverVersion = initResult?.serverInfo?.version || '';
    return {
      status: 'Connected',
      detail: `Connected to ${serverName}${serverVersion ? ` v${serverVersion}` : ''} · ${tools.length} tool${tools.length === 1 ? '' : 's'} discovered`,
      serverInfo: initResult?.serverInfo || null,
      protocolVersion: initResult?.protocolVersion || null,
      tools,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    const stderr = session.getStderr();
    return {
      status: 'Connection Failed',
      detail: stderr ? `${err.message} (${stderr.slice(0, 240)})` : err.message,
      tools: [],
      checkedAt: new Date().toISOString(),
    };
  } finally {
    await killProcessTree(session.child);
  }
}

export function findBestRefInSnapshot(snapshotText, target, kind = 'click') {
  const text = String(snapshotText || '');
  const clean = String(target || '').trim().toLowerCase();
  if (!text || !clean) return null;

  // Strip common UI noun suffixes so targets like "Node.js dropdown" still match button "Node.js"
  const stripped = clean
    .replace(/\b(button|link|dropdown|menu|option|selector|field|input|textbox|checkbox|tab|icon|item|element)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = (stripped || clean)
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const lines = text.split(/\r?\n/);
  const matches = [];

  const preferredRoles =
    kind === 'fill' || kind === 'search'
      ? ['searchbox', 'textbox', 'combobox', 'input', 'textarea']
      : kind === 'select'
        ? ['combobox', 'listbox', 'option', 'select']
        : ['button', 'link', 'menuitem', 'tab', 'checkbox', 'radio', 'switch', 'option'];

  for (const line of lines) {
    const refMatch = line.match(/\[ref=([^\]]+)\]/);
    if (!refMatch) continue;
    const ref = refMatch[1];

    // Parse `- role "accessible name" [ref=...]`
    const roleMatch = line.match(/^\s*-\s+([a-zA-Z0-9_-]+)(?:\s+"([^"]*)")?/);
    const role = (roleMatch?.[1] || '').toLowerCase();
    const label = (roleMatch?.[2] || '').toLowerCase();
    const lineLower = line.toLowerCase();

    let score = 0;
    if (label && label === clean) score += 100;
    else if (stripped && label && label === stripped) score += 95;
    else if (label && label.includes(clean)) score += 60;
    else if (stripped && label && label.includes(stripped)) score += 55;
    else if (clean && lineLower.includes(clean)) score += 30;
    else if (stripped && lineLower.includes(stripped)) score += 25;
    else if (tokens.length > 0 && tokens.every((tok) => lineLower.includes(tok))) score += 20;
    else continue;

    if (preferredRoles.includes(role)) score += 40;
    if (role === 'generic' || role === 'paragraph' || role === 'text') score -= 10;

    matches.push({ ref, role, label: roleMatch?.[2] || '', score, raw: line.trim() });
  }

  matches.sort((a, b) => b.score - a.score);
  return matches[0] || null;
}

function findFirstResultRefInSnapshot(snapshotText) {
  const lines = String(snapshotText || '').split(/\r?\n/);
  for (const line of lines) {
    const refMatch = line.match(/\[ref=([^\]]+)\]/);
    if (!refMatch) continue;
    const roleMatch = line.match(/^\s*-\s+link\s+"([^"]+)"/i);
    if (roleMatch && roleMatch[1].length > 8) {
      return { ref: refMatch[1], role: 'link', label: roleMatch[1] };
    }
  }
  return null;
}

function parseSnapshotMeta(snapshotText) {
  const text = String(snapshotText || '');
  const urlMatch = text.match(/Page URL:\s*(.+)/i);
  const titleMatch = text.match(/Page Title:\s*(.+)/i);
  return {
    url: urlMatch ? urlMatch[1].trim() : '',
    title: titleMatch ? titleMatch[1].trim() : '',
  };
}

function resolveDynamicTool(tools, exactCandidates = [], keywordPredicate = null) {
  for (const name of exactCandidates) {
    const found = tools.find((t) => t.name === name);
    if (found) return found;
  }
  if (keywordPredicate) {
    const found = tools.find((t) => keywordPredicate(t.name.toLowerCase(), t));
    if (found) return found;
  }
  return null;
}

export async function runPlaywrightMcpSession({
  execState,
  mcpServer,
  plannedSteps,
  runtimeSteps = null,
  assertions = [],
  targetUrl,
  browser = 'Chromium',
  executionMode = 'Headless',
  timeoutMs = 30000,
  maxRetries = 2,
  governanceSession = null,
  emitRunEvent = () => {},
  emitPreviewFrame = () => {},
}) {
  await ensureDataDirs();
  const { run, logs } = execState;
  const maskText = (t) => (governanceSession ? governanceSession.maskTextForStorage(t) : t);
  const effectiveSteps =
    Array.isArray(runtimeSteps) && runtimeSteps.length === plannedSteps.length
      ? runtimeSteps
      : plannedSteps;
  run.assertions = run.assertions || [];
  const { args: effectiveArgs, tempProfileDir } = buildEffectiveMcpArgs(
    mcpServer.command,
    mcpServer.args || [],
    browser,
    executionMode,
    run.id
  );
  if (tempProfileDir) {
    await fs.mkdir(tempProfileDir, { recursive: true }).catch(() => {});
  }
  const handshakeTimeout = Math.max(25000, timeoutMs);
  const session = createMcpRpcSession(mcpServer.command, effectiveArgs, mcpServer.env || {}, timeoutMs);
  execState.mcpProcess = session.child;

  const callTool = async (tool, args = {}, stepTimeout = timeoutMs) => {
    const res = await session.rpc('tools/call', { name: tool.name, arguments: args }, stepTimeout);
    return assertMcpToolSuccess(tool.name, res);
  };

  try {
    logs.push(`[${new Date().toISOString()}] Connecting to Playwright MCP server "${mcpServer.name}" (${mcpServer.command} ${effectiveArgs.join(' ')})...`);
    emitRunEvent(execState);

    const initResp = await session.rpc(
      'initialize',
      {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'testora', version: '1.0.0' },
      },
      handshakeTimeout
    );
    session.notify('notifications/initialized', {});

    const tools = await listAllMcpTools(session.rpc, handshakeTimeout);
    const toolNames = tools.map((t) => t.name);
    run.discoveredMcpTools = toolNames;
    run.mcpServerName = mcpServer.name;

    logs.push(
      `[${new Date().toISOString()}] MCP connected to ${initResp?.serverInfo?.name || mcpServer.name} (${tools.length} dynamic tools: ${toolNames.join(', ')})`
    );
    emitRunEvent(execState);

    const tNavigate = resolveDynamicTool(tools, ['browser_navigate', 'navigate'], (n) => n.includes('navigate') && !n.includes('back'));
    const tNavigateBack = resolveDynamicTool(tools, ['browser_navigate_back', 'go_back'], (n) => n.includes('back'));
    const tSnapshot = resolveDynamicTool(tools, ['browser_snapshot', 'snapshot'], (n) => n.includes('snapshot'));
    const tFind = resolveDynamicTool(tools, ['browser_find', 'find'], (n) => n.endsWith('_find') || n === 'find');
    const tClick = resolveDynamicTool(tools, ['browser_click', 'click'], (n) => n.includes('click'));
    const tHover = resolveDynamicTool(tools, ['browser_hover', 'hover'], (n) => n.includes('hover'));
    const tType = resolveDynamicTool(tools, ['browser_type', 'type'], (n) => n.includes('type'));
    const tFillForm = resolveDynamicTool(tools, ['browser_fill_form', 'fill'], (n) => n.includes('fill'));
    const tPress = resolveDynamicTool(tools, ['browser_press_key', 'press_key'], (n) => n.includes('press'));
    const tSelect = resolveDynamicTool(tools, ['browser_select_option', 'select_option'], (n) => n.includes('select'));
    const tDrag = resolveDynamicTool(tools, ['browser_drag', 'drag'], (n) => n.includes('drag'));
    const tResize = resolveDynamicTool(tools, ['browser_resize', 'resize'], (n) => n.includes('resize'));
    const tDialog = resolveDynamicTool(tools, ['browser_handle_dialog', 'dialog'], (n) => n.includes('dialog'));
    const tWait = resolveDynamicTool(tools, ['browser_wait_for', 'wait_for'], (n) => n.includes('wait'));
    const tEval = resolveDynamicTool(tools, ['browser_evaluate', 'evaluate'], (n) => n.includes('eval'));
    const tScreenshot = resolveDynamicTool(tools, ['browser_take_screenshot', 'take_screenshot', 'screenshot'], (n) => n.includes('screenshot'));
    const tConsole = resolveDynamicTool(tools, ['browser_console_messages'], (n) => n.includes('console'));
    const tClose = resolveDynamicTool(tools, ['browser_close', 'close'], (n) => n.includes('close'));

    const captureStepScreenshot = async (stepKey) => {
      if (!tScreenshot) return null;
      try {
        const props = tScreenshot.inputSchema?.properties || {};
        const shotArgs = {};
        if ('scale' in props) shotArgs.scale = 'css';
        const shot = await callTool(tScreenshot, shotArgs, Math.min(timeoutMs, 15000));
        const imgBlock = (shot?.content || []).find((c) => c.type === 'image' && c.data);
        if (imgBlock) {
          const mimeType = imgBlock.mimeType || 'image/png';
          const imgBuffer = Buffer.from(imgBlock.data, 'base64');
          const dataUrl = `data:${mimeType};base64,${imgBlock.data}`;
          if (executionMode === 'Headed' && !execState.stopped) {
            execState.previewFrame = imgBuffer;
            execState.previewFrameType = mimeType;
            execState.previewFrameId += 1;
            emitPreviewFrame(execState);
          }
          run.screenshotDataUrl = dataUrl;
          const url = await saveStepScreenshotFile(run.id, stepKey, imgBuffer).catch(() => null);
          if (url) run.latestScreenshotUrl = url;
          return { dataUrl, url };
        }
      } catch {
        // screenshot optional on crash
      }
      return null;
    };

    const resolveMcpTarget = async (target, kind, usedTools) => {
      if (!target) throw new Error('No target specified for interaction.');
      const clean = target.trim();

      if (isSelectorLike(clean)) {
        return { target: clean, description: clean };
      }

      const attemptLookup = async () => {
        if (tFind && !/\bfirst\s+(?:search\s+)?(?:result|link|item)\b/i.test(clean)) {
          try {
            usedTools.add(tFind.name);
            const foundRes = await callTool(tFind, { text: clean }, timeoutMs);
            const foundText = extractMcpText(foundRes);
            const match = findBestRefInSnapshot(foundText, clean, kind);
            if (match) return { target: match.ref, description: match.label || clean };
          } catch {
            // fallback to full snapshot
          }
        }

        if (tSnapshot) {
          usedTools.add(tSnapshot.name);
          const snapRes = await callTool(tSnapshot, {}, timeoutMs);
          const snapText = extractMcpText(snapRes);
          if (/\bfirst\s+(?:search\s+)?(?:result|link|item)\b/i.test(clean)) {
            const firstRes = findFirstResultRefInSnapshot(snapText);
            if (firstRes) return { target: firstRes.ref, description: firstRes.label };
          }
          const match = findBestRefInSnapshot(snapText, clean, kind);
          if (match) return { target: match.ref, description: match.label || clean };
        }
        return null;
      };

      const firstTry = await attemptLookup();
      if (firstTry) return firstTry;

      await new Promise((r) => setTimeout(r, 800));
      const secondTry = await attemptLookup();
      if (secondTry) return secondTry;

      throw new Error(`Could not locate element matching "${clean}" in MCP accessibility snapshot.`);
    };

    for (let i = 0; i < effectiveSteps.length; i++) {
      if (execState.stopped) {
        for (let j = i; j < run.steps.length; j++) {
          run.steps[j].status = 'Skipped';
          run.steps[j].detail = 'Stopped by user.';
        }
        break;
      }

      const step = run.steps[i];
      const plan = effectiveSteps[i];
      const displayPlan = plannedSteps[i] || plan;
      const stepStartPerf = performance.now();
      step.status = 'Running';
      step.startedAt = new Date().toISOString();
      step.attempts = 0;
      if (displayPlan.expected) step.expected = maskText(displayPlan.expected);
      emitRunEvent(execState);

      let lastErr = null;
      let succeeded = false;
      const maxAttempts = 1 + Math.max(0, Math.min(Number(maxRetries) || 0, 3));

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (execState.stopped) break;
        step.attempts = attempt;
        const usedTools = new Set();

        try {
          if (plan.kind === 'navigate') {
            if (!tNavigate) throw new Error('Connected MCP server does not expose a navigate tool.');
            usedTools.add(tNavigate.name);
            const dest = plan.url || targetUrl;
            const res = await callTool(tNavigate, { url: dest }, timeoutMs);
            const meta = parseSnapshotMeta(extractMcpText(res));
            run.targetUrl = maskText(meta.url || dest);
            run.pageSnapshot = {
              url: run.targetUrl,
              statusCode: 200,
              title: maskText(meta.title || run.targetUrl),
              contentType: 'text/html',
              textPreview: maskText(extractMcpText(res).slice(0, 600)),
              htmlBytes: Buffer.byteLength(extractMcpText(res), 'utf8'),
            };
            step.detail = maskText(`Navigated via ${tNavigate.name} to ${run.targetUrl}${meta.title ? ` — "${meta.title}"` : ''}`);
          } else if (plan.kind === 'reload') {
            if (tEval) {
              usedTools.add(tEval.name);
              await callTool(tEval, { function: '() => { window.location.reload(); return true; }' }, timeoutMs);
              await new Promise((r) => setTimeout(r, 800));
              step.detail = `Reloaded page via ${tEval.name}`;
            } else if (tNavigate) {
              usedTools.add(tNavigate.name);
              await callTool(tNavigate, { url: run.targetUrl || targetUrl }, timeoutMs);
              step.detail = `Reloaded ${run.targetUrl || targetUrl} via ${tNavigate.name}`;
            }
          } else if (plan.kind === 'search') {
            if (!tSnapshot || !tType) throw new Error('MCP server lacks snapshot or type tool for search.');
            usedTools.add(tSnapshot.name);
            const snapRes = await callTool(tSnapshot, {}, timeoutMs);
            const snapText = extractMcpText(snapRes);
            const match =
              findBestRefInSnapshot(snapText, 'search', 'search') ||
              findBestRefInSnapshot(snapText, 'searchbox', 'search') ||
              findBestRefInSnapshot(snapText, 'textbox', 'search');
            const targetRef = match?.ref || 'input[type="search"], textarea[name="q"], input[name="q"]';
            usedTools.add(tType.name);
            const props = tType.inputSchema?.properties || {};
            const typeArgs = buildTargetToolArgs(
              tType,
              { target: targetRef, description: match?.label || 'Search input' },
              { text: plan.value || '' }
            );
            if ('submit' in props) typeArgs.submit = true;
            await callTool(tType, typeArgs, timeoutMs);
            if (!('submit' in props) && tPress) {
              usedTools.add(tPress.name);
              await callTool(tPress, { key: 'Enter' }, timeoutMs);
            }
            step.detail = maskText(`Searched for "${displayPlan.value || plan.value}" via ${[...usedTools].join(' -> ')}`);
          } else if (plan.kind === 'click' || plan.kind === 'dblclick' || plan.kind === 'right_click' || plan.kind === 'check' || plan.kind === 'uncheck') {
            if (!tClick) throw new Error('Connected MCP server does not expose a click tool.');
            const resolved = await resolveMcpTarget(plan.target, 'click', usedTools);
            usedTools.add(tClick.name);
            const props = tClick.inputSchema?.properties || {};
            const extra = {};
            if (plan.kind === 'dblclick' && 'doubleClick' in props) extra.doubleClick = true;
            if (plan.kind === 'right_click' && 'button' in props) extra.button = 'right';
            await callTool(tClick, buildTargetToolArgs(tClick, resolved, extra), timeoutMs);
            step.detail = `${plan.kind} "${plan.target}" via ${tClick.name} (ref/selector: ${resolved.target})`;
          } else if (plan.kind === 'hover') {
            if (!tHover) throw new Error('Connected MCP server does not expose a hover tool.');
            const resolved = await resolveMcpTarget(plan.target, 'click', usedTools);
            usedTools.add(tHover.name);
            await callTool(tHover, buildTargetToolArgs(tHover, resolved), timeoutMs);
            step.detail = `Hovered "${plan.target}" via ${tHover.name} (ref/selector: ${resolved.target})`;
          } else if (plan.kind === 'go_back') {
            if (!tNavigateBack) throw new Error('Connected MCP server does not expose a navigate_back tool.');
            usedTools.add(tNavigateBack.name);
            await callTool(tNavigateBack, {}, timeoutMs);
            step.detail = `Navigated back via ${tNavigateBack.name}`;
          } else if (plan.kind === 'resize') {
            if (!tResize) throw new Error('Connected MCP server does not expose a resize tool.');
            usedTools.add(tResize.name);
            await callTool(tResize, { width: Number(plan.width) || 1280, height: Number(plan.height) || 720 }, timeoutMs);
            step.detail = `Resized viewport to ${plan.width || 1280}x${plan.height || 720} via ${tResize.name}`;
          } else if (plan.kind === 'scroll') {
            if (!tEval) throw new Error('MCP server lacks evaluate tool for scroll.');
            usedTools.add(tEval.name);
            const dir = String(plan.value || 'down').toLowerCase();
            await callTool(tEval, {
              function: `() => { const d = ${JSON.stringify(dir)}; if (d==='top') window.scrollTo(0,0); else if (d==='bottom') window.scrollTo(0,document.body.scrollHeight); else if (d==='up') window.scrollBy(0,-Math.round(window.innerHeight*0.8)); else window.scrollBy(0,Math.round(window.innerHeight*0.8)); return true; }`,
            }, timeoutMs);
            step.detail = `Scrolled page ${dir} via ${tEval.name}`;
          } else if (plan.kind === 'drag_and_drop') {
            if (!tDrag) throw new Error('Connected MCP server does not expose a drag tool.');
            const src = await resolveMcpTarget(plan.target, 'click', usedTools);
            const dst = await resolveMcpTarget(plan.value, 'click', usedTools);
            usedTools.add(tDrag.name);
            const props = tDrag.inputSchema?.properties || {};
            const dragArgs = 'startRef' in props
              ? { startRef: src.target, startElement: src.description, endRef: dst.target, endElement: dst.description }
              : { start: src.target, end: dst.target };
            await callTool(tDrag, dragArgs, timeoutMs);
            step.detail = `Dragged "${plan.target}" to "${plan.value}" via ${tDrag.name}`;
          } else if (plan.kind === 'dialog') {
            if (!tDialog) throw new Error('Connected MCP server does not expose a dialog handler tool.');
            usedTools.add(tDialog.name);
            await callTool(tDialog, { accept: plan.accept !== false, ...(plan.value ? { promptText: plan.value } : {}) }, timeoutMs);
            step.detail = `${plan.accept === false ? 'Dismissed' : 'Accepted'} dialog via ${tDialog.name}`;
          } else if (plan.kind === 'mcp_tool' && plan.toolName) {
            const dynTool = tools.find((t) => t.name === plan.toolName);
            if (!dynTool) throw new Error(`Requested MCP tool "${plan.toolName}" is not exposed by the connected server.`);
            usedTools.add(dynTool.name);
            await callTool(dynTool, plan.toolArgs || {}, timeoutMs);
            step.detail = `Executed dynamic MCP tool ${dynTool.name}`;
          } else if (plan.kind === 'fill' || plan.kind === 'type' || plan.kind === 'clear') {
            if (!tType && !tFillForm) throw new Error('Connected MCP server does not expose a type/fill tool.');
            const resolved = await resolveMcpTarget(plan.target || 'textbox', 'fill', usedTools);
            const textToType = plan.kind === 'clear' ? '' : (plan.value ?? '');
            if (tType) {
              usedTools.add(tType.name);
              const props = tType.inputSchema?.properties || {};
              const extra = { text: textToType };
              if (plan.kind === 'type' && 'slowly' in props) extra.slowly = true;
              await callTool(tType, buildTargetToolArgs(tType, resolved, extra), timeoutMs);
            } else {
              usedTools.add(tFillForm.name);
              await callTool(tFillForm, {
                fields: [{ name: resolved.description, type: 'textbox', ref: resolved.target, value: textToType }],
              }, timeoutMs);
            }
            step.detail = `${plan.kind === 'clear' ? 'Cleared' : 'Filled'} "${plan.target || 'input'}" via ${[...usedTools].join(' -> ')}`;
          } else if (plan.kind === 'select') {
            if (!tSelect) throw new Error('Connected MCP server does not expose a select_option tool.');
            const resolved = await resolveMcpTarget(plan.target, 'select', usedTools);
            usedTools.add(tSelect.name);
            await callTool(tSelect, buildTargetToolArgs(tSelect, resolved, { values: [plan.value || ''] }), timeoutMs);
            step.detail = `Selected "${plan.value}" in "${plan.target}" via ${tSelect.name}`;
          } else if (plan.kind === 'press') {
            if (!tPress) throw new Error('Connected MCP server does not expose a press_key tool.');
            usedTools.add(tPress.name);
            await callTool(tPress, { key: plan.value || 'Enter' }, timeoutMs);
            step.detail = `Pressed "${plan.value || 'Enter'}" via ${tPress.name}`;
          } else if (plan.kind === 'wait') {
            if (plan.target) {
              if (isSelectorLike(plan.target) && tEval) {
                usedTools.add(tEval.name);
                const deadline = Date.now() + timeoutMs;
                let found = false;
                while (Date.now() < deadline && !execState.stopped) {
                  const res = await callTool(tEval, {
                    function: `() => { const el = document.querySelector(${JSON.stringify(plan.target)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }`,
                  }, Math.min(timeoutMs, 10000));
                  const isVis = extractMcpText(res).includes('true');
                  if (plan.hidden ? !isVis : isVis) {
                    found = true;
                    break;
                  }
                  await new Promise((r) => setTimeout(r, 250));
                }
                if (!found) {
                  throw new Error(`Timed out after ${timeoutMs}ms waiting for selector "${plan.target}".`);
                }
                step.detail = `Observed selector "${plan.target}" via ${tEval.name}`;
              } else if (tWait) {
                usedTools.add(tWait.name);
                const waitArgs = plan.hidden
                  ? { textGone: plan.target, time: Math.max(1, Math.min(30, Math.ceil(timeoutMs / 1000))) }
                  : { text: plan.target, time: Math.max(1, Math.min(30, Math.ceil(timeoutMs / 1000))) };
                await callTool(tWait, waitArgs, timeoutMs + 2000);
                step.detail = `Observed "${plan.target}" via ${tWait.name}`;
              }
            } else {
              const sec = Math.max(0.2, Math.min((plan.durationMs || 800) / 1000, 15));
              if (tWait) {
                usedTools.add(tWait.name);
                await callTool(tWait, { time: sec }, timeoutMs);
              } else {
                await new Promise((r) => setTimeout(r, sec * 1000));
              }
              step.detail = `Waited ${Math.round(sec * 1000)}ms`;
            }
          } else if (plan.kind === 'verify') {
            if (!tSnapshot && !tEval) throw new Error('MCP server lacks snapshot or evaluate tools for verification.');
            usedTools.add((tSnapshot || tEval).name);
            const snapRes = tSnapshot ? await callTool(tSnapshot, {}, timeoutMs) : null;
            const snapText = snapRes ? extractMcpText(snapRes) : '';
            const meta = parseSnapshotMeta(snapText);
            if (meta.url) run.targetUrl = meta.url;

            if (plan.checkNoConsoleErrors) {
              step.expected = '0 console/page errors';
              step.actual = `${run.errors.length} error(s)`;
              if (run.errors.length > 0) {
                throw new Error(`Console errors detected: ${run.errors[0]}`);
              }
              step.detail = 'Verified zero console/page errors';
            } else if (plan.checkUrl && plan.text) {
              step.expected = `URL ${plan.negate ? 'does not include' : 'includes'} "${plan.text}"`;
              const deadline = Date.now() + Math.min(timeoutMs, 6000);
              let currentUrl = meta.url;
              let matched = currentUrl.toLowerCase().includes(plan.text.toLowerCase());
              while (Date.now() < deadline && !execState.stopped && (plan.negate ? matched : !matched)) {
                await new Promise((r) => setTimeout(r, 250));
                if (tEval) {
                  const u = await callTool(tEval, { function: '() => window.location.href' }, 3000).catch(() => null);
                  if (u) currentUrl = extractMcpText(u).replace(/^"|"$/g, '').trim() || currentUrl;
                } else if (tSnapshot) {
                  const s = await callTool(tSnapshot, {}, 5000).catch(() => null);
                  if (s) currentUrl = parseSnapshotMeta(extractMcpText(s)).url || currentUrl;
                }
                matched = currentUrl.toLowerCase().includes(plan.text.toLowerCase());
              }
              step.actual = currentUrl;
              if (plan.negate ? matched : !matched) {
                throw new Error(`URL "${currentUrl}" ${plan.negate ? 'unexpectedly includes' : 'does not include'} "${plan.text}".`);
              }
              step.detail = `Verified URL (${currentUrl})`;
            } else if (plan.checkTitle && plan.text) {
              step.expected = `Title ${plan.negate ? 'does not include' : 'includes'} "${plan.text}"`;
              const deadline = Date.now() + Math.min(timeoutMs, 6000);
              let currentTitle = meta.title;
              let matched = currentTitle.toLowerCase().includes(plan.text.toLowerCase());
              while (Date.now() < deadline && !execState.stopped && (plan.negate ? matched : !matched)) {
                await new Promise((r) => setTimeout(r, 250));
                if (tEval) {
                  const t = await callTool(tEval, { function: '() => document.title' }, 3000).catch(() => null);
                  if (t) currentTitle = extractMcpText(t).replace(/^"|"$/g, '').trim() || currentTitle;
                } else if (tSnapshot) {
                  const s = await callTool(tSnapshot, {}, 5000).catch(() => null);
                  if (s) currentTitle = parseSnapshotMeta(extractMcpText(s)).title || currentTitle;
                }
                matched = currentTitle.toLowerCase().includes(plan.text.toLowerCase());
              }
              step.actual = currentTitle;
              if (plan.negate ? matched : !matched) {
                throw new Error(`Title "${currentTitle}" ${plan.negate ? 'unexpectedly includes' : 'does not include'} "${plan.text}".`);
              }
              step.detail = `Verified page title "${currentTitle}"`;
            } else if (plan.text) {
              step.expected = `${plan.negate ? 'Absent' : 'Visible'}: "${plan.text}"`;
              let matched = snapText.toLowerCase().includes(plan.text.toLowerCase());
              if (!matched && tEval) {
                usedTools.add(tEval.name);
                const ev = await callTool(tEval, {
                  function: '() => document.body ? document.body.innerText : ""',
                }, timeoutMs);
                matched = extractMcpText(ev).toLowerCase().includes(plan.text.toLowerCase());
              }
              step.actual = matched ? `Found "${plan.text}" on page` : `Not found on page`;
              if (plan.negate ? matched : !matched) {
                throw new Error(
                  plan.negate
                    ? `Unexpected text "${plan.text}" still found on page.`
                    : `Expected text "${plan.text}" not found on page.`
                );
              }
              step.detail = `Verified "${plan.text}" (${plan.negate ? 'absent' : 'present'}) via ${[...usedTools].join(' -> ')}`;
            } else {
              step.expected = step.expected || 'Page snapshot loads cleanly';
              step.actual = meta.title || meta.url || 'OK';
              step.detail = `Verified page snapshot (${meta.title || meta.url || 'OK'})`;
            }
          } else {
            if (tSnapshot) {
              usedTools.add(tSnapshot.name);
              await callTool(tSnapshot, {}, timeoutMs);
            }
            step.detail = `Executed step via ${[...usedTools].join(', ') || 'MCP'}`;
          }

          step.toolUsed = [...usedTools].join(' -> ');
          if (step.detail) step.detail = maskText(step.detail);
          if (step.actual) step.actual = maskText(step.actual);
          if (step.expected) step.expected = maskText(step.expected);
          if (run.pageSnapshot) {
            run.pageSnapshot = {
              ...run.pageSnapshot,
              url: maskText(run.pageSnapshot.url || ''),
              textPreview: maskText(run.pageSnapshot.textPreview || ''),
            };
          }
          run.targetUrl = maskText(run.targetUrl || '');
          const shot = await captureStepScreenshot(step.stepNumber);
          if (shot) {
            step.screenshotDataUrl = shot.dataUrl;
            step.screenshotUrl = shot.url;
          }

          step.status = 'Passed';
          step.completedAt = new Date().toISOString();
          step.durationMs = Math.max(10, Math.round(performance.now() - stepStartPerf));
          logs.push(
            maskText(
              `[${step.completedAt}] Step ${step.stepNumber} PASSED (${step.toolUsed || 'MCP'}${attempt > 1 ? `, attempt ${attempt}` : ''}): ${step.action}`
            )
          );
          succeeded = true;
          break;
        } catch (err) {
          lastErr = err;
          step.toolUsed = [...usedTools].join(' -> ') || step.toolUsed;
          const isRecoverable = attempt < maxAttempts && !execState.stopped && isTransientMcpError(err);
          run.recoveryHistory = run.recoveryHistory || [];
          const recEntry = {
            stepNumber: step.stepNumber,
            attempt,
            issue: maskText(String(err?.message || 'MCP step failed').slice(0, 300)),
            investigation: maskText(`Playwright MCP tool error (${step.toolUsed || 'mcp'}) on ${run.targetUrl}`),
            recoveryAction: isRecoverable
              ? `Transient MCP state detected; refreshing page snapshot and retrying (attempt ${attempt + 1}/${maxAttempts}).`
              : 'Non-transient failure in MCP step; preserving failure accurately.',
            recovered: isRecoverable,
            timestamp: new Date().toISOString(),
          };
          run.recoveryHistory.push(recEntry);
          if (isRecoverable) {
            logs.push(
              `[${recEntry.timestamp}] Step ${step.stepNumber} attempt ${attempt}/${maxAttempts} investigation: ${recEntry.recoveryAction}`
            );
            emitRunEvent(execState);
            await new Promise((r) => setTimeout(r, 500 * attempt));
            continue;
          }
          break;
        }
      }

      if (!succeeded && !execState.stopped) {
        const shot = await captureStepSnapshotOrMcp(captureStepScreenshot, step.stepNumber);
        if (shot) {
          step.screenshotDataUrl = shot.dataUrl;
          step.screenshotUrl = shot.url;
        }
        step.status = 'Failed';
        step.completedAt = new Date().toISOString();
        step.durationMs = Math.max(10, Math.round(performance.now() - stepStartPerf));
        step.error = maskText(lastErr?.message || 'MCP step failed.');
        step.detail = step.error;
        if (step.expected && !step.actual) step.actual = step.error;
        run.errors.push(`Step ${step.stepNumber}: ${step.error}`);
        logs.push(maskText(`[${step.completedAt}] Step ${step.stepNumber} FAILED: ${step.error}`));
        for (let j = i + 1; j < run.steps.length; j++) {
          run.steps[j].status = 'Skipped';
          run.steps[j].detail = 'Skipped after earlier failure.';
        }
        emitRunEvent(execState);
        break;
      }

      emitRunEvent(execState);
    }

    if (tConsole && !execState.stopped) {
      try {
        const consoleRes = await callTool(tConsole, { level: 'warning' }, 5000);
        const text = extractMcpText(consoleRes).trim();
        if (text && !text.toLowerCase().includes('no console messages')) {
          const lines = text.split(/\r?\n/).slice(0, 50).map((l) => maskText(l));
          run.console.push(...lines);
          for (const line of lines) {
            if (/\[error\]|error:/i.test(line)) run.errors.push(line);
          }
        }
      } catch {
        // ignore console fetch issues
      }
    }

    // Evaluate configured WebAssertions via MCP evaluate/snapshot
    const enabledAssertions = (Array.isArray(assertions) ? assertions : []).filter((a) => a && a.enabled !== false);
    if (enabledAssertions.length > 0 && !execState.stopped) {
      const anyStepFailed = run.steps.some((s) => s.status === 'Failed');
      if (anyStepFailed) {
        run.assertions = enabledAssertions.map((a, idx) => ({
          id: a.id || `assert_${idx + 1}`,
          type: a.type,
          label: maskText(buildAssertionLabel(a)),
          target: a.target ? maskText(a.target) : undefined,
          expected: maskText(String(a.expected || '')),
          actual: 'Skipped because a preceding test step failed',
          passed: false,
          durationMs: 0,
          error: 'Skipped after step failure',
        }));
      } else {
        const snapRes = tSnapshot ? await callTool(tSnapshot, {}, timeoutMs).catch(() => null) : null;
        const snapText = snapRes ? extractMcpText(snapRes) : '';
        const meta = parseSnapshotMeta(snapText);
        let bodyText = snapText;
        if (tEval) {
          const bodyRes = await callTool(tEval, { function: '() => document.body ? document.body.innerText : ""' }, timeoutMs).catch(() => null);
          if (bodyRes) bodyText = extractMcpText(bodyRes);
        }

        const evalResults = [];
        for (let idx = 0; idx < enabledAssertions.length; idx++) {
          const origA = enabledAssertions[idx];
          const a = governanceSession ? governanceSession.rehydrateAssertionForRuntime(origA) : origA;
          const startPerf = performance.now();
          const label = maskText(buildAssertionLabel(origA));
          let passed = false;
          let actual = '';
          let error = undefined;

          try {
            if (a.type === 'text_visible' || a.type === 'text_not_visible') {
              const found = bodyText.toLowerCase().includes(String(a.expected || '').toLowerCase());
              const want = a.type === 'text_visible';
              passed = want ? found : !found;
              actual = found ? `Visible on page` : `Not found on page (${meta.url || run.targetUrl})`;
              if (!passed) error = want ? `Text "${origA.expected}" not found` : `Unexpected text "${origA.expected}" found`;
            } else if (a.type === 'url_contains' || a.type === 'url_equals') {
              actual = meta.url || run.targetUrl;
              passed = matchAssertionValue(actual, a.expected, a.type === 'url_equals' ? 'equals' : a.operator || 'contains');
              if (!passed) error = `Expected URL "${origA.expected}", got "${actual}"`;
            } else if (a.type === 'title_contains' || a.type === 'title_equals') {
              actual = meta.title || '';
              passed = matchAssertionValue(actual, a.expected, a.type === 'title_equals' ? 'equals' : a.operator || 'contains');
              if (!passed) error = `Expected title "${origA.expected}", got "${actual}"`;
            } else if (a.type === 'no_console_errors') {
              passed = run.errors.length === 0;
              actual = passed ? '0 console/page errors' : `${run.errors.length} error(s): ${run.errors[0]}`;
              if (!passed) error = actual;
            } else if (tEval) {
              const res = await callTool(tEval, {
                function: `() => {
                  const t = ${JSON.stringify(a.target || '')};
                  const type = ${JSON.stringify(a.type)};
                  const attr = ${JSON.stringify(a.attribute || 'value')};
                  if (type === 'custom_eval') { return { ok: true, val: String((new Function('return (' + (t || ${JSON.stringify(a.expected || '')}) + ')'))()) }; }
                  const isSel = /^[.#\\[]|^[a-z]+\\[|>>/.test(t);
                  const els = isSel ? [...document.querySelectorAll(t)] : [...document.querySelectorAll('*')].filter(e => (e.innerText || '').toLowerCase().includes(t.toLowerCase()));
                  if (type === 'element_count') return { ok: true, val: String(els.length) };
                  const el = els[0];
                  if (type === 'element_visible') return { ok: !!el && el.getBoundingClientRect().width > 0, val: el ? 'Visible' : 'Not found' };
                  if (type === 'element_not_visible') return { ok: !el || el.getBoundingClientRect().width === 0, val: el ? 'Visible' : 'Hidden/Absent' };
                  if (!el) return { ok: false, val: 'Element not found' };
                  if (type === 'element_attribute') return { ok: true, val: String(attr === 'value' && 'value' in el ? el.value : (el.getAttribute(attr) ?? '')) };
                  return { ok: true, val: String('value' in el && (el.tagName==='INPUT'||el.tagName==='TEXTAREA') ? el.value : (el.innerText || '')).trim() };
                }`,
              }, timeoutMs);
              const rawEval = extractMcpText(res);
              let parsed = null;
              try {
                parsed = JSON.parse(rawEval);
              } catch {
                const m = rawEval.match(/\{[\s\S]*\}/);
                if (m) try { parsed = JSON.parse(m[0]); } catch { /* ignore */ }
              }
              if (a.type === 'element_visible' || a.type === 'element_not_visible') {
                passed = Boolean(parsed?.ok);
                actual = parsed?.val || rawEval;
              } else {
                actual = parsed?.val ?? rawEval;
                passed = parsed?.ok !== false && matchAssertionValue(actual, a.expected, a.operator || (a.type === 'element_attribute' || a.type === 'element_count' ? 'equals' : 'contains'));
              }
              if (!passed) error = `Expected "${origA.expected}", got "${actual}"`;
            }
          } catch (err) {
            passed = false;
            error = err?.message || 'MCP assertion failed';
            actual = actual || error;
          }

          let shot = null;
          if (!passed || idx === enabledAssertions.length - 1) {
            shot = await captureStepScreenshot(`assert-${idx + 1}`).catch(() => null);
          }

          const maskedActual = maskText(actual || (passed ? 'Matched' : 'Not matched'));
          const maskedExpected = maskText(String(origA.expected || (origA.type === 'no_console_errors' ? '0 errors' : '')));
          const maskedError = error ? maskText(error) : undefined;

          evalResults.push({
            id: origA.id || `assert_${idx + 1}`,
            type: origA.type,
            label,
            target: origA.target ? maskText(origA.target) : undefined,
            attribute: origA.attribute || undefined,
            operator: origA.operator || undefined,
            expected: maskedExpected,
            actual: maskedActual,
            passed,
            durationMs: Math.max(5, Math.round(performance.now() - startPerf)),
            ...(maskedError ? { error: maskedError } : {}),
            ...(shot ? { screenshotDataUrl: shot.dataUrl, screenshotUrl: shot.url } : {}),
          });
          if (!passed) {
            run.errors.push(maskText(`Assertion "${label}": Expected "${maskedExpected}", got "${maskedActual}"`));
          }
        }
        run.assertions = evalResults;
        emitRunEvent(execState);
      }
    }

    if (tClose) {
      await callTool(tClose, {}, 4000).catch(() => {});
    }
  } catch (err) {
    const safeMsg = maskText(err.message);
    run.errors.push(safeMsg);
    logs.push(`[${new Date().toISOString()}] MCP session failed: ${safeMsg}`);
    if (run.steps[0] && (run.steps[0].status === 'Pending' || run.steps[0].status === 'Running')) {
      run.steps[0].status = 'Failed';
      run.steps[0].completedAt = new Date().toISOString();
      run.steps[0].error = safeMsg;
      run.steps[0].detail = safeMsg;
      for (let j = 1; j < run.steps.length; j++) {
        run.steps[j].status = 'Skipped';
        run.steps[j].detail = 'Skipped after MCP connection failure.';
      }
    }
  } finally {
    execState.previewFrame = null;
    execState.previewFrameType = null;
    await killProcessTree(session.child);
    execState.mcpProcess = null;
    if (tempProfileDir) {
      await fs.rm(tempProfileDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

async function captureStepSnapshotOrMcp(fn, key) {
  return fn(key);
}
