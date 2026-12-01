import { runAiCliAgent } from './ai-agents.mjs';
import { formatInspectionForPrompt, inspectWebsiteWithPlaywrightAndRea } from './website-inspector.mjs';
import {
  autoVaultIssuedSecrets,
  createEphemeralGovernanceSession,
  DEFAULT_GOVERNANCE_POLICY,
  evaluateHighRiskExposureDecision,
  replaceTokensWithVaultPlaceholders,
  ZERO_RETENTION_SYSTEM_DIRECTIVE,
} from './security-governance.mjs';

const SUPPORTED_CATEGORIES = new Set(['Positive', 'Negative', 'Boundary', 'Validation']);
const SUPPORTED_PRIORITIES = new Set(['Critical', 'High', 'Medium', 'Low']);
const SUPPORTED_ASSERTION_TYPES = new Set([
  'text_visible',
  'text_not_visible',
  'element_visible',
  'element_not_visible',
  'element_text',
  'element_attribute',
  'element_count',
  'url_contains',
  'url_equals',
  'title_contains',
  'title_equals',
  'no_console_errors',
  'custom_eval',
]);

function normalizeAssertionType(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (SUPPORTED_ASSERTION_TYPES.has(s)) return s;
  if (s.includes('not_visible') || s.includes('hidden') || s.includes('absent')) {
    return s.includes('text') ? 'text_not_visible' : 'element_not_visible';
  }
  if (s.includes('console')) return 'no_console_errors';
  if (s.includes('url') && s.includes('equal')) return 'url_equals';
  if (s.includes('url')) return 'url_contains';
  if (s.includes('title') && s.includes('equal')) return 'title_equals';
  if (s.includes('title')) return 'title_contains';
  if (s.includes('count')) return 'element_count';
  if (s.includes('attr')) return 'element_attribute';
  if (s.includes('element') && s.includes('text')) return 'element_text';
  if (s.includes('element') || s.includes('selector')) return 'element_visible';
  return 'text_visible';
}

const NEGATIVE_CATEGORY_RE = /\b(?:neg|negative|invalid|error|fail(?:ed|ure)?|sad[\s_-]*path|unhappy|unauthori[sz]ed|reject(?:ed)?|denied|wrong|incorrect|malformed|adversarial|security)\b/i;
const BOUNDARY_CATEGORY_RE = /\b(?:bound|boundary|limit|edge|length|min(?:imum)?|max(?:imum)?|overflow|threshold|range)\b/i;
const VALIDATION_CATEGORY_RE = /\b(?:val|validation|required|empty|blank|missing|format|constraint)\b/i;
const POSITIVE_CATEGORY_RE = /\b(?:pos|positive|happy[\s_-]*path|valid(?:ity)?|success(?:ful)?|smoke)\b/i;

function isHappyPathText(text = '') {
  const s = String(text || '').toLowerCase();
  const hasPosCue = /\b(?:positive\s+login|valid\s+credentials|valid\s+username\s+and\s+password|logged[-\s]in[-\s]successfully|successfully\s+logged\s+in|log\s*out\s+button\s+is\s+displayed|successful\s+(?:login|url\s+redirect)|happy\s*path)\b/i.test(s);
  const hasNegCue = /\b(?:invalid|incorrect|wrong|error|fail|fails|rejected|denied|empty|blank|missing|stays\s+on\s+login|cannot\s+log)\b/i.test(s);
  return hasPosCue && !hasNegCue;
}

export function inferPromptCategoryFocus(prompt = '') {
  const text = String(prompt || '').trim();
  if (!text) return null;
  if (/\b(?:all\s+(?:4\s+)?(?:types|categories)|comprehensive|end[-\s]to[-\s]end\s+suite)\b/i.test(text)) {
    return null;
  }

  const wantsNegative = /\bnegative\b/i.test(text);
  const wantsPositive = /\bpositive\b/i.test(text);
  const wantsBoundary = /\bboundary\b/i.test(text);
  const wantsValidation =
    /\bvalidation\s+(?:test|case|scenario|suite|check)s?\b/i.test(text) ||
    /\b(?:only|just|strictly|exclusively|generate|create|write)\s+(?:[\w\s,]+?\b)?validation\b/i.test(text);

  const inferred = [];
  if (wantsPositive) inferred.push('Positive');
  if (wantsNegative) inferred.push('Negative');
  if (wantsBoundary) inferred.push('Boundary');
  if (wantsValidation) inferred.push('Validation');

  if (inferred.length === 0) return null;
  return inferred;
}

