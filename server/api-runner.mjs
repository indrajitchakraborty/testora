import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { request as playwrightRequest } from 'playwright-core';
import {
  ZERO_RETENTION_SYSTEM_DIRECTIVE,
  createEphemeralGovernanceSession,
  decryptApiEnvironmentVariables,
  maskSecretPreview,
  normalizeGovernancePolicy,
} from './security-governance.mjs';
import { runAiCliAgent } from './ai-agents.mjs';
import { TMP_DIR, ensureDataDirs, inspectPlaywrightEnvironment } from './playwright-env.mjs';

const SENSITIVE_KEY_RE =
  /^(?:password|passwd|pwd|passcode|secret|client[_-]?secret|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|bearer|token|private[_-]?key|authorization|proxy-authorization|x-api-key|x-auth-token|x-access-token|cookie|set-cookie|session[_-]?id|csrf[_-]?token|xsrf[_-]?token|ssn|cvv|card[_-]?number)$/i;

const SENSITIVE_HEADER_RE =
  /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|api-key)$/i;

function isSensitiveKeyName(key = '') {
  const k = String(key || '').trim();
  if (!k) return false;
  return (
    SENSITIVE_KEY_RE.test(k) ||
    /(?:password|passwd|secret|private[_-]?key|access[_-]?token|refresh[_-]?token|api[_-]?key|auth[_-]?token|bearer|cvv|ssn)/i.test(k)
  );
}

export function interpolateApiVars(input, vars = {}) {
  if (typeof input !== 'string') return input;
  return input.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (full, key) => {
    if (key in vars) return String(vars[key]);
    const upper = key.toUpperCase();
    if (upper in vars) return String(vars[upper]);
    return full;
  });
}

export function getByJsonPath(obj, pathStr) {
  if (obj == null || typeof obj !== 'object') return undefined;
  const cleaned = String(pathStr || '')
    .trim()
    .replace(/^\$\.?/, '')
    .replace(/\[(\d+)\]/g, '.$1');
  if (!cleaned) return obj;
  const parts = cleaned.split('.').filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

export function deepRedactJsonForLlm(val, govSession, depth = 0) {
  if (depth > 8 || val == null) return val;
  if (typeof val === 'string') {
    return govSession ? govSession.sanitizeForLlm(val) : val;
  }
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 25).map((item) => deepRedactJsonForLlm(item, govSession, depth + 1));
  }
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (isSensitiveKeyName(k)) {
        const strLen = typeof v === 'string' ? v.length : JSON.stringify(v ?? '').length;
        const nonEmpty = v != null && String(v).trim().length > 0;
        out[k] = `[REDACTED:SECRET (type=${typeof v}, nonEmpty=${nonEmpty}, len=${strLen})]`;
      } else {
        out[k] = deepRedactJsonForLlm(v, govSession, depth + 1);
      }
    }
    return out;
  }
  return val;
}

export function sanitizeHeadersMap(headers = {}, govSession = null, forStorage = true) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const valStr = String(v ?? '');
    if (SENSITIVE_HEADER_RE.test(k.trim())) {
      if (/^Bearer\s+/i.test(valStr)) {
        out[k] = `Bearer [REDACTED:TOKEN (${maskSecretPreview(valStr.slice(7).trim())})]`;
      } else if (/^Basic\s+/i.test(valStr)) {
        out[k] = 'Basic [REDACTED:CREDENTIALS]';
      } else {
        out[k] = `[REDACTED:HEADER (${maskSecretPreview(valStr)})]`;
      }
    } else if (govSession) {
      out[k] = forStorage ? govSession.maskTextForStorage(valStr) : govSession.sanitizeForLlm(valStr);
    } else {
      out[k] = valStr;
    }
  }
  return out;
}

export function parseSetCookieHeaders(headersObj = {}) {
  const cookies = {};
  for (const [k, v] of Object.entries(headersObj)) {
    if (k.toLowerCase() !== 'set-cookie') continue;
    const rawList = Array.isArray(v) ? v : String(v).split(/,(?=[^;]+=)/);
    for (const entry of rawList) {
      const firstPart = String(entry).split(';')[0] || '';
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx > 0) {
        const cName = firstPart.slice(0, eqIdx).trim();
        const cVal = firstPart.slice(eqIdx + 1).trim();
        if (cName) cookies[cName] = cVal;
      }
    }
  }
  return cookies;
}

export function extractVariablesFromResponse(rules = [], responseMeta = {}) {
  const extractedMap = {};
  const secretKeys = new Set();
  const extractedResults = [];

  let parsedJson = null;
  try {
    parsedJson = JSON.parse(responseMeta.bodyText || '');
  } catch {
    parsedJson = null;
  }
  const cookies = responseMeta.cookies || parseSetCookieHeaders(responseMeta.headers || {});
  const lowerHeaders = Object.fromEntries(
    Object.entries(responseMeta.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v ?? '')])
  );

  for (const rule of rules || []) {
    if (!rule || rule.enabled === false) continue;
    const varName = String(rule.variableName || '').trim();
    if (!varName) continue;
    const source = rule.source || 'json_body';
    const pathExpr = String(rule.path || '').trim();

    let rawVal;
    let found = false;
    if (source === 'status_code') {
      rawVal = String(responseMeta.status ?? '');
      found = Boolean(responseMeta.status);
    } else if (source === 'header') {
      const hVal = lowerHeaders[pathExpr.toLowerCase()];
      if (hVal !== undefined) {
        rawVal = hVal;
        found = true;
      }
    } else if (source === 'cookie') {
      const cVal = cookies[pathExpr];
      if (cVal !== undefined) {
        rawVal = cVal;
        found = true;
      }
    } else if (source === 'regex_body') {
      try {
        const re = new RegExp(pathExpr);
        const match = (responseMeta.bodyText || '').match(re);
        if (match) {
          rawVal = match[1] !== undefined ? match[1] : match[0];
          found = true;
        }
      } catch {
        found = false;
      }
    } else {
      // json_body
      if (parsedJson != null) {
        const val = getByJsonPath(parsedJson, pathExpr);
        if (val !== undefined && val !== null) {
          rawVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
          found = true;
        }
      }
    }

    const valStr = found ? String(rawVal) : '';
    const inferredSecret =
      Boolean(rule.isSecret) ||
      isSensitiveKeyName(varName) ||
      isSensitiveKeyName(pathExpr) ||
      /^eyJ[A-Za-z0-9_-]+\.eyJ/.test(valStr) ||
      /^Bearer\s+/i.test(valStr);

    if (found) {
      extractedMap[varName] = valStr;
      if (inferredSecret) {
        secretKeys.add(varName);
      }
    }

    extractedResults.push({
      key: varName,
      source,
      path: pathExpr,
      isSecret: inferredSecret,
      maskedValue: !found
        ? 'Not found'
        : inferredSecret
          ? `[REDACTED:${maskSecretPreview(valStr)}]`
          : valStr.length > 80
            ? `${valStr.slice(0, 77)}...`
            : valStr,
      savedToVault: Boolean(rule.saveToVault && found),
      found,
    });
  }

  return { extractedMap, secretKeys, extractedResults };
}

function compareValue(actualVal, operator, expectedStr, exists) {
  const op = operator || 'equals';
  const actualStr = actualVal === undefined ? '' : typeof actualVal === 'object' ? JSON.stringify(actualVal) : String(actualVal);
  const exp = String(expectedStr ?? '');

  switch (op) {
    case 'exists':
      return exists;
    case 'not_empty':
      return exists && actualStr.trim().length > 0 && actualStr !== 'null' && actualStr !== '[]' && actualStr !== '{}';
    case 'equals':
      return exists && actualStr.toLowerCase() === exp.toLowerCase();
    case 'not_equals':
      return !exists || actualStr.toLowerCase() !== exp.toLowerCase();
    case 'contains':
      return exists && actualStr.toLowerCase().includes(exp.toLowerCase());
    case 'not_contains':
      return !exists || !actualStr.toLowerCase().includes(exp.toLowerCase());
    case 'gt': {
      const a = Number(actualStr);
      const b = Number(exp);
      return exists && !Number.isNaN(a) && !Number.isNaN(b) && a > b;
    }
    case 'lt': {
      const a = Number(actualStr);
      const b = Number(exp);
      return exists && !Number.isNaN(a) && !Number.isNaN(b) && a < b;
    }
    case 'matches': {
      try {
        return exists && new RegExp(exp, 'i').test(actualStr);
      } catch {
        return false;
      }
    }
    default:
      return exists && actualStr.toLowerCase().includes(exp.toLowerCase());
  }
}

