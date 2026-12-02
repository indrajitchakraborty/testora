import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  checkCommand,
  ensureDataDirs,
  resolveCommandPath,
} from './playwright-env.mjs';
import { killProcessTree } from './mcp-client.mjs';
import {
  getBridgeCallCount,
  getBridgeLastError,
  registerLlmBridgeSession,
  releaseLlmBridgeSession,
} from './llm-bridge.mjs';
import { ZERO_RETENTION_SYSTEM_DIRECTIVE } from './security-governance.mjs';

export const AI_AGENT_CATALOG = [
  {
    id: 'builtin-llm',
    name: 'Built-in Planner / LLM',
    command: null,
    kind: 'builtin',
    description: 'Uses your configured Testora LLM provider (or deterministic parser fallback).',
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    command: 'claude',
    kind: 'cli',
    versionArgs: ['--version'],
    description: 'Anthropic Claude Code CLI routed through Testora’s active LLM provider.',
    buildInvocation: ({ prompt, systemPrompt, llmConfig, bridgeBase }) => {
      const args = [
        '-p',
        prompt,
        '--output-format',
        'text',
        '--strict-mcp-config',
        '--tools',
        '',
        '--max-turns',
        '1',
      ];
      if (systemPrompt) {
        args.push('--system-prompt', systemPrompt);
      }
      const env = {
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      };
      if (bridgeBase && llmConfig?.model) {
        const cliModelAlias = 'claude-sonnet-4-5';
        args.push('--model', cliModelAlias);
        env.ANTHROPIC_BASE_URL = bridgeBase;
        env.ANTHROPIC_API_KEY = 'testora-bridge';
        env.ANTHROPIC_AUTH_TOKEN = 'testora-bridge';
        env.ANTHROPIC_MODEL = cliModelAlias;
      }
      return { args, env };
    },
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    command: 'gemini',
    kind: 'cli',
    versionArgs: ['--version'],
    description: 'Google Gemini CLI routed through Testora’s active LLM provider.',
    buildInvocation: ({ prompt, llmConfig, bridgeBase }) => {
      const args = [
        '--skip-trust',
        '--allowed-mcp-server-names',
        'none',
        '-e',
        'none',
        '-p',
        prompt,
        '-o',
        'text',
      ];
      const env = {};
      if (bridgeBase && llmConfig?.model) {
        const geminiModelAlias = 'gemini-2.5-flash';
        args.push('--model', geminiModelAlias);
        env.GOOGLE_GEMINI_BASE_URL = bridgeBase;
        env.GEMINI_API_KEY = 'testora-bridge';
        env.GEMINI_MODEL = geminiModelAlias;
      }
      return { args, env };
    },
  },
  {
    id: 'codex-cli',
    name: 'OpenAI Codex CLI',
    command: 'codex',
    kind: 'cli',
    versionArgs: ['--version'],
    description: 'OpenAI Codex CLI routed through Testora’s active LLM provider.',
    buildInvocation: ({ prompt, llmConfig, bridgeBase, codexHome }) => {
      const args = ['exec', '--skip-git-repo-check', '--ephemeral'];
      const env = {
        CODEX_HOME: codexHome,
      };
      if (bridgeBase && llmConfig?.model) {
        args.push(
          '-c',
          'model_provider="testora"',
          '-c',
          'model_providers.testora.name="Testora Bridge"',
          '-c',
          `model_providers.testora.base_url="${bridgeBase}/v1"`,
          '-c',
          'model_providers.testora.wire_api="responses"',
          '-c',
          'model_providers.testora.env_key="OPENAI_API_KEY"',
          '-c',
          'model_providers.testora.supports_websockets=false',
          '-m',
          llmConfig.model
        );
        env.OPENAI_API_KEY = 'testora-bridge';
        env.OPENAI_BASE_URL = `${bridgeBase}/v1`;
      }
      args.push(prompt);
      return { args, env };
    },
  },
  {
    id: 'copilot-cli',
    name: 'GitHub Copilot CLI',
    command: 'copilot',
    kind: 'cli',
    versionArgs: ['--version'],
    description: 'GitHub Copilot CLI agent routed through Testora’s active LLM provider.',
    buildInvocation: ({ prompt, llmConfig, bridgeBase }) => {
      const args = [
        '--disable-builtin-mcps',
        '--no-auto-update',
        '--no-custom-instructions',
        '--allow-all',
        '-s',
        '-p',
        prompt,
      ];
      const env = {
        COPILOT_ALLOW_ALL: 'true',
      };
      if (bridgeBase && llmConfig?.model) {
        env.COPILOT_PROVIDER_BASE_URL = `${bridgeBase}/v1`;
        env.COPILOT_PROVIDER_TYPE = 'openai';
        env.COPILOT_PROVIDER_API_KEY = 'testora-bridge';
        env.COPILOT_MODEL = llmConfig.model;
      }
      return { args, env };
    },
  },
  {
    id: 'qwen-code',
    name: 'Qwen Code',
    command: 'qwen',
    kind: 'cli',
    versionArgs: ['--version'],
    description: 'Qwen Code CLI routed through Testora’s active LLM provider.',
    buildInvocation: ({ prompt, llmConfig, bridgeBase }) => {
      const args = ['--safe-mode', '-p', prompt, '-o', 'text'];
      const env = {};
      if (bridgeBase && llmConfig?.model) {
        args.unshift('--auth-type', 'openai', '--model', llmConfig.model);
        env.OPENAI_BASE_URL = `${bridgeBase}/v1`;
        env.OPENAI_API_KEY = 'testora-bridge';
        env.OPENAI_MODEL = llmConfig.model;
      }
      return { args, env };
    },
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    command: 'opencode',
    kind: 'cli',
    versionArgs: ['--version'],
    description: 'OpenCode CLI routed through Testora’s active LLM provider.',
    buildInvocation: ({ prompt, llmConfig, bridgeBase }) => {
      const args = ['run', '--pure'];
      const env = {};
      if (bridgeBase && llmConfig?.model) {
        const model = llmConfig.model;
        args.push('-m', `testora/${model}`);
        env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
          provider: {
            testora: {
              npm: '@ai-sdk/openai-compatible',
              options: {
                baseURL: `${bridgeBase}/v1`,
                apiKey: 'testora-bridge',
              },
              models: {
                [model]: { name: model },
              },
            },
          },
        });
      }
      args.push(prompt);
      return { args, env };
    },
  },
];

