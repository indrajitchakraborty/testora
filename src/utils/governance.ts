import { GovernancePolicy } from '../types';

export const DEFAULT_CLIENT_GOVERNANCE_POLICY: GovernancePolicy = {
  mode: 'strict-redact',
  zeroRetentionMode: true,
  redactPersistentStorage: true,
  redactPiiInAiPrompts: true,
  reaSecurityAudit: true,
  blockOnHighRiskExposure: false,
};

export interface ClientSecretMatch {
  value: string;
  category: 'password' | 'api_key' | 'token' | 'pii' | 'credential';
  suggestedName: string;
}

const IGNORE_WORDS = new Set([
  '',
  'empty',
  'blank',
  'null',
  'none',
  'nil',
  'field',
  'input',
  'textbox',
  'box',
  'button',
  'label',
  'placeholder',
  'value',
  'text',
  'string',
  'the',
  'and',
  'or',
  'but',
  'then',
  'a',
  'an',
  'to',
  'with',
  'without',
  'using',
  'via',
  'from',
  'into',
  'for',
  'of',
  'on',
  'in',
  'at',
  'by',
  'is',
  'are',
  'was',
  'were',
  'be',
  'has',
  'have',
  'had',
  'do',
  'does',
  'did',
  'should',
  'must',
  'can',
  'will',
  'not',
  'no',
  'that',
  'this',
  'it',
  'your',
  'my',
  'any',
  'some',
  'all',
  'displayed',
  'visible',
  'hidden',
  'enabled',
  'disabled',
  'required',
  'optional',
  'valid',
  'invalid',
  'wrong',
  'incorrect',
  'missing',
  'error',
  'errors',
  'message',
  'messages',
  'handling',
  'validation',
  'check',
  'checks',
  'behavior',
  'behaviour',
  'flow',
  'flows',
  'test',
  'tests',
  'case',
  'cases',
  'scenario',
  'scenarios',
  'limit',
  'limits',
  'length',
  'rule',
  'rules',
  'policy',
  'format',
  'prompt',
  'banner',
  'alert',
  'dialog',
  'modal',
  'reset',
  'forgot',
  'recovery',
  'change',
  'update',
  'strength',
  'visibility',
  'toggle',
  'mask',
  'masked',
  'unmasked',
  'indicator',
  'feedback',
  'state',
  'status',
  'screen',
  'page',
  'form',
  'login',
  'signup',
  'register',
  'auth',
  'authentication',
  'submission',
  'submit',
  'attempt',
  'attempts',
  'confirm',
  'confirmation',
  'again',
  'correctly',
  'properly',
  'successfully',
  'cleanly',
  'gracefully',
  'password',
  'passcode',
  'secret',
  'token',
  'username',
  'email',
  'credentials',
  'credential',
  'data',
  'details',
  'info',
  'information',
  'characters',
]);

function isTokenized(val: string): boolean {
  return /^\{\{\s*(?:SEC|VAULT|TEST)_[A-Z0-9_]+\s*\}\}$/.test(val.trim());
}