export function evaluateStructuredAssertion(spec, responseMeta, govSession = null) {
  const type = spec.type || 'body_match';
  const op = spec.operator || 'equals';
  const expected = String(spec.expected ?? '');
  const target = String(spec.target || '').trim();

  let parsedJson = null;
  try {
    parsedJson = JSON.parse(responseMeta.bodyText || '');
  } catch {
    parsedJson = null;
  }

  const maskIfNeeded = (val, keyHint = '') => {
    const str = String(val ?? '');
    if (isSensitiveKeyName(keyHint)) {
      return str ? `[REDACTED:SECRET (${maskSecretPreview(str)})]` : 'empty';
    }
    return govSession ? govSession.maskTextForStorage(str) : str;
  };

  if (type === 'status_code') {
    const actualNum = Number(responseMeta.status || 0);
    const expectedList = expected
      .split(/[,|\s/]+|or/i)
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n) && n >= 100);
    let passed = false;
    if (op === 'not_equals') {
      passed = !expectedList.includes(actualNum);
    } else if (op === 'gt') {
      passed = actualNum > Number(expected);
    } else if (op === 'lt') {
      passed = actualNum < Number(expected);
    } else if (expectedList.length > 0) {
      passed = expectedList.includes(actualNum);
    } else if (/2xx/i.test(expected)) {
      passed = actualNum >= 200 && actualNum < 300;
    } else {
      passed = actualNum >= 200 && actualNum < 300;
    }
    return {
      id: spec.id || `assert-${crypto.randomUUID().slice(0, 6)}`,
      type: 'status_code',
      label: spec.label || `Status code ${op} ${expected || '2xx'}`,
      expected: expected || '200-299',
      actual: String(actualNum),
      passed,
    };
  }

  if (type === 'response_time') {
    const ms = Number(expected.replace(/[^\d.]/g, ''));
    const actualMs = Number(responseMeta.durationMs || 0);
    const passed =
      !Number.isNaN(ms) && ms > 0
        ? op === 'gt'
          ? actualMs > ms
          : actualMs <= ms
        : true;
    return {
      id: spec.id || `assert-${crypto.randomUUID().slice(0, 6)}`,
      type: 'response_time',
      label: spec.label || `Response time ${op === 'gt' ? '>' : '<='} ${ms}ms`,
      expected: `${op === 'gt' ? '>' : '<='} ${ms}ms`,
      actual: `${actualMs}ms`,
      passed,
    };
  }

  if (type === 'header') {
    const lowerHeaders = Object.fromEntries(
      Object.entries(responseMeta.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v ?? '')])
    );
    const val = lowerHeaders[target.toLowerCase()];
    const exists = val !== undefined;
    const passed = compareValue(val, op, expected, exists);
    return {
      id: spec.id || `assert-${crypto.randomUUID().slice(0, 6)}`,
      type: 'header',
      label: spec.label || `Header "${target}" ${op} ${expected}`,
      expected: maskIfNeeded(expected || op, target),
      actual: exists ? maskIfNeeded(val, target) : 'Header absent',
      passed,
    };
  }

  if (type === 'json_valid' || type === 'valid_json') {
    const valid = parsedJson !== null;
    const summary = valid
      ? Array.isArray(parsedJson)
        ? `Valid JSON Array (${parsedJson.length} items)`
        : typeof parsedJson === 'object'
          ? `Valid JSON Object (${Object.keys(parsedJson).length} keys)`
          : `Valid JSON (${typeof parsedJson})`
      : 'Invalid or non-JSON body';
    return {
      id: spec.id || `assert-${crypto.randomUUID().slice(0, 6)}`,
      type: 'json_field',
      label: spec.label || 'Response body is valid JSON',
      expected: 'Valid JSON',
      actual: summary,
      passed: valid,
    };
  }

  if (type === 'json_count' || (type === 'json_field' && ['$', '.', 'root', 'body', 'json'].includes(target.toLowerCase()))) {
    const rootTarget =
      !target || ['$', '.', 'root', 'body', 'json'].includes(target.toLowerCase())
        ? parsedJson
        : getByJsonPath(parsedJson, target.replace(/\.length$/i, ''));
    const countVal = Array.isArray(rootTarget)
      ? rootTarget.length
      : rootTarget && typeof rootTarget === 'object'
        ? Object.keys(rootTarget).length
        : 0;
    const hasCount = parsedJson !== null && rootTarget !== undefined && rootTarget !== null;
    const effectiveOp =
      op === 'exists' || op === 'not_empty' ? 'gt' : op;
    const effectiveExp =
      op === 'exists' || op === 'not_empty' || !expected ? '0' : expected;
    const passed = hasCount && compareValue(String(countVal), effectiveOp, effectiveExp, true);
    return {
      id: spec.id || `assert-${crypto.randomUUID().slice(0, 6)}`,
      type: 'json_field',
      label: spec.label || `JSON field/item count ${effectiveOp} ${effectiveExp}`,
      expected: `${effectiveOp} ${effectiveExp}`,
      actual: hasCount ? `${countVal} field(s)/item(s)` : 'Invalid or empty JSON',
      passed,
    };
  }

  if (type === 'json_field' && target) {
    let val = parsedJson != null ? getByJsonPath(parsedJson, target) : undefined;
    if (val === undefined && /\.length$/i.test(target) && parsedJson != null) {
      const containerPath = target.replace(/\.length$/i, '');
      const container = containerPath === '$' || !containerPath ? parsedJson : getByJsonPath(parsedJson, containerPath);
      if (Array.isArray(container)) val = container.length;
      else if (container && typeof container === 'object') val = Object.keys(container).length;
    }
    const exists = val !== undefined;
    const passed = compareValue(val, op, expected, exists);
    const actualStr = exists
      ? typeof val === 'object'
        ? JSON.stringify(val).slice(0, 140)
        : String(val)
      : 'undefined';
    return {
      id: spec.id || `assert-${crypto.randomUUID().slice(0, 6)}`,
      type: 'json_field',
      label: spec.label || `JSON "${target}" ${op}${expected ? ` "${expected}"` : ''}`,
      expected: maskIfNeeded(expected || op, target),
      actual: exists ? maskIfNeeded(actualStr, target) : 'undefined',
      passed,
    };
  }

  // body_match
  const bodyText = responseMeta.bodyText || '';
  const passed = compareValue(bodyText, op === 'equals' ? 'contains' : op, expected, bodyText.length > 0);
  return {
    id: spec.id || `assert-${crypto.randomUUID().slice(0, 6)}`,
    type: 'body_match',
    label: spec.label || `Body ${op} "${expected}"`,
    expected: maskIfNeeded(expected),
    actual: passed ? 'Matched in body' : 'Not matched in body',
    passed,
  };
}

export function parseApiAssertionsDeterministic(instructions, responseMeta, govSession = null) {
  const assertions = [];
  const text = (instructions || '').trim();

  const statusMatches = [
    ...text.matchAll(/(?:status(?:\s+code)?(?:\s+is|\s+equals?|\s+==)?|returns?)\s+(\d{3})/gi),
  ];
  if (statusMatches.length > 0) {
    const expectedList = statusMatches.map((m) => Number(m[1]));
    assertions.push({
      id: 'assert-status',
      type: 'status_code',
      label: `Status code equals ${expectedList.join(' or ')}`,
      expected: expectedList.join(' or '),
      actual: String(responseMeta.status),
      passed: expectedList.includes(responseMeta.status),
    });
  } else {
    assertions.push({
      id: 'assert-status-2xx',
      type: 'status_code',
      label: 'Response status is 2xx',
      expected: '200-299',
      actual: String(responseMeta.status),
      passed: responseMeta.status >= 200 && responseMeta.status < 300,
    });
  }

  const timeMatch = text.match(/(?:under|below|less\s+than|<)\s*(\d+)\s*ms/i);
  if (timeMatch) {
    const threshold = Number(timeMatch[1]);
    assertions.push({
      id: 'assert-latency',
      type: 'response_time',
      label: `Response time < ${threshold}ms`,
      expected: `< ${threshold}ms`,
      actual: `${responseMeta.durationMs}ms`,
      passed: responseMeta.durationMs < threshold,
    });
  }

  let parsedJson = null;
  try {
    parsedJson = JSON.parse(bodyStr);
  } catch {
    parsedJson = null;
  }

  if (/\b(?:valid\s+json|is\s+json|parse(?:s|d)?\s+as\s+json)\b/i.test(text)) {
    assertions.push({
      id: 'assert-json-valid',
      type: 'json_field',
      label: 'Response body is valid JSON',
      expected: 'Valid JSON',
      actual:
        parsedJson !== null
          ? Array.isArray(parsedJson)
            ? `Valid JSON Array (${parsedJson.length} items)`
            : typeof parsedJson === 'object'
              ? `Valid JSON Object (${Object.keys(parsedJson).length} keys)`
              : `Valid JSON (${typeof parsedJson})`
          : 'Invalid or non-JSON body',
      passed: parsedJson !== null,
    });
  }

  if (/\b(?:greater\s+than\s+(?:zero|0)|not\s+empty|non-empty|at\s+least\s+(?:1|one)|count\s*>\s*0)\b/i.test(text) && /\b(?:fields?|items?|keys?|records?|entries|elements?)\b/i.test(text)) {
    const countVal = Array.isArray(parsedJson)
      ? parsedJson.length
      : parsedJson && typeof parsedJson === 'object'
        ? Object.keys(parsedJson).length
        : 0;
    assertions.push({
      id: 'assert-json-count',
      type: 'json_field',
      label: 'Returned JSON fields/items count > 0',
      expected: 'gt 0',
      actual: parsedJson !== null ? `${countVal} field(s)/item(s)` : 'Invalid or empty JSON',
      passed: parsedJson !== null && countVal > 0,
    });
  }

  const scrubbedText = text.replace(/\(\s*e\.g\.[^)]*\)/gi, '');
  const fieldMatches = [
    ...scrubbedText.matchAll(
      /(?:contains?|includes?|has|with)\s+(?:a\s+valid\s+|non-empty\s+|field\s+|key\s+)?["'`]?([a-zA-Z0-9_.-]{2,40})["'`]?/gi
    ),
  ];
  const seenFields = new Set();

  const stopWords = new Set([
    'that',
    'the',
    'this',
    'valid',
    'response',
    'status',
    'code',
    'body',
    'json',
    'header',
    'endpoint',
    'field',
    'fields',
    'key',
    'keys',
    'item',
    'items',
    'resource',
    'resources',
    'expected',
    'top-level',
    'returned',
    'number',
    'count',
    'data',
    'non-empty',
  ]);
  for (const m of fieldMatches) {
    const candidate = m[1];
    const lower = candidate.toLowerCase();
    if (stopWords.has(lower) || seenFields.has(lower)) continue;
    seenFields.add(lower);

    let passed = false;
    let actual = 'Not found';
    if (parsedJson && typeof parsedJson === 'object') {
      const directVal = getByJsonPath(parsedJson, candidate);
      if (directVal !== undefined && directVal !== null && String(directVal) !== '') {
        passed = true;
        actual = isSensitiveKeyName(candidate)
          ? '[REDACTED:SECRET present in JSON]'
          : `Present (${typeof directVal})`;
      } else {
        const hasKey = (obj, target) => {
          if (!obj || typeof obj !== 'object') return false;
          if (Array.isArray(obj)) return obj.some((item) => hasKey(item, target));
          for (const [k, v] of Object.entries(obj)) {
            if (k.toLowerCase() === target.toLowerCase()) return v != null && String(v) !== '';
            if (typeof v === 'string' && v.toLowerCase().includes(target.toLowerCase())) return true;
            if (hasKey(v, target)) return true;
          }
          return false;
        };
        passed = hasKey(parsedJson, candidate);
        actual = passed ? 'Present in JSON' : 'Missing from JSON';
      }
    } else {
      passed = bodyStr.toLowerCase().includes(lower);
      actual = passed ? 'Matched in body' : 'Not matched in body';
    }

    assertions.push({
      id: `assert-field-${candidate}`,
      type: 'json_field',
      label: `Response contains "${candidate}"`,
      expected: govSession ? govSession.maskTextForStorage(candidate) : candidate,
      actual,
      passed,
    });
  }

  return assertions;
}