export function resolveEffectiveCategories(requestedCategories, prompt = '') {
  const fallbackAll = ['Positive', 'Negative', 'Boundary', 'Validation'];
  const normalizedReq =
    Array.isArray(requestedCategories) && requestedCategories.length > 0
      ? Array.from(new Set(requestedCategories.map((c) => normalizeCategory(c))))
      : [...fallbackAll];

  const promptFocus = inferPromptCategoryFocus(prompt);
  if (!promptFocus || promptFocus.length === 0) {
    return normalizedReq;
  }

  const allDefaultsSelected = fallbackAll.every((c) => normalizedReq.includes(c));
  const explicitRestrictivePhrase =
    /\b(?:only|just|exclusively|strictly)\b/i.test(prompt) ||
    /\b(?:generate|create|write|give|build|make)\s+(?:the\s+|some\s+|all\s+)?(?:negative|positive|boundary|validation)\b/i.test(prompt);

  if ((allDefaultsSelected || explicitRestrictivePhrase) && promptFocus.length < fallbackAll.length) {
    return promptFocus;
  }
  return normalizedReq;
}

function normalizeCategory(raw, contextText = '', allowedCategories = null) {
  const s = String(raw || '').trim().toLowerCase();
  if (s) {
    if (s.includes('neg') || NEGATIVE_CATEGORY_RE.test(s)) return 'Negative';
    if (s.includes('bound') || BOUNDARY_CATEGORY_RE.test(s)) return 'Boundary';
    if (s.includes('val') || VALIDATION_CATEGORY_RE.test(s)) return 'Validation';
    if (s.includes('pos') || POSITIVE_CATEGORY_RE.test(s)) return 'Positive';
  }

  const ctx = String(contextText || '').trim();
  if (ctx) {
    const looksHappy = isHappyPathText(ctx);
    const looksNeg = NEGATIVE_CATEGORY_RE.test(ctx);
    const looksBound = BOUNDARY_CATEGORY_RE.test(ctx);
    const looksVal = VALIDATION_CATEGORY_RE.test(ctx);

    if (Array.isArray(allowedCategories) && allowedCategories.length === 1) {
      const only = allowedCategories[0];
      if (only === 'Negative' && !looksHappy) return 'Negative';
      if (only === 'Boundary' && (looksBound || !looksHappy)) return 'Boundary';
      if (only === 'Validation' && (looksVal || looksNeg || !looksHappy)) return 'Validation';
      if (only === 'Positive' && (looksHappy || !looksNeg)) return 'Positive';
    }

    if (looksNeg && !looksHappy) return 'Negative';
    if (looksBound && !looksHappy) return 'Boundary';
    if (looksVal && !looksHappy) return 'Validation';
  }

  if (Array.isArray(allowedCategories) && allowedCategories.length === 1) {
    return allowedCategories[0];
  }
  return 'Positive';
}

function normalizePriority(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('crit')) return 'Critical';
  if (s.includes('high')) return 'High';
  if (s.includes('low')) return 'Low';
  return 'Medium';
}

