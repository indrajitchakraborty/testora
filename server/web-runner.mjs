import path from 'node:path';
import { isSelectorLike } from './mcp-client.mjs';
import { resolveBrowserExecutable } from './playwright-env.mjs';
import { saveStepScreenshotFile } from './report-generator.mjs';
import { runAiCliAgent } from './ai-agents.mjs';
import { buildAssertionLabel, matchAssertionValue } from './assertion-utils.mjs';
import { ZERO_RETENTION_SYSTEM_DIRECTIVE } from './security-governance.mjs';

const ACTION_VERB_PATTERN =
  '(?:open|visit|navigate|go\\s+to|go\\s+back|reload|refresh|search|serch|find|look\\s+up|enter|type|slowly\\s+type|fill|input|write|clear|click|double[-\\s]?click|right[-\\s]?click|tap|press|hit|select|choose|check|uncheck|toggle|hover|scroll|drag|accept|dismiss|resize|wait|verify|assert|check|expect|confirm|ensure)';

function splitInstructionLines(raw) {
  const stepSplitRegex = new RegExp(
    `(?:\\r?\\n+|;+|(?<!["']),\\s*(?=(?:and\\s+)?${ACTION_VERB_PATTERN}\\b)|\\s+and\\s+then\\s+|\\s+then\\s+|\\s+and\\s+(?=${ACTION_VERB_PATTERN}\\b))`,
    'i'
  );
  return raw
    .split(stepSplitRegex)
    .map((s) => s.replace(/^(?:step\s+\d+[:.)]\s*|\d+[.)]\s*|[-*•]\s+)/i, '').trim())
    .filter(Boolean);
}