function stripAnsi(text = '') {
  return String(text).replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '').trim();
}

export async function resolveCliLaunch(cmd) {
  const exePath = await resolveCommandPath(cmd);
  if (!exePath) return null;

  if (process.platform === 'win32') {
    const candidates = [exePath];
    if (!/\.(exe|cmd|bat)$/i.test(exePath)) {
      candidates.unshift(`${exePath}.exe`, `${exePath}.cmd`);
    }
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        if (/\.(cmd|bat)$/i.test(candidate)) {
          const content = await fs.readFile(candidate, 'utf8');
          const dp0 = path.dirname(candidate);
          const jsMatch = content.match(/"%dp0%\\([^"]+\.js)"/i);
          if (jsMatch) {
            const targetJs = path.join(dp0, jsMatch[1]);
            await fs.access(targetJs);
            return {
              executablePath: candidate,
              command: process.execPath,
              prefixArgs: [targetJs],
            };
          }
          const exeMatch = content.match(/"%dp0%\\([^"]+\.exe)"/i);
          if (exeMatch) {
            const targetExe = path.join(dp0, exeMatch[1]);
            await fs.access(targetExe);
            return {
              executablePath: candidate,
              command: targetExe,
              prefixArgs: [],
            };
          }
        }
        return {
          executablePath: candidate,
          command: candidate,
          prefixArgs: [],
        };
      } catch {
        // continue
      }
    }
  }

  return {
    executablePath: exePath,
    command: exePath,
    prefixArgs: [],
  };
}

export async function inspectAvailableAiAgents(llmConfig = null) {
  const results = [];
  for (const entry of AI_AGENT_CATALOG) {
    if (entry.kind === 'builtin') {
      const hasModel = Boolean(llmConfig?.model?.trim());
      results.push({
        id: entry.id,
        name: entry.name,
        command: null,
        kind: 'builtin',
        installed: true,
        version: hasModel ? `${llmConfig.providerId}: ${llmConfig.model}` : 'Deterministic + LLM',
        executablePath: null,
        description: entry.description,
      });
      continue;
    }

    const exePath = await resolveCommandPath(entry.command);
    let version = null;
    if (exePath) {
      const versionRes = await checkCommand(entry.command, entry.versionArgs || ['--version'], 10000);
      if (versionRes.ok) {
        version = stripAnsi(versionRes.output).split(/\r?\n/).find(Boolean) || 'Installed';
      }
    }

    results.push({
      id: entry.id,
      name: entry.name,
      command: entry.command,
      kind: 'cli',
      installed: Boolean(exePath),
      version,
      executablePath: exePath || null,
      description: entry.description,
    });
  }

  return {
    agents: results,
    checkedAt: new Date().toISOString(),
  };
}

