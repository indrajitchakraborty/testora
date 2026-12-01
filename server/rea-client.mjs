import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { killProcessTree } from './mcp-client.mjs';
import { TMP_DIR, ensureDataDirs, resolveCommandPath } from './playwright-env.mjs';

const execFileAsync = promisify(execFile);

const REA_EXPECTED_TOOLS = [
  'binary_session',
  'list_browser_targets',
  'inspect_web_page',
  'analyze_web_bundle',
  'discover_webmcp_tools',
  'capture_browser_scenario',
  'capture_web_screenshot',
  'observe_web_session',
  'observe_web_execution',
  'inspect_web_event_listeners',
  'inspect_web_network_capture',
  'analyze_javascript_application',
  'compare_static_and_observed_endpoints',
  'inspect_api_contract',
  'search_guidance',
  'guided_workflows',
];

let cachedReaEntrypoint = null;
let reaStatusCache = null;
let reaStatusAt = 0;
let reaStatusPromise = null;
const REA_STATUS_TTL_MS = 60_000;

export async function resolveReaEntrypoint() {
  if (cachedReaEntrypoint) {
    try {
      await fs.access(cachedReaEntrypoint.args[0] || cachedReaEntrypoint.command);
      return cachedReaEntrypoint;
    } catch {
      cachedReaEntrypoint = null;
    }
  }

  // 1. Check Antigravity's registered mcp_config.json for the active owned rea-agents script
  const mcpConfigPath = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
  try {
    const raw = await fs.readFile(mcpConfigPath, 'utf8');
    const parsed = JSON.parse(raw);
    const reaEntry = parsed?.mcpServers?.rea;
    if (reaEntry?.command && Array.isArray(reaEntry.args)) {
      const scriptArg = reaEntry.args.find((a) => String(a).endsWith('rea.mjs'));
      if (scriptArg) {
        await fs.access(scriptArg);
        cachedReaEntrypoint = {
          command: reaEntry.command,
          args: [scriptArg],
          env: reaEntry.env || {},
          source: 'antigravity-mcp-config',
        };
        return cachedReaEntrypoint;
      }
    }
  } catch {
    // fall through
  }

  // 2. Check npx cache directory for rea-agents/scripts/rea.mjs
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const npxCacheRoot =
    process.platform === 'win32'
      ? path.join(localAppData, 'npm-cache', '_npx')
      : path.join(os.homedir(), '.npm', '_npx');
  try {
    const dirs = await fs.readdir(npxCacheRoot);
    for (const d of dirs) {
      const candidate = path.join(npxCacheRoot, d, 'node_modules', 'rea-agents', 'scripts', 'rea.mjs');
      try {
        await fs.access(candidate);
        cachedReaEntrypoint = {
          command: process.execPath,
          args: [candidate],
          env: {},
          source: 'npx-cache',
        };
        return cachedReaEntrypoint;
      } catch {
        // continue
      }
    }
  } catch {
    // ignore
  }

  // 3. Check global `rea` binary on PATH
  const cliPath = await resolveCommandPath('rea');
  if (cliPath) {
    cachedReaEntrypoint = {
      command: cliPath,
      args: [],
      env: {},
      source: 'path',
    };
    return cachedReaEntrypoint;
  }

  return null;
}

class ReaMcpClient {
  constructor() {
    this.child = null;
    this.msgId = 1;
    this.pending = new Map();
    this.stdoutBuffer = '';
    this.stderrText = '';
    this.initPromise = null;
    this.warmupPromise = null;
    this.warmedUp = false;
    this.ready = false;
    this.entrypoint = null;
    this.serverInfo = null;
  }