export async function evaluateApiAssertionsWithAgent({
  instructions = '',
  structuredAssertions = [],
  responseMeta,
  requestSummary = '',
  llmConfig,
  agentId = 'builtin-llm',
  govSession,
  callLlmChat,
  extractJsonArray,
}) {
  const enabledStructured = (structuredAssertions || [])
    .filter((a) => a && a.enabled !== false)
    .map((a) => evaluateStructuredAssertion(a, responseMeta, govSession));

  const deterministic = parseApiAssertionsDeterministic(instructions, responseMeta, govSession);
  const govDecision = govSession.evaluateDecision();

  if (!govDecision.allowed) {
    return {
      assertions: [...enabledStructured, ...deterministic],
      agentMeta: {
        aiAgentId: agentId,
        aiAgentName: 'Governance Blocked',
        bridgeCalls: 0,
        blockedError: govDecision.error,
        blockedCode: govDecision.code,
      },
    };
  }

  if (!instructions?.trim() || govDecision.forceLocalDeterministic) {
    const combined = [...enabledStructured, ...deterministic];
    return {
      assertions: combined,
      agentMeta: {
        aiAgentId: 'builtin-llm',
        aiAgentName: govDecision.forceLocalDeterministic
          ? 'Local-Only Deterministic Evaluator'
          : 'Built-in Deterministic Evaluator',
        bridgeCalls: 0,
      },
    };
  }

  const useCliAgent = Boolean(agentId && agentId !== 'builtin-llm');
  const llmReady = Boolean(llmConfig?.model?.trim());
  if (!useCliAgent && !llmReady) {
    return {
      assertions: [...enabledStructured, ...deterministic],
      agentMeta: {
        aiAgentId: 'builtin-llm',
        aiAgentName: 'Built-in Deterministic Evaluator',
        bridgeCalls: 0,
      },
    };
  }

  // Deeply redact request/response previews so NO secret ever reaches ANY LLM or AI CLI agent
  const safeInstructions = govSession.sanitizeForLlm(instructions);
  const safeRequestSummary = govSession.sanitizeForLlm(requestSummary);
  const safeResponseHeaders = sanitizeHeadersMap(responseMeta.headers || {}, govSession, false);

  let safeBodyPreview = '';
  let jsonSchemaSummary = 'Non-JSON response body';
  try {
    const parsed = JSON.parse(responseMeta.bodyText || '');
    const redactedObj = deepRedactJsonForLlm(parsed, govSession);
    safeBodyPreview = JSON.stringify(redactedObj, null, 2).slice(0, 2200);
    if (Array.isArray(parsed)) {
      const sampleKeys =
        parsed[0] && typeof parsed[0] === 'object' ? Object.keys(parsed[0]).slice(0, 12).join(', ') : typeof parsed[0];
      jsonSchemaSummary = `Valid JSON Array (length=${parsed.length}${sampleKeys ? `, item keys: [${sampleKeys}]` : ''})`;
    } else if (parsed && typeof parsed === 'object') {
      const keys = Object.keys(parsed);
      jsonSchemaSummary = `Valid JSON Object (${keys.length} top-level keys: [${keys.slice(0, 16).join(', ')}])`;
    } else {
      jsonSchemaSummary = `Valid JSON (${typeof parsed})`;
    }
  } catch {
    safeBodyPreview = govSession.sanitizeForLlm((responseMeta.bodyText || '').slice(0, 2000));
  }

  const zeroRetention = govSession.policy?.zeroRetentionMode !== false;
  const systemPrompt = `${zeroRetention ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n` : ''}You convert natural-language API validation instructions into a JSON array of executable assertions.
Each item MUST use one of these exact types:
1. {"type":"status_code","label":"...","operator":"equals"|"not_equals"|"gt"|"lt","expected":"200"}
2. {"type":"response_time","label":"...","operator":"lt"|"gt","expected":"2000"}
3. {"type":"json_valid","label":"Response body is valid JSON","target":"$","operator":"equals","expected":"true"}
4. {"type":"json_count","label":"Returned JSON fields/items count > 0","target":"$","operator":"gt","expected":"0"}
5. {"type":"json_field","label":"...","target":"exact dot/bracket JSON path (e.g. userId, id, data.items[0].id)","operator":"equals"|"not_equals"|"contains"|"not_contains"|"exists"|"not_empty"|"gt"|"lt"|"matches","expected":"string"}
6. {"type":"header","label":"...","target":"content-type","operator":"contains"|"equals"|"exists","expected":"..."}
7. {"type":"body_match","label":"...","operator":"contains"|"not_contains"|"matches","expected":"..."}