export async function runAiCliAgent({
  agentId,
  systemPrompt,
  userPrompt,
  llmConfig = null,
  jsonMode = false,
  zeroRetention = true,
  serverPort = Number(process.env.PORT || 4173),
  timeoutMs = 60000,
}) {
  const agent = AI_AGENT_CATALOG.find((a) => a.id === agentId);
  if (!agent || agent.kind !== 'cli') {
    throw new Error(`Unknown CLI agent "${agentId}".`);
  }

  const launch = await resolveCliLaunch(agent.command);
  if (!launch) {
    throw new Error(
      `${agent.name} ("${agent.command}") is not installed or not found on PATH.`
    );
  }

  await ensureDataDirs();
  // Isolate per-invocation agent cwd and Codex home in OS temp outside OneDrive/git repo so concurrent CLIs never contend
  const runToken = crypto.randomUUID().slice(0, 8);
  const runSandboxDir = path.join(os.tmpdir(), `testora-agent-${runToken}`);
  const agentCwd = path.join(runSandboxDir, 'cwd');
  const codexHome = path.join(runSandboxDir, 'codex');
  await fs.mkdir(agentCwd, { recursive: true });
  await fs.mkdir(codexHome, { recursive: true });
  const effectiveTimeout = Math.max(10000, Math.min(Number(timeoutMs) || 60000, 120000));

  const effectiveSystemPrompt = zeroRetention
    ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n${systemPrompt || ''}`.trim()
    : systemPrompt;

  const hasAppLlm = Boolean(llmConfig?.model?.trim());
  const bridgeId = hasAppLlm
    ? registerLlmBridgeSession(llmConfig, {
        ttlMs: effectiveTimeout + 15000,
        systemPromptOverride: effectiveSystemPrompt || '',
        userPromptOverride: userPrompt || '',
        jsonMode,
        zeroRetention,
      })
    : null;
  const bridgeBase = bridgeId ? `http://127.0.0.1:${serverPort}/api/llm-bridge/${bridgeId}` : null;

  const combinedPrompt = effectiveSystemPrompt
    ? `${effectiveSystemPrompt}\n\n${userPrompt}`
    : userPrompt;
  const invocation = agent.buildInvocation({
    prompt: agent.id === 'claude-code' ? userPrompt : combinedPrompt,
    systemPrompt: effectiveSystemPrompt,
    llmConfig,
    bridgeBase,
    codexHome,
  });
  const args = [...launch.prefixArgs, ...invocation.args];

  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(launch.command, args, {
        cwd: agentCwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true,
        env: {
          ...process.env,
          ...(invocation.env || {}),
          DO_NOT_TRACK: '1',
          NO_TELEMETRY: '1',
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
          GEMINI_TELEMETRY_ENABLED: 'false',
          OPENCODE_DISABLE_TELEMETRY: '1',
          NO_COLOR: '1',
          FORCE_COLOR: '0',
        },
      });
      // Explicitly close stdin so CLIs like Codex don't stall reading additional input from stdin on Windows
      child.stdin.end();

      let stdout = '';
      let stderr = '';
      let settled = false;

      const timer = setTimeout(async () => {
        if (settled) return;
        settled = true;
        await killProcessTree(child);
        const bridgeErr = getBridgeLastError(bridgeId);
        const detail = bridgeErr
          ? `Upstream LLM error: ${bridgeErr}`
          : stripAnsi(stderr || stdout).slice(0, 300);
        reject(
          new Error(
            `${agent.name} timed out after ${effectiveTimeout}ms.${detail ? ` (${detail})` : ''}`
          )
        );
      }, effectiveTimeout);

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Failed to launch ${agent.name}: ${err.message}`));
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const cleanOut = stripAnsi(stdout);
        const cleanErr = stripAnsi(stderr);
        const bridgeCalls = getBridgeCallCount(bridgeId);
        if (code !== 0) {
          const bridgeErr = getBridgeLastError(bridgeId);
          const msg = bridgeErr
            ? `Upstream LLM error: ${bridgeErr}`
            : cleanOut || cleanErr || `${agent.name} exited with code ${code}.`;
          reject(new Error(`${agent.name}: ${msg.slice(0, 400)}`));
          return;
        }
        resolve({
          output: cleanOut || cleanErr,
          agent,
          bridgeCalls,
          llmModel: llmConfig?.model || null,
          llmProvider: llmConfig?.providerId || null,
        });
      });
    });
  } finally {
    releaseLlmBridgeSession(bridgeId);
    await fs.rm(runSandboxDir, { recursive: true, force: true }).catch(() => {});
  }
}