export function parseWebStepsDeterministic(instructions, baseUrl) {
  const raw = (instructions || '').trim();
  if (!raw) {
    return [
      { stepNumber: 1, action: `Navigate to ${baseUrl}`, kind: 'navigate', url: baseUrl },
      {
        stepNumber: 2,
        action: 'Verify page loads without errors',
        kind: 'verify',
        text: '',
        expected: 'Page loads with HTTP < 400',
      },
    ];
  }

  const lines = splitInstructionLines(raw);

  const parsed = lines.map((line, index) => {
    const stepNumber = index + 1;
    const lower = line.toLowerCase();
    const quoted = [...line.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
    const urlMatch = line.match(/https?:\/\/[^\s"']+/i);

    // Reload / Refresh
    if (/^(reload|refresh)\b/i.test(lower)) {
      return { stepNumber, action: line, kind: 'reload' };
    }

    // Go back
    if (/^(?:go\s+back|navigate\s+back|back)\b/i.test(lower)) {
      return { stepNumber, action: line, kind: 'go_back' };
    }

    // Navigation at ANY step
    if (
      /^(open|visit|navigate(?:\s+to)?|go\s+to|load)\b/i.test(lower) &&
      (urlMatch || index === 0 || /\b(website|homepage|home\s+page|page|url)\b/i.test(lower))
    ) {
      const targetUrl = urlMatch ? urlMatch[0] : baseUrl;
      if (!urlMatch && index > 0 && !/\b(website|homepage|home\s+page)\b/i.test(lower)) {
        const linkTarget =
          quoted[0] ||
          line
            .replace(/^(?:navigate|go)\s+to\s+(?:the\s+)?/i, '')
            .replace(/\s+page$/i, '')
            .trim();
        return { stepNumber, action: line, kind: 'click', target: linkTarget };
      }
      return {
        stepNumber,
        action: line,
        kind: 'navigate',
        url: targetUrl,
      };
    }

    if (urlMatch && index === 0) {
      return { stepNumber, action: line, kind: 'navigate', url: urlMatch[0] };
    }

    // Dialog handling
    if (/^(accept|dismiss)\s+(?:the\s+)?(?:alert|confirm|prompt|dialog)\b/i.test(lower)) {
      return {
        stepNumber,
        action: line,
        kind: 'dialog',
        accept: !/^dismiss/i.test(lower),
        value: quoted[0] || '',
      };
    }

    // Search
    if (/^(?:search|serch|look\s+up|find)\b/i.test(lower)) {
      const query =
        quoted[0] ||
        line.replace(/^(?:search|serch|look\s+up|find)\s+(?:for\s+)?/i, '').trim();
      return { stepNumber, action: line, kind: 'search', value: query };
    }

    // Clear input
    if (/^clear\b/i.test(lower)) {
      const target =
        quoted[0] ||
        line.replace(/^clear\s+(?:the\s+)?/i, '').replace(/\s+(?:field|input|textbox)$/i, '').trim();
      return { stepNumber, action: line, kind: 'clear', target: target || 'input' };
    }

    // Slowly type (for autocomplete / keystroke-sensitive inputs)
    if (/^slowly\s+type\b/i.test(lower)) {
      const value = quoted[0] || '';
      let target = quoted[1] || '';
      if (!target) {
        const m = line.match(/(?:in|into|for|on)\s+(?:the\s+)?(.+)$/i);
        if (m) target = m[1].replace(/["']/g, '').trim();
      }
      return { stepNumber, action: line, kind: 'type', target: target || 'input', value };
    }

    // Fill / Type
    if (/^(enter|type|fill|input|write|set)\b/i.test(lower)) {
      let value = '';
      let target = '';
      // Pattern A: Fill/Set "<target>" with/to/as "<value>"
      const fillWithQuoted = line.match(
        /^(?:fill|set|input|enter|type|write)\s+(?:in\s+|into\s+)?(?:the\s+)?["']([^"']+)["']\s+(?:with|as|to|=)\s+["']([^"']*)["']/i
      );
      // Pattern B: Enter/Type "<value>" into/in "<target>"
      const typeIntoQuoted = line.match(
        /^(?:enter|type|fill|input|write)\s+["']([^"']*)["']\s+(?:in|into|for|on)\s+(?:the\s+)?["']([^"']+)["']/i
      );
      // Pattern C: Fill/Set <unquoted target> with "<value>"
      const fillUnquotedWith = line.match(
        /^(?:fill|set|enter|type|input|write)\s+(?:the\s+)?([a-zA-Z0-9_.\s-]{2,40}?)\s+(?:with|as|to|=)\s+(?:["']([^"']*)["']|(\S+))$/i
      );

      if (fillWithQuoted) {
        target = fillWithQuoted[1];
        value = fillWithQuoted[2];
      } else if (typeIntoQuoted) {
        value = typeIntoQuoted[1];
        target = typeIntoQuoted[2];
      } else if (fillUnquotedWith) {
        target = fillUnquotedWith[1].trim();
        value = fillUnquotedWith[2] ?? fillUnquotedWith[3] ?? '';
      } else {
        value = quoted[0] || '';
        target = quoted[1] || '';
        if (!value) {
          const m = line.match(
            /(?:enter|type|fill|input|write|set)\s+(?:the\s+)?([^\s]+)(?:\s+(?:in|into|to|on)\s+(.+))?$/i
          );
          if (m) {
            value = m[1];
            target = target || m[2] || '';
          }
        } else if (!target) {
          const m = line.match(/(?:in|into|for|on)\s+(?:the\s+)?(.+)$/i);
          if (m) target = m[1].replace(/["']/g, '').trim();
        }
      }
      return {
        stepNumber,
        action: line,
        kind: 'fill',
        target: target || 'input',
        value,
      };
    }

    // Check / Uncheck / Toggle checkbox or switch
    if (/^(check|uncheck|toggle)\b/i.test(lower) && !/\b(text|url|title|page|error|console)\b/i.test(lower)) {
      const target =
        quoted[0] ||
        line
          .replace(/^(check|uncheck|toggle)\s+(?:the\s+)?/i, '')
          .replace(/\s+(?:checkbox|radio|switch|toggle|box)$/i, '')
          .trim();
      return {
        stepNumber,
        action: line,
        kind: /^uncheck/i.test(lower) ? 'uncheck' : 'check',
        target,
      };
    }

    // Select dropdown
    if (/^(?:select|choose)\b/i.test(lower) && quoted.length >= 1) {
      const val = quoted[0];
      const target =
        quoted[1] ||
        line
          .replace(/^(?:select|choose)\s+["'][^"']+["']\s*(?:from|in)?\s*(?:the\s+)?/i, '')
          .trim();
      if (target) {
        return { stepNumber, action: line, kind: 'select', target, value: val };
      }
    }

    // Drag and drop
    if (/^drag\b/i.test(lower) && quoted.length >= 2) {
      return {
        stepNumber,
        action: line,
        kind: 'drag_and_drop',
        target: quoted[0],
        value: quoted[1],
      };
    }

    // Scroll
    if (/^scroll\b/i.test(lower)) {
      const direction = /\b(top|up)\b/i.test(lower)
        ? /\btop\b/i.test(lower)
          ? 'top'
          : 'up'
        : /\bbottom\b/i.test(lower)
          ? 'bottom'
          : 'down';
      const target =
        quoted[0] ||
        (/\bto\b/i.test(lower) && !/\bto\s+(?:the\s+)?(top|bottom)\b/i.test(lower)
          ? line.replace(/^scroll\s+(?:to\s+)?(?:the\s+)?/i, '').trim()
          : '');
      return { stepNumber, action: line, kind: 'scroll', value: direction, target };
    }

    // Press key
    if (/^(press|hit)\b/i.test(lower)) {
      const key =
        quoted[0] ||
        line
          .replace(/^(press|hit)\s+(?:the\s+)?/i, '')
          .replace(/\s+key$/i, '')
          .trim() ||
        'Enter';
      return { stepNumber, action: line, kind: 'press', value: key };
    }

    // Resize viewport
    if (/^resize\b/i.test(lower)) {
      const m = line.match(/(\d{3,4})\s*[x×,\s]\s*(\d{3,4})/i);
      return {
        stepNumber,
        action: line,
        kind: 'resize',
        width: m ? Number(m[1]) : 1280,
        height: m ? Number(m[2]) : 720,
      };
    }

    // Double-click / Right-click
    if (/^(?:double[-\s]?click|dblclick)\b/i.test(lower)) {
      const target =
        quoted[0] ||
        line.replace(/^(?:double[-\s]?click|dblclick)\s+(?:on\s+)?(?:the\s+)?/i, '').trim();
      return { stepNumber, action: line, kind: 'dblclick', target };
    }
    if (/^(?:right[-\s]?click|context[-\s]?click)\b/i.test(lower)) {
      const target =
        quoted[0] ||
        line.replace(/^(?:right[-\s]?click|context[-\s]?click)\s+(?:on\s+)?(?:the\s+)?/i, '').trim();
      return { stepNumber, action: line, kind: 'right_click', target };
    }

    // Hover
    if (/^hover\b/i.test(lower)) {
      const target =
        quoted[0] || line.replace(/^hover\s+(?:over\s+)?(?:the\s+)?/i, '').trim();
      return { stepNumber, action: line, kind: 'hover', target };
    }

    // Click / Tap / Submit
    if (/^(click|submit|tap|select|choose|open)\b/i.test(lower)) {
      const target =
        quoted[0] ||
        line
          .replace(/^(click|tap|submit|select|choose|open)\s+(?:on\s+)?(?:the\s+)?/i, '')
          .replace(/\s+(button|link|tab|menu|card)$/i, '')
          .trim();
      return { stepNumber, action: line, kind: 'click', target };
    }

    // Wait
    if (/^wait\b/i.test(lower)) {
      const msMatch = line.match(/(\d+)\s*(ms|s|sec|seconds?)\b/i);
      if (msMatch && !quoted[0]) {
        const ms = msMatch[2].toLowerCase().startsWith('s')
          ? Number(msMatch[1]) * 1000
          : Number(msMatch[1]);
        return { stepNumber, action: line, kind: 'wait', durationMs: Math.min(ms, 15000) };
      }
      const hidden = /\b(disappear|hidden|gone|not\s+visible|vanish)\b/i.test(lower);
      const target =
        quoted[0] ||
        line
          .replace(/^wait\s+(?:for\s+)?(?:the\s+)?/i, '')
          .replace(/\s+to\s+(?:appear|load|be\s+visible|disappear|hide|vanish)$/i, '')
          .trim();
      return { stepNumber, action: line, kind: 'wait', durationMs: 1000, target, hidden };
    }

    // Verify / Assert
    if (/^(verify|assert|check|expect|confirm|ensure)\b/i.test(lower)) {
      if (/\bno\s+(?:browser\s+)?(?:console|page|js|javascript)\s+errors?\b/i.test(lower)) {
        return {
          stepNumber,
          action: line,
          kind: 'verify',
          checkNoConsoleErrors: true,
          text: '',
          expected: '0 console/page errors',
        };
      }
      const negate = /\b(?:not\s+(?:visible|displayed|present|shown|found)|does\s+not\s+(?:contain|include|exist|show)|absent|hidden|no\s+longer)\b/i.test(
        lower
      );
      let text =
        quoted[0] ||
        line
          .replace(/^(verify|assert|check|expect|confirm|ensure)\s+(?:that\s+)?(?:the\s+)?/i, '')
          .replace(
            /\s+(?:is\s+not\s+displayed|is\s+not\s+visible|is\s+displayed|is\s+visible|appears?|exists?|is\s+present|is\s+shown|is\s+hidden|is\s+absent)$/i,
            ''
          )
          .replace(/[.]+$/, '')
          .trim();
      if (!quoted[0] && text.split(/\s+/).length > 4) {
        const stopWords = new Set([
          'the', 'a', 'an', 'and', 'or', 'that', 'this', 'with', 'from', 'for', 'into', 'onto',
          'visible', 'main', 'page', 'heading', 'title', 'url', 'section', 'guide', 'content',
          'syntax', 'documentation', 'code', 'snippets', 'snippet', 'text', 'element', 'display',
          'displays', 'displayed', 'show', 'shows', 'shown', 'contain', 'contains', 'update',
          'updates', 'updated', 'getting', 'started', 'still', 'now', 'currently', 'properly',
          'correctly', 'successfully', 'present', 'exists', 'is', 'are', 'be', 'has', 'have',
          'not', 'absent', 'hidden',
        ]);
        const tokens = text
          .split(/\s+/)
          .map((w) => w.replace(/[^a-zA-Z0-9.#/_-]/g, ''))
          .filter(Boolean);
        const proper = tokens.filter(
          (w) => /^[A-Z][a-zA-Z0-9.+#_-]{1,}$/.test(w) && !stopWords.has(w.toLowerCase())
        );
        const meaningful = tokens.filter(
          (w) => w.length >= 3 && !stopWords.has(w.toLowerCase())
        );
        text = proper[0] || meaningful.slice(0, 2).join(' ') || text;
      }
      const checkUrl = /\burl\b/i.test(lower);
      const checkTitle = /\btitle\b/i.test(lower);
      return {
        stepNumber,
        action: line,
        kind: 'verify',
        text,
        negate,
        checkUrl,
        checkTitle,
        expected: checkUrl
          ? `URL ${negate ? 'does not contain' : 'contains'} "${text}"`
          : checkTitle
            ? `Title ${negate ? 'does not contain' : 'contains'} "${text}"`
            : text
              ? `${negate ? 'Absent' : 'Visible'}: "${text}"`
              : 'Page loaded without HTTP error',
      };
    }

    return {
      stepNumber,
      action: line,
      kind: 'click',
      target: quoted[0] || line,
    };
  });

  return normalizePlannedSteps(parsed, baseUrl);
}

export function normalizePlannedSteps(steps, baseUrl) {
  const list = Array.isArray(steps) ? [...steps] : [];
  if (list.length === 0) {
    return [
      { stepNumber: 1, action: `Navigate to ${baseUrl}`, kind: 'navigate', url: baseUrl },
      { stepNumber: 2, action: 'Verify page loads', kind: 'verify', text: '' },
    ];
  }

  // Ensure initial navigation if first step isn't navigate
  if (list[0].kind !== 'navigate' && baseUrl) {
    list.unshift({
      stepNumber: 1,
      action: `Navigate to ${baseUrl}`,
      kind: 'navigate',
      url: baseUrl,
    });
  }

  // Deduplicate redundant consecutive navigate steps to the exact same URL
  const deduped = [];
  for (const s of list) {
    const prev = deduped[deduped.length - 1];
    const normUrl = (u) => String(u || '').replace(/\/+$/, '').toLowerCase();
    if (prev && prev.kind === 'navigate' && s.kind === 'navigate' && normUrl(prev.url) === normUrl(s.url)) {
      continue;
    }
    deduped.push({ ...s, stepNumber: deduped.length + 1 });
  }
  return deduped;
}

export async function planWebSteps({
  instructions,
  assertions = [],
  baseUrl,
  llmConfig,
  selectedSkill,
  engine = 'playwright-cli',
  browser = 'Chromium',
  executionMode = 'Headless',
  timeoutMs = 15000,
  maxRetries = 2,
  mcpServerName = '',
  mcpTools = [],
  aiAgentId = 'builtin-llm',
  inspectionContext = '',
  governanceSession = null,
  governancePolicy = null,
  isLlmReady,
  callLlmChat,
  extractJsonArray,
}) {
  const safeInstructionsForAi = governanceSession
    ? governanceSession.sanitizeForLlm(instructions || '')
    : instructions || '';
  const safeBaseUrlForAi = governanceSession
    ? governanceSession.sanitizeForLlm(baseUrl || '')
    : baseUrl || '';
  const safeInspectionForAi = governanceSession
    ? governanceSession.sanitizeForLlm(inspectionContext || '')
    : inspectionContext || '';

  const finalizePlanResult = (rawSteps, meta = {}) => {
    const normalized = normalizePlannedSteps(rawSteps, safeBaseUrlForAi);
    const runtimeSteps = governanceSession
      ? normalized.map((s) => governanceSession.rehydrateStepForRuntime(s))
      : normalized.map((s) => ({ ...s }));
    const displaySteps = governanceSession
      ? normalized.map((s) => governanceSession.maskStepForDisplay(s))
      : normalized;
    return {
      ...meta,
      steps: displaySteps,
      runtimeSteps,
    };
  };

  const deterministic = parseWebStepsDeterministic(safeInstructionsForAi, safeBaseUrlForAi);
  if (!instructions?.trim()) {
    return finalizePlanResult(deterministic, {
      planner: 'deterministic',
      understanding: `Navigates directly to ${safeBaseUrlForAi} and verifies availability.`,
    });
  }

  const govDecision = governanceSession?.evaluateDecision?.();
  if (govDecision && !govDecision.allowed) {
    const err = new Error(govDecision.error || 'Blocked by Data Governance Policy.');
    err.code = govDecision.code || 'GOVERNANCE_BLOCKED';
    throw err;
  }

  const summarizePlan = (steps, sourceLabel) => {
    const safeSteps = governanceSession ? steps.map((s) => governanceSession.maskStepForDisplay(s)) : steps;
    return `Planned ${safeSteps.length} browser action(s) via ${sourceLabel}${
      safeInspectionForAi ? ' (grounded with Playwright DOM + REA evidence)' : ''
    }: ${safeSteps
      .slice(0, 5)
      .map((s) => s.action)
      .join(' -> ')}${safeSteps.length > 5 ? ` (+${safeSteps.length - 5} more)` : ''}`;
  };

  if (govDecision?.forceLocalDeterministic) {
    return finalizePlanResult(deterministic, {
      planner: 'deterministic',
      localFallbackUsed: true,
      understanding: summarizePlan(deterministic, 'Local-Only Governed Parser'),
    });
  }

  const skillGuide =
    engine === 'playwright-cli' && selectedSkill
      ? `\n\nSelected Execution Engine: Playwright CLI\nActive CLI Skill: ${selectedSkill.name} (${selectedSkill.source === 'custom' ? 'User Uploaded' : 'Default Installed'})\nSkill Guidelines:\n${selectedSkill.directives?.excerpt || selectedSkill.description || ''}`
      : '';
  const mcpGuide =
    engine === 'playwright-mcp'
      ? `\n\nSelected Execution Engine: Playwright MCP${mcpServerName ? ` (${mcpServerName})` : ''}${
          Array.isArray(mcpTools) && mcpTools.length > 0
            ? `\nAvailable MCP Server Tools (you may use standard kinds or {"kind":"mcp_tool","toolName":"...","toolArgs":{...}}):\n${mcpTools
                .map((t) => `- ${t.name}: ${t.description || ''}`.trim())
                .join('\n')}`
            : '\nNote: MCP tools will be dynamically discovered from the connected server at runtime.'
        }`
      : '';
  const enabledAssertions = (Array.isArray(assertions) ? assertions : []).filter((a) => a && a.enabled !== false);
  const assertionsGuide =
    enabledAssertions.length > 0
      ? `\nSeparate Configured Assertions (already executed after steps; do not duplicate unless explicitly part of mid-flow checks):\n${enabledAssertions
          .map((a) => {
            const safeTarget = governanceSession ? governanceSession.sanitizeForLlm(a.target || '') : a.target || '';
            const safeExp = governanceSession ? governanceSession.sanitizeForLlm(a.expected || '') : a.expected || '';
            return `- ${a.type}${safeTarget ? ` on "${safeTarget}"` : ''}: expected "${safeExp}"`;
          })
          .join('\n')}`
      : '';
  const settingsGuide = `\nSaved Application Settings: Browser=${browser}, Mode=${executionMode}, StepTimeout=${timeoutMs}ms, MaxRetries=${maxRetries}`;

  const inspectionGuide = safeInspectionForAi?.trim()
    ? `\n\nReal Inspected Website DOM & REA Evidence (use exact observed labels, placeholders, selectors, buttons, and links below — never invent unseen selectors or elements):\n${safeInspectionForAi.trim().slice(0, 5000)}`
    : '';
  const zeroRetention = governancePolicy?.zeroRetentionMode !== false;
  const zeroRetentionHeader = zeroRetention ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n` : '';
  const systemPrompt = `${zeroRetentionHeader}Convert natural-language web test instructions into a JSON array of browser actions.
Allowed kinds:
- {"kind":"navigate","action":"human description","url":"https://..."}
- {"kind":"reload","action":"human description"}
- {"kind":"go_back","action":"human description"}
- {"kind":"search","action":"human description","value":"query text"}
- {"kind":"click","action":"human description","target":"exact visible button/link text OR CSS selector"}
- {"kind":"dblclick","action":"human description","target":"element text OR CSS selector"}
- {"kind":"right_click","action":"human description","target":"element text OR CSS selector"}
- {"kind":"hover","action":"human description","target":"exact visible element text OR CSS selector"}
- {"kind":"fill","action":"human description","target":"input label/placeholder/name OR CSS selector","value":"text to type"}
- {"kind":"type","action":"human description","target":"input label/placeholder/name OR CSS selector","value":"text to type character-by-character"}
- {"kind":"clear","action":"human description","target":"input label/placeholder/name OR CSS selector"}
- {"kind":"select","action":"human description","target":"select label/name OR CSS selector","value":"option text or value"}
- {"kind":"check","action":"human description","target":"checkbox/radio/switch label OR CSS selector"}
- {"kind":"uncheck","action":"human description","target":"checkbox/switch label OR CSS selector"}
- {"kind":"press","action":"human description","value":"Enter"}
- {"kind":"scroll","action":"human description","value":"down|up|top|bottom","target":"optional element text or CSS selector"}
- {"kind":"drag_and_drop","action":"human description","target":"source text or selector","value":"destination text or selector"}
- {"kind":"dialog","action":"human description","accept":true,"value":"optional prompt text"}
- {"kind":"resize","action":"human description","width":1280,"height":720}
- {"kind":"wait","action":"human description","durationMs":1000,"target":"optional visible text or CSS selector","hidden":false}
- {"kind":"verify","action":"human description","text":"expected visible text (or URL/title substring)","checkUrl":false,"checkTitle":false,"negate":false,"checkNoConsoleErrors":false}
Rules:
1. Do not emit duplicate consecutive navigate steps to the same URL.
2. Prefer human-readable button/link/label names or data-testid/CSS selectors observed in the inspection evidence or explicitly given by the user.
3. For "wait", only set "target" to visible text or a real CSS selector; omit "target" for timed waits.
4. For "verify", "text" MUST be a short exact visible substring/keyword (1–4 words), NEVER a full descriptive English sentence. Set "checkUrl": true when verifying the URL, "checkTitle": true for page title, "negate": true for absence checks, and "checkNoConsoleErrors": true when checking for zero console errors.
5. For "verify" with "checkUrl": true, NEVER invent unquoted hyphenated URL slugs (such as "getting-started") that were not quoted in the instructions; extract an unambiguous keyword from the path/language/section (e.g. "java" or "docs").
6. Preserve any {{SEC_*}} or {{VAULT_*}} placeholders verbatim inside "value" or "url" fields; never alter, expand, or guess them.
7. Output ONLY the raw JSON array starting with [ and ending with ]. No prose, no explanation, no markdown fences.${settingsGuide}${skillGuide}${mcpGuide}${assertionsGuide}${inspectionGuide}`;
  const userPrompt = `Base URL: ${safeBaseUrlForAi}\nInstructions:\n${safeInstructionsForAi}`;

  const mapParsedSteps = (parsed) =>
    parsed.map((s, idx) => ({
      stepNumber: idx + 1,
      action: s.action || `${s.kind} ${s.target || s.url || s.value || s.text || s.toolName || ''}`.trim(),
      kind: s.kind || 'verify',
      url: s.url || safeBaseUrlForAi,
      target: s.target || '',
      value: s.value || '',
      text: s.text || '',
      durationMs: s.durationMs,
      width: s.width,
      height: s.height,
      hidden: Boolean(s.hidden),
      accept: s.accept !== false,
      negate: Boolean(s.negate),
      checkNoConsoleErrors: Boolean(s.checkNoConsoleErrors),
      toolName: s.toolName,
      toolArgs: s.toolArgs,
      checkUrl: Boolean(s.checkUrl),
      checkTitle: Boolean(s.checkTitle),
      expected: s.expected || '',
    }));

  let agentFallbackError = null;

  // Route selected external AI CLI agent through the application's configured LLM bridge
  if (aiAgentId && aiAgentId !== 'builtin-llm') {
    try {
      const plannerTimeout = Math.max(
        String(safeInstructionsForAi || '').length > 800 ? 90000 : 60000,
        Number(timeoutMs) || 60000
      );
      const { output, agent, bridgeCalls, llmModel, llmProvider } = await runAiCliAgent({
        agentId: aiAgentId,
        systemPrompt,
        userPrompt,
        llmConfig: isLlmReady(llmConfig) ? llmConfig : null,
        jsonMode: true,
        zeroRetention,
        timeoutMs: plannerTimeout,
      });
      const parsed = extractJsonArray(output);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const mapped = mapParsedSteps(parsed);
        return finalizePlanResult(mapped, {
          planner: 'agent',
          agentId: agent.id,
          agentName: agent.name,
          bridgeCalls,
          llmModel,
          llmProvider,
          understanding: summarizePlan(mapped, agent.name),
        });
      }
      agentFallbackError = `${agent.name} did not return a valid JSON action array.`;
    } catch (err) {
      agentFallbackError = err?.message || `Agent "${aiAgentId}" failed.`;
    }
  }

  if (!isLlmReady(llmConfig)) {
    if (String(instructions || '').trim()) {
      const err = new Error(
        agentFallbackError ||
          'LLM is not configured in Settings. Configure your AI provider, API key, and model before running prompt-based browser steps.'
      );
      err.code = 'LLM_NOT_CONFIGURED';
      throw err;
    }
    return finalizePlanResult(deterministic, {
      planner: 'deterministic',
      understanding: summarizePlan(deterministic, 'deterministic parser'),
      agentFallbackError,
    });
  }

  try {
    const raw = await callLlmChat({
      llmConfig,
      systemPrompt,
      userPrompt,
      jsonMode: true,
      zeroRetention,
      timeoutMs: Math.max(45000, Number(timeoutMs) || 45000),
    });

    const parsed = extractJsonArray(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return finalizePlanResult(deterministic, {
        planner: 'deterministic',
        understanding: summarizePlan(deterministic, 'deterministic parser'),
        agentFallbackError,
      });
    }

    const mapped = mapParsedSteps(parsed);
    return finalizePlanResult(mapped, {
      planner: 'llm',
      llmModel: llmConfig?.model || null,
      llmProvider: llmConfig?.providerId || null,
      understanding: summarizePlan(mapped, llmConfig?.model || 'LLM'),
      agentFallbackError,
    });
  } catch {
    return finalizePlanResult(deterministic, {
      planner: 'deterministic',
      understanding: summarizePlan(deterministic, 'deterministic parser'),
      agentFallbackError,
    });
  }
}

function isTransientPlaywrightError(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (!msg) return false;
  if (
    msg.includes('http 4') ||
    msg.includes('http 5') ||
    msg.includes('not installed') ||
    msg.includes('does not include') ||
    msg.includes('expected text') ||
    msg.includes('not visible on page') ||
    msg.includes('assertion failed') ||
    msg.includes('still visible')
  ) {
    return false;
  }
  return (
    msg.includes('timeout') ||
    msg.includes('waiting for') ||
    msg.includes('not attached') ||
    msg.includes('detached') ||
    msg.includes('not stable') ||
    msg.includes('outside of the viewport') ||
    msg.includes('intercepts pointer') ||
    msg.includes('execution context was destroyed') ||
    msg.includes('navigation') ||
    msg.includes('net::err_') ||
    msg.includes('ns_binding_aborted') ||
    msg.includes('ns_error_') ||
    msg.includes('not visible')
  );
}

async function collectContexts(page) {
  const frames = [];
  try {
    frames.push(page);
    for (const f of page.frames()) {
      if (f !== page.mainFrame()) frames.push(f);
    }
  } catch {
    frames.push(page);
  }
  return frames;
}

async function resolveVisibleLocator(page, buildStrategies, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastState = '';

  while (Date.now() < deadline) {
    const contexts = await collectContexts(page);
    for (const ctx of contexts) {
      const strategies = buildStrategies(ctx);
      const checks = await Promise.all(
        strategies.map(async ({ label, locator }, index) => {
          try {
            const first = locator.first();
            const firstVisible = await first.isVisible().catch(() => false);
            if (firstVisible) {
              return { index, label, locator: first, rawLocator: locator, visible: true };
            }
            // If first match is hidden (e.g. collapsed mobile nav), check up to 5 matches for a visible one
            const count = await locator.count().catch(() => 0);
            if (count > 1) {
              const limit = Math.min(count, 5);
              for (let k = 1; k < limit; k++) {
                const nthLoc = locator.nth(k);
                if (await nthLoc.isVisible().catch(() => false)) {
                  return { index, label, locator: nthLoc, rawLocator: locator, visible: true };
                }
              }
            }
            return { index, label, locator: first, rawLocator: locator, visible: false, count };
          } catch {
            return { index, label, locator: null, rawLocator: null, visible: false, count: 0 };
          }
        })
      );
      const hit = checks.find((c) => c.visible && c.locator);
      if (hit) {
        return { locator: hit.locator, matchedBy: hit.label };
      }
      if (Date.now() + 300 >= deadline) {
        const diag = checks.find((c) => c.count > 0);
        if (diag) {
          lastState = `Matched "${diag.label}" (count=${diag.count}) but element is not visible`;
        }
      }
    }
    await page.waitForTimeout(100);
  }

  throw new Error(lastState || `Timed out after ${timeoutMs}ms waiting for target element.`);
}

function buildClickStrategies(ctx, clean) {
  const list = [];
  if (/\bfirst\s+(?:search\s+)?(?:result|link|item)\b/i.test(clean)) {
    list.push(
      { label: '#search a:has(h3)', locator: ctx.locator('#search a:has(h3)') },
      { label: 'a:has(h3)', locator: ctx.locator('a:has(h3)') },
      { label: 'main a[href^="http"]', locator: ctx.locator('main a[href^="http"]') },
      { label: '[role="main"] a[href^="http"]', locator: ctx.locator('[role="main"] a[href^="http"]') },
      { label: 'a[href]:visible', locator: ctx.locator('a[href]:visible') }
    );
  }
  if (isSelectorLike(clean)) {
    list.push({ label: `selector(${clean})`, locator: ctx.locator(clean) });
  }
  const escaped = clean.replace(/"/g, '\\"');
  list.push(
    { label: `testid(${clean})`, locator: ctx.locator(`[data-testid="${escaped}"], [data-test="${escaped}"], [data-cy="${escaped}"]`) },
    { label: `role=button(${clean})`, locator: ctx.getByRole('button', { name: clean }) },
    { label: `role=link(${clean})`, locator: ctx.getByRole('link', { name: clean }) },
    { label: `role=menuitem(${clean})`, locator: ctx.getByRole('menuitem', { name: clean }) },
    { label: `role=tab(${clean})`, locator: ctx.getByRole('tab', { name: clean }) },
    { label: `role=checkbox(${clean})`, locator: ctx.getByRole('checkbox', { name: clean }) },
    { label: `role=radio(${clean})`, locator: ctx.getByRole('radio', { name: clean }) },
    { label: `role=switch(${clean})`, locator: ctx.getByRole('switch', { name: clean }) },
    { label: `text-exact(${clean})`, locator: ctx.getByText(clean, { exact: true }) },
    { label: `text(${clean})`, locator: ctx.getByText(clean, { exact: false }) },
    { label: `aria-label(${clean})`, locator: ctx.locator(`[aria-label*="${escaped}" i]`) },
    { label: `title(${clean})`, locator: ctx.locator(`[title*="${escaped}" i]`) },
    {
      label: `input-button(${clean})`,
      locator: ctx.locator(
        `input[type="submit"][value*="${escaped}" i], input[type="button"][value*="${escaped}" i], button[id*="${escaped}" i]`
      ),
    }
  );
  return list;
}

async function smartClick(page, target, timeoutMs, { scrollIntoView = true, mode = 'click' } = {}) {
  if (!target) throw new Error(`No ${mode} target specified.`);
  const clean = target.trim();
  const { locator, matchedBy } = await resolveVisibleLocator(
    page,
    (ctx) => buildClickStrategies(ctx, clean),
    timeoutMs
  );
  if (scrollIntoView) {
    await locator.scrollIntoViewIfNeeded({ timeout: Math.min(timeoutMs, 3000) }).catch(() => {});
  }
  if (mode === 'hover') {
    await locator.hover({ timeout: timeoutMs });
  } else if (mode === 'dblclick') {
    await locator.dblclick({ timeout: timeoutMs });
  } else if (mode === 'right_click') {
    await locator.click({ button: 'right', timeout: timeoutMs });
  } else {
    await locator.click({ timeout: timeoutMs });
  }
  return matchedBy;
}

function buildFillStrategies(ctx, clean) {
  const list = [];
  if (clean && isSelectorLike(clean)) {
    list.push({ label: `selector(${clean})`, locator: ctx.locator(clean) });
  }
  if (clean) {
    const escaped = clean.replace(/"/g, '\\"');
    list.push(
      { label: `testid(${clean})`, locator: ctx.locator(`[data-testid="${escaped}"], [data-test="${escaped}"], [data-cy="${escaped}"]`) },
      { label: `label(${clean})`, locator: ctx.getByLabel(clean) },
      { label: `placeholder(${clean})`, locator: ctx.getByPlaceholder(clean) },
      { label: `role=textbox(${clean})`, locator: ctx.getByRole('textbox', { name: clean }) },
      { label: `role=searchbox(${clean})`, locator: ctx.getByRole('searchbox', { name: clean }) },
      { label: `name(${clean})`, locator: ctx.locator(`input[name*="${escaped}" i], textarea[name*="${escaped}" i]`) },
      { label: `id(${clean})`, locator: ctx.locator(`input[id*="${escaped}" i], textarea[id*="${escaped}" i]`) },
      { label: `placeholder-attr(${clean})`, locator: ctx.locator(`input[placeholder*="${escaped}" i], textarea[placeholder*="${escaped}" i]`) },
      { label: `aria-label(${clean})`, locator: ctx.locator(`input[aria-label*="${escaped}" i], textarea[aria-label*="${escaped}" i], [contenteditable="true"][aria-label*="${escaped}" i]`) }
    );
  }
  list.push({
    label: 'visible-input',
    locator: ctx.locator('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):visible, textarea:visible, [contenteditable="true"]:visible'),
  });
  return list;
}

async function smartFill(page, target, value, timeoutMs, { scrollIntoView = true, typeSlowly = false } = {}) {
  const clean = (target || '').trim();
  const { locator, matchedBy } = await resolveVisibleLocator(
    page,
    (ctx) => buildFillStrategies(ctx, clean),
    timeoutMs
  );
  if (scrollIntoView) {
    await locator.scrollIntoViewIfNeeded({ timeout: Math.min(timeoutMs, 3000) }).catch(() => {});
  }
  if (typeSlowly) {
    await locator.click({ timeout: timeoutMs });
    await locator.fill('', { timeout: timeoutMs }).catch(() => {});
    await locator.pressSequentially(value ?? '', { delay: 45, timeout: timeoutMs });
  } else {
    await locator.fill(value ?? '', { timeout: timeoutMs });
  }
  return matchedBy;
}

async function smartCheck(page, target, checked, timeoutMs, { scrollIntoView = true } = {}) {
  if (!target) throw new Error('No checkbox/toggle target specified.');
  const clean = target.trim();
  const { locator, matchedBy } = await resolveVisibleLocator(
    page,
    (ctx) => {
      const list = [];
      if (isSelectorLike(clean)) list.push({ label: `selector(${clean})`, locator: ctx.locator(clean) });
      const escaped = clean.replace(/"/g, '\\"');
      list.push(
        { label: `role=checkbox(${clean})`, locator: ctx.getByRole('checkbox', { name: clean }) },
        { label: `role=radio(${clean})`, locator: ctx.getByRole('radio', { name: clean }) },
        { label: `role=switch(${clean})`, locator: ctx.getByRole('switch', { name: clean }) },
        { label: `label(${clean})`, locator: ctx.getByLabel(clean) },
        { label: `testid(${clean})`, locator: ctx.locator(`[data-testid="${escaped}"]`) }
      );
      return list;
    },
    timeoutMs
  );
  if (scrollIntoView) {
    await locator.scrollIntoViewIfNeeded({ timeout: Math.min(timeoutMs, 3000) }).catch(() => {});
  }
  if (checked) {
    await locator.check({ timeout: timeoutMs }).catch(() => locator.click({ timeout: timeoutMs }));
  } else {
    await locator.uncheck({ timeout: timeoutMs }).catch(() => locator.click({ timeout: timeoutMs }));
  }
  return matchedBy;
}

async function smartSelect(page, target, value, timeoutMs) {
  const clean = (target || '').trim();
  const buildStrategies = (ctx) => {
    const list = [];
    if (clean && isSelectorLike(clean)) {
      list.push({ label: `selector(${clean})`, locator: ctx.locator(clean) });
    }
    if (clean) {
      const escaped = clean.replace(/"/g, '\\"');
      list.push(
        { label: `label(${clean})`, locator: ctx.getByLabel(clean) },
        { label: `role=combobox(${clean})`, locator: ctx.getByRole('combobox', { name: clean }) },
        { label: `select[name=${clean}]`, locator: ctx.locator(`select[name*="${escaped}" i], select[id*="${escaped}" i]`) },
        { label: `role=button(${clean})`, locator: ctx.getByRole('button', { name: clean }) }
      );
    }
    list.push({ label: 'visible-select', locator: ctx.locator('select:visible') });
    return list;
  };

  const { locator, matchedBy } = await resolveVisibleLocator(page, buildStrategies, timeoutMs);
  const tagName = await locator.evaluate((el) => el.tagName.toLowerCase()).catch(() => 'select');
  if (tagName === 'select') {
    await locator.selectOption({ label: value }).catch(() => locator.selectOption(value));
  } else {
    // Support custom UI library dropdowns (click trigger, then click matching option)
    await locator.click({ timeout: timeoutMs });
    await smartClick(page, value, Math.min(timeoutMs, 5000));
  }
  return matchedBy;
}

async function resolveAssertionLocator(page, target, timeoutMs) {
  const clean = String(target || '').trim();
  if (!clean) throw new Error('Assertion target selector or text is required.');
  return resolveVisibleLocator(
    page,
    (ctx) => {
      const list = [];
      if (isSelectorLike(clean)) {
        list.push({ label: `selector(${clean})`, locator: ctx.locator(clean) });
      }
      const escaped = clean.replace(/"/g, '\\"');
      list.push(
        { label: `testid(${clean})`, locator: ctx.locator(`[data-testid="${escaped}"], [data-test="${escaped}"], [data-cy="${escaped}"]`) },
        { label: `role=heading(${clean})`, locator: ctx.getByRole('heading', { name: clean }) },
        { label: `role=button(${clean})`, locator: ctx.getByRole('button', { name: clean }) },
        { label: `role=link(${clean})`, locator: ctx.getByRole('link', { name: clean }) },
        { label: `label(${clean})`, locator: ctx.getByLabel(clean) },
        { label: `text(${clean})`, locator: ctx.getByText(clean, { exact: false }) }
      );
      return list;
    },
    Math.min(timeoutMs, 6000)
  );
}

async function evaluateWebAssertionsCli(page, assertions, run, effectiveTimeout, captureSnapshot) {
  const activeAssertions = (Array.isArray(assertions) ? assertions : []).filter((a) => a && a.enabled !== false);
  const results = [];

  for (let idx = 0; idx < activeAssertions.length; idx++) {
    const a = activeAssertions[idx];
    const startPerf = performance.now();
    const label = buildAssertionLabel(a);
    let passed = false;
    let actual = '';
    let error = undefined;

    try {
      if (a.type === 'text_visible' || a.type === 'text_not_visible') {
        const expected = String(a.expected || '');
        const wantVisible = a.type === 'text_visible';
        const deadline = Date.now() + Math.min(effectiveTimeout, 6000);
        let bodyText = '';
        let found = false;
        while (Date.now() < deadline) {
          bodyText = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
          found = bodyText.toLowerCase().includes(expected.toLowerCase());
          if (found === wantVisible) break;
          await page.waitForTimeout(200);
        }
        passed = wantVisible ? found : !found;
        actual = found
          ? `Visible on page (${bodyText.replace(/\s+/g, ' ').trim().slice(0, 140)})`
          : `Not found on page (${page.url()})`;
        if (!passed) {
          error = wantVisible
            ? `Expected text "${expected}" was not visible on page.`
            : `Unexpected text "${expected}" was found on page.`;
        }
      } else if (a.type === 'element_visible' || a.type === 'element_not_visible') {
        const target = String(a.target || a.expected || '').trim();
        const wantVisible = a.type === 'element_visible';
        let isVis = false;
        let detail = '';
        try {
          const { matchedBy } = await resolveAssertionLocator(page, target, Math.min(effectiveTimeout, 4000));
          isVis = true;
          detail = `Visible (${matchedBy})`;
        } catch (err) {
          isVis = false;
          detail = err?.message || 'Element not visible';
        }
        passed = wantVisible ? isVis : !isVis;
        actual = isVis ? detail : 'Hidden / Not present';
        if (!passed) {
          error = wantVisible ? `Element "${target}" is not visible.` : `Element "${target}" is still visible.`;
        }
      } else if (a.type === 'element_text') {
        const target = String(a.target || '').trim();
        const { locator } = await resolveAssertionLocator(page, target, effectiveTimeout);
        const tag = await locator.evaluate((el) => el.tagName.toLowerCase()).catch(() => '');
        const rawText =
          tag === 'input' || tag === 'textarea' || tag === 'select'
            ? await locator.inputValue().catch(() => '')
            : await locator.innerText().catch(() => '');
        actual = rawText.replace(/\s+/g, ' ').trim();
        passed = matchAssertionValue(actual, a.expected, a.operator || 'contains');
        if (!passed) {
          error = `Expected "${target}" text (${a.operator || 'contains'}) "${a.expected}", got "${actual}"`;
        }
      } else if (a.type === 'element_attribute') {
        const target = String(a.target || '').trim();
        const attr = String(a.attribute || 'value').trim();
        const { locator } = await resolveAssertionLocator(page, target, effectiveTimeout);
        const val =
          attr === 'value'
            ? await locator.inputValue().catch(async () => (await locator.getAttribute('value')) ?? '')
            : (await locator.getAttribute(attr)) ?? '';
        actual = String(val);
        passed = matchAssertionValue(actual, a.expected, a.operator || 'equals');
        if (!passed) {
          error = `Expected attribute "${attr}" on "${target}" (${a.operator || 'equals'}) "${a.expected}", got "${actual}"`;
        }
      } else if (a.type === 'element_count') {
        const target = String(a.target || '').trim();
        const loc = isSelectorLike(target) ? page.locator(target) : page.getByText(target, { exact: false });
        const count = await loc.count();
        actual = String(count);
        passed = matchAssertionValue(actual, a.expected, a.operator || 'equals');
        if (!passed) {
          error = `Expected count of "${target}" (${a.operator || 'equals'}) ${a.expected}, got ${count}`;
        }
      } else if (a.type === 'url_contains' || a.type === 'url_equals') {
        const op = a.type === 'url_equals' ? 'equals' : a.operator || 'contains';
        const deadline = Date.now() + Math.min(effectiveTimeout, 6000);
        while (true) {
          actual = page.url();
          passed = matchAssertionValue(actual, a.expected, op);
          if (passed || Date.now() >= deadline) break;
          await page.waitForTimeout(150);
        }
        if (!passed) {
          error = `Expected URL (${op}) "${a.expected}", got "${actual}"`;
        }
      } else if (a.type === 'title_contains' || a.type === 'title_equals') {
        const op = a.type === 'title_equals' ? 'equals' : a.operator || 'contains';
        const deadline = Date.now() + Math.min(effectiveTimeout, 6000);
        while (true) {
          actual = await page.title().catch(() => '');
          passed = matchAssertionValue(actual, a.expected, op);
          if (passed || Date.now() >= deadline) break;
          await page.waitForTimeout(150);
        }
        if (!passed) {
          error = `Expected title (${op}) "${a.expected}", got "${actual}"`;
        }
      } else if (a.type === 'no_console_errors') {
        const errCount = (run.errors || []).length;
        actual = errCount === 0 ? '0 console/page errors' : `${errCount} error(s): ${run.errors.slice(0, 2).join(' | ')}`;
        passed = errCount === 0;
        if (!passed) {
          error = actual;
        }
      } else if (a.type === 'custom_eval') {
        const expr = String(a.target || a.expected || '').trim();
        const evalRes = await page.evaluate((code) => {
          // eslint-disable-next-line no-new-func
          const fn = new Function(`return (${code});`);
          return fn();
        }, expr);
        actual = typeof evalRes === 'string' ? evalRes : JSON.stringify(evalRes);
        const op = a.expected && a.target ? a.operator || 'equals' : 'truthy';
        passed = matchAssertionValue(actual, a.expected || 'true', op);
        if (!passed) {
          error = `Custom check evaluated to ${actual}`;
        }
      }
    } catch (err) {
      passed = false;
      error = err?.message || 'Assertion evaluation error.';
      actual = actual || error;
    }

    const durationMs = Math.max(5, Math.round(performance.now() - startPerf));
    let shot = null;
    if (!passed || idx === activeAssertions.length - 1) {
      shot = await captureSnapshot(`assert-${idx + 1}`).catch(() => null);
    }

    results.push({
      id: a.id || `assert_${idx + 1}`,
      type: a.type,
      label,
      target: a.target || undefined,
      attribute: a.attribute || undefined,
      operator: a.operator || undefined,
      expected: String(a.expected || (a.type === 'no_console_errors' ? '0 errors' : '')),
      actual: actual || (passed ? 'Matched' : 'Not matched'),
      passed,
      durationMs,
      ...(error ? { error } : {}),
      ...(shot ? { screenshotDataUrl: shot.dataUrl, screenshotUrl: shot.url } : {}),
    });
  }

  return results;
}

async function waitForPageSettle(page, waitNetworkIdle, timeoutMs) {
  await page.waitForLoadState('domcontentloaded', { timeout: Math.min(timeoutMs, 8000) }).catch(() => {});
  if (waitNetworkIdle) {
    await page.waitForLoadState('load', { timeout: Math.min(timeoutMs, 1500) }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: Math.min(timeoutMs, 1000) }).catch(() => {});
  }
}

function publishPreviewFrame(execState, frame, contentType, emitPreviewFrame) {
  if (!execState || execState.stopped) return;
  execState.previewFrame = frame;
  execState.previewFrameType = contentType;
  execState.previewFrameId += 1;
  emitPreviewFrame(execState);
}

function startLivePreviewStreamer({
  execState,
  browser,
  context,
  page,
  emitPreviewFrame,
  emitRunEvent,
}) {
  let activePage = page;
  let stopped = false;
  let paused = false;
  let cdpSession = null;
  let pollTimer = null;
  let inFlight = false;
  let lastFrameAt = 0;
  let announced = false;
  let usingCdp = false;

  const announceConnected = (via) => {
    if (announced) return;
    announced = true;
    execState.logs.push(`[${new Date().toISOString()}] Live browser preview connected (${via}).`);
    emitRunEvent(execState);
  };

  const stopPolling = () => {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const startPollingFallback = () => {
    if (stopped || execState.stopped || pollTimer) return;
    const tick = async () => {
      pollTimer = null;
      if (stopped || execState.stopped) return;
      if (!paused && !inFlight && activePage && !activePage.isClosed()) {
        inFlight = true;
        try {
          const frame = await activePage.screenshot({
            type: 'jpeg',
            quality: 50,
            timeout: 1000,
            animations: 'disabled',
          });
          if (!stopped && !execState.stopped) {
            publishPreviewFrame(execState, frame, 'image/jpeg', emitPreviewFrame);
            announceConnected(`${browser} stream`);
          }
        } catch {
          // page may be navigating or closing
        } finally {
          inFlight = false;
        }
      }
      if (!stopped && !execState.stopped) {
        pollTimer = setTimeout(tick, 550);
      }
    };
    pollTimer = setTimeout(tick, 120);
  };

  const attachCdp = async (targetPage) => {
    if (stopped || execState.stopped || !targetPage || targetPage.isClosed()) return false;
    if (cdpSession) {
      const prev = cdpSession;
      cdpSession = null;
      await Promise.race([
        prev.send('Page.stopScreencast').then(() => prev.detach()).catch(() => {}),
        new Promise((r) => setTimeout(r, 200)),
      ]);
    }
    try {
      const session = await context.newCDPSession(targetPage);
      cdpSession = session;
      usingCdp = true;
      session.on('Page.screencastFrame', ({ data, sessionId }) => {
        // Acknowledge immediately without awaiting so Chromium never blocks
        session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
        if (stopped || execState.stopped || paused) return;
        const now = Date.now();
        if (now - lastFrameAt < 120) return;
        lastFrameAt = now;
        publishPreviewFrame(execState, Buffer.from(data, 'base64'), 'image/jpeg', emitPreviewFrame);
        announceConnected('Chromium CDP screencast');
      });
      await session.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 55,
        maxWidth: 1280,
        maxHeight: 720,
        everyNthFrame: 2,
      });
      return true;
    } catch {
      usingCdp = false;
      return false;
    }
  };

  if (String(browser || '').toLowerCase() === 'chromium') {
    void attachCdp(activePage).then((ok) => {
      if (!ok && !stopped && !execState.stopped) {
        startPollingFallback();
      }
    });
  } else {
    startPollingFallback();
  }

  return {
    get hasCdpStream() {
      return usingCdp;
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    setActivePage(nextPage) {
      if (!nextPage || nextPage === activePage || stopped) return;
      activePage = nextPage;
      if (String(browser || '').toLowerCase() === 'chromium') {
        void attachCdp(nextPage).then((ok) => {
          if (!ok && !stopped && !execState.stopped) startPollingFallback();
        });
      }
    },
    async stop() {
      stopped = true;
      stopPolling();
      if (cdpSession) {
        const session = cdpSession;
        cdpSession = null;
        await Promise.race([
          session.send('Page.stopScreencast').then(() => session.detach()).catch(() => {}),
          new Promise((r) => setTimeout(r, 250)),
        ]);
      }
    },
  };
}

export async function launchPlaywrightBrowserSession({
  execState,
  browser = 'Chromium',
  executionMode = 'Headless',
  timeoutMs = 15000,
  selectedSkill = null,
  emitRunEvent = () => {},
  emitPreviewFrame = () => {},
}) {
  const { logs } = execState;
  const directives = selectedSkill?.directives || {};
  const resolved = await resolveBrowserExecutable(browser);
  if (!resolved.installed) {
    throw new Error(
      `${browser} browser binary is not installed on this machine. Run "npx playwright install ${browser.toLowerCase()}" (or verify installation under Playwright CLI) before executing tests.`
    );
  }

  const effectiveTimeout = Math.max(3000, Number(timeoutMs) || directives.timeoutHintMs || 15000);
  const isChromium = String(browser || '').toLowerCase() === 'chromium';
  const launchOptions = {
    headless: executionMode !== 'Headed',
    executablePath: resolved.executablePath,
    ...(isChromium
      ? {
          args: [
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-backgrounding-occluded-windows',
            '--disable-renderer-backgrounding',
            '--disable-background-timer-throttling',
          ],
        }
      : {}),
    ...(executionMode === 'Headed' && selectedSkill?.source === 'custom' && directives.slowMoMs > 0
      ? { slowMo: directives.slowMoMs }
      : {}),
  };
  logs.push(
    `[${new Date().toISOString()}] Launching ${browser} (${executionMode}) via ${path.basename(resolved.executablePath || browser)} [timeout=${effectiveTimeout}ms]...`
  );
  emitRunEvent(execState);

  const browserInstance = await resolved.engine.launch(launchOptions);
  execState.browserInstance = browserInstance;
  if (execState.stopped) {
    await browserInstance.close();
    throw new Error('Execution stopped during browser startup.');
  }
  const context = await browserInstance.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(effectiveTimeout);
  page.setDefaultNavigationTimeout(effectiveTimeout);

  let previewStreamer = null;
  if (executionMode === 'Headed') {
    logs.push(`[${new Date().toISOString()}] Starting live browser preview stream (${browser}).`);
    emitRunEvent(execState);
    previewStreamer = startLivePreviewStreamer({
      execState,
      browser,
      context,
      page,
      emitPreviewFrame,
      emitRunEvent,
    });
  }

  return { browserInstance, context, page, effectiveTimeout, previewStreamer };
}

async function investigateAndRecoverStep({ page, step, plan, err, attempt }) {
  const timestamp = new Date().toISOString();
  const issue = String(err?.message || 'Step failed').slice(0, 300);

  if (!page || page.isClosed()) {
    return {
      stepNumber: step.stepNumber,
      attempt,
      issue,
      investigation: 'Active page is closed or unavailable.',
      recoveryAction: 'None possible on closed page.',
      recovered: false,
      timestamp,
    };
  }

  const snapshot = await page
    .evaluate(() => {
      const visible = (el) => {
        const s = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      };
      const overlays = Array.from(
        document.querySelectorAll('[role="dialog"], .modal, [class*="cookie" i], [id*="cookie" i], [class*="consent" i], [class*="banner" i]')
      ).filter(visible);
      const buttons = Array.from(document.querySelectorAll('button, [role="button"]'))
        .filter(visible)
        .slice(0, 20)
        .map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim())
        .filter(Boolean);
      const inputs = Array.from(document.querySelectorAll('input, textarea'))
        .filter((i) => visible(i) && i.type !== 'hidden')
        .slice(0, 12)
        .map((i) => i.placeholder || i.name || i.id || i.type);
      return {
        url: window.location.href,
        title: document.title,
        overlayCount: overlays.length,
        visibleButtons: buttons,
        visibleInputs: inputs,
      };
    })
    .catch(() => ({ url: '', title: '', overlayCount: 0, visibleButtons: [], visibleInputs: [] }));

  const investigation = `Live state at failure: URL="${snapshot.url}", title="${snapshot.title}", visibleOverlays=${snapshot.overlayCount}, visibleButtons=[${snapshot.visibleButtons.slice(0, 6).join(', ')}], visibleInputs=[${snapshot.visibleInputs.slice(0, 6).join(', ')}]`;

  // Attempt safe recovery #1: dismiss cookie consent / modal overlay blocking interaction
  const dismissPattern = /^(accept|accept all|allow all|agree|got it|i agree|close|dismiss|ok)$/i;
  if (
    /intercepts pointer|not visible|timeout|waiting for/i.test(issue) &&
    snapshot.overlayCount > 0
  ) {
    try {
      const overlayDismiss = page
        .locator('[role="dialog"] button, [class*="cookie" i] button, [id*="cookie" i] button, [class*="consent" i] button, button[aria-label*="close" i]')
        .filter({ hasText: dismissPattern })
        .first();
      if (await overlayDismiss.isVisible({ timeout: 1200 }).catch(() => false)) {
        const label = ((await overlayDismiss.innerText().catch(() => '')) || 'Dismiss overlay').trim();
        await overlayDismiss.click({ timeout: 3000 });
        await page.waitForTimeout(350);
        return {
          stepNumber: step.stepNumber,
          attempt,
          issue,
          investigation,
          recoveryAction: `Dismissed blocking overlay/banner ("${label}") and retrying step.`,
          recovered: true,
          timestamp,
        };
      }
    } catch {
      // fall through
    }
  }

  // Attempt safe recovery #2: wait for network idle + scroll page slightly on transient rendering lag
  if (isTransientPlaywrightError(err) && plan.kind !== 'navigate' && plan.kind !== 'verify') {
    await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
    await page.evaluate(() => window.scrollBy(0, 180)).catch(() => {});
    return {
      stepNumber: step.stepNumber,
      attempt,
      issue,
      investigation,
      recoveryAction: 'Waited for page settle and scrolled viewport before retrying.',
      recovered: true,
      timestamp,
    };
  }

  return {
    stepNumber: step.stepNumber,
    attempt,
    issue,
    investigation,
    recoveryAction: 'No safe automatic UI recovery applied; preserving failure accurately.',
    recovered: false,
    timestamp,
  };
}

export async function runPlaywrightCliSession({
  execState,
  plannedSteps,
  runtimeSteps = null,
  assertions = [],
  targetUrl,
  browser = 'Chromium',
  executionMode = 'Headless',
  timeoutMs = 15000,
  maxRetries = 2,
  selectedSkill = null,
  browserSessionPromise = null,
  governanceSession = null,
  emitRunEvent = () => {},
  emitPreviewFrame = () => {},
}) {
  const { run, logs } = execState;
  const maskText = (t) => (governanceSession ? governanceSession.maskTextForStorage(t) : t);
  const effectiveSteps = Array.isArray(runtimeSteps) && runtimeSteps.length === plannedSteps.length
    ? runtimeSteps
    : plannedSteps;
  const skillLabel = selectedSkill
    ? `${selectedSkill.name} (${selectedSkill.source === 'custom' ? 'User Uploaded' : 'Default Installed'})`
    : 'Built-in Playwright Runner (No skill installed)';
  const directives = selectedSkill?.directives || {};

  run.skillUsed = skillLabel;
  run.skillId = selectedSkill?.id || null;
  run.assertions = run.assertions || [];

  logs.push(`[${new Date().toISOString()}] CLI Skill selected: ${skillLabel}`);
  const activeSkillRules = directives.summary?.filter(
    (rule) => selectedSkill?.source === 'custom' || !rule.startsWith('Slow-mo')
  );
  if (activeSkillRules?.length) {
    logs.push(`[${new Date().toISOString()}] Active skill rules: ${activeSkillRules.join(' · ')}`);
  }

  let browserInstance = null;
  let nextDialogPolicy = { accept: true, promptText: '' };
  let context = null;
  let page = null;
  let previewStreamer = null;

  try {
    const browserSession =
      (await browserSessionPromise) ||
      (await launchPlaywrightBrowserSession({
        execState,
        browser,
        executionMode,
        timeoutMs,
        selectedSkill,
        emitRunEvent,
        emitPreviewFrame,
      }));
    browserInstance = browserSession.browserInstance;
    context = browserSession.context;
    page = browserSession.page;
    previewStreamer = browserSession.previewStreamer || null;
    const isParallel = run.executionStrategy === 'Parallel';
    const effectiveTimeout = isParallel
      ? Math.max(browserSession.effectiveTimeout, 20000)
      : browserSession.effectiveTimeout;
    if (isParallel && effectiveTimeout !== browserSession.effectiveTimeout) {
      page.setDefaultTimeout(effectiveTimeout);
      page.setDefaultNavigationTimeout(effectiveTimeout);
    }

    const attachPageListeners = (targetPage) => {
      targetPage.on('console', (msg) => {
        const entry = maskText(`[${msg.type()}] ${msg.text()}`);
        run.console.push(entry);
        if (msg.type() === 'error') {
          run.errors.push(maskText(`Console error: ${msg.text()}`));
        }
      });
      targetPage.on('pageerror', (err) => {
        run.errors.push(maskText(`Uncaught pageerror: ${err.message}`));
      });
      targetPage.on('dialog', async (dialog) => {
        const policy = nextDialogPolicy;
        logs.push(
          maskText(
            `[${new Date().toISOString()}] Browser dialog (${dialog.type()}): "${dialog.message()}" -> ${
              policy.accept ? 'accept' : 'dismiss'
            }`
          )
        );
        try {
          if (policy.accept) {
            await dialog.accept(policy.promptText || undefined);
          } else {
            await dialog.dismiss();
          }
        } catch {
          // ignore if already handled
        }
      });
    };

    attachPageListeners(page);
    context.on('page', (popup) => {
      attachPageListeners(popup);
      page = popup;
      previewStreamer?.setActivePage(popup);
    });

    let lastStatusCode = 0;

    const captureStepSnapshot = async (stepKey) => {
      previewStreamer?.pause();
      try {
        const pngBuffer = await page.screenshot({ type: 'png', timeout: 8000 });
        const dataUrl = `data:image/png;base64,${pngBuffer.toString('base64')}`;
        if (executionMode === 'Headed') {
          publishPreviewFrame(execState, pngBuffer, 'image/png', emitPreviewFrame);
        }
        run.screenshotDataUrl = dataUrl;
        const url = await saveStepScreenshotFile(run.id, stepKey, pngBuffer).catch(() => null);
        if (url) run.latestScreenshotUrl = url;
        return { dataUrl, url };
      } catch {
        return null;
      } finally {
        previewStreamer?.resume();
      }
    };

    for (let i = 0; i < effectiveSteps.length; i++) {
      if (execState.stopped) {
        for (let j = i; j < run.steps.length; j++) {
          run.steps[j].status = 'Skipped';
          run.steps[j].detail = 'Skipped by user.';
          run.steps[j].skillUsed = skillLabel;
        }
        break;
      }

      const step = run.steps[i];
      const plan = effectiveSteps[i];
      const displayPlan = plannedSteps[i] || plan;
      const stepStartPerf = performance.now();
      step.status = 'Running';
      step.startedAt = new Date().toISOString();
      step.skillUsed = skillLabel;
      step.attempts = 0;
      if (displayPlan.expected) step.expected = maskText(displayPlan.expected);
      logs.push(maskText(`[${step.startedAt}] Step ${step.stepNumber} START [Skill: ${skillLabel}]: ${step.action}`));
      emitRunEvent(execState);

      const maxAttempts = 1 + Math.max(0, Math.min(Number(maxRetries) || 0, 3));
      let lastErr = null;
      let succeeded = false;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (execState.stopped) break;
        step.attempts = attempt;

        try {
          if (page.isClosed()) {
            const pages = context.pages().filter((p) => !p.isClosed());
            if (pages.length > 0) {
              page = pages[pages.length - 1];
            } else {
              throw new Error('Browser page closed unexpectedly during execution.');
            }
          }

          if (plan.kind === 'navigate') {
            step.toolUsed = 'playwright-cli open/goto';
            const dest = plan.url || targetUrl;
            const resp = await page.goto(dest, { waitUntil: 'domcontentloaded', timeout: effectiveTimeout });
            await waitForPageSettle(page, directives.waitForNetworkIdle, effectiveTimeout);
            lastStatusCode = resp ? resp.status() : 200;
            if (lastStatusCode >= 400) {
              throw new Error(`HTTP ${lastStatusCode} returned by ${dest}`);
            }
            const title = await page.title().catch(() => '');
            step.detail = `Loaded HTTP ${lastStatusCode}${title ? ` — "${title}"` : ''}`;
          } else if (plan.kind === 'reload') {
            step.toolUsed = 'playwright-cli reload';
            const resp = await page.reload({ waitUntil: 'domcontentloaded', timeout: effectiveTimeout });
            await waitForPageSettle(page, directives.waitForNetworkIdle, effectiveTimeout);
            lastStatusCode = resp ? resp.status() : 200;
            step.detail = `Reloaded ${page.url()} (HTTP ${lastStatusCode})`;
          } else if (plan.kind === 'search') {
            step.toolUsed = 'playwright-cli fill + press Enter';
            const matchedBy = await smartFill(page, 'search', plan.value || '', effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
            });
            await page.keyboard.press('Enter');
            await waitForPageSettle(page, true, effectiveTimeout);
            step.detail = maskText(`Searched for "${displayPlan.value || plan.value}" (${matchedBy})`);
          } else if (plan.kind === 'click') {
            step.toolUsed = 'playwright-cli click';
            const matchedBy = await smartClick(page, plan.target, effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
            });
            await waitForPageSettle(page, directives.waitForNetworkIdle, effectiveTimeout);
            step.detail = `Clicked "${plan.target}" (${matchedBy})`;
          } else if (plan.kind === 'dblclick') {
            step.toolUsed = 'playwright-cli dblclick';
            const matchedBy = await smartClick(page, plan.target, effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
              mode: 'dblclick',
            });
            await waitForPageSettle(page, directives.waitForNetworkIdle, effectiveTimeout);
            step.detail = `Double-clicked "${plan.target}" (${matchedBy})`;
          } else if (plan.kind === 'right_click') {
            step.toolUsed = 'playwright-cli right-click';
            const matchedBy = await smartClick(page, plan.target, effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
              mode: 'right_click',
            });
            step.detail = `Right-clicked "${plan.target}" (${matchedBy})`;
          } else if (plan.kind === 'hover') {
            step.toolUsed = 'playwright-cli hover';
            const matchedBy = await smartClick(page, plan.target, effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
              mode: 'hover',
            });
            step.detail = `Hovered "${plan.target}" (${matchedBy})`;
          } else if (plan.kind === 'go_back') {
            step.toolUsed = 'playwright-cli go-back';
            await page.goBack({ waitUntil: 'domcontentloaded', timeout: effectiveTimeout });
            await waitForPageSettle(page, directives.waitForNetworkIdle, effectiveTimeout);
            step.detail = `Navigated back to ${page.url()}`;
          } else if (plan.kind === 'resize') {
            step.toolUsed = 'playwright-cli resize';
            const w = Number(plan.width) || 1280;
            const h = Number(plan.height) || 720;
            await page.setViewportSize({ width: w, height: h });
            step.detail = `Resized viewport to ${w}x${h}`;
          } else if (plan.kind === 'fill' || plan.kind === 'type') {
            step.toolUsed = plan.kind === 'type' ? 'playwright-cli type' : 'playwright-cli fill';
            const matchedBy = await smartFill(page, plan.target, plan.value, effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
              typeSlowly: plan.kind === 'type',
            });
            step.detail = `${plan.kind === 'type' ? 'Typed into' : 'Filled'} "${plan.target || 'input'}" (${matchedBy})`;
          } else if (plan.kind === 'clear') {
            step.toolUsed = 'playwright-cli clear';
            const matchedBy = await smartFill(page, plan.target, '', effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
            });
            step.detail = `Cleared "${plan.target || 'input'}" (${matchedBy})`;
          } else if (plan.kind === 'check' || plan.kind === 'uncheck') {
            step.toolUsed = `playwright-cli ${plan.kind}`;
            const matchedBy = await smartCheck(page, plan.target, plan.kind === 'check', effectiveTimeout, {
              scrollIntoView: directives.scrollIntoView !== false,
            });
            step.detail = `${plan.kind === 'check' ? 'Checked' : 'Unchecked'} "${plan.target}" (${matchedBy})`;
          } else if (plan.kind === 'select') {
            step.toolUsed = 'playwright-cli select';
            const matchedBy = await smartSelect(page, plan.target, plan.value, effectiveTimeout);
            step.detail = `Selected "${plan.value}" in "${plan.target}" (${matchedBy})`;
          } else if (plan.kind === 'press') {
            step.toolUsed = 'playwright-cli press';
            await page.keyboard.press(plan.value || 'Enter');
            await waitForPageSettle(page, directives.waitForNetworkIdle, effectiveTimeout);
            step.detail = `Pressed ${plan.value || 'Enter'}`;
          } else if (plan.kind === 'scroll') {
            step.toolUsed = 'playwright-cli scroll';
            if (plan.target) {
              const { locator, matchedBy } = await resolveAssertionLocator(page, plan.target, effectiveTimeout);
              await locator.scrollIntoViewIfNeeded({ timeout: effectiveTimeout });
              step.detail = `Scrolled "${plan.target}" into view (${matchedBy})`;
            } else {
              const dir = String(plan.value || 'down').toLowerCase();
              await page.evaluate((d) => {
                if (d === 'top') window.scrollTo({ top: 0, behavior: 'instant' });
                else if (d === 'bottom') window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' });
                else if (d === 'up') window.scrollBy(0, -Math.round(window.innerHeight * 0.8));
                else window.scrollBy(0, Math.round(window.innerHeight * 0.8));
              }, dir);
              step.detail = `Scrolled page ${dir}`;
            }
          } else if (plan.kind === 'drag_and_drop') {
            step.toolUsed = 'playwright-cli drag_and_drop';
            const src = await resolveAssertionLocator(page, plan.target, effectiveTimeout);
            const dst = await resolveAssertionLocator(page, plan.value, effectiveTimeout);
            await src.locator.dragTo(dst.locator, { timeout: effectiveTimeout });
            step.detail = `Dragged "${plan.target}" to "${plan.value}"`;
          } else if (plan.kind === 'dialog') {
            step.toolUsed = 'playwright-cli dialog-policy';
            nextDialogPolicy = { accept: plan.accept !== false, promptText: plan.value || '' };
            step.detail = `Configured dialog handler: ${nextDialogPolicy.accept ? 'Accept' : 'Dismiss'}`;
          } else if (plan.kind === 'wait') {
            step.toolUsed = 'playwright-cli wait';
            if (plan.target) {
              const targetClean = plan.target.trim();
              if (plan.hidden) {
                const loc = isSelectorLike(targetClean)
                  ? page.locator(targetClean).first()
                  : page.getByText(targetClean, { exact: false }).first();
                await loc.waitFor({ state: 'hidden', timeout: effectiveTimeout });
                step.detail = `Confirmed "${targetClean}" disappeared`;
              } else if (isSelectorLike(targetClean)) {
                const { matchedBy } = await resolveVisibleLocator(
                  page,
                  (ctx) => [{ label: `selector(${targetClean})`, locator: ctx.locator(targetClean) }],
                  effectiveTimeout
                );
                step.detail = `Observed selector "${targetClean}" (${matchedBy})`;
              } else {
                const { matchedBy } = await resolveVisibleLocator(
                  page,
                  (ctx) => [
                    { label: `text(${targetClean})`, locator: ctx.getByText(targetClean, { exact: false }) },
                    {
                      label: `role-any(${targetClean})`,
                      locator: ctx.locator(`[aria-label*="${targetClean.replace(/"/g, '\\"')}" i]`),
                    },
                  ],
                  effectiveTimeout
                );
                step.detail = `Observed "${targetClean}" (${matchedBy})`;
              }
            } else {
              const waitMs = Math.min(plan.durationMs || 800, 10000);
              await page.waitForTimeout(waitMs);
              step.detail = `Waited ${waitMs}ms`;
            }
          } else if (plan.kind === 'verify') {
            step.toolUsed = 'playwright-cli snapshot/eval';
            if (plan.checkNoConsoleErrors) {
              step.expected = '0 console/page errors';
              const errCount = run.errors.length;
              step.actual = errCount === 0 ? '0 console/page errors' : `${errCount} error(s): ${run.errors[0]}`;
              if (errCount > 0) {
                throw new Error(`Console/page errors detected: ${run.errors.slice(0, 2).join('; ')}`);
              }
              step.detail = 'Verified zero console/page errors';
            } else if (plan.checkUrl && plan.text) {
              step.expected = `URL ${plan.negate ? 'does not include' : 'includes'} "${plan.text}"`;
              const deadline = Date.now() + Math.min(effectiveTimeout, 6000);
              let current = page.url();
              let matches = current.toLowerCase().includes(plan.text.toLowerCase());
              while (Date.now() < deadline && !execState.stopped && (plan.negate ? matches : !matches)) {
                await page.waitForTimeout(150);
                current = page.url();
                matches = current.toLowerCase().includes(plan.text.toLowerCase());
              }
              step.actual = current;
              if (plan.negate ? matches : !matches) {
                throw new Error(`URL "${current}" ${plan.negate ? 'unexpectedly includes' : 'does not include'} "${plan.text}".`);
              }
              step.detail = `Verified URL: ${current}`;
            } else if (plan.checkTitle && plan.text) {
              step.expected = `Title ${plan.negate ? 'does not include' : 'includes'} "${plan.text}"`;
              const deadline = Date.now() + Math.min(effectiveTimeout, 6000);
              let title = await page.title().catch(() => '');
              let matches = title.toLowerCase().includes(plan.text.toLowerCase());
              while (Date.now() < deadline && !execState.stopped && (plan.negate ? matches : !matches)) {
                await page.waitForTimeout(150);
                title = await page.title().catch(() => '');
                matches = title.toLowerCase().includes(plan.text.toLowerCase());
              }
              step.actual = title;
              if (plan.negate ? matches : !matches) {
                throw new Error(`Title "${title}" ${plan.negate ? 'unexpectedly includes' : 'does not include'} "${plan.text}".`);
              }
              step.detail = `Verified title "${title}"`;
            } else if (plan.text) {
              step.expected = `${plan.negate ? 'Absent' : 'Visible'}: "${plan.text}"`;
              const deadline = Date.now() + Math.min(effectiveTimeout, 10000);
              let found = false;
              let bodyText = '';
              while (Date.now() < deadline && !execState.stopped) {
                bodyText = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
                found = bodyText.toLowerCase().includes(plan.text.toLowerCase());
                if (plan.negate ? !found : found) {
                  break;
                }
                await page.waitForTimeout(250);
              }
              step.actual = found
                ? `Found "${plan.text}" on page`
                : `Not found on page (${page.url()})`;
              if (plan.negate ? found : !found) {
                throw new Error(
                  plan.negate
                    ? `Unexpected text "${plan.text}" is still visible on page (${page.url()}).`
                    : `Expected text "${plan.text}" not visible on page (${page.url()}).`
                );
              }
              step.detail = plan.negate
                ? `Verified "${plan.text}" is not visible`
                : `Verified "${plan.text}" is visible`;
            } else {
              const title = await page.title();
              step.expected = step.expected || 'Page loads with HTTP < 400';
              step.actual = `Loaded "${title || page.url()}" (HTTP ${lastStatusCode || 200})`;
              step.detail = `Page loaded (${title || page.url()})`;
            }
          }

          const shot = await captureStepSnapshot(step.stepNumber);
          if (shot) {
            step.screenshotDataUrl = shot.dataUrl;
            step.screenshotUrl = shot.url;
          }

          const pageTitle = await page.title().catch(() => '');
          const bodyPreview = await page.locator('body').innerText().catch(() => '');
          run.targetUrl = maskText(page.url());
          run.pageSnapshot = {
            url: maskText(page.url()),
            statusCode: lastStatusCode || 200,
            title: maskText(pageTitle || page.url()),
            contentType: 'text/html',
            textPreview: maskText(bodyPreview.replace(/\s+/g, ' ').trim().slice(0, 600)),
            htmlBytes: Buffer.byteLength(bodyPreview, 'utf8'),
          };
          if (step.detail) step.detail = maskText(step.detail);
          if (step.actual) step.actual = maskText(step.actual);
          if (step.expected) step.expected = maskText(step.expected);

          step.status = 'Passed';
          step.completedAt = new Date().toISOString();
          step.durationMs = Math.max(15, Math.round(performance.now() - stepStartPerf));
          logs.push(
            maskText(
              `[${step.completedAt}] Step ${step.stepNumber} PASSED [Skill: ${skillLabel}${step.toolUsed ? ` · ${step.toolUsed}` : ''}${attempt > 1 ? ` · attempt ${attempt}` : ''}]: ${step.action}`
            )
          );
          succeeded = true;
          break;
        } catch (err) {
          lastErr = err;
          const recovery = !execState.stopped
            ? await investigateAndRecoverStep({ page, step, plan, err, attempt }).catch(() => null)
            : null;
          if (recovery) {
            const safeRec = {
              ...recovery,
              issue: maskText(recovery.issue || ''),
              investigation: maskText(recovery.investigation || ''),
              recoveryAction: maskText(recovery.recoveryAction || ''),
            };
            run.recoveryHistory = run.recoveryHistory || [];
            run.recoveryHistory.push(safeRec);
            logs.push(
              `[${safeRec.timestamp}] Step ${step.stepNumber} investigation: ${safeRec.investigation}`
            );
            logs.push(
              `[${safeRec.timestamp}] Step ${step.stepNumber} recovery (${safeRec.recovered ? 'RETRY' : 'NO-RECOVERY'}): ${safeRec.recoveryAction}`
            );
          }
          if (
            attempt < maxAttempts &&
            !execState.stopped &&
            (isTransientPlaywrightError(err) || recovery?.recovered)
          ) {
            emitRunEvent(execState);
            await page.waitForTimeout(350 * attempt).catch(() => {});
            continue;
          }
          break;
        }
      }

      if (!succeeded && !execState.stopped) {
        const shot = await captureStepSnapshot(step.stepNumber);
        if (shot) {
          step.screenshotDataUrl = shot.dataUrl;
          step.screenshotUrl = shot.url;
        }
        step.status = 'Failed';
        step.completedAt = new Date().toISOString();
        step.durationMs = Math.max(15, Math.round(performance.now() - stepStartPerf));
        step.error = maskText(lastErr?.message || 'Step execution failed.');
        step.detail = step.error;
        if (step.expected && !step.actual) {
          step.actual = step.error;
        }
        run.errors.push(`Step ${step.stepNumber}: ${step.error}`);
        logs.push(
          maskText(
            `[${step.completedAt}] Step ${step.stepNumber} FAILED [Skill: ${skillLabel}${step.toolUsed ? ` · ${step.toolUsed}` : ''}]: ${step.error}`
          )
        );
        for (let j = i + 1; j < run.steps.length; j++) {
          run.steps[j].status = 'Skipped';
          run.steps[j].detail = 'Skipped after earlier failure.';
          run.steps[j].skillUsed = skillLabel;
        }
        emitRunEvent(execState);
        break;
      }

      emitRunEvent(execState);
    }

    // Evaluate explicit test assertions against the live page
    const enabledAssertions = (Array.isArray(assertions) ? assertions : []).filter((a) => a && a.enabled !== false);
    if (enabledAssertions.length > 0 && !execState.stopped) {
      const anyStepFailed = run.steps.some((s) => s.status === 'Failed');
      if (anyStepFailed) {
        run.assertions = enabledAssertions.map((a, idx) => ({
          id: a.id || `assert_${idx + 1}`,
          type: a.type,
          label: maskText(buildAssertionLabel(a)),
          target: a.target ? maskText(a.target) : undefined,
          attribute: a.attribute || undefined,
          operator: a.operator || undefined,
          expected: maskText(String(a.expected || '')),
          actual: 'Skipped because a preceding test step failed',
          passed: false,
          durationMs: 0,
          error: 'Skipped after step failure',
        }));
      } else {
        logs.push(`[${new Date().toISOString()}] Evaluating ${enabledAssertions.length} configured assertion(s)...`);
        const runtimeAssertions = governanceSession
          ? enabledAssertions.map((a) => governanceSession.rehydrateAssertionForRuntime(a))
          : enabledAssertions;
        const rawAssertions = await evaluateWebAssertionsCli(
          page,
          runtimeAssertions,
          run,
          effectiveTimeout,
          captureStepSnapshot
        );
        run.assertions = rawAssertions.map((aRes, idx) => {
          const orig = enabledAssertions[idx] || aRes;
          return {
            ...aRes,
            label: maskText(buildAssertionLabel(orig)),
            target: orig.target ? maskText(orig.target) : aRes.target ? maskText(aRes.target) : undefined,
            expected: maskText(String(orig.expected ?? aRes.expected ?? '')),
            actual: maskText(String(aRes.actual || '')),
            ...(aRes.error ? { error: maskText(aRes.error) } : {}),
          };
        });
        for (const aRes of run.assertions) {
          logs.push(
            maskText(
              `[${new Date().toISOString()}] Assertion "${aRes.label}": ${aRes.passed ? 'PASSED' : 'FAILED'} (Expected: ${aRes.expected} | Actual: ${aRes.actual})`
            )
          );
          if (!aRes.passed) {
            run.errors.push(
              maskText(`Assertion "${aRes.label}": Expected "${aRes.expected}", got "${aRes.actual}"`)
            );
          }
        }
        emitRunEvent(execState);
      }
    }
  } catch (err) {
    const msg = maskText(err?.message || 'Failed to launch browser.');
    run.errors.push(msg);
    logs.push(`[${new Date().toISOString()}] Browser error: ${msg}`);
    if (run.steps.length > 0) {
      run.steps[0].status = 'Failed';
      run.steps[0].completedAt = new Date().toISOString();
      run.steps[0].skillUsed = skillLabel;
      run.steps[0].error = msg;
      run.steps[0].detail = msg;
      for (let j = 1; j < run.steps.length; j++) {
        run.steps[j].status = 'Skipped';
        run.steps[j].skillUsed = skillLabel;
      }
    }
    const enabledAssertions = (Array.isArray(assertions) ? assertions : []).filter((a) => a && a.enabled !== false);
    if (enabledAssertions.length > 0) {
      run.assertions = enabledAssertions.map((a, idx) => ({
        id: a.id || `assert_${idx + 1}`,
        type: a.type,
        label: maskText(buildAssertionLabel(a)),
        target: a.target ? maskText(a.target) : undefined,
        expected: maskText(String(a.expected || '')),
        actual: msg,
        passed: false,
        durationMs: 0,
        error: msg,
      }));
    }
  } finally {
    if (previewStreamer) {
      await previewStreamer.stop().catch(() => {});
    }
    execState.previewFrame = null;
    execState.previewFrameType = null;
    if (browserInstance) {
      await Promise.race([
        browserInstance.close().catch(() => {}),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
      if (browserInstance.isConnected()) {
        browserInstance.close().catch(() => {});
      }
    }
    execState.browserInstance = null;
  }
}