export function detectSensitiveDataInPrompt(
  text: string,
  policy: GovernancePolicy = DEFAULT_CLIENT_GOVERNANCE_POLICY
): {
  hasSensitiveData: boolean;
  categories: string[];
  matches: ClientSecretMatch[];
} {
  if (!text.trim()) return { hasSensitiveData: false, categories: [], matches: [] };
  const matches: ClientSecretMatch[] = [];
  const seenValues = new Set<string>();
  const categories = new Set<string>();

  const addMatch = (
    value: string,
    category: ClientSecretMatch['category'],
    suggestedName: string
  ) => {
    const clean = value.trim();
    if (!clean || clean.length < 2 || isTokenized(clean) || IGNORE_WORDS.has(clean.toLowerCase())) {
      return;
    }
    if (seenValues.has(clean)) return;
    seenValues.add(clean);
    categories.add(category);
    matches.push({ value: clean, category, suggestedName });
  };

  const labeledPatterns: RegExp[] = [
    /\b(?:fill|enter|type|set|input|provide|supply|use)\s+(?:in\s+|into\s+)?(?:the\s+)?(?:["']([^"'\n]*(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp)[^"'\n]*)["']|([a-zA-Z0-9_\s-]{0,24}?(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp))(?:\s+(?:field|input|box|textbox))?)\s+(?:with|as|to|=|:)\s+(?:["']([^"'\n]+)["']|([^\s,;.\n"']{2,}))/gi,
    /\b(?:type|enter|fill|input)\s+(?:["']([^"'\n]+)["']|([^\s,;.\n"']{2,}))\s+(?:into|in|for|on|as)\s+(?:the\s+)?(?:["']([^"'\n]*(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp)[^"'\n]*)["']|([a-zA-Z0-9_\s-]{0,24}?(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp)(?:\s+(?:field|input|box|textbox))?))/gi,
    /\b(password|passcode|pwd|passwd|pin|client[\s_-]?secret|api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|auth[\s_-]?token|secret[\s_-]?key|private[\s_-]?key|session[\s_-]?id|cvv|card[\s_-]?number|ssn|otp)\b(?:\s+(?:field|input|box|textbox))?\s*(?:is|as|with|to|:|=)\s*(?:["']([^"'\n]+)["']|([^\s,;.\n"']{2,}))/gi,
    /\b(password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth[\s_-]?token|cvv|otp|ssn)\s+(?:["']([^"'\n]{2,})["']|([^\s,;.\n"']{3,}))/gi,
  ];

  labeledPatterns.forEach((re, idx) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (idx === 0) {
        const val = m[3] || m[4] || '';
        const lbl = m[1] || m[2] || 'CREDENTIAL';
        const cat = /password|passcode|pwd|passwd|pin|otp/i.test(lbl)
          ? 'password'
          : /token|bearer|auth/i.test(lbl)
            ? 'token'
            : /api/i.test(lbl)
              ? 'api_key'
              : 'credential';
        addMatch(val, cat, lbl.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 24) || 'TEST_SECRET');
      } else if (idx === 1) {
        const val = m[1] || m[2] || '';
        const lbl = m[3] || m[4] || 'CREDENTIAL';
        addMatch(val, /password|passcode|pwd|passwd|pin|otp/i.test(lbl) ? 'password' : 'credential', 'TEST_PASSWORD');
      } else if (idx === 2) {
        const lbl = m[1] || 'SECRET';
        const val = m[2] || m[3] || '';
        addMatch(val, /password|passcode|pwd|passwd|pin|otp/i.test(lbl) ? 'password' : 'credential', lbl.toUpperCase().replace(/[^A-Z0-9]+/g, '_'));
      } else {
        const lbl = m[1] || 'SECRET';
        const val = m[2] || m[3] || '';
        addMatch(val, /password|passcode|pwd|passwd|pin|otp/i.test(lbl) ? 'password' : 'credential', lbl.toUpperCase().replace(/[^A-Z0-9]+/g, '_'));
      }
    }
  });

  // High-confidence token/key/PII/URL secret patterns
  const tokenRes: Array<{ re: RegExp; cat: ClientSecretMatch['category']; name: string; group?: number }> = [
    { re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, cat: 'token', name: 'JWT_TOKEN' },
    { re: /(?:Authorization\s*:\s*Bearer|Bearer)\s+([A-Za-z0-9._~+/=-]{12,})/gi, cat: 'token', name: 'BEARER_TOKEN', group: 1 },
    { re: /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|gsk_[A-Za-z0-9]{20,}|pk_live_[A-Za-z0-9]{16,}|tgp_v1_[A-Za-z0-9_-]{16,})\b/g, cat: 'api_key', name: 'API_KEY' },
    { re: /\b\d{3}-\d{2}-\d{4}\b/g, cat: 'pii', name: 'TEST_SSN' },
    { re: /https?:\/\/[^:@\s/]+:([^@\s/]+)@/gi, cat: 'password', name: 'URL_PASSWORD', group: 1 },
    { re: /[?&](?:token|access_token|api_key|apikey|secret|password|passwd|auth|key|signature|sig|session|jwt)=([^&\s#]+)/gi, cat: 'token', name: 'URL_TOKEN', group: 1 },
  ];

  for (const item of tokenRes) {
    item.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = item.re.exec(text)) !== null) {
      addMatch(item.group ? m[item.group] || '' : m[1] || m[0], item.cat, item.name);
    }
  }

  if (policy.redactPiiInAiPrompts) {
    const emailRe = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
    let m: RegExpExecArray | null;
    while ((m = emailRe.exec(text)) !== null) {
      addMatch(m[0], 'pii', 'TEST_EMAIL');
    }
  }

  return {
    hasSensitiveData: matches.length > 0,
    categories: Array.from(categories),
    matches,
  };
}

export function detectSensitiveDataInApiTest(
  input: {
    endpoint?: string;
    params?: Array<{ key: string; value: string; enabled?: boolean }>;
    headers?: Array<{ key: string; value: string; enabled?: boolean }>;
    auth?: {
      type?: string;
      token?: string;
      username?: string;
      password?: string;
      keyName?: string;
      keyValue?: string;
    };
    body?: string;
    formData?: Array<{ key: string; value: string; enabled?: boolean }>;
    graphqlVariables?: string;
    instructions?: string;
  },
  policy: GovernancePolicy = DEFAULT_CLIENT_GOVERNANCE_POLICY
): {
  hasSensitiveData: boolean;
  categories: string[];
  matches: ClientSecretMatch[];
} {
  const matches: ClientSecretMatch[] = [];
  const seen = new Set<string>();
  const categories = new Set<string>();

  const add = (
    value: string,
    category: ClientSecretMatch['category'],
    suggestedName: string
  ) => {
    const clean = String(value || '').trim();
    if (!clean || clean.length < 2 || isTokenized(clean) || IGNORE_WORDS.has(clean.toLowerCase())) {
      return;
    }
    // Also skip generic template placeholders like {{TOKEN}} or {{BASE_URL}}
    if (/^\{\{\s*[A-Za-z0-9_.-]+\s*\}\}$/.test(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    categories.add(category);
    matches.push({ value: clean, category, suggestedName });
  };

  // Scan text fields using prompt scanner
  const textScan = detectSensitiveDataInPrompt(
    [input.endpoint || '', input.body || '', input.graphqlVariables || '', input.instructions || '']
      .filter(Boolean)
      .join('\n'),
    policy
  );
  for (const m of textScan.matches) {
    add(m.value, m.category, m.suggestedName);
  }

  // Scan JSON body keys for password / secret / token / apiKey / credential fields
  const sensitiveKeyRe =
    /^(?:password|passwd|pwd|passcode|secret|client_secret|api_?key|access_?token|refresh_?token|id_?token|auth_?token|bearer|token|private_?key|authorization|x-api-key|x-auth-token|cookie|set-cookie|ssn|cvv|card_?number)$/i;

  const scanJsonObj = (obj: unknown) => {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      obj.forEach(scanJsonObj);
      return;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && sensitiveKeyRe.test(k.trim())) {
        const cat: ClientSecretMatch['category'] = /pass|pwd|pin/i.test(k)
          ? 'password'
          : /api/i.test(k)
            ? 'api_key'
            : /token|auth|bearer|cookie|jwt/i.test(k)
              ? 'token'
              : 'credential';
        add(v, cat, k.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 24) || 'API_SECRET');
      } else if (v && typeof v === 'object') {
        scanJsonObj(v);
      }
    }
  };

  for (const jsonText of [input.body, input.graphqlVariables]) {
    if (jsonText && jsonText.trim().startsWith('{')) {
      try {
        scanJsonObj(JSON.parse(jsonText));
      } catch {
        // ignore invalid JSON while typing
      }
    }
  }

  // Scan Auth config
  if (input.auth?.type === 'bearer' && input.auth.token) {
    add(input.auth.token, 'token', 'BEARER_TOKEN');
  }
  if (input.auth?.type === 'basic' && input.auth.password) {
    add(input.auth.password, 'password', 'BASIC_PASSWORD');
  }
  if (input.auth?.type === 'apikey' && input.auth.keyValue) {
    add(
      input.auth.keyValue,
      'api_key',
      (input.auth.keyName || 'API_KEY').toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 24)
    );
  }

  // Scan Headers, Params, FormData with sensitive key names
  for (const row of [...(input.headers || []), ...(input.params || []), ...(input.formData || [])]) {
    if (row.enabled === false || !row.key || !row.value) continue;
    if (sensitiveKeyRe.test(row.key.trim()) || /secret|token|password|api[-_]?key|auth/i.test(row.key)) {
      const cat: ClientSecretMatch['category'] = /pass|pwd/i.test(row.key)
        ? 'password'
        : /api/i.test(row.key)
          ? 'api_key'
          : 'token';
      add(row.value, cat, row.key.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 24));
    }
  }

  return {
    hasSensitiveData: matches.length > 0,
    categories: Array.from(categories),
    matches,
  };
}

export function governanceModeLabel(mode?: GovernancePolicy['mode']): string {
  switch (mode) {
    case 'block-sensitive':
      return 'Block Raw Secrets';
    case 'local-only':
      return 'Local-Only (Zero External AI)';
    case 'strict-redact':
    default:
      return 'Strict Redact & Zero-Retention';
  }
}