function normalizeTestCase(raw, index, fallbackUrl, inspection = null, effectiveCategories = null) {
  let steps = Array.isArray(raw?.steps)
    ? raw.steps.map((s) => String(s || '').trim()).filter(Boolean)
    : typeof raw?.steps === 'string'
      ? raw.steps
          .split(/\r?\n/)
          .map((s) => s.replace(/^\s*(?:\d+[.):]|[-*])\s*/, '').trim())
          .filter(Boolean)
      : [`Open ${fallbackUrl}`, 'Verify page loads without errors'];

  if (steps.length > 0 && !/^(open|navigate|go\s+to|visit)\b/i.test(steps[0])) {
    steps = [`Open ${fallbackUrl}`, ...steps];
  }

  const rawCategoryField =
    raw?.category ?? raw?.testCategory ?? raw?.test_category ?? raw?.type ?? raw?.testType ?? raw?.tag;
  const contextBlob = [
    raw?.title,
    raw?.objective,
    raw?.expectedResult,
    steps.join(' '),
  ]
    .filter(Boolean)
    .join(' ');
  let category = normalizeCategory(rawCategoryField, contextBlob, effectiveCategories);

  // If the LLM returned an explicit single-category intent (e.g., ONLY Negative) and generated negative/empty-input scenarios tagged as Validation/Boundary/Positive, align non-happy cases cleanly
  if (Array.isArray(effectiveCategories) && effectiveCategories.length === 1) {
    const targetOnly = effectiveCategories[0];
    if (targetOnly === 'Negative' && !isHappyPathText(contextBlob)) {
      category = 'Negative';
    } else if (category !== targetOnly && effectiveCategories.includes(targetOnly)) {
      if (targetOnly === 'Validation' && VALIDATION_CATEGORY_RE.test(contextBlob) && !isHappyPathText(contextBlob)) {
        category = 'Validation';
      } else if (targetOnly === 'Boundary' && BOUNDARY_CATEGORY_RE.test(contextBlob) && !isHappyPathText(contextBlob)) {
        category = 'Boundary';
      }
    }
  }

  const priority = normalizePriority(raw?.priority);

  const assertions = Array.isArray(raw?.assertions)
    ? raw.assertions
        .filter((a) => a && typeof a === 'object' && (a.type || a.expected || a.target))
        .map((a, idx) => ({
          id: a.id || `tc_${index + 1}_assert_${idx + 1}`,
          type: normalizeAssertionType(a.type),
          target: a.target ? String(a.target) : undefined,
          operator: a.operator || undefined,
          expected: String(a.expected ?? ''),
          enabled: true,
        }))
    : [];

  let groundedElements = Array.isArray(raw?.groundedElements)
    ? raw.groundedElements.map((e) => String(e).trim()).filter(Boolean)
    : [];

  if (groundedElements.length === 0 && inspection?.dom) {
    const stepBlob = steps.join(' ').toLowerCase();
    const matched = [];
    for (const inp of inspection.dom.inputs || []) {
      const label = inp.label || inp.placeholder || inp.name || inp.selector;
      if (label && (stepBlob.includes(label.toLowerCase()) || (inp.selector && stepBlob.includes(inp.selector.toLowerCase())))) {
        matched.push(inp.selector || label);
      }
    }
    for (const btn of inspection.dom.buttons || []) {
      if (btn.text && stepBlob.includes(btn.text.toLowerCase())) {
        matched.push(btn.selector || btn.text);
      }
    }
    groundedElements = Array.from(new Set(matched)).slice(0, 6);
  }

  return {
    id: String(raw?.id || `TC-${String(index + 1).padStart(3, '0')}`),
    title: String(raw?.title || `Test Case ${index + 1}`).trim(),
    category: SUPPORTED_CATEGORIES.has(category) ? category : 'Positive',
    priority: SUPPORTED_PRIORITIES.has(priority) ? priority : 'Medium',
    objective: String(raw?.objective || raw?.title || '').trim(),
    preconditions: String(raw?.preconditions || `Browser navigates to ${fallbackUrl}`).trim(),
    testData:
      raw?.testData && typeof raw.testData === 'object' && !Array.isArray(raw.testData)
        ? raw.testData
        : raw?.testData
          ? { input: String(raw.testData) }
          : {},
    steps,
    expectedResult: String(raw?.expectedResult || 'Page reflects expected behavior without errors.').trim(),
    assertions,
    groundedElements,
    approved: true,
  };
}

/**
 * Fallback synthesizer used strictly when no AI CLI agent or LLM provider is configured.
 * Inspects only real DOM controls returned by Playwright/REA and produces grounded starter cases.
 */