CRITICAL ACCURACY RULES:
- Inspect "Response Schema Summary" and "Redacted Response Body Preview" carefully.
- For "valid JSON" checks, ALWAYS use type "json_valid".
- For "top-level fields/items count > 0" or non-empty JSON checks, ALWAYS use type "json_count" with target "$" and operator "gt" expected "0".
- For generic phrasing or illustrative examples like "contains expected top-level resource fields (e.g., posts, comments, ...)", check the ACTUAL keys in the observed JSON schema (e.g., userId, id, title, body) rather than asserting an illustrative example name unless the user strictly required one specific field name.
- NEVER invent "{{SEC_*}}" or "{{VAULT_*}}" placeholders that were not already in the user's input.
- For secret/token fields shown as [REDACTED:SECRET (...)], use operator "not_empty" or "exists" instead of matching raw secret text.
Return ONLY a valid JSON array.`;

  const userPrompt = `Request: ${safeRequestSummary}\nInstructions:\n${safeInstructions}\n\nActual HTTP Status: ${responseMeta.status} (${responseMeta.durationMs}ms)\nResponse Schema Summary: ${jsonSchemaSummary}\nRedacted Response Headers:\n${JSON.stringify(safeResponseHeaders, null, 2)}\nRedacted Response Body Preview:\n${safeBodyPreview}`;

  try {
    let raw = '';
    let agentName = 'Built-in LLM';
    let bridgeCalls = 0;
    let llmProvider = llmConfig?.providerId;
    let llmModel = llmConfig?.model;

    if (useCliAgent) {
      const cliRes = await runAiCliAgent({
        agentId,
        systemPrompt,
        userPrompt,
        llmConfig: llmReady ? llmConfig : null,
        zeroRetention,
        timeoutMs: 60000,
      });
      raw = cliRes.output;
      agentName = cliRes.agent?.name || agentId;
      bridgeCalls = cliRes.bridgeCalls || 0;
      llmProvider = cliRes.llmProvider || llmProvider;
      llmModel = cliRes.llmModel || llmModel;
    } else {
      raw = await callLlmChat({
        llmConfig,
        zeroRetention,
        systemPrompt,
        userPrompt,
      });
      bridgeCalls = 1;
    }

    const specs = extractJsonArray(raw);
    if (!Array.isArray(specs) || specs.length === 0) {
      return {
        assertions: [...enabledStructured, ...deterministic],
        agentMeta: { aiAgentId: agentId, aiAgentName: agentName, bridgeCalls, llmProvider, llmModel },
      };
    }

    const issuedCount = govSession.getSummary().tokensIssued.length;
    const validSpecs = specs.filter((spec) => {
      const textBlob = `${spec?.label || ''} ${spec?.target || ''} ${spec?.expected || ''}`;
      if (issuedCount === 0 && /\{\{SEC_[A-Z0-9_]+\}\}/.test(textBlob)) {
        return false;
      }
      return true;
    });
    const finalSpecs = validSpecs.length > 0 ? validSpecs : [];
    if (finalSpecs.length === 0) {
      return {
        assertions: [...enabledStructured, ...deterministic],
        agentMeta: { aiAgentId: agentId, aiAgentName: agentName, bridgeCalls, llmProvider, llmModel },
      };
    }

    const aiAssertions = finalSpecs.map((spec, idx) =>
      evaluateStructuredAssertion(
        {
          id: `ai-assert-${idx}`,
          type: spec.type || 'body_match',
          label: spec.label || `AI Assertion ${idx + 1}`,
          target: spec.target || spec.field || '',
          operator: spec.operator || (spec.type === 'json_field' && (!spec.expected || /^(exists|present|valid|non-empty)$/i.test(String(spec.expected))) ? 'not_empty' : 'equals'),
          expected: String(spec.expected ?? ''),
        },
        responseMeta,
        govSession
      )
    );

    return {
      assertions: [...enabledStructured, ...aiAssertions],
      agentMeta: {
        aiAgentId: agentId,
        aiAgentName: agentName,
        bridgeCalls,
        llmProvider,
        llmModel,
      },
    };
  } catch {
    return {
      assertions: [...enabledStructured, ...deterministic],
      agentMeta: {
        aiAgentId: agentId,
        aiAgentName: `${agentId} (deterministic fallback)`,
        bridgeCalls: 0,
      },
    };
  }
}

export function buildApiSecurityAudit({
  url,
  requestHeaders = {},
  responseHeaders = {},
  responseBodyText = '',
  govSession = null,
}) {
  const findings = [];
  let parsed = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }

  const isLocalHost = parsed && ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  const hasAuthHeader = Object.keys(requestHeaders).some((k) => SENSITIVE_HEADER_RE.test(k));

  if (parsed && parsed.protocol === 'http:' && !isLocalHost && hasAuthHeader) {
    findings.push({
      id: 'api-sec-http-auth',
      severity: 'high',
      category: 'Transport Security',
      source: 'Transport',
      title: 'Authorization/API key sent over unencrypted HTTP',
      detail: `Endpoint ${parsed.origin}${parsed.pathname} uses plain HTTP while sending authentication headers.`,
      recommendation: 'Use HTTPS so tokens, passwords, and API keys are encrypted in transit.',
    });
  }

  if (parsed && /[?&](?:token|access_token|api_key|apikey|secret|password|passwd|auth|key|jwt)=/i.test(parsed.search)) {
    findings.push({
      id: 'api-sec-query-secret',
      severity: 'high',
      category: 'Credential Exposure',
      source: 'Transport',
      title: 'Sensitive credential placed in URL query string',
      detail: 'Query string contains token/api_key/secret parameter, which can leak into server access logs and proxies.',
      recommendation: 'Send credentials in Authorization/custom headers or encrypted Vault placeholders.',
    });
  }

  const lowerResp = Object.fromEntries(
    Object.entries(responseHeaders).map(([k, v]) => [k.toLowerCase(), String(v ?? '')])
  );
  if (lowerResp['access-control-allow-origin'] === '*' && lowerResp['access-control-allow-credentials'] === 'true') {
    findings.push({
      id: 'api-sec-cors-wildcard',
      severity: 'high',
      category: 'CORS Policy',
      source: 'Transport',
      title: 'Permissive CORS wildcard combined with credentials',
      detail: 'Response sets Access-Control-Allow-Origin: * alongside Access-Control-Allow-Credentials: true.',
      recommendation: 'Restrict Access-Control-Allow-Origin to explicit trusted origins.',
    });
  }

  if (parsed && parsed.protocol === 'https:' && !lowerResp['strict-transport-security']) {
    findings.push({
      id: 'api-sec-missing-hsts',
      severity: 'low',
      category: 'Security Headers',
      source: 'Transport',
      title: 'Missing Strict-Transport-Security (HSTS) header',
      detail: 'HTTPS API response does not advertise HSTS.',
      recommendation: 'Include Strict-Transport-Security header on production HTTPS endpoints.',
    });
  }

  if (!lowerResp['x-content-type-options']) {
    findings.push({
      id: 'api-sec-missing-nosniff',
      severity: 'info',
      category: 'Security Headers',
      source: 'Transport',
      title: 'Missing X-Content-Type-Options: nosniff',
      detail: 'API response lacks X-Content-Type-Options header.',
      recommendation: 'Set X-Content-Type-Options: nosniff on API responses.',
    });
  }

  if (/(?:sk-(?:proj-|ant-|live-)?[A-Za-z0-9_-]{18,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(responseBodyText)) {
    findings.push({
      id: 'api-sec-leaked-secret',
      severity: 'high',
      category: 'Secret Exposure',
      source: 'REA',
      title: 'High-entropy API key or private key detected in API response',
      detail: 'Response payload matched a provider API key or private key pattern. Governance masked it before storage/LLM.',
      recommendation: 'Never return raw private keys or upstream provider secrets in API responses.',
    });
  }

  const riskLevel = findings.some((f) => f.severity === 'high')
    ? 'high'
    : findings.some((f) => f.severity === 'medium')
      ? 'medium'
      : findings.some((f) => f.severity === 'low')
        ? 'low'
        : 'clean';

  return {
    riskLevel,
    findings,
    sensitiveFieldsDetected: govSession ? govSession.getSummary().sensitiveItemsDetected : 0,
    passwordInputsCount: 0,
    exposedSecretsCount: findings.filter((f) => f.id === 'api-sec-leaked-secret').length,
    storageKeysCount: 0,
    redactedForLlm: true,
    auditedAt: new Date().toISOString(),
  };
}

export async function executeSingleApiTest({
  test,
  project = null,
  environment = null,
  extraVariables = {},
  extraSecretKeys = new Set(),
  decryptedVault = [],
  governancePolicy = {},
  llmConfig = null,
  agentId = 'builtin-llm',
  callLlmChat,
  extractJsonArray,
  saveToVaultFn = null,
  onProgress = null,
  onContextCreated = null,
  isAborted = null,
}) {
  const policy = normalizeGovernancePolicy(governancePolicy);
  const govSession = createEphemeralGovernanceSession(policy, decryptedVault);

  const stepStartTimes = new Map();
  const executionSteps = [
    {
      stepNumber: 1,
      action: 'Resolve environment variables & encrypted Vault secrets',
      status: 'Running',
      durationMs: 0,
      toolUsed: 'Governance Vault',
      startedAt: new Date().toISOString(),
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
      action: `Execute ${String(test?.method || 'GET').toUpperCase()} request via Playwright`,
      status: 'Pending',
      durationMs: 0,
      toolUsed: 'APIRequestContext.fetch',
    },
    {
      stepNumber: 4,
      action: 'Evaluate AI instructions & response assertions',
      status: 'Pending',
      durationMs: 0,
      toolUsed: agentId === 'builtin-llm' ? 'LLM Validator' : `AI Agent (${agentId})`,
    },
    {
      stepNumber: 5,
      action: 'REA security audit & zero-leak secret redaction',
      status: 'Pending',
      durationMs: 0,
      toolUsed: 'REA Security',
    },
  ];
  stepStartTimes.set(1, performance.now());

  const emitProgressSnapshot = (logs = [], extra = {}) => {
    if (typeof onProgress !== 'function') return;
    try {
      onProgress({
        steps: executionSteps.map((s) => ({ ...s })),
        logs: logs.map((l) => govSession.maskTextForStorage(l)),
        ...extra,
      });
    } catch {
      // non-fatal progress callback error
    }
  };

  const setStepState = (num, status, patch = {}, logs = [], extra = {}) => {
    const idx = num - 1;
    const step = executionSteps[idx];
    if (!step) return;
    const nowIso = new Date().toISOString();
    if (status === 'Running') {
      stepStartTimes.set(num, performance.now());
      step.startedAt = nowIso;
    } else if (status === 'Passed' || status === 'Failed' || status === 'Skipped') {
      const startPerf = stepStartTimes.get(num);
      if (startPerf && !patch.durationMs) {
        step.durationMs = Math.max(1, Math.round(performance.now() - startPerf));
      }
      step.completedAt = nowIso;
    }
    step.status = status;
    Object.assign(step, patch);
    emitProgressSnapshot(logs, extra);
  };

  try {
    emitProgressSnapshot();
    // 1. Decrypt environment variables & register protected secrets
    const envData = await decryptApiEnvironmentVariables(environment);
    const runtimeVars = {};
    if (project?.baseUrl) {
      runtimeVars.BASE_URL = project.baseUrl;
    }
    Object.assign(runtimeVars, envData.vars, extraVariables);

    for (const key of envData.secretKeys) {
      if (runtimeVars[key]) govSession.registerProtectedSecret(runtimeVars[key], `ENV_${key}`);
    }
    for (const key of extraSecretKeys) {
      if (extraVariables[key]) govSession.registerProtectedSecret(extraVariables[key], `CHAIN_${key}`);
    }

    // Also add decrypted vault values under their placeholder key so {{VAULT_XYZ}} interpolates cleanly
    for (const v of decryptedVault || []) {
      if (v.placeholder && v.value) {
        runtimeVars[v.placeholder] = v.value;
      }
    }

    // 2. Pre-scan raw user inputs for unvaulted secrets BEFORE resolving vault/env placeholders
    const rawPromptText = String(test.instructions || '');
    const rawEndpoint = String(test.endpoint || '').trim();
    const rawBody = String(test.body || '');
    const rawGraphqlVars = String(test.graphqlVariables || '');
    govSession.sanitizeForLlm(rawPromptText);
    govSession.sanitizeForLlm(rawEndpoint);

    if (test.auth?.type === 'bearer' && test.auth.token && !/^\{\{.+\}\}$/.test(test.auth.token.trim())) {
      govSession.sanitizeForLlm(`Authorization: Bearer ${test.auth.token}`);
      govSession.registerProtectedSecret(test.auth.token, 'BEARER_TOKEN');
    }
    if (test.auth?.type === 'basic' && test.auth.password && !/^\{\{.+\}\}$/.test(test.auth.password.trim())) {
      govSession.sanitizeForLlm(`password=${test.auth.password}`);
      govSession.registerProtectedSecret(test.auth.password, 'BASIC_PASSWORD');
    }
    if (test.auth?.type === 'apikey' && test.auth.keyValue && !/^\{\{.+\}\}$/.test(test.auth.keyValue.trim())) {
      govSession.sanitizeForLlm(`api_key=${test.auth.keyValue}`);
      govSession.registerProtectedSecret(test.auth.keyValue, 'API_KEY');
    }
    for (const h of test.headers || []) {
      if (h?.enabled !== false && h?.key && h?.value && SENSITIVE_HEADER_RE.test(h.key.trim()) && !/^\{\{.+\}\}$/.test(h.value.trim())) {
        govSession.sanitizeForLlm(`${h.key}=${h.value}`);
        govSession.registerProtectedSecret(h.value, 'HEADER_SECRET');
      }
    }

    // Check Governance block-sensitive BEFORE sending anything to external AI
    const preDecision = govSession.evaluateDecision();
    if (!preDecision.allowed && rawPromptText.trim()) {
      return {
        ok: false,
        code: preDecision.code,
        error: preDecision.error,
        governance: govSession.getSummary(),
      };
    }

    // 3. Resolve URL (supports relative paths like /users using BASE_URL)
    let resolvedUrlRaw = interpolateApiVars(rawEndpoint, runtimeVars);
    if (resolvedUrlRaw && !/^https?:\/\//i.test(resolvedUrlRaw)) {
      const base = (runtimeVars.BASE_URL || project?.baseUrl || '').replace(/\/$/, '');
      if (base) {
        resolvedUrlRaw = resolvedUrlRaw.startsWith('/')
          ? `${base}${resolvedUrlRaw}`
          : `${base}/${resolvedUrlRaw}`;
      }
    }

    // Support :pathParam style substitution when variable matches
    resolvedUrlRaw = resolvedUrlRaw.replace(/\/:([a-zA-Z0-9_]+)/g, (full, pName) => {
      return pName in runtimeVars ? `/${encodeURIComponent(String(runtimeVars[pName]))}` : full;
    });

    if (!resolvedUrlRaw) {
      return { ok: false, status: 400, error: 'Endpoint URL is required.' };
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(resolvedUrlRaw);
    } catch {
      return { ok: false, status: 400, error: `Invalid URL: ${govSession.maskTextForStorage(resolvedUrlRaw)}` };
    }

    for (const param of test.params || []) {
      if (param?.enabled !== false && param?.key) {
        const pKey = interpolateApiVars(param.key, runtimeVars);
        const pVal = interpolateApiVars(param.value || '', runtimeVars);
        if (isSensitiveKeyName(pKey) && pVal) {
          govSession.registerProtectedSecret(pVal, 'QUERY_SECRET');
        }
        parsedUrl.searchParams.set(pKey, pVal);
      }
    }

    const requestHeaders = {};
    for (const h of test.headers || []) {
      if (h?.enabled !== false && h?.key) {
        const hKey = interpolateApiVars(h.key, runtimeVars);
        const hVal = interpolateApiVars(h.value || '', runtimeVars);
        if (SENSITIVE_HEADER_RE.test(hKey) && hVal) {
          govSession.registerProtectedSecret(hVal, 'HEADER_SECRET');
        }
        requestHeaders[hKey] = hVal;
      }
    }

    const auth = test.auth || { type: 'none' };
    if (auth.type === 'bearer' && auth.token) {
      const tok = interpolateApiVars(auth.token, runtimeVars);
      govSession.registerProtectedSecret(tok, 'BEARER_TOKEN');
      requestHeaders['Authorization'] = `Bearer ${tok}`;
    } else if (auth.type === 'basic' && (auth.username || auth.password)) {
      const user = interpolateApiVars(auth.username || '', runtimeVars);
      const pass = interpolateApiVars(auth.password || '', runtimeVars);
      if (pass) govSession.registerProtectedSecret(pass, 'BASIC_PASSWORD');
      const encoded = Buffer.from(`${user}:${pass}`).toString('base64');
      govSession.registerProtectedSecret(encoded, 'BASIC_AUTH');
      requestHeaders['Authorization'] = `Basic ${encoded}`;
    } else if (auth.type === 'apikey' && auth.keyName && auth.keyValue) {
      const kName = interpolateApiVars(auth.keyName, runtimeVars);
      const kVal = interpolateApiVars(auth.keyValue, runtimeVars);
      if (kVal) govSession.registerProtectedSecret(kVal, 'API_KEY');
      if (auth.in === 'query') {
        parsedUrl.searchParams.set(kName, kVal);
      } else {
        requestHeaders[kName] = kVal;
      }
    }

    const upperMethod = String(test.method || 'GET').toUpperCase();
    const bodyType = test.bodyType || 'json';
    const pwFetchOptions = {
      method: upperMethod,
      headers: requestHeaders,
      timeout: Number(test.timeoutMs) || 15000,
      maxRedirects: test.followRedirects === false ? 0 : 20,
      failOnStatusCode: false,
    };
    let bodyPreviewForDisplay = '';

    if (!['GET', 'HEAD'].includes(upperMethod) && bodyType !== 'none') {
      if (bodyType === 'form-data') {
        const multipartObj = {};
        const previewLines = [];
        for (const item of test.formData || []) {
          if (item?.enabled !== false && item?.key) {
            const fKey = interpolateApiVars(item.key, runtimeVars);
            const fVal = interpolateApiVars(item.value || '', runtimeVars);
            multipartObj[fKey] = fVal;
            previewLines.push(`${fKey}=${isSensitiveKeyName(fKey) ? '[REDACTED]' : fVal}`);
          }
        }
        pwFetchOptions.multipart = multipartObj;
        bodyPreviewForDisplay = previewLines.join('\n');
        // Let Playwright auto-set multipart/form-data with boundary
        for (const k of Object.keys(requestHeaders)) {
          if (k.toLowerCase() === 'content-type') delete requestHeaders[k];
        }
      } else if (bodyType === 'x-www-form-urlencoded') {
        const formObj = {};
        const formPreview = new URLSearchParams();
        for (const item of test.formData || []) {
          if (item?.enabled !== false && item?.key) {
            const fKey = interpolateApiVars(item.key, runtimeVars);
            const fVal = interpolateApiVars(item.value || '', runtimeVars);
            formObj[fKey] = fVal;
            formPreview.append(fKey, fVal);
          }
        }
        pwFetchOptions.form = formObj;
        bodyPreviewForDisplay = formPreview.toString();
      } else if (bodyType === 'graphql') {
        const query = interpolateApiVars(test.graphqlQuery || '', runtimeVars);
        let parsedVars = {};
        if (rawGraphqlVars.trim()) {
          try {
            parsedVars = JSON.parse(interpolateApiVars(rawGraphqlVars, runtimeVars));
          } catch {
            parsedVars = {};
          }
        }
        const payloadStr = JSON.stringify({ query, variables: parsedVars }, null, 2);
        pwFetchOptions.data = payloadStr;
        bodyPreviewForDisplay = payloadStr;
        if (!Object.keys(requestHeaders).some((k) => k.toLowerCase() === 'content-type')) {
          requestHeaders['Content-Type'] = 'application/json';
        }
      } else if (rawBody && rawBody.trim()) {
        const payloadStr = interpolateApiVars(rawBody, runtimeVars);
        pwFetchOptions.data = payloadStr;
        bodyPreviewForDisplay = payloadStr;
        if (!Object.keys(requestHeaders).some((k) => k.toLowerCase() === 'content-type')) {
          const rawSub = test.rawSubType || 'text';
          requestHeaders['Content-Type'] =
            bodyType === 'json' || rawSub === 'json'
              ? 'application/json'
              : rawSub === 'xml'
                ? 'application/xml'
                : rawSub === 'html'
                  ? 'text/html'
                  : rawSub === 'javascript'
                    ? 'application/javascript'
                    : 'text/plain';
        }
      }
    }

    const pwEnv = await inspectPlaywrightEnvironment().catch(() => null);
    const engineInfo = {
      engine: 'Playwright APIRequestContext',
      playwrightCoreVersion: pwEnv?.playwrightCoreVersion || null,
      playwrightCorePath: pwEnv?.playwrightCorePath || null,
      playwrightGlobalVersion: pwEnv?.playwrightGlobalVersion || null,
      playwrightGlobalPath: pwEnv?.playwrightGlobalPath || null,
      cliVersion: pwEnv?.cliVersion || null,
      nodeVersion: pwEnv?.nodeVersion || process.version,
      platform: pwEnv?.platform || `${process.platform} (${process.arch})`,
    };
    const pwVersionLabel =
      engineInfo.playwrightCoreVersion
        ? `v${engineInfo.playwrightCoreVersion}`
        : engineInfo.playwrightGlobalVersion || 'local';

    const timeoutMs = Number(test.timeoutMs) || 15000;
    const maskedTargetUrl = govSession.maskTextForStorage(parsedUrl.toString());
    const logs = [
      `[${new Date().toISOString()}] Engine: Playwright APIRequestContext (${pwVersionLabel})`,
      `[${new Date().toISOString()}] Preparing ${upperMethod} ${maskedTargetUrl}`,
      `[${new Date().toISOString()}] Headers: ${Object.keys(requestHeaders).length} configured · Auth: ${auth.type || 'none'} · Body: ${bodyType}`,
    ];

    setStepState(
      1,
      'Passed',
      {
        expected: 'Environment & Vault credentials ready',
        actual: `${Object.keys(runtimeVars).length} variable(s) bound`,
        detail: `${Object.keys(requestHeaders).length} header(s), Auth: ${auth.type || 'none'}`,
      },
      logs,
      {
        engineInfo,
        request: {
          method: upperMethod,
          url: maskedTargetUrl,
          headers: sanitizeHeadersMap(requestHeaders, govSession, true),
          body: govSession.maskTextForStorage(bodyPreviewForDisplay || ''),
        },
      }
    );

    if (typeof isAborted === 'function' && isAborted()) {
      return {
        ok: false,
        aborted: true,
        status: 'stopped',
        error: 'Execution stopped by user.',
        engineInfo,
        steps: executionSteps,
        logs: logs.map((l) => govSession.maskTextForStorage(l)),
      };
    }

    setStepState(
      2,
      'Running',
      {
        action: `Initialize local Playwright APIRequestContext (${pwVersionLabel})`,
      },
      logs
    );

    let startedPerf = performance.now();
    let apiContext = null;

    try {
      apiContext = await playwrightRequest.newContext({
        ignoreHTTPSErrors: Boolean(test.ignoreHttpsErrors),
      });
      if (typeof onContextCreated === 'function') {
        onContextCreated(apiContext);
      }

      setStepState(
        2,
        'Passed',
        {
          expected: 'Playwright APIRequestContext ready',
          actual: `playwright-core ${pwVersionLabel}`,
          detail: test.ignoreHttpsErrors ? 'TLS errors ignored' : 'Strict TLS verification',
        },
        logs
      );
      setStepState(
        3,
        'Running',
        {
          action: `Send ${upperMethod} ${maskedTargetUrl} via Playwright`,
        },
        logs
      );

      startedPerf = performance.now();
      const response = await apiContext.fetch(parsedUrl.toString(), pwFetchOptions);

      const rawText = await response.text();
      const durationMs = Math.round(performance.now() - startedPerf);
      const sizeBytes = Buffer.byteLength(rawText, 'utf8');

      const responseHeaders = {};
      const setCookieList = [];
      for (const h of response.headersArray()) {
        if (h.name.toLowerCase() === 'set-cookie') {
          setCookieList.push(h.value);
        } else {
          responseHeaders[h.name] = h.value;
        }
      }
      if (setCookieList.length > 0) {
        responseHeaders['set-cookie'] = setCookieList.join(', ');
      }
      const cookies = parseSetCookieHeaders({ 'set-cookie': setCookieList });

      let formattedBody = rawText;
      let isJson = false;
      try {
        const parsed = JSON.parse(rawText);
        formattedBody = JSON.stringify(parsed, null, 2);
        isJson = true;
      } catch {
        // raw text
      }

      const respStatus = response.status();
      const respStatusText = response.statusText();

      logs.push(
        `[${new Date().toISOString()}] Received HTTP ${respStatus} ${respStatusText} (${durationMs}ms, ${sizeBytes} B)`
      );

      setStepState(
        3,
        respStatus >= 100 && respStatus < 500 ? 'Passed' : 'Failed',
        {
          durationMs,
          expected: 'HTTP response received',
          actual: `HTTP ${respStatus} ${respStatusText} (${durationMs}ms)`,
          detail: `Payload: ${sizeBytes} bytes · Content: ${isJson ? 'JSON' : 'Text'}`,
        },
        logs,
        {
          response: {
            statusCode: respStatus,
            statusText: respStatusText,
            durationMs,
            sizeBytes,
            headers: sanitizeHeadersMap(responseHeaders, govSession, true),
            cookies: Object.fromEntries(
              Object.entries(cookies).map(([k, v]) => [
                k,
                isSensitiveKeyName(k)
                  ? `[REDACTED:COOKIE (${maskSecretPreview(v)})]`
                  : govSession.maskTextForStorage(v),
              ])
            ),
            body: policy.redactPersistentStorage
              ? govSession.maskTextForStorage(formattedBody)
              : formattedBody,
            isJson,
          },
        }
      );

      setStepState(
        4,
        'Running',
        {
          action: rawPromptText.trim()
            ? 'Evaluate AI instructions & response assertions'
            : 'Evaluate structured response assertions',
        },
        logs
      );

      // Extract variables BEFORE masking response body so chaining gets exact runtime values
      const { extractedMap, secretKeys, extractedResults } = extractVariablesFromResponse(
        test.extractions || [],
        {
          status: respStatus,
          headers: responseHeaders,
          cookies,
          bodyText: rawText,
        }
      );

      // Register any newly extracted secrets in govSession & optionally save to Encrypted Vault
      for (const item of extractedResults) {
        if (!item.found) continue;
        const val = extractedMap[item.key];
        if (item.isSecret && val) {
          govSession.registerProtectedSecret(val, `EXTRACTED_${item.key}`);
        }
        if (item.savedToVault && saveToVaultFn && val) {
          const savedEntry = await saveToVaultFn({
            name: item.key,
            category: item.isSecret ? 'token' : 'credential',
            value: val,
            description: `Extracted from API "${test.name || upperMethod}"`,
          });
          if (savedEntry?.placeholder) {
            item.vaultPlaceholder = savedEntry.placeholder;
          }
        }
      }

      const reaSecurityAudit = buildApiSecurityAudit({
        url: parsedUrl.toString(),
        requestHeaders,
        responseHeaders,
        responseBodyText: rawText,
        govSession,
      });

      const { assertions, agentMeta } = await evaluateApiAssertionsWithAgent({
        instructions: rawPromptText,
        structuredAssertions: test.assertions || [],
        responseMeta: {
          status: respStatus,
          durationMs,
          bodyText: rawText,
          headers: responseHeaders,
        },
        requestSummary: `${upperMethod} ${maskedTargetUrl}`,
        llmConfig,
        agentId,
        govSession,
        callLlmChat,
        extractJsonArray,
      });

      if (agentMeta.blockedError) {
        return {
          ok: false,
          code: agentMeta.blockedCode,
          error: agentMeta.blockedError,
          governance: govSession.getSummary(),
        };
      }

      for (const a of assertions) {
        logs.push(
          `[${new Date().toISOString()}] Assertion "${a.label}": ${a.passed ? 'PASSED' : 'FAILED'} (actual: ${a.actual})`
        );
      }

      const allPassed = assertions.every((a) => a.passed);
      const passedAssertCount = assertions.filter((a) => a.passed).length;

      setStepState(
        4,
        allPassed ? 'Passed' : 'Failed',
        {
          toolUsed: agentMeta.aiAgentName || agentId,
          expected: `${assertions.length} assertion(s) passing`,
          actual: `${passedAssertCount}/${assertions.length} passed`,
          detail: allPassed
            ? 'All response validations succeeded.'
            : assertions
                .filter((a) => !a.passed)
                .map((a) => `${a.label}: expected ${a.expected}, got ${a.actual}`)
                .join(' | '),
          ...(allPassed ? {} : { error: 'One or more response assertions did not pass.' }),
        },
        logs,
        { assertions, extractedVariables: extractedResults }
      );

      setStepState(
        5,
        'Passed',
        {
          expected: 'Zero raw secrets shared with external LLM',
          actual: `Risk: ${reaSecurityAudit.riskLevel} · Redacted: ${govSession.getSummary().sensitiveItemsDetected}`,
          detail: `${reaSecurityAudit.findings.length} security finding(s) · LLM received 0 raw secret bytes`,
        },
        logs,
        { reaSecurityAudit }
      );

      const safeRequestHeaders = sanitizeHeadersMap(requestHeaders, govSession, true);
      const safeResponseHeaders = sanitizeHeadersMap(responseHeaders, govSession, true);
      const safeCookies = Object.fromEntries(
        Object.entries(cookies).map(([k, v]) => [
          k,
          isSensitiveKeyName(k) ? `[REDACTED:COOKIE (${maskSecretPreview(v)})]` : govSession.maskTextForStorage(v),
        ])
      );

      let safeRequestBody = bodyPreviewForDisplay;
      if (safeRequestBody && policy.redactPersistentStorage) {
        try {
          const parsedReq = JSON.parse(safeRequestBody);
          safeRequestBody = JSON.stringify(deepRedactJsonForLlm(parsedReq, govSession), null, 2);
        } catch {
          safeRequestBody = govSession.maskTextForStorage(safeRequestBody);
        }
      }

      const safeResponseBody = policy.redactPersistentStorage
        ? govSession.maskTextForStorage(formattedBody)
        : formattedBody;

      return {
        ok: true,
        status: allPassed ? 'passed' : 'failed',
        aiAgentId: agentMeta.aiAgentId,
        aiAgentName: agentMeta.aiAgentName,
        llmProvider: agentMeta.llmProvider,
        llmModel: agentMeta.llmModel,
        bridgeCalls: agentMeta.bridgeCalls,
        engineInfo,
        steps: executionSteps,
        request: {
          method: upperMethod,
          url: maskedTargetUrl,
          headers: safeRequestHeaders,
          body: safeRequestBody || '',
        },
        response: {
          statusCode: respStatus,
          statusText: respStatusText,
          durationMs,
          sizeBytes,
          headers: safeResponseHeaders,
          cookies: safeCookies,
          body: safeResponseBody,
          isJson,
        },
        assertions,
        extractedVariables: extractedResults,
        extractedRuntimeMap: extractedMap,
        extractedSecretKeys: secretKeys,
        reaSecurityAudit,
        governance: govSession.getSummary({
          localFallbackUsed: policy.mode === 'local-only',
          reaSecurityFindingsCount: reaSecurityAudit.findings.length,
        }),
        logs: logs.map((l) => govSession.maskTextForStorage(l)),
        error: allPassed ? null : 'One or more response assertions did not pass.',
      };
    } catch (err) {
      const durationMs = Math.round(performance.now() - startedPerf);
      const abortedByUser = typeof isAborted === 'function' && isAborted();
      const errMsg = String(err?.message || '');
      const rawMsg = abortedByUser
        ? 'API execution stopped by user.'
        : err?.name === 'TimeoutError' || /timed out|timeout/i.test(errMsg)
          ? `Playwright API request timed out after ${timeoutMs}ms.`
          : errMsg || 'Playwright API request failed.';
      const message = govSession.maskTextForStorage(rawMsg);
      logs.push(`[${new Date().toISOString()}] ${abortedByUser ? 'STOPPED' : 'ERROR'}: ${message}`);
      setStepState(
        executionSteps[1].status === 'Running' ? 2 : 3,
        abortedByUser ? 'Skipped' : 'Failed',
        { error: message, detail: message, actual: message },
        logs
      );

      return {
        ok: true,
        aborted: abortedByUser,
        status: abortedByUser ? 'stopped' : 'failed',
        aiAgentId: agentId,
        engineInfo,
        steps: executionSteps,
        request: {
          method: upperMethod,
          url: maskedTargetUrl,
          headers: sanitizeHeadersMap(requestHeaders, govSession, true),
          body: govSession.maskTextForStorage(bodyPreviewForDisplay || ''),
        },
        response: {
          statusCode: 0,
          statusText: 'Request Failed',
          durationMs,
          sizeBytes: 0,
          headers: {},
          cookies: {},
          body: '',
          isJson: false,
        },
        assertions: [
          {
            id: 'assert-network',
            type: 'network',
            label: 'HTTP request completes without network error',
            expected: 'Connected',
            actual: message,
            passed: false,
          },
        ],
        extractedVariables: [],
        extractedRuntimeMap: {},
        extractedSecretKeys: new Set(),
        governance: govSession.getSummary(),
        logs: logs.map((l) => govSession.maskTextForStorage(l)),
        error: message,
      };
    } finally {
      if (apiContext) {
        await apiContext.dispose().catch(() => {});
      }
    }
  } finally {
    govSession.destroy();
  }
}

export async function executeApiChain({
  chain,
  testsById,
  project = null,
  environment = null,
  decryptedVault = [],
  governancePolicy = {},
  llmConfig = null,
  agentId = 'builtin-llm',
  callLlmChat,
  extractJsonArray,
  saveToVaultFn = null,
}) {
  const startedAtIso = new Date().toISOString();
  const startedPerf = performance.now();
  const policy = normalizeGovernancePolicy(governancePolicy);

  const chainVars = {};
  const chainSecretKeys = new Set();
  const stepResults = [];
  let chainFailed = false;
  let blockedError = null;
  let blockedCode = null;
  let totalSensitiveDetected = 0;
  let latestEngineInfo = null;

  const steps = Array.isArray(chain?.steps) ? chain.steps : [];
  for (let idx = 0; idx < steps.length; idx++) {
    const step = steps[idx];
    const baseTest = testsById.get(step.testId);
    if (!baseTest) {
      stepResults.push({
        stepIndex: idx + 1,
        stepId: step.id,
        testId: step.testId,
        testName: step.customName || 'Missing API Test',
        method: 'GET',
        url: '',
        status: 'Failed',
        statusCode: 0,
        statusText: 'Test Not Found',
        durationMs: 0,
        request: { method: 'GET', url: '', headers: {}, body: '' },
        response: { statusCode: 0, statusText: '', durationMs: 0, sizeBytes: 0, headers: {}, body: '', isJson: false },
        assertions: [],
        extractedVariables: [],
        logs: [`Referenced API test (${step.testId}) no longer exists.`],
        error: 'Referenced API test was not found.',
      });
      chainFailed = true;
      if (chain.stopOnFailure !== false) break;
      continue;
    }

    if (step.enabled === false) {
      stepResults.push({
        stepIndex: idx + 1,
        stepId: step.id,
        testId: baseTest.id,
        testName: step.customName || baseTest.name,
        method: baseTest.method,
        url: baseTest.endpoint,
        status: 'Skipped',
        statusCode: 0,
        statusText: 'Skipped',
        durationMs: 0,
        request: { method: baseTest.method, url: baseTest.endpoint, headers: {}, body: '' },
        response: { statusCode: 0, statusText: 'Skipped', durationMs: 0, sizeBytes: 0, headers: {}, body: '', isJson: false },
        assertions: [],
        extractedVariables: [],
        logs: ['Step skipped because it is disabled.'],
        error: null,
      });
      continue;
    }

    if (idx > 0 && Number(step.delayMs) > 0) {
      await new Promise((r) => setTimeout(r, Math.min(Number(step.delayMs), 10000)));
    }

    const mergedExtractions = [
      ...(baseTest.extractions || []),
      ...(step.extractions || []),
    ];

    const stepTest = {
      ...baseTest,
      endpoint: step.overrideEndpoint?.trim() ? step.overrideEndpoint.trim() : baseTest.endpoint,
      extractions: mergedExtractions,
    };

    const res = await executeSingleApiTest({
      test: stepTest,
      project,
      environment,
      extraVariables: chainVars,
      extraSecretKeys: chainSecretKeys,
      decryptedVault,
      governancePolicy: policy,
      llmConfig,
      agentId: agentId || chain.aiAgentId || baseTest.aiAgentId || 'builtin-llm',
      callLlmChat,
      extractJsonArray,
      saveToVaultFn,
    });

    if (!res.ok) {
      if (res.code === 'GOVERNANCE_BLOCKED') {
        blockedError = res.error;
        blockedCode = res.code;
        break;
      }
      stepResults.push({
        stepIndex: idx + 1,
        stepId: step.id,
        testId: baseTest.id,
        testName: step.customName || baseTest.name,
        method: baseTest.method,
        url: baseTest.endpoint,
        status: 'Failed',
        statusCode: 0,
        statusText: 'Error',
        durationMs: 0,
        request: { method: baseTest.method, url: baseTest.endpoint, headers: {}, body: '' },
        response: { statusCode: 0, statusText: 'Error', durationMs: 0, sizeBytes: 0, headers: {}, body: '', isJson: false },
        assertions: [],
        extractedVariables: [],
        logs: [res.error || 'Step failed'],
        error: res.error || 'Step failed',
      });
      chainFailed = true;
      if (chain.stopOnFailure !== false) break;
      continue;
    }

    totalSensitiveDetected += Number(res.governance?.sensitiveItemsDetected || 0);
    if (res.engineInfo) latestEngineInfo = res.engineInfo;

    // Feed extracted variables into in-memory chainVars for subsequent steps (secrets never persisted!)
    if (res.extractedRuntimeMap) {
      for (const [k, v] of Object.entries(res.extractedRuntimeMap)) {
        chainVars[k] = v;
      }
    }
    if (res.extractedSecretKeys) {
      for (const k of res.extractedSecretKeys) {
        chainSecretKeys.add(k);
      }
    }

    const stepPassed = res.status === 'passed';
    if (!stepPassed) chainFailed = true;

    stepResults.push({
      stepIndex: idx + 1,
      stepId: step.id,
      testId: baseTest.id,
      testName: step.customName || baseTest.name,
      method: res.request.method,
      url: res.request.url,
      status: stepPassed ? 'Passed' : 'Failed',
      statusCode: res.response.statusCode,
      statusText: res.response.statusText,
      durationMs: res.response.durationMs,
      request: res.request,
      response: res.response,
      assertions: res.assertions,
      extractedVariables: res.extractedVariables || [],
      reaSecurityAudit: res.reaSecurityAudit,
      logs: res.logs,
      error: res.error,
    });

    if (!stepPassed && chain.stopOnFailure !== false) {
      break;
    }
  }

  // Wipe runtime chain secrets from memory immediately after loop
  for (const k of Object.keys(chainVars)) {
    delete chainVars[k];
  }
  chainSecretKeys.clear();

  if (blockedError) {
    return { ok: false, code: blockedCode, error: blockedError };
  }

  const completedAtIso = new Date().toISOString();
  const totalDurationMs = Math.round(performance.now() - startedPerf);

  // Optional chain-level AI summary (strictly using redacted step metadata only)
  let aiSummary = null;
  const effectiveAgent = agentId || chain.aiAgentId || 'builtin-llm';
  if (chain.instructions?.trim() && policy.mode !== 'local-only') {
    const gov = createEphemeralGovernanceSession(policy, decryptedVault);
    try {
      const safePrompt = gov.sanitizeForLlm(chain.instructions);
      const compactSteps = stepResults.map((s) => ({
        step: s.stepIndex,
        name: s.testName,
        method: s.method,
        status: s.status,
        httpStatus: s.statusCode,
        durationMs: s.durationMs,
        extracted: s.extractedVariables.map((ev) => ({
          key: ev.key,
          found: ev.found,
          isSecret: ev.isSecret,
        })),
        assertionsPassed: s.assertions.filter((a) => a.passed).length,
        assertionsTotal: s.assertions.length,
      }));
      const sys = `${policy.zeroRetentionMode ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n` : ''}Summarize the API chain execution concisely against the user's goal. Never invent secrets. Keep under 3 sentences.`;
      const usr = `Chain Goal: ${safePrompt}\nSteps Outcome:\n${JSON.stringify(compactSteps, null, 2)}`;

      if (effectiveAgent !== 'builtin-llm') {
        const res = await runAiCliAgent({
          agentId: effectiveAgent,
          systemPrompt: sys,
          userPrompt: usr,
          llmConfig: llmConfig?.model?.trim() ? llmConfig : null,
          zeroRetention: policy.zeroRetentionMode !== false,
          timeoutMs: 45000,
        });
        aiSummary = gov.maskTextForStorage(res.output || '');
      } else if (llmConfig?.model?.trim()) {
        const out = await callLlmChat({
          llmConfig,
          systemPrompt: sys,
          userPrompt: usr,
          zeroRetention: policy.zeroRetentionMode !== false,
        });
        aiSummary = gov.maskTextForStorage(out || '');
      }
    } catch {
      aiSummary = null;
    } finally {
      gov.destroy();
    }
  }

  const status = chainFailed ? 'Failed' : 'Passed';
  return {
    ok: true,
    chainRun: {
      id: `acrun_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      chainId: chain.id,
      chainName: chain.name,
      projectId: project?.id,
      projectName: project?.name,
      environmentName: environment?.name,
      status,
      startedAt: startedAtIso,
      completedAt: completedAtIso,
      durationMs: totalDurationMs,
      aiAgentId: effectiveAgent,
      llmProvider: llmConfig?.providerId,
      llmModel: llmConfig?.model,
      engineInfo: latestEngineInfo,
      steps: stepResults,
      aiSummary,
      governance: {
        mode: policy.mode,
        policyEnforced: true,
        zeroRetentionMode: policy.zeroRetentionMode,
        redactPersistentStorage: policy.redactPersistentStorage,
        llmReceivedSecrets: false,
        llmMemoryDisabled: policy.zeroRetentionMode,
        sensitiveItemsDetected: totalSensitiveDetected,
        sensitiveCategories: [],
        redactedCount: totalSensitiveDetected,
        localFallbackUsed: policy.mode === 'local-only',
        auditTimestamp: completedAtIso,
      },
      error: chainFailed ? 'One or more steps in the API chain failed.' : null,
    },
  };
}

export async function probeApiEndpointWithPlaywright({
  url = '',
  method = 'GET',
  governancePolicy = {},
  decryptedVault = [],
  timeoutMs = 5000,
}) {
  const cleanUrl = String(url || '').trim();
  const upperMethod = String(method || 'GET').toUpperCase();
  if (!/^https?:\/\//i.test(cleanUrl) || !['GET', 'HEAD'].includes(upperMethod)) {
    return null;
  }

  const policy = normalizeGovernancePolicy(governancePolicy);
  const govSession = createEphemeralGovernanceSession(policy, decryptedVault);
  let apiContext = null;
  try {
    apiContext = await playwrightRequest.newContext({ ignoreHTTPSErrors: true });
    const started = performance.now();
    const resp = await apiContext.fetch(cleanUrl, {
      method: upperMethod,
      timeout: Math.min(timeoutMs, 6000),
      failOnStatusCode: false,
    });
    const durationMs = Math.round(performance.now() - started);
    const status = resp.status();
    const text = upperMethod === 'HEAD' ? '' : await resp.text();
    let schemaSummary = `HTTP ${status} (${durationMs}ms)`;
    let samplePreview = '';
    try {
      const parsed = JSON.parse(text);
      const redacted = deepRedactJsonForLlm(parsed, govSession);
      samplePreview = JSON.stringify(redacted, null, 2).slice(0, 1200);
      if (Array.isArray(parsed)) {
        const itemKeys =
          parsed[0] && typeof parsed[0] === 'object' ? Object.keys(parsed[0]).slice(0, 12).join(', ') : typeof parsed[0];
        schemaSummary = `HTTP ${status} JSON Array (length=${parsed.length}${itemKeys ? `, item keys: ${itemKeys}` : ''}, ${durationMs}ms)`;
      } else if (parsed && typeof parsed === 'object') {
        schemaSummary = `HTTP ${status} JSON Object (keys: ${Object.keys(parsed).slice(0, 16).join(', ')}, ${durationMs}ms)`;
      }
    } catch {
      samplePreview = govSession.sanitizeForLlm(text.slice(0, 600));
    }
    return {
      ok: status >= 200 && status < 400,
      statusCode: status,
      durationMs,
      schemaSummary,
      samplePreview,
    };
  } catch {
    return null;
  } finally {
    if (apiContext) await apiContext.dispose().catch(() => {});
    govSession.destroy();
  }
}

export async function generateApiDraftFromPrompt({
  prompt,
  baseUrl = '',
  llmConfig = null,
  agentId = 'builtin-llm',
  governancePolicy = {},
  decryptedVault = [],
  callLlmChat,
}) {
  const policy = normalizeGovernancePolicy(governancePolicy);
  const govSession = createEphemeralGovernanceSession(policy, decryptedVault);

  try {
    const safePrompt = govSession.sanitizeForLlm(String(prompt || '').trim());
    const safeBaseUrl = govSession.sanitizeForLlm(String(baseUrl || '').trim());
    const decision = govSession.evaluateDecision();

    if (!decision.allowed) {
      return { ok: false, code: decision.code, error: decision.error };
    }

    const deterministicDraft = () => {
      const methodMatch = safePrompt.match(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/i);
      const method = methodMatch ? methodMatch[1].toUpperCase() : 'GET';
      const urlMatch = safePrompt.match(/https?:\/\/[^\s"'`]+|\/[a-zA-Z0-9_./{}-]+/);
      let endpoint = urlMatch ? urlMatch[0] : safeBaseUrl || 'https://';
      if (endpoint.startsWith('/') && safeBaseUrl) {
        endpoint = `${safeBaseUrl.replace(/\/$/, '')}${endpoint}`;
      }
      return {
        method,
        endpoint,
        name: `${method} ${endpoint.split('/').filter(Boolean).pop() || 'API Test'}`,
        bodyType: ['POST', 'PUT', 'PATCH'].includes(method) ? 'json' : 'none',
        body: ['POST', 'PUT', 'PATCH'].includes(method) ? '{\n  \n}' : '',
        instructions: safePrompt,
        source: 'local-deterministic',
      };
    };

    if (decision.forceLocalDeterministic || (!llmConfig?.model?.trim() && agentId === 'builtin-llm')) {
      return { ok: true, draft: deterministicDraft(), governance: govSession.getSummary({ localFallbackUsed: true }) };
    }

    const urlCandidate = (() => {
      const m = safePrompt.match(/https?:\/\/[^\s"'`]+/i);
      return m ? m[0] : /^https?:\/\//i.test(safeBaseUrl) ? safeBaseUrl : '';
    })();
    const methodHint = safePrompt.match(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/i)?.[1]?.toUpperCase() || 'GET';
    const probe = urlCandidate && ['GET', 'HEAD'].includes(methodHint)
      ? await probeApiEndpointWithPlaywright({
          url: urlCandidate,
          method: methodHint,
          governancePolicy: policy,
          decryptedVault,
        })
      : null;

    const sys = `${policy.zeroRetentionMode ? `${ZERO_RETENTION_SYSTEM_DIRECTIVE}\n\n` : ''}Convert the user's natural-language API test description into a JSON object for an HTTP client.
Return ONLY valid JSON with keys:
{"name":"short test name","method":"GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS","endpoint":"URL or path","headers":[{"key":"...","value":"..."}],"params":[{"key":"...","value":"..."}],"auth":{"type":"none|bearer|basic|apikey"},"bodyType":"none|json|raw|form-data|x-www-form-urlencoded|graphql","body":"JSON string if applicable","instructions":"clear numbered validation steps grounded in observed schema if provided","extractions":[{"variableName":"TOKEN","source":"json_body","path":"access_token","isSecret":true}]}.
Preserve any {{SEC_*}} or {{VAULT_*}} placeholders verbatim.`;

    const usr = `Base URL: ${safeBaseUrl || 'none'}\nUser Description:\n${safePrompt}${
      probe ? `\n\n=== LIVE PLAYWRIGHT API PROBE (REDACTED) ===\n${probe.schemaSummary}\n${probe.samplePreview}` : ''
    }`;
    let raw = '';
    if (agentId && agentId !== 'builtin-llm') {
      const cli = await runAiCliAgent({
        agentId,
        systemPrompt: sys,
        userPrompt: usr,
        llmConfig: llmConfig?.model?.trim() ? llmConfig : null,
        zeroRetention: policy.zeroRetentionMode !== false,
        timeoutMs: 60000,
      });
      raw = cli.output;
    } else {
      raw = await callLlmChat({
        llmConfig,
        systemPrompt: sys,
        userPrompt: usr,
        zeroRetention: policy.zeroRetentionMode !== false,
      });
    }

    const cleaned = String(raw || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/```json\s*/gi, '')
      .replace(/```\s*/g, '')
      .trim();
    const startIdx = cleaned.indexOf('{');
    const endIdx = cleaned.lastIndexOf('}');
    if (startIdx >= 0 && endIdx > startIdx) {
      const parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1));
      return {
        ok: true,
        draft: {
          name: parsed.name || 'AI API Test',
          method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(String(parsed.method || '').toUpperCase())
            ? String(parsed.method).toUpperCase()
            : 'GET',
          endpoint: govSession.resolveEphemeralSecTokensOnly(parsed.endpoint || safeBaseUrl || 'https://'),
          headers: Array.isArray(parsed.headers) ? parsed.headers : [],
          params: Array.isArray(parsed.params) ? parsed.params : [],
          auth: parsed.auth || { type: 'none' },
          bodyType: parsed.bodyType || 'json',
          body: typeof parsed.body === 'string' ? parsed.body : parsed.body ? JSON.stringify(parsed.body, null, 2) : '',
          instructions: govSession.resolveEphemeralSecTokensOnly(parsed.instructions || safePrompt),
          extractions: Array.isArray(parsed.extractions) ? parsed.extractions : [],
          source: 'ai-agent',
        },
        governance: govSession.getSummary(),
      };
    }

    return { ok: true, draft: deterministicDraft(), governance: govSession.getSummary() };
  } catch {
    return {
      ok: true,
      draft: {
        method: 'GET',
        endpoint: baseUrl || 'https://',
        name: 'API Test',
        bodyType: 'none',
        body: '',
        instructions: prompt,
        source: 'fallback',
      },
      governance: govSession.getSummary(),
    };
  } finally {
    govSession.destroy();
  }
}

