import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, ensureDataDirs } from './playwright-env.mjs';

export const VAULT_API_KEY_SENTINEL = '__SAVED_IN_VAULT__';
const VAULT_KEY_FILE = path.join(DATA_DIR, '.vault-key');
const ENC_PREFIX = 'enc:v1:';

export const DEFAULT_GOVERNANCE_POLICY = {
  mode: 'strict-redact', // 'strict-redact' | 'block-sensitive' | 'local-only'
  zeroRetentionMode: true,
  redactPersistentStorage: true,
  redactPiiInAiPrompts: true,
  reaSecurityAudit: true,
  blockOnHighRiskExposure: false,
};

export function normalizeGovernancePolicy(raw) {
  const mode = ['strict-redact', 'block-sensitive', 'local-only'].includes(raw?.mode)
    ? raw.mode
    : DEFAULT_GOVERNANCE_POLICY.mode;
  return {
    mode,
    zeroRetentionMode: raw?.zeroRetentionMode !== false,
    redactPersistentStorage: raw?.redactPersistentStorage !== false,
    redactPiiInAiPrompts: raw?.redactPiiInAiPrompts !== false,
    reaSecurityAudit: raw?.reaSecurityAudit !== false,
    blockOnHighRiskExposure: Boolean(raw?.blockOnHighRiskExposure),
  };
}

let cachedMasterKey = null;

async function getMasterKey() {
  if (cachedMasterKey) return cachedMasterKey;
  await ensureDataDirs();
  try {
    const existing = await fs.readFile(VAULT_KEY_FILE, 'utf8');
    const hex = existing.trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      cachedMasterKey = Buffer.from(hex, 'hex');
      return cachedMasterKey;
    }
  } catch {
    // generate below
  }
  const key = crypto.randomBytes(32);
  await fs.writeFile(VAULT_KEY_FILE, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  cachedMasterKey = key;
  return cachedMasterKey;
}