function synthesizeGroundedFallbackCases({ url, functionality, categories, inspection }) {
  const dom = inspection?.dom || {};
  const inputs = Array.isArray(dom.inputs) ? dom.inputs : [];
  const buttons = Array.isArray(dom.buttons) ? dom.buttons : [];
  const links = Array.isArray(dom.links) ? dom.links : [];
  const primaryHeading = dom.headings?.[0]?.text || inspection?.title || '';
  const submitBtn = buttons.find((b) => /submit|login|log in|sign in|register|search|go|continue|save/i.test(b.text)) || buttons[0];
  const want = new Set(categories.map((c) => normalizeCategory(c)));
  const cases = [];

  if (want.has('Positive')) {
    const posSteps = [`Open ${url}`];
    if (primaryHeading) posSteps.push(`Verify "${primaryHeading}" is visible`);
    for (const inp of inputs.slice(0, 3)) {
      const label = inp.label || inp.placeholder || inp.name || inp.selector;
      const sample =
        inp.type === 'email'
          ? 'qa.user@example.com'
          : inp.type === 'password'
            ? '{{TEST_PASSWORD}}'
            : inp.type === 'search'
              ? 'test'
              : 'Sample Input';
      posSteps.push(`Fill "${label}" with "${sample}"`);
    }
    if (submitBtn?.text) {
      posSteps.push(`Click "${submitBtn.text}"`);
    }
    cases.push({
      id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
      title: `${functionality !== 'General' ? `${functionality}: ` : ''}Page load and primary interactive flow`,
      category: 'Positive',
      priority: 'High',
      objective: `Verify ${inspection.finalUrl} renders core observed UI elements and accepts primary interaction.`,
      preconditions: `Target URL ${inspection.finalUrl} is reachable (observed HTTP ${inspection.statusCode}).`,
      testData: inputs.length
        ? Object.fromEntries(
            inputs.slice(0, 3).map((i) => [
              i.name || i.label || i.selector,
              i.type === 'password' ? '{{TEST_PASSWORD}}' : i.type === 'email' ? 'qa.user@example.com' : 'Sample Input',
            ])
          )
        : {},
      steps: posSteps,
      expectedResult: primaryHeading
        ? `"${primaryHeading}" renders visibly with no console errors.`
        : 'Page renders visibly with HTTP < 400 and no console errors.',
      assertions: [
        ...(primaryHeading ? [{ type: 'text_visible', expected: primaryHeading.slice(0, 40), enabled: true }] : []),
        { type: 'no_console_errors', expected: '0 errors', enabled: true },
      ],
      groundedElements: [
        ...inputs.slice(0, 3).map((i) => i.selector || i.label),
        ...(submitBtn ? [submitBtn.selector || submitBtn.text] : []),
      ].filter(Boolean),
      approved: true,
    });
  }

  const requiredInput = inputs.find((i) => i.required) || inputs[0];
  if (want.has('Validation') && requiredInput && submitBtn?.text) {
    const label = requiredInput.label || requiredInput.placeholder || requiredInput.name || requiredInput.selector;
    cases.push({
      id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
      title: `Validation check on "${label}" with empty submission`,
      category: 'Validation',
      priority: 'High',
      objective: `Verify form validation prevents invalid empty submission on observed field "${label}".`,
      preconditions: `Navigate to ${inspection.finalUrl}.`,
      testData: { [requiredInput.name || label]: '' },
      steps: [
        `Open ${url}`,
        `Clear "${label}"`,
        `Click "${submitBtn.text}"`,
        `Verify URL stays on ${new URL(inspection.finalUrl).hostname}`,
      ],
      expectedResult: `Submission is blocked or validation feedback is shown for "${label}".`,
      assertions: [{ type: 'url_contains', expected: new URL(inspection.finalUrl).hostname, enabled: true }],
      groundedElements: [requiredInput.selector || label, submitBtn.selector || submitBtn.text].filter(Boolean),
      approved: true,
    });
  }

  if (want.has('Negative') && (inputs.some((i) => i.type === 'email' || i.type === 'password') || inputs.length >= 2) && submitBtn?.text) {
    const firstInp = inputs.find((i) => i.type === 'email' || i.type === 'text') || inputs[0];
    const passInp = inputs.find((i) => i.type === 'password');
    const firstLabel = firstInp?.label || firstInp?.placeholder || firstInp?.selector || 'Username';
    const passLabel = passInp?.label || passInp?.placeholder || passInp?.selector || 'Password';

    const negUserSteps = [`Open ${url}`];
    if (firstInp) negUserSteps.push(`Fill "${firstLabel}" with "invalid_user_xyz"`);
    if (passInp) negUserSteps.push(`Fill "${passLabel}" with "{{TEST_PASSWORD}}"`);
    negUserSteps.push(`Click "${submitBtn.text}"`);
    cases.push({
      id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
      title: `Negative check: reject invalid ${firstLabel}`,
      category: 'Negative',
      priority: 'Critical',
      objective: `Verify login/submission fails cleanly when an invalid "${firstLabel}" is submitted.`,
      preconditions: `User is on ${inspection.finalUrl}.`,
      testData: { [firstInp?.name || firstLabel]: 'invalid_user_xyz' },
      steps: negUserSteps,
      expectedResult: 'Application rejects invalid input and shows appropriate error feedback without granting access.',
      assertions: [
        { type: 'url_contains', expected: new URL(inspection.finalUrl).hostname, enabled: true },
        { type: 'no_console_errors', expected: '0 errors', enabled: true },
      ],
      groundedElements: [firstInp?.selector, passInp?.selector, submitBtn.selector].filter(Boolean),
      approved: true,
    });

    if (passInp) {
      const negPassSteps = [`Open ${url}`];
      if (firstInp) negPassSteps.push(`Fill "${firstLabel}" with "testuser"`);
      negPassSteps.push(`Fill "${passLabel}" with "WrongPass#999"`);
      negPassSteps.push(`Click "${submitBtn.text}"`);
      cases.push({
        id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
        title: `Negative check: reject incorrect ${passLabel}`,
        category: 'Negative',
        priority: 'Critical',
        objective: `Verify system rejects wrong "${passLabel}" and prevents unauthorized navigation.`,
        preconditions: `User is on ${inspection.finalUrl}.`,
        testData: { [passInp.name || passLabel]: 'WrongPass#999' },
        steps: negPassSteps,
        expectedResult: 'Authentication fails cleanly and remains on login page with error indicator.',
        assertions: [
          { type: 'url_contains', expected: new URL(inspection.finalUrl).hostname, enabled: true },
          { type: 'no_console_errors', expected: '0 errors', enabled: true },
        ],
        groundedElements: [firstInp?.selector, passInp.selector, submitBtn.selector].filter(Boolean),
        approved: true,
      });

      cases.push({
        id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
        title: 'Negative check: submit form with empty credentials',
        category: 'Negative',
        priority: 'High',
        objective: 'Verify empty credential submission is rejected gracefully without server error or unauthorized access.',
        preconditions: `User is on ${inspection.finalUrl}.`,
        testData: { [firstInp?.name || firstLabel]: '', [passInp.name || passLabel]: '' },
        steps: [`Open ${url}`, `Click "${submitBtn.text}"`],
        expectedResult: 'Submission fails or displays validation/error feedback cleanly.',
        assertions: [
          { type: 'url_contains', expected: new URL(inspection.finalUrl).hostname, enabled: true },
          { type: 'no_console_errors', expected: '0 errors', enabled: true },
        ],
        groundedElements: [firstInp?.selector, passInp.selector, submitBtn.selector].filter(Boolean),
        approved: true,
      });
    }
  }

  if (want.has('Boundary') && inputs.length > 0) {
    const targetInput = inputs[0];
    const label = targetInput.label || targetInput.placeholder || targetInput.selector;
    const len = targetInput.maxLength ? Math.min(targetInput.maxLength + 5, 260) : 256;
    cases.push({
      id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
      title: `Boundary length check on "${label}" (${len} chars)`,
      category: 'Boundary',
      priority: 'Medium',
      objective: `Verify input handling at character length boundary on "${label}".`,
      preconditions: `Open ${inspection.finalUrl}.`,
      testData: { length: len, maxLengthAttr: targetInput.maxLength || 'unspecified' },
      steps: [
        `Open ${url}`,
        `Fill "${label}" with "${'a'.repeat(Math.min(len, 64))}"`,
        ...(submitBtn?.text ? [`Click "${submitBtn.text}"`] : []),
      ],
      expectedResult: targetInput.maxLength
        ? `Input obeys maxLength=${targetInput.maxLength} or shows length validation cleanly.`
        : 'Long string does not cause layout crash or console errors.',
      assertions: [{ type: 'no_console_errors', expected: '0 errors', enabled: true }],
      groundedElements: [targetInput.selector || label].filter(Boolean),
      approved: true,
    });
  }

  if (cases.length === 0 && links.length > 0) {
    const link = links[0];
    cases.push({
      id: 'TC-001',
      title: `Verify visible navigation link "${link.text}"`,
      category: 'Positive',
      priority: 'Medium',
      objective: `Ensure observed link "${link.text}" is clickable and navigates cleanly.`,
      preconditions: `Open ${inspection.finalUrl}.`,
      testData: { linkHref: link.href },
      steps: [`Open ${url}`, `Click "${link.text}"`, 'Verify page loads without errors'],
      expectedResult: `Target page loads cleanly after clicking "${link.text}".`,
      assertions: [{ type: 'no_console_errors', expected: '0 errors', enabled: true }],
      groundedElements: [link.text],
      approved: true,
    });
  }

  return cases;
}