  async ensureConnected(timeoutMs = 20000) {
    if (this.ready && this.child && !this.child.killed && this.child.exitCode === null) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this._connect(timeoutMs);
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  async _connect(timeoutMs) {
    await ensureDataDirs();
    const entrypoint = await resolveReaEntrypoint();
    if (!entrypoint) {
      throw new Error('REA (rea-agents) is not installed or registered on this machine.');
    }
    this.entrypoint = entrypoint;

    if (this.child) {
      await killProcessTree(this.child).catch(() => {});
      this.child = null;
    }

    const spawnArgs = [...entrypoint.args, 'mcp'];
    const child = spawn(entrypoint.command, spawnArgs, {
      cwd: TMP_DIR,
      env: { ...process.env, ...(entrypoint.env || {}) },
      shell: false,
      windowsHide: true,
    });

    this.child = child;
    this.msgId = 1;
    this.pending.clear();
    this.stdoutBuffer = '';
    this.stderrText = '';
    this.ready = false;
    this.warmedUp = false;
    this.warmupPromise = null;
    this.serverInfo = null;

    child.stderr.on('data', (chunk) => {
      this.stderrText += chunk.toString('utf8');
      if (this.stderrText.length > 8000) {
        this.stderrText = this.stderrText.slice(-8000);
      }
    });

    child.stdout.on('data', (chunk) => {
      this.stdoutBuffer += chunk.toString('utf8');
      const lines = this.stdoutBuffer.split('\n');
      this.stdoutBuffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.id != null && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) {
              entry.reject(new Error(msg.error.message || 'REA MCP returned JSON-RPC error.'));
            } else {
              entry.resolve(msg.result);
            }
          }
        } catch {
          // wait for complete line
        }
      }
    });

    child.on('exit', (code) => {
      this.ready = false;
      this.warmedUp = false;
      this.warmupPromise = null;
      for (const [, entry] of this.pending) {
        entry.reject(new Error(this.stderrText.trim() || `REA MCP exited with code ${code}.`));
      }
      this.pending.clear();
    });

    const initResult = await this.rpc(
      'initialize',
      {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'testora-backend', version: '1.0.0' },
      },
      timeoutMs
    );
    this.serverInfo = initResult?.serverInfo || null;
    this.notify('notifications/initialized', {});
    this.ready = true;
  }

  async ensureWarmedUp(timeoutMs = 50000) {
    await this.ensureConnected(Math.min(timeoutMs, 25000));
    if (this.warmedUp) return;
    if (!this.warmupPromise) {
      this.warmupPromise = this.callTool('search_guidance', { query: 'web', limit: 1 }, timeoutMs)
        .then(() => {
          this.warmedUp = true;
        })
        .catch((err) => {
          this.warmupPromise = null;
          throw err;
        });
    }
    await this.warmupPromise;
  }

  notify(method, params = {}) {
    if (!this.child || this.child.exitCode !== null) return;
    try {
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    } catch {
      // ignore
    }
  }

  rpc(method, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      if (!this.child || this.child.exitCode !== null) {
        reject(new Error(this.stderrText.trim() || 'REA MCP process is not running.'));
        return;
      }
      const id = this.msgId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`REA MCP "${method}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pending.set(id, {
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
        this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async callTool(name, args = {}, timeoutMs = 25000) {
    await this.ensureConnected(Math.min(timeoutMs, 20000));
    const result = await this.rpc('tools/call', { name, arguments: args }, timeoutMs);
    const textBlock = (result?.content || []).find((b) => b?.type === 'text' && typeof b.text === 'string');
    const rawText = textBlock?.text || '';
    let parsed = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }
    if (result?.isError || parsed?.error) {
      const msg =
        parsed?.error?.message ||
        parsed?.message ||
        rawText.slice(0, 300) ||
        `REA tool "${name}" failed.`;
      throw new Error(msg);
    }
    return parsed ?? rawText;
  }

  async close() {
    this.ready = false;
    this.warmedUp = false;
    this.warmupPromise = null;
    if (this.child) {
      await killProcessTree(this.child).catch(() => {});
      this.child = null;
    }
  }
}

export const sharedReaClient = new ReaMcpClient();

export async function runReaDoctor({ client = 'antigravity', timeoutMs = 15000 } = {}) {
  const entrypoint = await resolveReaEntrypoint();
  if (!entrypoint) {
    return { ok: false, error: 'REA executable not found.' };
  }
  const args = [...entrypoint.args, 'doctor', '--client', client, '--json'];
  const { stdout } = await execFileAsync(entrypoint.command, args, {
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 1024 * 1024 * 4,
    env: { ...process.env, ...(entrypoint.env || {}) },
  });
  const cleaned = String(stdout || '').replace(/^\uFEFF/, '').trim();
  const parsed = JSON.parse(cleaned);
  return { ok: true, report: parsed };
}

export async function getReaStatus({ forceRefresh = false } = {}) {
  if (!forceRefresh && reaStatusCache && Date.now() - reaStatusAt < REA_STATUS_TTL_MS) {
    return reaStatusCache;
  }
  if (!forceRefresh && reaStatusPromise) {
    return reaStatusPromise;
  }

  const probe = async () => {
    const checkedAt = new Date().toISOString();
    const entrypoint = await resolveReaEntrypoint();
    if (!entrypoint) {
      const offline = {
        connected: false,
        installed: false,
        version: null,
        skillVersion: null,
        totalTools: 0,
        availableWebTools: [],
        registrations: [],
        doctorHealthy: false,
        entrypointSource: null,
        error: 'REA (rea-agents) was not found. Run `npx rea-agents@latest setup` to install.',
        checkedAt,
      };
      reaStatusCache = offline;
      reaStatusAt = Date.now();
      return offline;
    }

    try {
      await sharedReaClient.ensureConnected(25000);
      const [toolsListRes, doctorRes] = await Promise.all([
        sharedReaClient.rpc('tools/list', {}, 15000),
        runReaDoctor({ client: 'antigravity', timeoutMs: 20000 }).catch((err) => ({
          ok: false,
          error: err?.message || 'Doctor failed',
        })),
      ]);

      // Pre-warm REA's deferred runtime in background so first web inspection runs fast
      void sharedReaClient.ensureWarmedUp(55000).catch(() => {});

      const listedTools = Array.isArray(toolsListRes?.tools) ? toolsListRes.tools : [];
      const availableNames = new Set(listedTools.map((t) => t?.name).filter(Boolean));
      const availableWebTools = REA_EXPECTED_TOOLS.filter((name) => availableNames.has(name));
      const registrations = (doctorRes.ok ? doctorRes.report?.identity?.registrations : []) || [];
      let pkgMeta = null;
      try {
        const scriptPath = entrypoint.args[0] || '';
        if (scriptPath) {
          const pkgRaw = await fs.readFile(path.resolve(path.dirname(scriptPath), '..', 'package.json'), 'utf8');
          pkgMeta = JSON.parse(pkgRaw);
        }
      } catch {
        pkgMeta = null;
      }

      const status = {
        connected: true,
        installed: true,
        packageName: pkgMeta?.name || sharedReaClient.serverInfo?.name || 'rea-agents',
        version: sharedReaClient.serverInfo?.version || pkgMeta?.version || 'unknown',
        skillVersion: doctorRes.report?.identity?.skill?.installed_version || null,
        totalTools: listedTools.length || availableNames.size,
        totalCliCommands: 0,
        availableWebTools,
        registrations: registrations
          .filter((r) => ['antigravity', 'claude_code', 'gemini_cli', 'codex', 'copilot_cli'].includes(r.client))
          .map((r) => ({ client: r.client, state: r.state, configPath: r.config_path })),
        doctorHealthy: Boolean(doctorRes.ok && doctorRes.report?.healthy),
        entrypointSource: entrypoint.source,
        commandPath: entrypoint.args[0] || entrypoint.command,
        error: null,
        checkedAt,
      };
      reaStatusCache = status;
      reaStatusAt = Date.now();
      return status;
    } catch (err) {
      const failed = {
        connected: false,
        installed: true,
        version: null,
        skillVersion: null,
        totalTools: 0,
        availableWebTools: [],
        registrations: [],
        doctorHealthy: false,
        entrypointSource: entrypoint.source,
        commandPath: entrypoint.args[0] || entrypoint.command,
        error: err?.message || 'Could not connect to REA MCP server.',
        checkedAt,
      };
      reaStatusCache = failed;
      reaStatusAt = Date.now();
      return failed;
    }
  };

  reaStatusPromise = probe();
  try {
    return await reaStatusPromise;
  } finally {
    reaStatusPromise = null;
  }
}

export async function inspectCdpTargetWithRea({ cdpEndpoint, targetUrl, logs = [] }) {
  const startedAtPerf = performance.now();
  const evidenceIds = [];
  const toolsUsed = [];
  const limitations = [];
  let targetSummary = null;
  let pageInspection = null;
  let bundleAnalysis = null;
  let webMcpTools = [];

  try {
    const parsedUrl = new URL(targetUrl);
    const origin = parsedUrl.origin;

    await sharedReaClient.ensureWarmedUp(50000).catch(() => {});

    const listResp = await sharedReaClient.callTool(
      'list_browser_targets',
      { cdp_endpoint: cdpEndpoint, discovery_timeout_ms: 8000 },
      25000
    );
    toolsUsed.push('list_browser_targets');
    if (listResp?.evidence_id) evidenceIds.push(listResp.evidence_id);

    const targets = listResp?.normalized_result?.targets || [];
    const matchedTarget =
      targets.find((t) => t.url && t.url.startsWith(origin)) ||
      targets.find((t) => t.type === 'page' && t.url && !t.url.startsWith('about:')) ||
      targets[0];

    if (!matchedTarget?.target_id) {
      throw new Error('REA list_browser_targets found no active page target on CDP endpoint.');
    }
    targetSummary = {
      targetId: matchedTarget.target_id,
      url: matchedTarget.url,
      title: matchedTarget.title || '',
    };
    logs.push(
      `[${new Date().toISOString()}] REA list_browser_targets -> target ${matchedTarget.target_id} (${matchedTarget.url})`
    );

    // Run REA passive web inspection + WebMCP discovery + bundle analysis
    const [pageRes, bundleRes, webMcpRes] = await Promise.allSettled([
      sharedReaClient.callTool(
        'inspect_web_page',
        {
          cdp_endpoint: cdpEndpoint,
          target_id: matchedTarget.target_id,
          allowed_origins: [origin],
          include_accessibility_text: true,
          include_console_text: true,
          include_storage_keys: true,
          include_storage_fingerprints: true,
          include_json_body_shapes: true,
          observation_ms: 300,
          command_timeout_ms: 15000,
        },
        20000
      ),
      sharedReaClient.callTool(
        'analyze_web_bundle',
        {
          cdp_endpoint: cdpEndpoint,
          target_id: matchedTarget.target_id,
          allowed_origins: [origin],
          detail: 'summary',
          view: { kind: 'web-bundle', collection: 'endpoints' },
          analysis_timeout_ms: 12000,
          command_timeout_ms: 15000,
        },
        22000
      ),
      sharedReaClient.callTool(
        'discover_webmcp_tools',
        {
          cdp_endpoint: cdpEndpoint,
          target_id: matchedTarget.target_id,
          allowed_origins: [origin],
          observation_ms: 150,
          command_timeout_ms: 10000,
        },
        15000
      ),
    ]);

    if (pageRes.status === 'fulfilled' && pageRes.value) {
      toolsUsed.push('inspect_web_page');
      const v = pageRes.value;
      if (v.evidence_id) evidenceIds.push(v.evidence_id);
      const nr = v.normalized_result || {};
      const dom = nr.dom || {};
      const a11y = nr.accessibility || {};
      const rawA11yNodes = Array.isArray(a11y.nodes) ? a11y.nodes : [];
      const meaningfulA11y = rawA11yNodes
        .filter((n) => !n?.ignored && n?.role && n.role !== 'none' && n.role !== 'StaticText' && (n?.name || ['textbox', 'button', 'link', 'combobox', 'checkbox', 'radio', 'form', 'heading'].includes(n.role)))
        .slice(0, 40)
        .map((n) => {
          const stateNotes = Array.isArray(n.states)
            ? n.states
                .filter((st) => st?.name === 'required' || (st?.name === 'editable' && st?.value))
                .map((st) => st.name)
            : [];
          return `${n.role}${n.name ? `: "${n.name}"` : ''}${stateNotes.length ? ` [${stateNotes.join(',')}]` : ''}`;
        });

      const netList = Array.isArray(nr.network?.requests)
        ? nr.network.requests
        : Array.isArray(nr.network_requests)
          ? nr.network_requests
          : [];
      const consoleList = Array.isArray(nr.console?.events)
        ? nr.console.events
        : Array.isArray(nr.console_events)
          ? nr.console_events
          : [];
      const domUrls = Array.isArray(nr.metadata?.dom_urls)
        ? nr.metadata.dom_urls.slice(0, 20).map((d) => `${d.attribute || 'url'}: ${d.url}`)
        : [];
      const storageRaw = nr.storage || nr.storage_inventory || {};
      const storageKeys = [];
      if (Array.isArray(storageRaw.keys)) {
        for (const k of storageRaw.keys.slice(0, 30)) {
          storageKeys.push(typeof k === 'string' ? k : `${k.area || k.storage || 'storage'}:${k.key || k.name || ''}`);
        }
      } else {
        for (const area of ['local_storage', 'session_storage', 'localStorage', 'sessionStorage', 'cookies']) {
          const items = storageRaw[area];
          if (Array.isArray(items)) {
            for (const k of items.slice(0, 15)) {
              storageKeys.push(`${area}:${typeof k === 'string' ? k : k.key || k.name || ''}`);
            }
          }
        }
      }

      pageInspection = {
        evidenceId: v.evidence_id || null,
        title: nr.target?.title || '',
        url: nr.target?.url || targetUrl,
        origin: nr.target?.origin || origin,
        browserProduct: nr.browser?.product || '',
        domNodeCount: dom.total_nodes ?? dom.node_count ?? dom.element_count ?? null,
        accessibilityNodeCount: a11y.total_nodes ?? a11y.node_count ?? rawA11yNodes.length,
        accessibilityPreview: meaningfulA11y,
        domUrls,
        storageKeys: Array.from(new Set(storageKeys.filter(Boolean))).slice(0, 30),
        networkRequestCount: netList.length,
        networkRequests: netList.slice(0, 20).map((r) => ({
          method: r.method || 'GET',
          url: r.url || '',
          status: r.status ?? null,
          resourceType: r.resource_type || r.type || '',
        })),
        consoleEventCount: consoleList.length,
        completenessStatus: nr.completeness?.status || null,
      };
      if (Array.isArray(nr.completeness?.conditions)) {
        limitations.push(...nr.completeness.conditions);
      }
      logs.push(
        `[${new Date().toISOString()}] REA inspect_web_page -> ${pageInspection.evidenceId || 'ok'} (dom=${pageInspection.domNodeCount ?? 'n/a'}, a11y=${pageInspection.accessibilityNodeCount ?? 'n/a'}, net=${pageInspection.networkRequestCount}, domUrls=${domUrls.length})`
      );
    } else if (pageRes.status === 'rejected') {
      limitations.push(`inspect_web_page: ${pageRes.reason?.message || 'failed'}`);
    }

    if (bundleRes.status === 'fulfilled' && bundleRes.value) {
      toolsUsed.push('analyze_web_bundle');
      const b = bundleRes.value;
      if (b.evidence_id) evidenceIds.push(b.evidence_id);
      const bnr = b.normalized_result || {};
      const items = bnr.items || bnr.view?.items || bnr.endpoints || [];
      bundleAnalysis = {
        evidenceId: b.evidence_id || null,
        endpointCandidates: Array.isArray(items)
          ? items
              .slice(0, 25)
              .map((it) => {
                const target = it?.value || it?.url || it?.path || it?.pattern;
                if (!target) return JSON.stringify(it);
                return it?.mechanism ? `${target} (${it.mechanism})` : String(target);
              })
          : [],
        routeCount: bnr.counts?.routes ?? bnr.summary?.route_count ?? null,
        scriptCount: bnr.completeness?.parsed_scripts ?? bnr.counts?.scripts ?? bnr.summary?.script_count ?? null,
      };
      logs.push(
        `[${new Date().toISOString()}] REA analyze_web_bundle -> ${bundleAnalysis.evidenceId || 'ok'} (${bundleAnalysis.endpointCandidates.length} endpoint candidate(s))`
      );
    } else if (bundleRes.status === 'rejected') {
      limitations.push(`analyze_web_bundle: ${bundleRes.reason?.message || 'skipped'}`);
    }

    if (webMcpRes.status === 'fulfilled' && webMcpRes.value) {
      toolsUsed.push('discover_webmcp_tools');
      const w = webMcpRes.value;
      if (w.evidence_id) evidenceIds.push(w.evidence_id);
      const tools = w.normalized_result?.tools || [];
      webMcpTools = Array.isArray(tools) ? tools.slice(0, 20) : [];
    }

    return {
      connected: true,
      durationMs: Math.round(performance.now() - startedAtPerf),
      toolsUsed,
      evidenceIds,
      targetSummary,
      pageInspection,
      bundleAnalysis,
      webMcpTools,
      limitations: Array.from(new Set(limitations)),
      error: null,
    };
  } catch (err) {
    const message = err?.message || 'REA CDP inspection failed.';
    logs.push(`[${new Date().toISOString()}] REA notice: ${message}`);
    return {
      connected: false,
      durationMs: Math.round(performance.now() - startedAtPerf),
      toolsUsed,
      evidenceIds,
      targetSummary,
      pageInspection,
      bundleAnalysis,
      webMcpTools,
      limitations: Array.from(new Set(limitations)),
      error: message,
    };
  }
}