export async function encryptSecret(plaintext) {
  const raw = String(plaintext ?? '');
  if (!raw) return '';
  if (raw.startsWith(ENC_PREFIX)) return raw;
  const key = await getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export async function decryptSecret(stored) {
  const raw = String(stored ?? '');
  if (!raw) return '';
  if (!raw.startsWith(ENC_PREFIX)) return raw;
  const parts = raw.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const key = await getMasterKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const plain = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecretPreview(value) {
  const s = String(value || '');
  if (!s) return '';
  if (s.length <= 6) return '••••••';
  if (s.length <= 10) return `${s.slice(0, 2)}••••${s.slice(-2)}`;
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export async function sanitizeLlmConfigForClient(llmConfig = {}) {
  const plainKey = await decryptSecret(llmConfig.apiKey || '');
  const hasKey = Boolean(plainKey && plainKey !== VAULT_API_KEY_SENTINEL);
  return {
    ...llmConfig,
    apiKey: hasKey ? VAULT_API_KEY_SENTINEL : '',
    apiKeyConfigured: hasKey,
    apiKeyMasked: hasKey ? maskSecretPreview(plainKey) : '',
  };
}

export async function resolveLlmConfig(incomingLlm, savedStateLlm) {
  const src = incomingLlm && typeof incomingLlm === 'object' ? incomingLlm : savedStateLlm || {};
  const savedKeyPlain = await decryptSecret(savedStateLlm?.apiKey || '');
  const incomingKeyRaw = String(src.apiKey || '').trim();

  let resolvedKey = '';
  if (!incomingKeyRaw || incomingKeyRaw === VAULT_API_KEY_SENTINEL) {
    resolvedKey =
      src.apiKeyConfigured === false && incomingLlm && incomingKeyRaw === ''
        ? ''
        : savedKeyPlain;
  } else {
    resolvedKey = await decryptSecret(incomingKeyRaw);
  }

  return {
    ...(savedStateLlm || {}),
    ...src,
    apiKey: resolvedKey,
  };
}

export async function encryptLlmConfigForStorage(incomingLlm, previousSavedLlm) {
  const base = { ...(previousSavedLlm || {}), ...(incomingLlm || {}) };
  const rawIncoming = String(incomingLlm?.apiKey ?? '').trim();
  let nextEncrypted = '';

  if (rawIncoming === VAULT_API_KEY_SENTINEL) {
    const prevPlain = await decryptSecret(previousSavedLlm?.apiKey || '');
    nextEncrypted = prevPlain ? await encryptSecret(prevPlain) : '';
  } else if (rawIncoming) {
    nextEncrypted = await encryptSecret(rawIncoming);
  } else {
    nextEncrypted = '';
  }

  const out = { ...base, apiKey: nextEncrypted };
  delete out.apiKeyConfigured;
  delete out.apiKeyMasked;
  return out;
}

export function normalizeVaultPlaceholder(name) {
  const clean = String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!clean) return 'VAULT_SECRET';
  return clean.startsWith('VAULT_') ? clean : `VAULT_${clean}`;
}

export async function sanitizeVaultForClient(vault = []) {
  if (!Array.isArray(vault)) return [];
  const out = [];
  for (const item of vault) {
    if (!item || !item.id) continue;
    const plain = await decryptSecret(item.encryptedValue || item.value || '');
    out.push({
      id: item.id,
      name: item.name || 'Secret',
      placeholder: normalizeVaultPlaceholder(item.placeholder || item.name),
      category: item.category || 'credential',
      description: item.description || '',
      hasValue: Boolean(plain),
      maskedPreview: item.maskedPreview || maskSecretPreview(plain),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }
  return out;
}

export async function mergeVaultForStorage(incomingVault, previousVault = []) {
  if (!Array.isArray(incomingVault)) {
    return Array.isArray(previousVault) ? previousVault : [];
  }
  const prevMap = new Map((previousVault || []).map((v) => [v.id, v]));
  const result = [];
  const now = new Date().toISOString();

  for (const item of incomingVault) {
    if (!item || !item.id) continue;
    const prev = prevMap.get(item.id);
    const rawVal = String(item.value ?? item.encryptedValue ?? '').trim();
    let encryptedValue = prev?.encryptedValue || '';
    let maskedPreview = prev?.maskedPreview || '';

    if (rawVal && rawVal !== VAULT_API_KEY_SENTINEL) {
      const plain = await decryptSecret(rawVal);
      encryptedValue = await encryptSecret(plain);
      maskedPreview = maskSecretPreview(plain);
    }

    result.push({
      id: item.id,
      name: String(item.name || prev?.name || 'Secret').trim(),
      placeholder: normalizeVaultPlaceholder(item.placeholder || item.name || prev?.placeholder),
      category: item.category || prev?.category || 'credential',
      description: String(item.description || prev?.description || '').trim(),
      encryptedValue,
      maskedPreview,
      createdAt: item.createdAt || prev?.createdAt || now,
      updatedAt: now,
    });
  }

  return result;
}

export async function sanitizeApiEnvironmentsForClient(environments = []) {
  if (!Array.isArray(environments)) return [];
  const out = [];
  for (const env of environments) {
    if (!env || !env.id) continue;
    const vars = [];
    for (const v of env.variables || []) {
      if (!v) continue;
      if (v.sensitive) {
        const plain = await decryptSecret(v.encryptedValue || v.value || '');
        const hasValue = Boolean(plain && plain !== VAULT_API_KEY_SENTINEL);
        vars.push({
          id: v.id,
          key: v.key || '',
          value: hasValue ? VAULT_API_KEY_SENTINEL : '',
          sensitive: true,
          hasValue,
          maskedPreview: hasValue ? maskSecretPreview(plain) : '',
        });
      } else {
        vars.push({
          id: v.id,
          key: v.key || '',
          value: String(v.value ?? ''),
          sensitive: false,
        });
      }
    }
    out.push({ ...env, variables: vars });
  }
  return out;
}

export async function mergeApiEnvironmentsForStorage(incomingEnvs, previousEnvs = []) {
  if (!Array.isArray(incomingEnvs)) {
    return Array.isArray(previousEnvs) ? previousEnvs : [];
  }
  const prevEnvMap = new Map((previousEnvs || []).map((e) => [e.id, e]));
  const result = [];
  for (const env of incomingEnvs) {
    if (!env || !env.id) continue;
    const prevEnv = prevEnvMap.get(env.id);
    const prevVarMap = new Map(((prevEnv && prevEnv.variables) || []).map((v) => [v.id, v]));
    const nextVars = [];
    for (const v of env.variables || []) {
      if (!v) continue;
      const prevVar = prevVarMap.get(v.id);
      const rawVal = String(v.value ?? '');
      if (v.sensitive) {
        let storedEncrypted = prevVar?.encryptedValue || (prevVar?.value?.startsWith?.(ENC_PREFIX) ? prevVar.value : '');
        let maskedPreview = prevVar?.maskedPreview || '';
        if (rawVal && rawVal !== VAULT_API_KEY_SENTINEL) {
          const plain = await decryptSecret(rawVal);
          storedEncrypted = await encryptSecret(plain);
          maskedPreview = maskSecretPreview(plain);
        } else if (!rawVal) {
          storedEncrypted = '';
          maskedPreview = '';
        }
        nextVars.push({
          id: v.id,
          key: String(v.key || '').trim(),
          value: storedEncrypted,
          sensitive: true,
          maskedPreview,
        });
      } else {
        nextVars.push({
          id: v.id,
          key: String(v.key || '').trim(),
          value: rawVal === VAULT_API_KEY_SENTINEL ? '' : rawVal,
          sensitive: false,
        });
      }
    }
    result.push({ ...env, variables: nextVars });
  }
  return result;
}

export async function decryptApiEnvironmentVariables(env) {
  const vars = {};
  const secretKeys = new Set();
  const secretValues = [];
  if (!env) return { vars, secretKeys, secretValues };
  if (env.baseUrl) {
    vars.BASE_URL = env.baseUrl;
  }
  for (const v of env.variables || []) {
    if (!v?.key) continue;
    const key = String(v.key).trim();
    if (!key) continue;
    if (v.sensitive) {
      const raw = String(v.encryptedValue || v.value || '');
      if (!raw || raw === VAULT_API_KEY_SENTINEL) continue;
      const plain = await decryptSecret(raw);
      if (plain) {
        vars[key] = plain;
        secretKeys.add(key);
        secretValues.push(plain);
      }
    } else {
      vars[key] = String(v.value ?? '');
      if (/secret|token|password|passwd|pwd|api[_-]?key|auth|private/i.test(key) && vars[key]) {
        secretKeys.add(key);
        secretValues.push(vars[key]);
      }
    }
  }
  return { vars, secretKeys, secretValues };
}

export async function sanitizeStateForClient(state) {
  return {
    ...state,
    llmConfig: await sanitizeLlmConfigForClient(state.llmConfig || {}),
    governancePolicy: normalizeGovernancePolicy(state.governancePolicy),
    credentialVault: await sanitizeVaultForClient(state.credentialVault || []),
    apiEnvironments: await sanitizeApiEnvironmentsForClient(state.apiEnvironments || []),
  };
}

/* -------------------------------------------------------------------------- */
/*                  SENSITIVE DATA DETECTION & TOKENIZATION                   */
/* -------------------------------------------------------------------------- */

const NON_SECRET_PLACEHOLDER_WORDS = new Set([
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

function isAlreadyTokenized(val) {
  const s = String(val || '').trim();
  return /^\{\{\s*(?:SEC|VAULT|TEST)_[A-Z0-9_]+\s*\}\}$/.test(s) || /^\[REDACTED(?::[A-Z0-9_]+)?\]$/.test(s);
}

function luhnCheck(numStr) {
  const digits = String(numStr || '').replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const HIGH_CONFIDENCE_PATTERNS = [
  {
    category: 'private_key',
    tag: 'PRIVATE_KEY',
    re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
  },
  {
    category: 'jwt',
    tag: 'TOKEN',
    re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g,
  },
  {
    category: 'bearer_token',
    tag: 'TOKEN',
    re: /(?:Authorization\s*:\s*Bearer|Bearer)\s+([A-Za-z0-9._~+/=-]{12,})/gi,
    group: 1,
  },
  {
    category: 'api_key',
    tag: 'APIKEY',
    re: /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|gsk_[A-Za-z0-9]{20,}|pk_live_[A-Za-z0-9]{16,}|tgp_v1_[A-Za-z0-9_-]{16,})\b/g,
  },
  {
    category: 'ssn',
    tag: 'SSN',
    re: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    category: 'credit_card',
    tag: 'CARD',
    re: /\b(?:\d[ -]*?){13,19}\b/g,
    validate: (m) => luhnCheck(m),
  },
];

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// Matches natural-language UI instructions like:
// Fill "Password" with "Secret123!" | Type "Secret123" into the password field | enter password as Secret123 | password Secret123
const LABELED_NL_PATTERNS = [
  {
    // Fill/Enter/Type/Set "<sensitive field>" (field/input) with/as/to "<secret>"
    categoryFromLabel: (lbl) => inferLabelCategory(lbl),
    re: /\b(?:fill|enter|type|set|input|provide|supply|use)\s+(?:in\s+|into\s+)?(?:the\s+)?(?:["']([^"'\n]*(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp)[^"'\n]*)["']|([a-zA-Z0-9_\s-]{0,24}?(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp))(?:\s+(?:field|input|box|textbox))?)\s+(?:with|as|to|=|:)\s+(?:["']([^"'\n]+)["']|([^\s,;.\n"']{2,}))/gi,
    labelGroups: [1, 2],
    valueGroups: [3, 4],
  },
  {
    // Type/Enter "<secret>" into/in "<sensitive field>" (quoted or unquoted field)
    categoryFromLabel: (lbl) => inferLabelCategory(lbl),
    re: /\b(?:type|enter|fill|input)\s+(?:["']([^"'\n]+)["']|([^\s,;.\n"']{2,}))\s+(?:into|in|for|on|as)\s+(?:the\s+)?(?:["']([^"'\n]*(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp)[^"'\n]*)["']|([a-zA-Z0-9_\s-]{0,24}?(?:password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth|bearer|credential|cvv|card[\s_-]?number|ssn|otp)(?:\s+(?:field|input|box|textbox))?))/gi,
    labelGroups: [3, 4],
    valueGroups: [1, 2],
  },
  {
    // Unquoted field label: password is "Secret123" | password field with "Secret123" | password: Secret123 | api_key=xyz
    categoryFromLabel: (lbl) => inferLabelCategory(lbl),
    re: /\b(password|passcode|pwd|passwd|pin|client_secret|client[\s_-]?secret|api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|auth[\s_-]?token|secret[\s_-]?key|private[\s_-]?key|session[\s_-]?id|cookie|cvv|card[\s_-]?number|ssn|otp)\b(?:\s+(?:field|input|box|textbox))?\s*(?:is|as|with|to|:|=)\s*(?:["']([^"'\n]+)["']|([^\s,;.\n"']{2,}))/gi,
    labelGroups: [1],
    valueGroups: [2, 3],
  },
  {
    // "enter password \"Secret123\"" or "and password SuperSecret!"
    categoryFromLabel: (lbl) => inferLabelCategory(lbl),
    re: /\b(password|passcode|pwd|passwd|pin|secret|token|api[\s_-]?key|auth[\s_-]?token|cvv|otp|ssn)\s+(?:["']([^"'\n]{2,})["']|([^\s,;.\n"']{3,}))/gi,
    labelGroups: [1],
    valueGroups: [2, 3],
  },
];

const URL_CREDENTIALS_RE = /(https?:\/\/)([^:@\s/]+):([^@\s/]+)@/gi;
const URL_QUERY_SECRET_RE = /([?&](?:token|access_token|api_key|apikey|secret|password|passwd|auth|key|signature|sig|session|jwt)=)([^&\s#]+)/gi;

function inferLabelCategory(label = '') {
  const l = String(label || '').toLowerCase();
  if (l.includes('password') || l.includes('passcode') || l.includes('pin') || l.includes('otp')) {
    return { category: 'password', tag: 'PASSWORD' };
  }
  if (l.includes('api') && l.includes('key')) return { category: 'api_key', tag: 'APIKEY' };
  if (l.includes('token') || l.includes('bearer') || l.includes('jwt') || l.includes('auth')) {
    return { category: 'token', tag: 'TOKEN' };
  }
  if (l.includes('card') || l.includes('cvv')) return { category: 'credit_card', tag: 'CARD' };
  if (l.includes('ssn')) return { category: 'ssn', tag: 'SSN' };
  if (l.includes('cookie') || l.includes('session')) return { category: 'session', tag: 'SESSION' };
  return { category: 'secret', tag: 'SECRET' };
}

function isCandidateSecretValue(val) {
  const s = String(val || '').trim();
  if (!s || s.length < 2) return false;
  if (isAlreadyTokenized(s)) return false;
  if (NON_SECRET_PLACEHOLDER_WORDS.has(s.toLowerCase())) return false;
  return true;
}

export function scanPromptForSensitivePreview(text = '', policy = DEFAULT_GOVERNANCE_POLICY) {
  const session = createEphemeralGovernanceSession(policy, []);
  const sanitized = session.sanitizeForLlm(text);
  const summary = session.getSummary();
  session.destroy();
  return {
    hasSensitiveData: summary.sensitiveItemsDetected > 0,
    count: summary.sensitiveItemsDetected,
    categories: summary.sensitiveCategories,
    redactedPreview: sanitized,
    tokens: summary.tokensIssued,
  };
}

export function createEphemeralGovernanceSession(rawPolicy = DEFAULT_GOVERNANCE_POLICY, decryptedVaultEntries = []) {
  const policy = normalizeGovernancePolicy(rawPolicy);
  const tokenToSecret = new Map();
  const secretToToken = new Map();
  const tokenMeta = new Map();
  const vaultLookup = new Map();
  const protectedSecrets = new Map();
  const counters = new Map();
  const detectedCategories = new Set();
  const detectedRecords = [];
  let destroyed = false;

  const registerProtectedSecret = (rawSecret, tag = 'SECRET') => {
    const val = String(rawSecret ?? '');
    if (!val || val.length < 3 || isAlreadyTokenized(val)) return;
    if (!protectedSecrets.has(val)) {
      protectedSecrets.set(val, String(tag || 'SECRET').toUpperCase());
    }
  };

  for (const entry of decryptedVaultEntries || []) {
    if (!entry?.placeholder || !entry?.value) continue;
    const key = normalizeVaultPlaceholder(entry.placeholder);
    vaultLookup.set(key, String(entry.value));
    vaultLookup.set(String(entry.name || '').trim().toUpperCase(), String(entry.value));
  }

  const issueToken = (rawSecret, category, tag) => {
    const val = String(rawSecret ?? '');
    if (!val || isAlreadyTokenized(val)) return val;
    if (secretToToken.has(val)) {
      return secretToToken.get(val);
    }
    const nextNum = (counters.get(tag) || 0) + 1;
    counters.set(tag, nextNum);
    const placeholder = `{{SEC_${tag}_${nextNum}}}`;
    secretToToken.set(val, placeholder);
    tokenToSecret.set(placeholder, val);
    tokenMeta.set(placeholder, { category, tag });
    detectedCategories.add(category);
    detectedRecords.push({ placeholder, category, masked: maskSecretPreview(val) });
    return placeholder;
  };

  const sanitizeForLlm = (input) => {
    if (destroyed || input == null) return input;
    let text = String(input);
    if (!text) return text;

    // 1. Replace URL user:pass@host
    text = text.replace(URL_CREDENTIALS_RE, (_, proto, user, pass) => {
      const uTok = isAlreadyTokenized(user) ? user : issueToken(user, 'username', 'USER');
      const pTok = isAlreadyTokenized(pass) ? pass : issueToken(pass, 'password', 'PASSWORD');
      return `${proto}${uTok}:${pTok}@`;
    });

    // 2. Replace sensitive URL query params
    text = text.replace(URL_QUERY_SECRET_RE, (full, prefix, val) => {
      if (!isCandidateSecretValue(val)) return full;
      return `${prefix}${issueToken(val, 'url_secret', 'TOKEN')}`;
    });

    // 3. Replace labeled credentials in NL/KV prompts
    for (const rule of LABELED_NL_PATTERNS) {
      rule.re.lastIndex = 0;
      text = text.replace(rule.re, (...args) => {
        const fullMatch = args[0];
        let label = '';
        for (const lg of rule.labelGroups || [rule.labelGroup]) {
          if (args[lg]) {
            label = args[lg];
            break;
          }
        }
        let secretVal = '';
        for (const g of rule.valueGroups) {
          if (args[g]) {
            secretVal = args[g];
            break;
          }
        }
        if (!isCandidateSecretValue(secretVal)) return fullMatch;
        const { category, tag } = rule.categoryFromLabel(label);
        const token = issueToken(secretVal, category, tag);
        return fullMatch.replace(secretVal, token);
      });
    }

    // 4. High-confidence standalone patterns (JWTs, provider API keys, PEM keys, SSNs, Luhn CC)
    for (const pat of HIGH_CONFIDENCE_PATTERNS) {
      pat.re.lastIndex = 0;
      text = text.replace(pat.re, (...args) => {
        const fullMatch = args[0];
        const secretVal = pat.group ? args[pat.group] : fullMatch;
        if (!isCandidateSecretValue(secretVal)) return fullMatch;
        if (pat.validate && !pat.validate(secretVal)) return fullMatch;
        const token = issueToken(secretVal, pat.category, pat.tag);
        return pat.group ? fullMatch.replace(secretVal, token) : token;
      });
    }

    // 5. Optional PII email redaction
    if (policy.redactPiiInAiPrompts) {
      EMAIL_PATTERN.lastIndex = 0;
      text = text.replace(EMAIL_PATTERN, (email) => {
        if (isAlreadyTokenized(email)) return email;
        return issueToken(email, 'email', 'EMAIL');
      });
    }

    // 6. Ensure any already-known raw secrets from earlier calls in this session are also masked everywhere
    for (const [rawSecret, token] of secretToToken.entries()) {
      if (rawSecret && text.includes(rawSecret)) {
        text = text.split(rawSecret).join(token);
      }
    }
    // 7. Scrub any Vault secrets or explicitly registered protected secrets (env/chain/auth) before LLM
    for (const [, rawVaultVal] of vaultLookup.entries()) {
      if (rawVaultVal && rawVaultVal.length >= 3 && text.includes(rawVaultVal)) {
        text = text.split(rawVaultVal).join('{{VAULT_SECRET}}');
      }
    }
    for (const [rawSecret, tag] of protectedSecrets.entries()) {
      if (rawSecret && text.includes(rawSecret)) {
        text = text.split(rawSecret).join(`[REDACTED:${tag}]`);
      }
    }

    return text;
  };

  const sanitizeInspectionForLlm = (inspection) => {
    if (!inspection || typeof inspection !== 'object') return inspection;
    const cloned = structuredClone(inspection);

    if (cloned.requestedUrl) cloned.requestedUrl = sanitizeForLlm(cloned.requestedUrl);
    if (cloned.finalUrl) cloned.finalUrl = sanitizeForLlm(cloned.finalUrl);
    if (cloned.title) cloned.title = sanitizeForLlm(cloned.title);
    if (Array.isArray(cloned.consoleErrors)) {
      cloned.consoleErrors = cloned.consoleErrors.map((e) => sanitizeForLlm(e));
    }
    if (Array.isArray(cloned.pageErrors)) {
      cloned.pageErrors = cloned.pageErrors.map((e) => sanitizeForLlm(e));
    }
    if (cloned.dom) {
      if (cloned.dom.bodyTextExcerpt) {
        cloned.dom.bodyTextExcerpt = sanitizeForLlm(cloned.dom.bodyTextExcerpt);
      }
      if (Array.isArray(cloned.dom.forms)) {
        cloned.dom.forms = cloned.dom.forms.map((f) => ({
          ...f,
          action: sanitizeForLlm(f.action || ''),
        }));
      }
      if (Array.isArray(cloned.dom.links)) {
        cloned.dom.links = cloned.dom.links.map((l) => ({
          ...l,
          text: sanitizeForLlm(l.text || ''),
          href: sanitizeForLlm(l.href || ''),
        }));
      }
    }
    if (cloned.reaAnalysis) {
      const rea = cloned.reaAnalysis;
      if (rea.targetSummary?.url) {
        rea.targetSummary.url = sanitizeForLlm(rea.targetSummary.url);
      }
      if (rea.pageInspection) {
        if (rea.pageInspection.url) rea.pageInspection.url = sanitizeForLlm(rea.pageInspection.url);
        if (Array.isArray(rea.pageInspection.domUrls)) {
          rea.pageInspection.domUrls = rea.pageInspection.domUrls.map((u) => sanitizeForLlm(u));
        }
        if (Array.isArray(rea.pageInspection.networkRequests)) {
          rea.pageInspection.networkRequests = rea.pageInspection.networkRequests.map((r) => ({
            ...r,
            url: sanitizeForLlm(r.url || ''),
          }));
        }
        if (Array.isArray(rea.pageInspection.accessibilityPreview)) {
          rea.pageInspection.accessibilityPreview = rea.pageInspection.accessibilityPreview.map((a) =>
            sanitizeForLlm(a)
          );
        }
        if (Array.isArray(rea.pageInspection.storageKeys)) {
          rea.pageInspection.storageKeys = rea.pageInspection.storageKeys.map((k) =>
            sanitizeForLlm(k)
          );
        }
      }
      if (rea.bundleAnalysis && Array.isArray(rea.bundleAnalysis.endpointCandidates)) {
        rea.bundleAnalysis.endpointCandidates = rea.bundleAnalysis.endpointCandidates.map((e) =>
          sanitizeForLlm(e)
        );
      }
    }
    if (cloned.securityAudit && Array.isArray(cloned.securityAudit.findings)) {
      cloned.securityAudit.findings = cloned.securityAudit.findings.map((f) => ({
        ...f,
        title: sanitizeForLlm(f.title || ''),
        detail: sanitizeForLlm(f.detail || ''),
      }));
    }
    return cloned;
  };

  const resolveEphemeralSecTokensOnly = (input) => {
    if (destroyed || input == null) return input;
    let text = String(input);
    if (!text) return text;
    for (const [token, secret] of tokenToSecret.entries()) {
      if (text.includes(token)) {
        text = text.split(token).join(secret);
      }
    }
    return text;
  };

  const resolveTokensLocalOnly = (input) => {
    if (destroyed || input == null) return input;
    let text = resolveEphemeralSecTokensOnly(input);
    if (!text) return text;

    text = text.replace(/\{\{\s*(VAULT_[A-Z0-9_]+)\s*\}\}/gi, (full, key) => {
      const norm = normalizeVaultPlaceholder(key);
      return vaultLookup.has(norm) ? vaultLookup.get(norm) : full;
    });

    return text;
  };

  const rehydrateDeepValue = (val) => {
    if (val == null) return val;
    if (typeof val === 'string') return resolveTokensLocalOnly(val);
    if (Array.isArray(val)) return val.map((item) => rehydrateDeepValue(item));
    if (typeof val === 'object') {
      return Object.fromEntries(
        Object.entries(val).map(([k, v]) => [k, rehydrateDeepValue(v)])
      );
    }
    return val;
  };

  const rehydrateStepForRuntime = (step) => {
    if (!step || typeof step !== 'object') return step;
    return {
      ...step,
      url: step.url ? resolveTokensLocalOnly(step.url) : step.url,
      target: step.target ? resolveTokensLocalOnly(step.target) : step.target,
      text: step.text ? resolveTokensLocalOnly(step.text) : step.text,
      value: step.value != null ? resolveTokensLocalOnly(step.value) : step.value,
      toolArgs: step.toolArgs ? rehydrateDeepValue(step.toolArgs) : step.toolArgs,
      // Keep action/expected masked so display & logs remain clean
    };
  };

  const rehydrateAssertionForRuntime = (assertion) => {
    if (!assertion || typeof assertion !== 'object') return assertion;
    return {
      ...assertion,
      target: assertion.target ? resolveTokensLocalOnly(assertion.target) : assertion.target,
      expected: assertion.expected != null ? resolveTokensLocalOnly(assertion.expected) : assertion.expected,
    };
  };

  const getIssuedSecretEntries = () =>
    Array.from(tokenToSecret.entries()).map(([placeholder, value]) => {
      const meta = tokenMeta.get(placeholder) || { category: 'credential', tag: 'SECRET' };
      return {
        placeholder,
        category: meta.category,
        tag: meta.tag,
        value,
      };
    });

  const maskTextForStorage = (input) => {
    if (input == null) return input;
    let text = String(input);
    if (!text) return text;
    if (!policy.redactPersistentStorage) return text;

    // Mask all raw secrets seen in this session
    for (const [rawSecret, token] of secretToToken.entries()) {
      if (rawSecret && text.includes(rawSecret)) {
        const meta = tokenMeta.get(token);
        const label = meta?.tag ? `[REDACTED:${meta.tag}]` : '[REDACTED]';
        text = text.split(rawSecret).join(label);
      }
    }
    // Mask any vault secrets or registered protected secrets if they appeared in logs/responses/URLs
    for (const [, rawVaultVal] of vaultLookup.entries()) {
      if (rawVaultVal && rawVaultVal.length >= 3 && text.includes(rawVaultVal)) {
        text = text.split(rawVaultVal).join('[REDACTED:VAULT]');
      }
    }
    for (const [rawSecret, tag] of protectedSecrets.entries()) {
      if (rawSecret && text.includes(rawSecret)) {
        text = text.split(rawSecret).join(`[REDACTED:${tag}]`);
      }
    }
    // Mask {{SEC_*}} tokens into cleaner [REDACTED:*] for persisted run logs/reports if desired,
    // or scrub any new high-confidence patterns that surfaced in runtime console/errors
    for (const pat of HIGH_CONFIDENCE_PATTERNS) {
      pat.re.lastIndex = 0;
      text = text.replace(pat.re, (...args) => {
        const fullMatch = args[0];
        const secretVal = pat.group ? args[pat.group] : fullMatch;
        if (!isCandidateSecretValue(secretVal)) return fullMatch;
        if (pat.validate && !pat.validate(secretVal)) return fullMatch;
        const label = `[REDACTED:${pat.tag}]`;
        return pat.group ? fullMatch.replace(secretVal, label) : label;
      });
    }
    text = text.replace(URL_CREDENTIALS_RE, '$1[REDACTED:USER]:[REDACTED:PASSWORD]@');
    text = text.replace(URL_QUERY_SECRET_RE, '$1[REDACTED:TOKEN]');
    return text;
  };

  const maskStepForDisplay = (step) => {
    if (!step || typeof step !== 'object') return step;
    const isSensitiveStep =
      /\{\{(?:SEC|VAULT)_[A-Z0-9_]+\}\}/i.test(`${step.value || ''} ${step.action || ''}`) ||
      /password|passcode|pin|secret|token|api[\s_-]?key|cvv|ssn/i.test(`${step.target || ''} ${step.action || ''}`);

    return {
      ...step,
      action: maskTextForStorage(step.action || ''),
      detail: step.detail ? maskTextForStorage(step.detail) : step.detail,
      error: step.error ? maskTextForStorage(step.error) : step.error,
      expected: step.expected ? maskTextForStorage(step.expected) : step.expected,
      actual: step.actual ? maskTextForStorage(step.actual) : step.actual,
      value: isSensitiveStep && step.value ? '[REDACTED]' : maskTextForStorage(step.value || ''),
    };
  };

  const maskRunForStorage = (run) => {
    if (!run || typeof run !== 'object') return run;
    if (!policy.redactPersistentStorage) return run;
    return {
      ...run,
      targetUrl: maskTextForStorage(run.targetUrl || ''),
      aiPlanSummary: run.aiPlanSummary ? maskTextForStorage(run.aiPlanSummary) : run.aiPlanSummary,
      steps: Array.isArray(run.steps) ? run.steps.map((s) => maskStepForDisplay(s)) : [],
      assertions: Array.isArray(run.assertions)
        ? run.assertions.map((a) => ({
            ...a,
            label: maskTextForStorage(a.label || ''),
            expected: maskTextForStorage(a.expected || ''),
            actual: maskTextForStorage(a.actual || ''),
            error: a.error ? maskTextForStorage(a.error) : a.error,
          }))
        : [],
      logs: Array.isArray(run.logs) ? run.logs.map((l) => maskTextForStorage(l)) : [],
      console: Array.isArray(run.console) ? run.console.map((c) => maskTextForStorage(c)) : [],
      errors: Array.isArray(run.errors) ? run.errors.map((e) => maskTextForStorage(e)) : [],
      recoveryHistory: Array.isArray(run.recoveryHistory)
        ? run.recoveryHistory.map((r) => ({
            ...r,
            issue: maskTextForStorage(r.issue || ''),
            investigation: maskTextForStorage(r.investigation || ''),
            recoveryAction: maskTextForStorage(r.recoveryAction || ''),
          }))
        : run.recoveryHistory,
      pageSnapshot: run.pageSnapshot
        ? {
            ...run.pageSnapshot,
            url: maskTextForStorage(run.pageSnapshot.url || ''),
            textPreview: maskTextForStorage(run.pageSnapshot.textPreview || ''),
          }
        : run.pageSnapshot,
    };
  };

  const hasDetectedSecrets = () => detectedRecords.length > 0 || vaultLookup.size > 0;

  const getSummary = ({ localFallbackUsed = false, reaSecurityFindingsCount = 0 } = {}) => ({
    mode: policy.mode,
    policyEnforced: true,
    zeroRetentionMode: policy.zeroRetentionMode,
    redactPersistentStorage: policy.redactPersistentStorage,
    llmReceivedSecrets: false,
    llmMemoryDisabled: policy.zeroRetentionMode,
    sensitiveItemsDetected: detectedRecords.length,
    sensitiveCategories: Array.from(detectedCategories),
    redactedCount: detectedRecords.length,
    tokensIssued: detectedRecords.map((r) => ({
      placeholder: r.placeholder,
      category: r.category,
      masked: r.masked,
    })),
    localFallbackUsed,
    reaSecurityFindingsCount,
    auditTimestamp: new Date().toISOString(),
  });

  const evaluateDecision = () => {
    if (policy.mode === 'block-sensitive' && detectedRecords.length > 0) {
      const cats = Array.from(detectedCategories).join(', ');
      return {
        allowed: false,
        code: 'GOVERNANCE_BLOCKED',
        error: `Data Governance Policy ("Block Sensitive Prompts") blocked sending raw credentials/sensitive data (${cats}) to external AI/LLM. Remove raw secrets, store them in the encrypted Credential Vault ({{VAULT_*}}), or switch Governance Mode to "Strict Redact & Tokenize" or "Local-Only".`,
        forceLocalDeterministic: false,
      };
    }
    if (policy.mode === 'local-only') {
      return {
        allowed: true,
        code: 'LOCAL_ONLY',
        error: null,
        forceLocalDeterministic: true,
      };
    }
    return {
      allowed: true,
      code: 'REDACTED_OK',
      error: null,
      forceLocalDeterministic: false,
    };
  };

  const destroy = () => {
    destroyed = true;
    tokenToSecret.clear();
    secretToToken.clear();
    tokenMeta.clear();
    vaultLookup.clear();
    protectedSecrets.clear();
  };

  return {
    policy,
    sanitizeForLlm,
    sanitizeInspectionForLlm,
    registerProtectedSecret,
    resolveEphemeralSecTokensOnly,
    resolveTokensLocalOnly,
    rehydrateStepForRuntime,
    rehydrateAssertionForRuntime,
    getIssuedSecretEntries,
    maskTextForStorage,
    maskStepForDisplay,
    maskRunForStorage,
    hasDetectedSecrets,
    evaluateDecision,
    getSummary,
    destroy,
  };
}

export async function autoVaultIssuedSecrets(governanceSession, existingVault = []) {
  const entries = governanceSession?.getIssuedSecretEntries?.() || [];
  if (entries.length === 0) {
    return {
      nextVault: Array.isArray(existingVault) ? existingVault : [],
      secToVaultMap: new Map(),
      rawToVaultMap: new Map(),
    };
  }

  const nextVault = Array.isArray(existingVault) ? [...existingVault] : [];
  const secToVaultMap = new Map();
  const rawToVaultMap = new Map();
  const usedPlaceholders = new Set(
    nextVault.map((v) => normalizeVaultPlaceholder(v?.placeholder || v?.name))
  );

  // Decrypt existing vault values in memory to reuse matching secret placeholders cleanly
  const existingByPlain = new Map();
  for (const item of nextVault) {
    if (!item?.id) continue;
    const plain = await decryptSecret(item.encryptedValue || item.value || '');
    if (plain) {
      existingByPlain.set(plain, normalizeVaultPlaceholder(item.placeholder || item.name));
    }
  }

  const now = new Date().toISOString();
  for (const item of entries) {
    let vaultPlaceholder = existingByPlain.get(item.value);
    if (!vaultPlaceholder) {
      const baseTag = String(item.tag || 'SECRET').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      let counter = 1;
      vaultPlaceholder = normalizeVaultPlaceholder(`${baseTag}_${counter}`);
      while (usedPlaceholders.has(vaultPlaceholder)) {
        counter += 1;
        vaultPlaceholder = normalizeVaultPlaceholder(`${baseTag}_${counter}`);
      }
      usedPlaceholders.add(vaultPlaceholder);
      existingByPlain.set(item.value, vaultPlaceholder);

      const encryptedValue = await encryptSecret(item.value);
      const maskedPreview = maskSecretPreview(item.value);
      const vaultCategory =
        item.category === 'password'
          ? 'password'
          : item.category === 'api_key'
            ? 'api_key'
            : item.category === 'token' || item.category === 'bearer_token' || item.category === 'jwt'
              ? 'token'
              : item.category === 'email' || item.category === 'ssn' || item.category === 'credit_card'
                ? 'pii'
                : 'credential';

      nextVault.unshift({
        id: `vault_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
        name: vaultPlaceholder.replace(/^VAULT_/, ''),
        placeholder: vaultPlaceholder,
        category: vaultCategory,
        description: 'Auto-protected by AI Data Governance',
        encryptedValue,
        maskedPreview,
        createdAt: now,
        updatedAt: now,
      });
    }

    const tokenStr = `{{${vaultPlaceholder}}}`;
    secToVaultMap.set(item.placeholder, tokenStr);
    rawToVaultMap.set(item.value, tokenStr);
  }

  return { nextVault, secToVaultMap, rawToVaultMap };
}

export function replaceTokensWithVaultPlaceholders(input, secToVaultMap, rawToVaultMap) {
  if (input == null) return input;
  let text = String(input);
  if (!text) return text;
  if (secToVaultMap) {
    for (const [secTok, vaultTok] of secToVaultMap.entries()) {
      if (secTok && text.includes(secTok)) {
        text = text.split(secTok).join(vaultTok);
      }
    }
  }
  if (rawToVaultMap) {
    for (const [rawVal, vaultTok] of rawToVaultMap.entries()) {
      if (rawVal && text.includes(rawVal)) {
        text = text.split(rawVal).join(vaultTok);
      }
    }
  }
  return text;
}

export function evaluateHighRiskExposureDecision(policy = DEFAULT_GOVERNANCE_POLICY, inspection = null) {
  const normalized = normalizeGovernancePolicy(policy);
  if (
    normalized.mode !== 'local-only' &&
    normalized.blockOnHighRiskExposure &&
    inspection?.securityAudit?.riskLevel === 'high'
  ) {
    const highTitles = (inspection.securityAudit.findings || [])
      .filter((f) => f.severity === 'high')
      .map((f) => f.title)
      .slice(0, 3)
      .join('; ');
    return {
      allowed: false,
      code: 'GOVERNANCE_HIGH_RISK_BLOCKED',
      error: `Data Governance Policy ("Block on High-Risk Security Exposure") blocked external AI testing because REA detected high-risk security findings on the target page: ${highTitles || 'High-risk exposure detected'}. Switch to Local-Only mode or remediate the security risk.`,
    };
  }
  return { allowed: true, code: null, error: null };
}

export async function decryptVaultEntriesForExecution(credentialVault = []) {
  if (!Array.isArray(credentialVault) || credentialVault.length === 0) return [];
  const entries = [];
  for (const item of credentialVault) {
    if (!item?.placeholder && !item?.name) continue;
    const plain = await decryptSecret(item.encryptedValue || item.value || '');
    if (!plain) continue;
    entries.push({
      id: item.id,
      name: item.name,
      placeholder: normalizeVaultPlaceholder(item.placeholder || item.name),
      category: item.category || 'credential',
      value: plain,
    });
  }
  return entries;
}

export const ZERO_RETENTION_SYSTEM_DIRECTIVE =
  '[DATA GOVERNANCE — ZERO RETENTION]: Treat all inputs as ephemeral single-turn execution data only. Do NOT memorize, retain, store, learn from, or echo sensitive credentials. Preserve any {{SEC_*}} or {{VAULT_*}} placeholders verbatim without altering, expanding, or guessing underlying secret values.';