/**
 * Generates structured QA test cases strictly grounded in real Playwright DOM inspection
 * and REA passive CDP analysis using the configured AI Agent or LLM provider.
 */
export async function generateGroundedTestCases({
  url,
  prompt = '',
  functionality = 'General',
  categories = ['Positive', 'Negative', 'Boundary', 'Validation'],
  inspection = null,
  includeRea = true,
  timeoutMs = 75000,
  aiAgentId = 'builtin-llm',
  llmConfig,
  requireLlm = false,
  governancePolicy = DEFAULT_GOVERNANCE_POLICY,
  decryptedVaultEntries = [],
  existingVault = [],
  isLlmReady,
  callLlmChat,
  extractJsonArray,
}) {
  const logs = [];
  const governanceSession = createEphemeralGovernanceSession(governancePolicy, decryptedVaultEntries);
  try {
    const siteInspection =
      inspection && inspection.finalUrl
        ? inspection
        : await inspectWebsiteWithPlaywrightAndRea({
            url,
            timeoutMs: 25000,
            includeRea,
            includeSecurityAudit: governancePolicy?.reaSecurityAudit !== false,
            logs,
          });

    if (!siteInspection.reachable) {
      return {
        ok: false,
        error: siteInspection.error || `Could not reach website "${url}".`,
        inspection: siteInspection,
        testCases: [],
        generatorSource: 'none',
        governance: governanceSession.getSummary({
          reaSecurityFindingsCount: siteInspection?.securityAudit?.findings?.length || 0,
        }),
        logs,
      };
    }

    // Scan prompt, URL, and inspection context BEFORE any external AI/LLM call
    const sanitizedPrompt = governanceSession.sanitizeForLlm(prompt || '');
    const sanitizedFinalUrl = governanceSession.sanitizeForLlm(siteInspection.finalUrl || url);
    const inspectionPromptContext = formatInspectionForPrompt(siteInspection, governanceSession);
    const govDecision = governanceSession.evaluateDecision();

    if (!govDecision.allowed) {
      return {
        ok: false,
        code: govDecision.code || 'GOVERNANCE_BLOCKED',
        error: govDecision.error,
        inspection: siteInspection,
        testCases: [],
        generatorSource: 'none',
        governance: governanceSession.getSummary({
          reaSecurityFindingsCount: siteInspection?.securityAudit?.findings?.length || 0,
        }),
        logs,
      };
    }

    const highRiskDecision = evaluateHighRiskExposureDecision(governancePolicy, siteInspection);
    if (!highRiskDecision.allowed) {
      return {
        ok: false,
        code: highRiskDecision.code,
        error: highRiskDecision.error,
        inspection: siteInspection,
        testCases: [],
        generatorSource: 'none',
        governance: governanceSession.getSummary({
          reaSecurityFindingsCount: siteInspection?.securityAudit?.findings?.length || 0,
        }),
        logs,
      };
    }

    const normalizedCategories = resolveEffectiveCategories(categories, sanitizedPrompt);
    const categoryStrictOnly = normalizedCategories.length < 4;
    const zeroRetention = governanceSession.policy.zeroRetentionMode !== false;

    const systemPrompt = `${zeroRetention ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n` : ''}You are a Principal QA Engineer creating structured automated Playwright test cases strictly grounded in real website inspection evidence.
CRITICAL GROUNDING & CATEGORY RULES:
1. NEVER invent website functionality, buttons, fields, labels, routes, error messages, or user credentials that do not appear in the Inspected DOM/REA evidence or the user's explicit prompt.
2. Reference ONLY real labels, placeholders, visible button texts, link texts, select options, or selectors from the inspection evidence.
3. Each test case's "steps" array MUST be clear, sequential natural-language actions starting with "Open ${sanitizedFinalUrl}" so Testora's Playwright runner can execute them directly (e.g., "Open ...", "Fill <exact label/selector> with <value>", "Click <exact button/link text>", "Select <option> in <label>", "Verify <short visible keyword/URL/title>").
4. If passwords or private credentials are required and NOT provided via {{VAULT_*}} / {{SEC_*}} placeholders (or when testing negative wrong-password inputs, use clearly synthetic invalid test values like "incorrectPassword"), NEVER fabricate valid production secrets. Preserve any {{SEC_*}} or {{VAULT_*}} placeholders verbatim.
5. STRICT CATEGORY REQUIREMENT: Requested categories are [${normalizedCategories.join(', ')}]${categoryStrictOnly ? ` ONLY` : ''} and focus functionality is "${functionality}". Every generated object MUST set "category" strictly to one of [${normalizedCategories.map((c) => `"${c}"`).join(', ')}]${categoryStrictOnly ? `. Do NOT generate ${['Positive', 'Negative', 'Boundary', 'Validation'].filter((c) => !normalizedCategories.includes(c)).join('/')} test cases — even if the page text itself describes happy-path examples!` : '.'}
6. Output ONLY a raw JSON array (starting with [ and ending with ]) of 4 to 8 test case objects. No markdown fences or prose.
Each object schema:
{
  "id": "TC-001",
  "title": "Concise test case title",
  "category": ${normalizedCategories.map((c) => `"${c}"`).join(' | ')},
  "priority": "Critical" | "High" | "Medium" | "Low",
  "objective": "What this case verifies",
  "preconditions": "Required initial state",
  "testData": { "field": "value" },
  "steps": ["Open ...", "Fill ...", "Click ...", "Verify ..."],
  "expectedResult": "Exact grounded observable outcome",
  "assertions": [{"type": "text_visible"|"url_contains"|"title_contains"|"element_visible"|"no_console_errors", "target": "optional selector/text", "expected": "short string"}],
  "groundedElements": ["actual observed selector or label"]
}`;

    const userPrompt = `Target Functionality: ${functionality}
Requested Test Categories (STRICT): ${normalizedCategories.join(', ')}
User Testing Requirements Prompt:
${sanitizedPrompt?.trim() || `Thoroughly cover observed ${functionality} flows for [${normalizedCategories.join(', ')}] on this website.`}

=== REAL PLAYWRIGHT + REA WEBSITE INSPECTION EVIDENCE ===
${inspectionPromptContext}`;

    let generatorSource = 'deterministic-dom-fallback';
    let agentName = null;
    let llmModel = null;
    let agentNotice = null;
    let rawCases = null;
    let localFallbackUsed = false;

    if (govDecision.forceLocalDeterministic) {
      localFallbackUsed = true;
      rawCases = synthesizeGroundedFallbackCases({
        url: sanitizedFinalUrl,
        functionality,
        categories: normalizedCategories,
        inspection: siteInspection,
      });
      generatorSource = 'local-governed-rea';
      agentNotice =
        'Governance Local-Only mode active: generated grounded test cases locally from REA + Playwright inspection with zero external LLM calls.';
    } else {
      if (aiAgentId && aiAgentId !== 'builtin-llm') {
        try {
          const res = await runAiCliAgent({
            agentId: aiAgentId,
            systemPrompt,
            userPrompt,
            llmConfig: isLlmReady(llmConfig) ? llmConfig : null,
            jsonMode: true,
            zeroRetention,
            timeoutMs: Math.max(60000, timeoutMs),
          });
          const parsed = extractJsonArray(res.output);
          if (Array.isArray(parsed) && parsed.length > 0) {
            rawCases = parsed;
            generatorSource = 'ai-agent';
            agentName = res.agent?.name || aiAgentId;
            llmModel = res.llmModel || null;
          } else {
            agentNotice = `${res.agent?.name || aiAgentId} did not return a JSON array; trying direct LLM fallback.`;
          }
        } catch (err) {
          agentNotice = err?.message || `AI Agent "${aiAgentId}" unavailable; falling back.`;
        }
      }

      if (!rawCases && isLlmReady(llmConfig)) {
        try {
          const raw = await callLlmChat({
            llmConfig,
            systemPrompt,
            userPrompt,
            jsonMode: true,
            zeroRetention,
            timeoutMs: Math.max(45000, timeoutMs),
          });
          const parsed = extractJsonArray(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            rawCases = parsed;
            generatorSource = 'builtin-llm';
            llmModel = llmConfig?.model || null;
          }
        } catch (err) {
          agentNotice = agentNotice || err?.message || 'LLM generation failed; used grounded DOM synthesizer.';
        }
      }

      if (!rawCases && requireLlm) {
        return {
          ok: false,
          code: !isLlmReady(llmConfig) ? 'LLM_NOT_CONFIGURED' : 'LLM_GENERATION_FAILED',
          inspection: siteInspection,
          error:
            agentNotice ||
            (!isLlmReady(llmConfig)
              ? 'LLM is not configured in Settings. Configure your AI provider, API key (if required), and model before generating test cases.'
              : 'LLM failed to return structured test cases. Verify your LLM provider settings and try again.'),
          testCases: [],
          generatorSource: 'none',
          governance: governanceSession.getSummary({
            reaSecurityFindingsCount: siteInspection?.securityAudit?.findings?.length || 0,
          }),
          logs,
        };
      }

      if (!rawCases) {
        localFallbackUsed = true;
        rawCases = synthesizeGroundedFallbackCases({
          url: sanitizedFinalUrl,
          functionality,
          categories: normalizedCategories,
          inspection: siteInspection,
        });
        if (!agentNotice && !isLlmReady(llmConfig) && aiAgentId === 'builtin-llm') {
          agentNotice =
            'No LLM API key or external AI CLI was active; synthesized starter cases directly from inspected DOM elements.';
        }
      }
    }

    // Promote any ephemeral {{SEC_*}} credentials into AES-256-GCM Credential Vault ({{VAULT_*}})
    // so saved/executed test cases remain 100% functional without ever storing plaintext secrets.
    const issuedCount = governanceSession.getIssuedSecretEntries().length;
    const { nextVault, secToVaultMap, rawToVaultMap } =
      issuedCount > 0
        ? await autoVaultIssuedSecrets(governanceSession, existingVault)
        : { nextVault: existingVault, secToVaultMap: new Map(), rawToVaultMap: new Map() };

    const protectCaseText = (val) =>
      governanceSession.maskTextForStorage(
        replaceTokensWithVaultPlaceholders(val, secToVaultMap, rawToVaultMap)
      );

    const scrubGeneratedCase = (tc) => ({
      ...tc,
      title: protectCaseText(tc.title),
      objective: protectCaseText(tc.objective),
      preconditions: protectCaseText(tc.preconditions),
      expectedResult: protectCaseText(tc.expectedResult),
      steps: (tc.steps || []).map((st) => protectCaseText(st)),
      assertions: (tc.assertions || []).map((a) => ({
        ...a,
        target: a.target ? protectCaseText(a.target) : a.target,
        expected: a.expected != null ? protectCaseText(a.expected) : a.expected,
      })),
      testData: Object.fromEntries(
        Object.entries(tc.testData || {}).map(([k, v]) => [
          k,
          typeof v === 'string' ? protectCaseText(v) : v,
        ])
      ),
    });

    const normalizeAndFilter = (items) => {
      const mapped = items.map((c, idx) =>
        scrubGeneratedCase(
          normalizeTestCase(c, idx, sanitizedFinalUrl, siteInspection, normalizedCategories)
        )
      );
      if (!categoryStrictOnly) return mapped;
      const allowedSet = new Set(normalizedCategories);
      const matching = mapped.filter((tc) => allowedSet.has(tc.category));
      return matching.map((tc, i) => ({
        ...tc,
        id: `TC-${String(i + 1).padStart(3, '0')}`,
      }));
    };

    let testCases = normalizeAndFilter(rawCases);

    // If the selected agent/model ignored the strict category constraint (e.g. emitted only Positive cases when Negative was requested), re-generate strictly
    if (categoryStrictOnly && testCases.length === 0) {
      if (!govDecision.forceLocalDeterministic && isLlmReady(llmConfig)) {
        try {
          const retryRaw = await callLlmChat({
            llmConfig,
            systemPrompt,
            userPrompt: `${userPrompt}\n\nIMPORTANT CORRECTION: Your previous response returned excluded category types. Generate ONLY [${normalizedCategories.join(', ')}] test cases and DO NOT include Positive/happy-path cases.`,
            jsonMode: true,
            zeroRetention,
            timeoutMs: Math.max(45000, timeoutMs),
          });
          const retryParsed = extractJsonArray(retryRaw);
          if (Array.isArray(retryParsed) && retryParsed.length > 0) {
            testCases = normalizeAndFilter(retryParsed);
          }
        } catch {
          // fall through to grounded synthesizer if retry fails
        }
      }
      if (testCases.length === 0) {
        const synth = synthesizeGroundedFallbackCases({
          url: sanitizedFinalUrl,
          functionality,
          categories: normalizedCategories,
          inspection: siteInspection,
        });
        testCases = normalizeAndFilter(synth);
        if (testCases.length > 0) {
          generatorSource = govDecision.forceLocalDeterministic ? 'local-governed-rea' : 'deterministic-dom-fallback';
          localFallbackUsed = true;
        }
      }
    }

    const governance = governanceSession.getSummary({
      localFallbackUsed,
      reaSecurityFindingsCount: siteInspection?.securityAudit?.findings?.length || 0,
    });

    logs.push(
      `[${new Date().toISOString()}] Generated ${testCases.length} grounded test case(s) via ${generatorSource}${agentName ? ` (${agentName})` : ''} · Governance: ${governance.mode}, redacted=${governance.redactedCount}, llmReceivedSecrets=false.`
    );

    return {
      ok: true,
      generatorSource,
      agentName,
      llmModel,
      agentNotice,
      inspection: siteInspection,
      testCases,
      governance,
      updatedVault: secToVaultMap.size > 0 ? nextVault : null,
      autoVaultedCount: secToVaultMap.size,
      logs,
    };
  } finally {
    governanceSession.destroy();
  }
}