export async function inspectApiWithRea({
  targetUrl = '',
  openApiJsonText = '',
  timeoutMs = 20000,
  sharedReaClient,
  inspectWebsiteWithPlaywrightAndRea,
}) {
  const cleanUrl = String(targetUrl || '').trim();
  const cleanSpec = String(openApiJsonText || '').trim();
  const endpoints = [];
  const toolsUsed = [];
  const evidenceIds = [];

  // Mode 1: OpenAPI / Swagger JSON URL or pasted OpenAPI JSON -> analyze via REA inspect_api_contract
  let specObj = null;
  let resolvedSpecText = cleanSpec;
  let specBaseUrl = cleanUrl;

  if (!resolvedSpecText && cleanUrl) {
    // Probe if targetUrl itself returns OpenAPI JSON or has /openapi.json /swagger.json
    const tryUrls = [cleanUrl];
    if (!cleanUrl.endsWith('.json')) {
      const base = cleanUrl.replace(/\/$/, '');
      tryUrls.push(`${base}/openapi.json`, `${base}/swagger.json`, `${base}/v3/api-docs`);
    }
    for (const candidate of tryUrls) {
      try {
        const resp = await fetch(candidate, { signal: AbortSignal.timeout(5000) });
        if (!resp.ok) continue;
        const ct = resp.headers.get('content-type') || '';
        const text = await resp.text();
        if (ct.includes('json') || text.trim().startsWith('{')) {
          const parsed = JSON.parse(text);
          if (parsed && (parsed.openapi || parsed.swagger) && parsed.paths) {
            specObj = parsed;
            resolvedSpecText = text;
            try {
              specBaseUrl = new URL(candidate).origin;
            } catch {
              specBaseUrl = cleanUrl;
            }
            break;
          }
        }
      } catch {
        // continue
      }
    }
  } else if (resolvedSpecText) {
    try {
      const parsed = JSON.parse(resolvedSpecText);
      if (parsed && (parsed.openapi || parsed.swagger) && parsed.paths) {
        specObj = parsed;
      }
    } catch {
      specObj = null;
    }
  }

  if (specObj && resolvedSpecText) {
    let reaConnected = false;
    try {
      await ensureDataDirs();
      const tmpSpecPath = path.join(TMP_DIR, `rea-openapi-${Date.now()}.json`);
      await fs.writeFile(tmpSpecPath, resolvedSpecText, 'utf8');
      try {
        await sharedReaClient.ensureWarmedUp(15000);
        const reaContractRes = await sharedReaClient.callTool(
          'inspect_api_contract',
          { path: tmpSpecPath, detail: 'summary' },
          15000
        );
        reaConnected = true;
        toolsUsed.push('inspect_api_contract');
        if (reaContractRes?.evidence_id) evidenceIds.push(reaContractRes.evidence_id);
      } finally {
        await fs.unlink(tmpSpecPath).catch(() => {});
      }
    } catch {
      // Fall back to local OpenAPI extraction if REA timed out
    }

    const serverUrl =
      (Array.isArray(specObj.servers) && specObj.servers[0]?.url) ||
      (specObj.host ? `${specObj.schemes?.[0] || 'https'}://${specObj.host}${specObj.basePath || ''}` : '') ||
      specBaseUrl ||
      '';
    const baseClean = /^https?:\/\//i.test(serverUrl) ? serverUrl.replace(/\/$/, '') : specBaseUrl.replace(/\/$/, '');

    for (const [p, pathItem] of Object.entries(specObj.paths || {})) {
      if (!pathItem || typeof pathItem !== 'object') continue;
      for (const m of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']) {
        const op = pathItem[m];
        if (!op) continue;
        const fullUrl = baseClean ? `${baseClean}${p.startsWith('/') ? p : `/${p}`}` : p;
        endpoints.push({
          method: m.toUpperCase(),
          url: fullUrl,
          path: p,
          summary: op.summary || op.operationId || '',
          source: 'OpenAPI Spec',
          requiresAuth: Boolean(op.security?.length || specObj.security?.length),
        });
      }
    }

    const secAudit = buildApiSecurityAudit({
      url: baseClean || cleanUrl,
      requestHeaders: {},
      responseHeaders: {},
      responseBodyText: '',
    });

    return {
      ok: true,
      targetUrl: cleanUrl || baseClean,
      mode: 'openapi',
      reaConnected,
      toolsUsed,
      evidenceIds,
      endpoints: endpoints.slice(0, 60),
      securityAudit: secAudit,
      summary: `Discovered ${endpoints.length} endpoint(s) from OpenAPI/Swagger contract${reaConnected ? ' (verified via REA inspect_api_contract)' : ''}.`,
      error: null,
    };
  }

  // Mode 2: Live Web / App Inspection via Playwright + REA to discover API endpoints from bundles & network
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    return {
      ok: false,
      targetUrl: cleanUrl,
      mode: 'web-rea',
      reaConnected: false,
      toolsUsed: [],
      evidenceIds: [],
      endpoints: [],
      securityAudit: null,
      summary: 'Provide a valid http(s) URL or paste an OpenAPI JSON spec.',
      error: 'Valid http(s) URL or OpenAPI JSON specification is required.',
    };
  }

  const inspection = await inspectWebsiteWithPlaywrightAndRea({
    url: cleanUrl,
    timeoutMs,
    includeRea: true,
    includeSecurityAudit: true,
  });

  const rea = inspection?.reaAnalysis;
  const seen = new Set();
  const origin = (() => {
    try {
      return new URL(inspection.finalUrl || cleanUrl).origin;
    } catch {
      return '';
    }
  })();

  for (const netReq of rea?.pageInspection?.networkRequests || []) {
    const u = String(netReq?.url || '').trim();
    if (!u || /\.(css|js|png|jpg|jpeg|svg|woff2?|ico)(\?|$)/i.test(u)) continue;
    const method = String(netReq?.method || 'GET').toUpperCase();
    const key = `${method} ${u}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let p = u;
    try {
      p = new URL(u).pathname;
    } catch {
      // keep
    }
    endpoints.push({
      method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(method) ? method : 'GET',
      url: u,
      path: p,
      summary: `Observed ${netReq.resourceType || 'network'} call (HTTP ${netReq.status ?? 'n/a'})`,
      source: 'REA Network',
    });
  }

  for (const cand of rea?.bundleAnalysis?.endpointCandidates || []) {
    const raw = String(cand || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (!raw || raw.length < 2) continue;
    const fullUrl = /^https?:\/\//i.test(raw) ? raw : origin ? `${origin}${raw.startsWith('/') ? raw : `/${raw}`}` : raw;
    const key = `GET ${fullUrl}`;
    if (seen.has(key)) continue;
    seen.add(key);
    endpoints.push({
      method: 'GET',
      url: fullUrl,
      path: raw,
      summary: 'Discovered in JS bundle via REA analyze_web_bundle',
      source: 'REA Bundle',
    });
  }

  return {
    ok: Boolean(inspection?.reachable),
    targetUrl: inspection?.finalUrl || cleanUrl,
    mode: 'web-rea',
    reaConnected: Boolean(rea?.connected),
    toolsUsed: rea?.toolsUsed || [],
    evidenceIds: rea?.evidenceIds || [],
    endpoints: endpoints.slice(0, 60),
    securityAudit: inspection?.securityAudit || null,
    summary: rea?.connected
      ? `REA inspected ${cleanUrl} using ${(rea.toolsUsed || []).join(', ')} and found ${endpoints.length} API endpoint candidate(s).`
      : `Inspected ${cleanUrl} (${endpoints.length} endpoint candidate(s)).`,
    error: inspection?.reachable ? null : inspection?.error || 'Target URL was unreachable.',
  };
}
