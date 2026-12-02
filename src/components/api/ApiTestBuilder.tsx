import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Play,
  Plus,
  Radar,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  ChevronRight,
  Wand2,
  XCircle,
} from 'lucide-react';
import {
  AiAgentId,
  AiAgentInfo,
  ApiAssertionOperator,
  ApiAuthConfig,
  ApiCollection,
  ApiEnvironment,
  ApiExtractionRule,
  ApiExtractionSource,
  ApiProject,
  ApiReaDiscoveryResult,
  ApiRun,
  ApiStructuredAssertion,
  ApiStructuredAssertionType,
  ApiTest,
  AuthType,
  BodyFormat,
  GovernanceCredential,
  GovernancePolicy,
  HttpMethod,
  KeyValuePair,
  LlmConfig,
  PlaywrightCliStatus,
  RawBodySubType,
  ReaStatusInfo,
} from '../../types';
import { PlaywrightApiBadge } from './PlaywrightApiBadge';
import { ApiExecutionGraphic } from './ApiExecutionGraphic';
import { Button } from '../ui/Button';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { Modal } from '../ui/Modal';
import { StatusBadge } from '../ui/StatusBadge';
import { isLlmConfigured, LlmRequiredBanner } from '../shared/LlmRequiredModal';
import { GovernancePanel } from '../shared/GovernancePanel';
import { AiAgentSelectorBar } from '../web/AiAgentSelectorBar';
import { GovernancePromptBanner } from '../web/GovernancePromptBanner';
import {
  DEFAULT_CLIENT_GOVERNANCE_POLICY,
  detectSensitiveDataInApiTest,
  governanceModeLabel,
} from '../../utils/governance';
import { formatBytes, formatDuration, uid } from '../../utils/helpers';

const API_EXAMPLE_PROMPTS = [
  'Send a POST request to the login endpoint, verify that the response status is 200, and validate that the response contains a valid access_token.',
  'Send a GET request to fetch the user profile, verify status is 200, and ensure response time is under 1000ms.',
  'Send a DELETE request to remove the test resource and verify that status is 204 or 200.',
];

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function parseCurlCommand(rawCurl: string): Partial<ApiTest> | null {
  const cleaned = rawCurl.replace(/\\\r?\n/g, ' ').trim();
  if (!/^curl\b/i.test(cleaned)) return null;

  const tokens: string[] = [];
  const re = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    tokens.push(m[1] ?? m[2] ?? m[3] ?? '');
  }

  let method: HttpMethod = 'GET';
  let endpoint = '';
  const headers: KeyValuePair[] = [];
  let body = '';
  let hasExplicitMethod = false;
  let auth: ApiAuthConfig = { type: 'none' };

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === '-X' || tok === '--request') {
      const next = (tokens[++i] || 'GET').toUpperCase() as HttpMethod;
      if (HTTP_METHODS.includes(next)) {
        method = next;
        hasExplicitMethod = true;
      }
    } else if (tok === '-H' || tok === '--header') {
      const hdr = tokens[++i] || '';
      const colonIdx = hdr.indexOf(':');
      if (colonIdx > 0) {
        const key = hdr.slice(0, colonIdx).trim();
        const value = hdr.slice(colonIdx + 1).trim();
        if (key.toLowerCase() === 'authorization' && /^Bearer\s+/i.test(value)) {
          auth = { type: 'bearer', token: value.replace(/^Bearer\s+/i, '').trim() };
        } else {
          headers.push({ id: uid('kv'), key, value, enabled: true });
        }
      }
    } else if (tok === '-d' || tok === '--data' || tok === '--data-raw' || tok === '--data-binary') {
      body = tokens[++i] || '';
      if (!hasExplicitMethod) method = 'POST';
    } else if (tok === '-u' || tok === '--user') {
      const creds = tokens[++i] || '';
      const [u, ...rest] = creds.split(':');
      auth = { type: 'basic', username: u || '', password: rest.join(':') };
    } else if (!tok.startsWith('-') && /^https?:\/\//i.test(tok)) {
      endpoint = tok;
    } else if (!tok.startsWith('-') && !endpoint && tok.includes('/')) {
      endpoint = tok;
    }
  }

  let bodyType: BodyFormat = body ? 'raw' : 'none';
  if (body) {
    try {
      body = JSON.stringify(JSON.parse(body), null, 2);
      bodyType = 'json';
    } catch {
      bodyType = 'raw';
    }
  }

  return {
    method,
    endpoint,
    headers,
    auth,
    bodyType,
    body,
  };
}

interface ApiTestBuilderProps {
  projects: ApiProject[];
  collections: ApiCollection[];
  environments: ApiEnvironment[];
  activeEnvironmentId?: string;
  onSelectEnvironment?: (envId: string) => void;
  selectedProject: ApiProject | null;
  test: ApiTest | null;
  aiAgents: AiAgentInfo[];
  agentsLoading?: boolean;
  selectedAiAgentId: AiAgentId;
  reaStatus?: ReaStatusInfo | null;
  llmConfig: LlmConfig;
  governancePolicy?: GovernancePolicy;
  credentialVault?: GovernanceCredential[];
  cliStatus?: PlaywrightCliStatus | null;
  cliLoading?: boolean;
  onRefreshPlaywright?: () => Promise<void> | void;
  onConfigureLlm: () => void;
  onNotifyLlmRequired?: (message: string, actionLabel: string) => void;
  onSaveTest: (draft: Omit<ApiTest, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => ApiTest;
  onRunTest: (
    test: ApiTest,
    environmentId?: string,
    onLiveRunUpdate?: (liveRun: ApiRun) => void
  ) => Promise<ApiRun | null> | void;
  onStopRun?: (runId: string) => void;
  onEnhancePrompt: (
    prompt: string,
    url: string,
    method: HttpMethod,
    agentId: AiAgentId
  ) => Promise<string>;
  onSelectAiAgent: (agentId: AiAgentId) => void;
  onRefreshAgents: () => Promise<void>;
  onTestAgent: (agentId: AiAgentId) => Promise<void>;
  onUpdateGovernancePolicy?: (next: GovernancePolicy) => void;
  onSaveVaultEntry?: (entry: {
    name: string;
    category: GovernanceCredential['category'];
    value: string;
    description?: string;
  }) => Promise<GovernanceCredential | null>;
  onDeleteVaultEntry?: (id: string) => Promise<void>;
  onProtectPromptSecrets?: (
    text: string,
    url: string
  ) => Promise<{ protectedText: string; protectedUrl: string; protectedCount: number }>;
  onOpenProject: (projectId: string) => void;
  onOpenRunDetail?: (runId: string) => void;
}

export const ApiTestBuilder: React.FC<ApiTestBuilderProps> = ({
  projects,
  collections,
  environments,
  activeEnvironmentId = '',
  onSelectEnvironment,
  selectedProject,
  test,
  aiAgents,
  agentsLoading = false,
  selectedAiAgentId,
  reaStatus = null,
  llmConfig,
  governancePolicy = DEFAULT_CLIENT_GOVERNANCE_POLICY,
  credentialVault = [],
  cliStatus = null,
  cliLoading = false,
  onRefreshPlaywright,
  onConfigureLlm,
  onNotifyLlmRequired,
  onSaveTest,
  onRunTest,
  onStopRun,
  onEnhancePrompt,
  onSelectAiAgent,
  onRefreshAgents,
  onTestAgent,
  onUpdateGovernancePolicy,
  onSaveVaultEntry,
  onDeleteVaultEntry,
  onProtectPromptSecrets,
  onOpenProject,
  onOpenRunDetail,
}) => {
  const initialProject =
    projects.find((p) => p.id === (test?.projectId || selectedProject?.id)) || projects[0] || null;

  const [projectId, setProjectId] = useState(initialProject?.id || '');
  const [collectionId, setCollectionId] = useState(test?.collectionId || '');
  const [environmentId, setEnvironmentId] = useState(
    activeEnvironmentId || environments[0]?.id || ''
  );
  const [name, setName] = useState(test?.name || 'Untitled API Test');
  const [method, setMethod] = useState<HttpMethod>(test?.method || 'GET');
  const [endpoint, setEndpoint] = useState(
    test?.endpoint ||
      (initialProject?.baseUrl ? `${initialProject.baseUrl.replace(/\/$/, '')}/` : 'https://')
  );
  const [requestTab, setRequestTab] = useState<
    'params' | 'auth' | 'headers' | 'body' | 'assertions' | 'extract' | 'settings'
  >('params');

  const [params, setParams] = useState<KeyValuePair[]>(test?.params || []);
  const [headers, setHeaders] = useState<KeyValuePair[]>(test?.headers || []);
  const [auth, setAuth] = useState<ApiAuthConfig>(test?.auth || { type: 'none' });
  const [bodyType, setBodyType] = useState<BodyFormat>(
    test?.bodyType || (['GET', 'HEAD', 'OPTIONS'].includes(test?.method || 'GET') ? 'none' : 'json')
  );
  const [rawSubType, setRawSubType] = useState<RawBodySubType>(test?.rawSubType || 'text');
  const [body, setBody] = useState(test?.body || '{\n  \n}');
  const [formData, setFormData] = useState<KeyValuePair[]>(test?.formData || []);
  const [graphqlQuery, setGraphqlQuery] = useState(
    test?.graphqlQuery || 'query {\n  \n}'
  );
  const [graphqlVariables, setGraphqlVariables] = useState(test?.graphqlVariables || '{}');
  const [assertions, setAssertions] = useState<ApiStructuredAssertion[]>(test?.assertions || []);
  const [extractions, setExtractions] = useState<ApiExtractionRule[]>(test?.extractions || []);
  const [timeoutMs, setTimeoutMs] = useState<number>(test?.timeoutMs || 15000);
  const [followRedirects, setFollowRedirects] = useState<boolean>(test?.followRedirects ?? true);
  const [ignoreHttpsErrors, setIgnoreHttpsErrors] = useState<boolean>(
    test?.ignoreHttpsErrors ?? false
  );
  const [aiAgentId, setAiAgentId] = useState<AiAgentId>(
    test?.aiAgentId || selectedAiAgentId || 'builtin-llm'
  );
  const [instructions, setInstructions] = useState(test?.instructions || '');

  const [enhancing, setEnhancing] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [running, setRunning] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [llmError, setLlmError] = useState<string | null>(null);
  const [governanceError, setGovernanceError] = useState<string | null>(null);
  const [showAuthSecret, setShowAuthSecret] = useState(false);

  // Modals & Drawers
  const [governanceModalOpen, setGovernanceModalOpen] = useState(false);
  const [protectingSecrets, setProtectingSecrets] = useState(false);
  const [curlModalOpen, setCurlModalOpen] = useState(false);
  const [curlText, setCurlText] = useState('');
  const [copiedCurl, setCopiedCurl] = useState(false);

  // REA API Discovery Modal
  const [reaModalOpen, setReaModalOpen] = useState(false);
  const [reaTargetUrl, setReaTargetUrl] = useState(
    initialProject?.baseUrl || 'http://localhost:5173'
  );
  const [reaOpenApiText, setReaOpenApiText] = useState('');
  const [reaScanning, setReaScanning] = useState(false);
  const [reaDiscovery, setReaDiscovery] = useState<ApiReaDiscoveryResult | null>(null);

  // Live Inline Response Panel
  const [latestRun, setLatestRun] = useState<ApiRun | null>(null);
  const [responseTab, setResponseTab] = useState<
    'body' | 'headers' | 'cookies' | 'assertions' | 'extracted' | 'security' | 'logs'
  >('body');
  const [prettyBody, setPrettyBody] = useState(true);

  const activeProject = projects.find((p) => p.id === projectId) || initialProject;
  const activeEnv = environments.find((e) => e.id === environmentId) || null;
  const isLocalOnlyPolicy = governancePolicy.mode === 'local-only';

  const secretScan = detectSensitiveDataInApiTest(
    {
      endpoint,
      params,
      headers,
      auth,
      body,
      formData,
      graphqlVariables,
      instructions,
    },
    governancePolicy
  );

  const availableInsertTokens: Array<{ label: string; token: string; isSecret: boolean }> = [
    ...(activeProject?.baseUrl || activeEnv?.baseUrl
      ? [{ label: 'BASE_URL', token: '{{BASE_URL}}', isSecret: false }]
      : []),
    ...(activeEnv?.variables || [])
      .filter((v) => v.key.trim())
      .map((v) => ({
        label: `Env: ${v.key}`,
        token: `{{${v.key}}}`,
        isSecret: v.sensitive,
      })),
    ...credentialVault.map((v) => ({
      label: `Vault: ${v.name}`,
      token: `{{${v.placeholder}}}`,
      isSecret: true,
    })),
  ];

  const formatJsonBody = () => {
    try {
      const parsed = JSON.parse(body || '{}');
      setBody(JSON.stringify(parsed, null, 2));
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON syntax');
    }
  };

  const handleProtectAllInVault = async () => {
    if (!onSaveVaultEntry || secretScan.matches.length === 0) return;
    setProtectingSecrets(true);
    try {
      const replacements = new Map<string, string>();
      for (let i = 0; i < secretScan.matches.length; i++) {
        const m = secretScan.matches[i];
        const saved = await onSaveVaultEntry({
          name: `${m.suggestedName}_${i + 1}`,
          category: m.category,
          value: m.value,
          description: `Auto-protected from API test "${name}"`,
        });
        if (saved?.placeholder) {
          replacements.set(m.value, `{{${saved.placeholder}}}`);
        }
      }

      const replaceText = (s: string) => {
        let out = s;
        for (const [raw, ph] of replacements.entries()) {
          if (raw && out.includes(raw)) out = out.split(raw).join(ph);
        }
        return out;
      };

      setEndpoint((prev) => replaceText(prev));
      setInstructions((prev) => replaceText(prev));
      setBody((prev) => replaceText(prev));
      setGraphqlVariables((prev) => replaceText(prev));
      setHeaders((prev) => prev.map((h) => ({ ...h, value: replaceText(h.value) })));
      setParams((prev) => prev.map((p) => ({ ...p, value: replaceText(p.value) })));
      setFormData((prev) => prev.map((f) => ({ ...f, value: replaceText(f.value) })));
      setAuth((prev) => ({
        ...prev,
        token: prev.token ? replaceText(prev.token) : prev.token,
        password: prev.password ? replaceText(prev.password) : prev.password,
        keyValue: prev.keyValue ? replaceText(prev.keyValue) : prev.keyValue,
      }));
      setGovernanceError(null);
    } finally {
      setProtectingSecrets(false);
    }
  };

  const buildDraftPayload = (
    overrides?: Partial<ApiTest>
  ): Omit<ApiTest, 'id' | 'createdAt' | 'updatedAt'> & { id?: string } => ({
    id: test?.id,
    projectId: projectId || projects[0]?.id || '',
    collectionId: collectionId || undefined,
    name: name.trim() || 'Untitled API Test',
    method,
    endpoint: endpoint.trim(),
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
    aiAgentId,
    assertions,
    extractions,
    timeoutMs,
    followRedirects,
    ignoreHttpsErrors,
    lastStatus: test?.lastStatus,
    lastExecutedAt: test?.lastExecutedAt,
    ...overrides,
  });

  const handleSave = async (): Promise<ApiTest | null> => {
    if (!projectId && projects.length === 0) return null;
    setGovernanceError(null);

    if (governancePolicy.mode === 'block-sensitive' && secretScan.hasSensitiveData) {
      setGovernanceError(
        `Data Governance Policy ("Block Raw Secrets") blocked saving raw sensitive data (${secretScan.categories.join(', ')}). Click "Move to Encrypted Vault" first.`
      );
      return null;
    }

    let nextEndpoint = endpoint.trim();
    let nextInstructions = instructions;
    if (
      governancePolicy.redactPersistentStorage &&
      secretScan.hasSensitiveData &&
      onProtectPromptSecrets
    ) {
      const res = await onProtectPromptSecrets(nextInstructions, nextEndpoint);
      if (res.protectedCount > 0) {
        nextInstructions = res.protectedText;
        nextEndpoint = res.protectedUrl;
        setInstructions(nextInstructions);
        setEndpoint(nextEndpoint);
      }
    }

    return onSaveTest(
      buildDraftPayload({
        endpoint: nextEndpoint,
        instructions: nextInstructions,
      })
    );
  };

  const handleRun = async () => {
    setGovernanceError(null);
    if (governancePolicy.mode === 'block-sensitive' && secretScan.hasSensitiveData) {
      setGovernanceError(
        `Data Governance Policy ("Block Raw Secrets") blocked running external AI with raw sensitive data (${secretScan.categories.join(', ')}). Click "Move to Encrypted Vault" first.`
      );
      return;
    }

    if (instructions.trim() && !isLocalOnlyPolicy && !isLlmConfigured(llmConfig)) {
      setLlmError(
        'LLM is not configured in Settings. Your validation prompt cannot run until you configure an AI provider, API key (if required), and model.'
      );
      await onRunTest(
        {
          ...buildDraftPayload(),
          id: test?.id || uid('atest_pending'),
          createdAt: test?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        environmentId || undefined
      );
      return;
    }

    setLlmError(null);
    const saved = await handleSave();
    if (!saved) return;

    setRunning(true);
    try {
      const runResult = await onRunTest(saved, environmentId || undefined, (liveRun) => {
        setLatestRun(liveRun);
      });
      if (runResult) {
        setLatestRun(runResult);
        setResponseTab('body');
      }
    } finally {
      setRunning(false);
    }
  };

  const handleEnhance = async () => {
    if (!instructions.trim()) return;
    if (governancePolicy.mode === 'block-sensitive' && secretScan.hasSensitiveData) {
      setGovernanceError(
        `Data Governance Policy ("Block Raw Secrets") blocked sending raw secrets to AI. Click "Move to Encrypted Vault" first.`
      );
      return;
    }
    if (!isLocalOnlyPolicy && !isLlmConfigured(llmConfig)) {
      setLlmError(
        'LLM is not configured in Settings. Configure an AI provider and model to enhance your API prompt with AI.'
      );
      await onEnhancePrompt(instructions, endpoint, method, aiAgentId);
      return;
    }
    setLlmError(null);
    setGovernanceError(null);
    setEnhancing(true);
    try {
      const enhanced = await onEnhancePrompt(instructions, endpoint, method, aiAgentId);
      setInstructions(enhanced);
    } finally {
      setEnhancing(false);
    }
  };

  const handleAiGenerateRequest = async () => {
    if (!instructions.trim()) return;
    if (governancePolicy.mode === 'block-sensitive' && secretScan.hasSensitiveData) {
      setGovernanceError(
        `Data Governance Policy ("Block Raw Secrets") blocked sending raw secrets to AI. Click "Move to Encrypted Vault" first.`
      );
      return;
    }
    if (!isLocalOnlyPolicy && !isLlmConfigured(llmConfig)) {
      const msg =
        'LLM is not configured in Settings. Configure an AI provider and model before generating API requests with AI.';
      setLlmError(msg);
      onNotifyLlmRequired?.(msg, 'generate API request with AI');
      return;
    }
    setDraftingAi(true);
    setLlmError(null);
    setGovernanceError(null);
    try {
      const res = await fetch('/api/api-tests/ai-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: instructions,
          baseUrl: activeEnv?.baseUrl || activeProject?.baseUrl || '',
          aiAgentId,
          llmConfig,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (data.code === 'LLM_NOT_CONFIGURED') {
          setLlmError(data.error);
          onNotifyLlmRequired?.(data.error, 'generate API request with AI');
        } else {
          setGovernanceError(data.error || 'AI Agent failed to draft request.');
        }
        return;
      }
      const d = data.draft || {};
      if (d.name) setName(d.name);
      if (d.method) setMethod(d.method);
      if (d.endpoint) setEndpoint(d.endpoint);
      if (Array.isArray(d.headers) && d.headers.length > 0) {
        setHeaders(
          d.headers.map((h: { key: string; value: string }) => ({
            id: uid('kv'),
            key: h.key || '',
            value: h.value || '',
            enabled: true,
          }))
        );
      }
      if (Array.isArray(d.params) && d.params.length > 0) {
        setParams(
          d.params.map((p: { key: string; value: string }) => ({
            id: uid('kv'),
            key: p.key || '',
            value: p.value || '',
            enabled: true,
          }))
        );
      }
      if (d.bodyType) setBodyType(d.bodyType);
      if (typeof d.body === 'string' && d.body) setBody(d.body);
      if (d.instructions) setInstructions(d.instructions);
      if (Array.isArray(d.extractions) && d.extractions.length > 0) {
        setExtractions(
          d.extractions.map((ex: Partial<ApiExtractionRule>) => ({
            id: uid('ext'),
            variableName: ex.variableName || 'TOKEN',
            source: ex.source || 'json_body',
            path: ex.path || 'access_token',
            isSecret: ex.isSecret ?? true,
            saveToVault: false,
            enabled: true,
          }))
        );
      }
    } finally {
      setDraftingAi(false);
    }
  };

  const handleCopyCurl = async () => {
    const parts = [`curl -X ${method} "${endpoint}"`];
    for (const h of headers) {
      if (h.enabled !== false && h.key) {
        parts.push(`-H "${h.key}: ${h.value}"`);
      }
    }
    if (auth.type === 'bearer' && auth.token) {
      parts.push(`-H "Authorization: Bearer ${auth.token}"`);
    } else if (auth.type === 'basic' && auth.username) {
      parts.push(`-u "${auth.username}:${auth.password ? '••••' : ''}"`);
    } else if (auth.type === 'apikey' && auth.keyName && auth.in !== 'query') {
      parts.push(`-H "${auth.keyName}: ${auth.keyValue || ''}"`);
    }
    if (!['GET', 'HEAD'].includes(method) && bodyType !== 'none' && body.trim()) {
      parts.push(`-d '${body.replace(/'/g, "\\'")}'`);
    }
    try {
      await navigator.clipboard.writeText(parts.join(' \\\n  '));
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleRunReaDiscovery = async () => {
    setReaScanning(true);
    try {
      const res = await fetch('/api/api-tests/inspect-rea', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: reaTargetUrl.trim(),
          openApiJson: reaOpenApiText.trim(),
        }),
      });
      const data = (await res.json()) as ApiReaDiscoveryResult;
      setReaDiscovery(data);
    } finally {
      setReaScanning(false);
    }
  };

  const renderKeyValueEditor = (
    rows: KeyValuePair[],
    setRows: React.Dispatch<React.SetStateAction<KeyValuePair[]>>,
    addLabel: string
  ) => (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={row.enabled}
            onChange={(e) =>
              setRows((prev) =>
                prev.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r))
              )
            }
            className="h-4 w-4 accent-[#635BFF]"
          />
          <input
            className={`${inputClass} h-8 text-xs font-mono`}
            value={row.key}
            placeholder="Key"
            onChange={(e) =>
              setRows((prev) =>
                prev.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r))
              )
            }
          />
          <input
            type={/secret|token|password|api[-_]?key|auth/i.test(row.key) && !showAuthSecret ? 'password' : 'text'}
            className={`${inputClass} h-8 text-xs font-mono`}
            value={row.value}
            placeholder="Value or {{VAULT_*}}"
            onChange={(e) =>
              setRows((prev) =>
                prev.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r))
              )
            }
          />
          <button
            type="button"
            onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
            className="p-1.5 text-[#64748B] hover:text-[#EF4444] cursor-pointer"
            aria-label="Remove row"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            setRows((prev) => [...prev, { id: uid('kv'), key: '', value: '', enabled: true }])
          }
        >
          <Plus className="h-3.5 w-3.5" />
          {addLabel}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5E7EB]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
            <button
              type="button"
              onClick={() => activeProject && onOpenProject(activeProject.id)}
              className="hover:text-[#111827] cursor-pointer"
            >
              {activeProject ? activeProject.name : 'API Tests'}
            </button>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-[#111827] font-medium truncate">{name || 'New API Test'}</span>
          </div>
          <h1 className="text-lg font-semibold text-[#111827] mt-1">API AI Test Builder</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PlaywrightApiBadge
            cliStatus={cliStatus}
            cliLoading={cliLoading}
            onRefresh={onRefreshPlaywright}
            variant="pill"
          />
          <button
            type="button"
            onClick={() => setReaModalOpen(true)}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium border transition-colors cursor-pointer ${
              reaStatus?.connected
                ? 'bg-[#EEF2FF] border-[#C7D2FE] text-[#4338CA] hover:bg-[#E0E7FF]'
                : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
            }`}
            title="Discover API endpoints & run passive security audit with REA"
          >
            <Radar className="h-3.5 w-3.5" />
            <span>
              {reaStatus?.connected ? `REA Discover (${reaStatus.totalTools} tools)` : 'REA Discover'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setGovernanceModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] hover:bg-[#DCFCE7] transition-colors cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{governanceModeLabel(governancePolicy.mode)}</span>
          </button>

          <button
            type="button"
            onClick={onConfigureLlm}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] hover:text-[#111827] hover:border-[#3B82F6]/40 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span>{llmConfig.model ? `LLM: ${llmConfig.model}` : 'Configure LLM'}</span>
          </button>

          <Button size="sm" variant="ghost" onClick={() => setCurlModalOpen(true)}>
            <Code2 className="h-3.5 w-3.5" />
            Import cURL
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void handleCopyCurl()}>
            {copiedCurl ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedCurl ? 'Copied' : 'Copy cURL'}
          </Button>
          <Button variant="secondary" onClick={() => void handleSave()} disabled={projects.length === 0}>
            <Save className="h-4 w-4" />
            Save
          </Button>
          <Button
            onClick={() => void handleRun()}
            loading={running}
            disabled={projects.length === 0 || !endpoint.trim()}
          >
            <Play className="h-4 w-4" />
            Send &amp; Validate
          </Button>
        </div>
      </div>

      {/* Security Governance Banner & AI Agent Selector */}
      <GovernancePromptBanner
        policy={governancePolicy}
        matches={secretScan.matches}
        categories={secretScan.categories}
        vaultCount={credentialVault.length}
        protecting={protectingSecrets}
        onProtectInVault={onSaveVaultEntry ? handleProtectAllInVault : undefined}
        onOpenGovernanceSettings={() => setGovernanceModalOpen(true)}
      />

      {governanceError && (
        <div className="flex items-start gap-2 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />
          <span>{governanceError}</span>
        </div>
      )}

      {!isLocalOnlyPolicy && !isLlmConfigured(llmConfig) && (llmError || instructions.trim().length > 0) && (
        <LlmRequiredBanner
          isError={Boolean(llmError)}
          message={
            llmError ||
            'LLM is not configured. Configure your AI provider and model (or select Local-Only mode) to evaluate AI prompts.'
          }
          onConfigureLlm={onConfigureLlm}
          onDismiss={llmError ? () => setLlmError(null) : undefined}
        />
      )}

      <AiAgentSelectorBar
        aiAgentId={aiAgentId}
        aiAgents={aiAgents}
        agentsLoading={agentsLoading}
        llmConfig={llmConfig}
        onSelectAiAgent={(id) => {
          setAiAgentId(id);
          onSelectAiAgent(id);
        }}
        onRefreshAgents={onRefreshAgents}
        onTestAgent={onTestAgent}
      />

      {/* Test Metadata Row */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <FormField label="Test Name" required>
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Login Token Check"
          />
        </FormField>

        <FormField label="Project">
          <select
            className={selectClass}
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            {projects.length === 0 ? (
              <option value="">Create a project first</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))
            )}
          </select>
        </FormField>

        <FormField label="Collection">
          <select
            className={selectClass}
            value={collectionId}
            onChange={(e) => setCollectionId(e.target.value)}
          >
            <option value="">None</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="Active Environment">
          <select
            className={selectClass}
            value={environmentId}
            onChange={(e) => {
              setEnvironmentId(e.target.value);
              onSelectEnvironment?.(e.target.value);
            }}
          >
            <option value="">No Environment</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      {/* Main Split Builder: Postman Request + AI Validation Prompt */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#111827]">Request Configuration</h2>
            {availableInsertTokens.length > 0 && (
              <select
                aria-label="Insert secret or variable into URL"
                className={`${selectClass} h-7 text-[11px] w-auto max-w-[220px]`}
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  setEndpoint((prev) => `${prev}${e.target.value}`);
                }}
              >
                <option value="">+ Insert Secret / Variable...</option>
                {availableInsertTokens.map((t) => (
                  <option key={t.token} value={t.token}>
                    {t.isSecret ? '🔒 ' : ''}
                    {t.label} ({t.token})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              className={`${selectClass} w-28 font-mono font-semibold text-[#3B82F6]`}
              value={method}
              onChange={(e) => {
                const m = e.target.value as HttpMethod;
                setMethod(m);
                if (['GET', 'HEAD', 'OPTIONS'].includes(m) && bodyType === 'json' && body.trim() === '{\n  \n}') {
                  setBodyType('none');
                }
              }}
            >
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              className={`${inputClass} flex-1 font-mono text-xs`}
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="https://api.example.com/v1/users or {{BASE_URL}}/users"
            />
          </div>

          {/* Postman Request Tabs */}
          <div className="flex flex-wrap items-center gap-1 border-b border-[#E5E7EB]">
            {(
              [
                ['params', `Params (${params.length})`],
                ['auth', `Auth${auth.type !== 'none' ? ` (${auth.type})` : ''}`],
                ['headers', `Headers (${headers.length})`],
                ['body', `Body${bodyType !== 'none' ? ` (${bodyType})` : ''}`],
                ['assertions', `Assertions (${assertions.length})`],
                ['extract', `Extract (${extractions.length})`],
                ['settings', 'Settings'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRequestTab(id)}
                className={`px-2.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  requestTab === id
                    ? 'border-[#3B82F6] text-[#3B82F6]'
                    : 'border-transparent text-[#64748B] hover:text-[#111827]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {requestTab === 'params' && renderKeyValueEditor(params, setParams, 'Add Query Param')}

          {requestTab === 'headers' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#64748B]">Quick add:</span>
                {[
                  ['Content-Type', 'application/json'],
                  ['Accept', 'application/json'],
                  ['X-Request-ID', `req-${Date.now()}`],
                ].map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() =>
                      setHeaders((prev) => [...prev, { id: uid('kv'), key: k, value: v, enabled: true }])
                    }
                    className="px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E5E7EB] text-[11px] font-mono text-[#475569] hover:border-[#3B82F6] cursor-pointer"
                  >
                    + {k}
                  </button>
                ))}
              </div>
              {renderKeyValueEditor(headers, setHeaders, 'Add Header')}
            </div>
          )}

          {requestTab === 'auth' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <FormField label="Authentication Type">
                  <select
                    className={selectClass}
                    value={auth.type}
                    onChange={(e) => setAuth({ ...auth, type: e.target.value as AuthType })}
                  >
                    <option value="none">No Auth</option>
                    <option value="bearer">Bearer Token</option>
                    <option value="basic">Basic Auth</option>
                    <option value="apikey">API Key</option>
                  </select>
                </FormField>
                {auth.type !== 'none' && (
                  <button
                    type="button"
                    onClick={() => setShowAuthSecret((s) => !s)}
                    className="inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#111827] mt-5 cursor-pointer"
                  >
                    {showAuthSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {showAuthSecret ? 'Mask' : 'Reveal'}
                  </button>
                )}
              </div>

              {auth.type === 'bearer' && (
                <div className="space-y-2">
                  <FormField label="Bearer Token (supports {{VAULT_*}} or {{CHAIN_TOKEN}})">
                    <input
                      type={showAuthSecret ? 'text' : 'password'}
                      className={`${inputClass} font-mono text-xs`}
                      value={auth.token || ''}
                      onChange={(e) => setAuth({ ...auth, token: e.target.value })}
                      placeholder="{{VAULT_BEARER_TOKEN}} or {{ACCESS_TOKEN}}"
                    />
                  </FormField>
                  {availableInsertTokens.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {availableInsertTokens.map((t) => (
                        <button
                          key={t.token}
                          type="button"
                          onClick={() => setAuth({ ...auth, token: t.token })}
                          className="px-2 py-0.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] font-mono text-[#15803D] cursor-pointer"
                        >
                          Use {t.token}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {auth.type === 'basic' && (
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Username">
                    <input
                      className={inputClass}
                      value={auth.username || ''}
                      onChange={(e) => setAuth({ ...auth, username: e.target.value })}
                      placeholder="{{VAULT_USER}} or username"
                    />
                  </FormField>
                  <FormField label="Password">
                    <input
                      type={showAuthSecret ? 'text' : 'password'}
                      className={inputClass}
                      value={auth.password || ''}
                      onChange={(e) => setAuth({ ...auth, password: e.target.value })}
                      placeholder="{{VAULT_PASSWORD}}"
                    />
                  </FormField>
                </div>
              )}

              {auth.type === 'apikey' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label="Key Name">
                    <input
                      className={inputClass}
                      value={auth.keyName || ''}
                      onChange={(e) => setAuth({ ...auth, keyName: e.target.value })}
                      placeholder="x-api-key"
                    />
                  </FormField>
                  <FormField label="Value">
                    <input
                      type={showAuthSecret ? 'text' : 'password'}
                      className={inputClass}
                      value={auth.keyValue || ''}
                      onChange={(e) => setAuth({ ...auth, keyValue: e.target.value })}
                      placeholder="{{VAULT_API_KEY}}"
                    />
                  </FormField>
                  <FormField label="Add To">
                    <select
                      className={selectClass}
                      value={auth.in || 'header'}
                      onChange={(e) =>
                        setAuth({ ...auth, in: e.target.value as 'header' | 'query' })
                      }
                    >
                      <option value="header">Header</option>
                      <option value="query">Query Param</option>
                    </select>
                  </FormField>
                </div>
              )}
            </div>
          )}

          {requestTab === 'body' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['none', 'none'],
                      ['json', 'JSON'],
                      ['form-data', 'form-data'],
                      ['x-www-form-urlencoded', 'x-www-form-urlencoded'],
                      ['raw', 'raw'],
                      ['graphql', 'GraphQL'],
                    ] as Array<[BodyFormat, string]>
                  ).map(([fmt, lbl]) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setBodyType(fmt)}
                      className={`px-2.5 py-1 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer ${
                        bodyType === fmt
                          ? 'bg-[#3B82F6]/10 border-[#3B82F6]/40 text-[#3B82F6]'
                          : 'bg-[#F8FAFC] border-[#E5E7EB] text-[#64748B]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {bodyType === 'json' && (
                  <Button size="sm" variant="ghost" onClick={formatJsonBody}>
                    <Wand2 className="h-3.5 w-3.5" />
                    Beautify JSON
                  </Button>
                )}
                {bodyType === 'raw' && (
                  <select
                    className={`${selectClass} h-7 text-xs w-28`}
                    value={rawSubType}
                    onChange={(e) => setRawSubType(e.target.value as RawBodySubType)}
                  >
                    <option value="text">Text</option>
                    <option value="json">JSON</option>
                    <option value="xml">XML</option>
                    <option value="html">HTML</option>
                    <option value="javascript">JavaScript</option>
                  </select>
                )}
              </div>

              {bodyType === 'none' ? (
                <p className="text-xs text-[#64748B] py-6 text-center bg-[#F8FAFC] rounded-[8px] border border-[#E5E7EB]">
                  This request does not send a body.
                </p>
              ) : bodyType === 'form-data' || bodyType === 'x-www-form-urlencoded' ? (
                renderKeyValueEditor(formData, setFormData, 'Add Field')
              ) : bodyType === 'graphql' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="GraphQL Query / Mutation">
                    <textarea
                      className={`${textareaClass} font-mono text-xs min-h-[160px]`}
                      value={graphqlQuery}
                      onChange={(e) => setGraphqlQuery(e.target.value)}
                    />
                  </FormField>
                  <FormField label="Variables (JSON)">
                    <textarea
                      className={`${textareaClass} font-mono text-xs min-h-[160px]`}
                      value={graphqlVariables}
                      onChange={(e) => setGraphqlVariables(e.target.value)}
                    />
                  </FormField>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <textarea
                    className={`${textareaClass} font-mono text-xs min-h-[160px]`}
                    value={body}
                    onChange={(e) => {
                      setBody(e.target.value);
                      setJsonError(null);
                    }}
                    placeholder={
                      bodyType === 'json'
                        ? '{\n  "username": "admin",\n  "password": "{{VAULT_PASSWORD}}"\n}'
                        : 'Raw request payload...'
                    }
                  />
                  {jsonError && <p className="text-xs text-[#EF4444]">JSON syntax: {jsonError}</p>}
                </div>
              )}
            </div>
          )}

          {requestTab === 'assertions' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[#64748B]">
                Add deterministic assertions alongside your AI natural-language prompt.
              </p>
              {assertions.map((a) => (
                <div
                  key={a.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-2"
                >
                  <input
                    type="checkbox"
                    checked={a.enabled}
                    onChange={(e) =>
                      setAssertions((prev) =>
                        prev.map((x) => (x.id === a.id ? { ...x, enabled: e.target.checked } : x))
                      )
                    }
                    className="accent-[#635BFF] sm:col-span-1"
                  />
                  <select
                    className={`${selectClass} h-7 text-[11px] sm:col-span-3`}
                    value={a.type}
                    onChange={(e) =>
                      setAssertions((prev) =>
                        prev.map((x) =>
                          x.id === a.id
                            ? { ...x, type: e.target.value as ApiStructuredAssertionType }
                            : x
                        )
                      )
                    }
                  >
                    <option value="status_code">Status Code</option>
                    <option value="json_field">JSON Field</option>
                    <option value="header">Response Header</option>
                    <option value="response_time">Response Time (ms)</option>
                    <option value="body_match">Body Text</option>
                  </select>
                  <input
                    className={`${inputClass} h-7 text-[11px] font-mono sm:col-span-3`}
                    value={a.target || ''}
                    placeholder={
                      a.type === 'json_field'
                        ? 'data.user.id'
                        : a.type === 'header'
                          ? 'content-type'
                          : 'N/A'
                    }
                    disabled={a.type === 'status_code' || a.type === 'response_time' || a.type === 'body_match'}
                    onChange={(e) =>
                      setAssertions((prev) =>
                        prev.map((x) => (x.id === a.id ? { ...x, target: e.target.value } : x))
                      )
                    }
                  />
                  <select
                    className={`${selectClass} h-7 text-[11px] sm:col-span-2`}
                    value={a.operator}
                    onChange={(e) =>
                      setAssertions((prev) =>
                        prev.map((x) =>
                          x.id === a.id
                            ? { ...x, operator: e.target.value as ApiAssertionOperator }
                            : x
                        )
                      )
                    }
                  >
                    <option value="equals">equals</option>
                    <option value="not_equals">not_equals</option>
                    <option value="contains">contains</option>
                    <option value="not_contains">not_contains</option>
                    <option value="exists">exists</option>
                    <option value="not_empty">not_empty</option>
                    <option value="gt">&gt;</option>
                    <option value="lt">&lt;</option>
                    <option value="matches">regex</option>
                  </select>
                  <input
                    className={`${inputClass} h-7 text-[11px] font-mono sm:col-span-2`}
                    value={a.expected}
                    placeholder="Expected"
                    onChange={(e) =>
                      setAssertions((prev) =>
                        prev.map((x) => (x.id === a.id ? { ...x, expected: e.target.value } : x))
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setAssertions((prev) => prev.filter((x) => x.id !== a.id))}
                    className="p-1 text-[#64748B] hover:text-[#EF4444] justify-self-end cursor-pointer sm:col-span-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setAssertions((prev) => [
                    ...prev,
                    {
                      id: uid('asr'),
                      type: 'status_code',
                      operator: 'equals',
                      expected: '200',
                      enabled: true,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Assertion
              </Button>
            </div>
          )}

          {requestTab === 'extract' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[#64748B]">
                Extract fields from this API response into variables (e.g.{' '}
                <code className="font-mono">{'{{ACCESS_TOKEN}}'}</code>) for API Chaining or Vault storage.
              </p>
              {extractions.map((ex) => (
                <div
                  key={ex.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-2"
                >
                  <input
                    className={`${inputClass} h-7 text-[11px] font-mono sm:col-span-3`}
                    value={ex.variableName}
                    placeholder="ACCESS_TOKEN"
                    onChange={(e) =>
                      setExtractions((prev) =>
                        prev.map((r) =>
                          r.id === ex.id
                            ? { ...r, variableName: e.target.value.replace(/\s+/g, '_') }
                            : r
                        )
                      )
                    }
                  />
                  <select
                    className={`${selectClass} h-7 text-[11px] sm:col-span-2`}
                    value={ex.source}
                    onChange={(e) =>
                      setExtractions((prev) =>
                        prev.map((r) =>
                          r.id === ex.id ? { ...r, source: e.target.value as ApiExtractionSource } : r
                        )
                      )
                    }
                  >
                    <option value="json_body">JSON Path</option>
                    <option value="header">Header</option>
                    <option value="cookie">Cookie</option>
                    <option value="status_code">Status</option>
                    <option value="regex_body">Regex</option>
                  </select>
                  <input
                    className={`${inputClass} h-7 text-[11px] font-mono sm:col-span-3`}
                    value={ex.path}
                    placeholder="data.access_token"
                    onChange={(e) =>
                      setExtractions((prev) =>
                        prev.map((r) => (r.id === ex.id ? { ...r, path: e.target.value } : r))
                      )
                    }
                  />
                  <label className="inline-flex items-center gap-1 text-[11px] text-[#111827] sm:col-span-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ex.isSecret}
                      onChange={(e) =>
                        setExtractions((prev) =>
                          prev.map((r) => (r.id === ex.id ? { ...r, isSecret: e.target.checked } : r))
                        )
                      }
                      className="accent-[#16A34A]"
                    />
                    <span>Secret</span>
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-[#111827] sm:col-span-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(ex.saveToVault)}
                      onChange={(e) =>
                        setExtractions((prev) =>
                          prev.map((r) =>
                            r.id === ex.id ? { ...r, saveToVault: e.target.checked } : r
                          )
                        )
                      }
                      className="accent-[#635BFF]"
                    />
                    <span>Vault</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setExtractions((prev) => prev.filter((r) => r.id !== ex.id))}
                    className="p-1 text-[#64748B] hover:text-[#EF4444] justify-self-end cursor-pointer sm:col-span-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setExtractions((prev) => [
                    ...prev,
                    {
                      id: uid('ext'),
                      variableName: 'ACCESS_TOKEN',
                      source: 'json_body',
                      path: 'access_token',
                      isSecret: true,
                      saveToVault: false,
                      enabled: true,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Response Extraction
              </Button>
            </div>
          )}

          {requestTab === 'settings' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Request Timeout (ms)">
                <input
                  type="number"
                  min={1000}
                  max={120000}
                  className={inputClass}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value) || 15000)}
                />
              </FormField>
              <FormField label="Redirect Handling">
                <select
                  className={selectClass}
                  value={followRedirects ? 'follow' : 'manual'}
                  onChange={(e) => setFollowRedirects(e.target.value === 'follow')}
                >
                  <option value="follow">Follow Redirects Automatically</option>
                  <option value="manual">Do Not Follow Redirects</option>
                </select>
              </FormField>
              <FormField label="SSL / HTTPS Verification (Playwright)">
                <select
                  className={selectClass}
                  value={ignoreHttpsErrors ? 'ignore' : 'strict'}
                  onChange={(e) => setIgnoreHttpsErrors(e.target.value === 'ignore')}
                >
                  <option value="strict">Verify TLS Certificates Strictly</option>
                  <option value="ignore">Ignore Self-Signed / TLS Errors</option>
                </select>
              </FormField>
            </div>
          )}
        </div>

        {/* AI Prompt & Agent Validation Panel */}
        <div className="lg:col-span-5 bg-white border border-[#E5E7EB] rounded-[12px] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#111827]">
                AI Prompt &amp; Validation
              </h2>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleAiGenerateRequest()}
                  loading={draftingAi}
                  disabled={!instructions.trim()}
                  title="Use selected AI Agent to fill Method, URL, Body, and Assertions from your prompt"
                >
                  <Wand2 className="h-3.5 w-3.5 text-[#635BFF]" />
                  AI Fill Request
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleEnhance()}
                  loading={enhancing}
                  disabled={!instructions.trim()}
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#3B82F6]" />
                  AI Enhance
                </Button>
              </div>
            </div>

            <textarea
              className={`${textareaClass} min-h-[200px] text-[13px] leading-relaxed`}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Example: Send a POST request to {{BASE_URL}}/login with {{VAULT_PASSWORD}}, verify status is 200, response under 800ms, and access_token is returned."
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#64748B] mr-1">Examples:</span>
              {API_EXAMPLE_PROMPTS.map((ex, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setInstructions(ex)}
                  className="px-2 py-1 rounded-[7px] text-[11px] bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] hover:text-[#111827] hover:border-[#3B82F6]/40 cursor-pointer"
                >
                  Example {i + 1}
                </button>
              ))}
            </div>

            <div className="rounded-[8px] bg-[#F0FDF4] border border-[#BBF7D0] px-3 py-2 text-[11px] text-[#15803D] flex items-start gap-2">
              <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                Zero-Leak Guarantee: Vault secrets, Auth headers, and sensitive response values are scrubbed locally before the selected AI Agent evaluates your prompt.
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E5E7EB] flex items-center justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => void handleSave()} disabled={projects.length === 0}>
              Save Test
            </Button>
            <Button
              size="sm"
              loading={running}
              onClick={() => void handleRun()}
              disabled={projects.length === 0 || !endpoint.trim()}
            >
              <Play className="h-3.5 w-3.5" />
              Send &amp; Validate
            </Button>
          </div>
        </div>
      </div>

      {/* Live Postman-style Inline Response Inspector */}
      {latestRun && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-3 animate-fade-in">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB]">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-sm font-semibold text-[#111827]">Live Response</h2>
              <StatusBadge status={latestRun.status} />
              <span
                className={`text-xs font-mono font-semibold ${
                  latestRun.status === 'Running'
                    ? 'text-[#635BFF]'
                    : latestRun.response.statusCode >= 200 && latestRun.response.statusCode < 300
                      ? 'text-[#16A34A]'
                      : 'text-[#EF4444]'
                }`}
              >
                {latestRun.status === 'Running'
                  ? 'Executing via Playwright...'
                  : `${latestRun.response.statusCode || 'ERR'} ${latestRun.response.statusText}`}
              </span>
              <span className="text-xs font-mono text-[#64748B]">
                {formatDuration(latestRun.response.durationMs)} · {formatBytes(latestRun.response.sizeBytes)}
              </span>
              {latestRun.aiAgentName && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA] font-medium">
                  Agent: {latestRun.aiAgentName}
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0FDF4] border border-[#BBF7D0] text-[10px] font-semibold text-[#15803D]">
                <ShieldCheck className="h-3 w-3" />
                LLM Received Secrets: NO
              </span>
              {latestRun.engineInfo && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF2FF] border border-[#C7D2FE] text-[10px] font-mono font-medium text-[#4338CA]"
                  title={latestRun.engineInfo.playwrightCorePath || 'Local Playwright APIRequestContext'}
                >
                  Playwright API{' '}
                  {latestRun.engineInfo.playwrightCoreVersion
                    ? `v${latestRun.engineInfo.playwrightCoreVersion.replace(/^v/i, '')}`
                    : 'Local'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {latestRun.status === 'Running' ? (
                onStopRun && (
                  <Button size="sm" variant="danger" onClick={() => onStopRun(latestRun.id)}>
                    <Square className="h-3.5 w-3.5" />
                    Stop
                  </Button>
                )
              ) : (
                <>
                  <a
                    href={`/api/reports/${encodeURIComponent(latestRun.id)}/html?download=1`}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    HTML
                  </a>
                  <a
                    href={`/api/reports/${encodeURIComponent(latestRun.id)}/pdf?download=1`}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    PDF
                  </a>
                </>
              )}
              {onOpenRunDetail && (
                <Button size="sm" variant="secondary" onClick={() => onOpenRunDetail(latestRun.id)}>
                  Open Full Execution View
                </Button>
              )}
            </div>
          </div>

          {latestRun.status === 'Running' && (
            <div className="space-y-3">
              <ApiExecutionGraphic
                compact
                method={latestRun.request?.method || method}
                url={latestRun.request?.url || endpoint}
                playwrightVersion={
                  latestRun.engineInfo?.playwrightCoreVersion || cliStatus?.playwrightCoreVersion
                }
                aiAgentName={latestRun.aiAgentName}
                status={latestRun.status}
                activeStepAction={
                  latestRun.steps?.find((s) => s.status === 'Running')?.action
                }
                completedSteps={
                  (latestRun.steps || []).filter(
                    (s) => s.status !== 'Pending' && s.status !== 'Running'
                  ).length
                }
                totalSteps={(latestRun.steps || []).length || 5}
              />
              {latestRun.steps && latestRun.steps.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                  {latestRun.steps.map((st) => (
                    <div
                      key={st.stepNumber}
                      className={`rounded-[8px] border px-2.5 py-2 text-[11px] flex items-center gap-1.5 ${
                        st.status === 'Running'
                          ? 'border-[#635BFF] bg-[#EEF2FF] text-[#312E81] font-medium'
                          : st.status === 'Passed'
                            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                            : st.status === 'Failed'
                              ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                              : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]'
                      }`}
                    >
                      {st.status === 'Running' && (
                        <span className="h-2.5 w-2.5 rounded-full border-2 border-[#635BFF] border-t-transparent animate-spin shrink-0" />
                      )}
                      {st.status === 'Passed' && (
                        <CheckCircle2 className="h-3 w-3 text-[#16A34A] shrink-0" />
                      )}
                      {st.status === 'Failed' && (
                        <XCircle className="h-3 w-3 text-[#EF4444] shrink-0" />
                      )}
                      <span className="truncate">{st.action}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB]">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['body', 'Body'],
                  ['headers', `Headers (${Object.keys(latestRun.response.headers || {}).length})`],
                  ['cookies', `Cookies (${Object.keys(latestRun.response.cookies || {}).length})`],
                  [
                    'assertions',
                    `Assertions (${latestRun.assertions.filter((a) => a.passed).length}/${latestRun.assertions.length})`,
                  ],
                  ['extracted', `Extracted (${latestRun.extractedVariables?.length || 0})`],
                  [
                    'security',
                    `Security Audit (${latestRun.reaSecurityAudit?.findings?.length || 0})`,
                  ],
                  ['logs', 'Logs'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setResponseTab(tabId)}
                  className={`px-3 py-1.5 text-xs font-medium border-b-2 cursor-pointer ${
                    responseTab === tabId
                      ? 'border-[#3B82F6] text-[#3B82F6]'
                      : 'border-transparent text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {responseTab === 'body' && latestRun.response.isJson && (
              <button
                type="button"
                onClick={() => setPrettyBody((p) => !p)}
                className="text-[11px] text-[#3B82F6] hover:underline px-2 cursor-pointer"
              >
                {prettyBody ? 'Raw View' : 'Pretty JSON'}
              </button>
            )}
          </div>

          {responseTab === 'body' && (
            <pre className="text-xs font-mono text-[#111827] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-80 overflow-auto whitespace-pre-wrap">
              {latestRun.response.body
                ? prettyBody
                  ? latestRun.response.body
                  : latestRun.response.body.replace(/\s+/g, ' ')
                : latestRun.error || 'Empty response'}
            </pre>
          )}

          {responseTab === 'headers' && (
            <pre className="text-xs font-mono text-[#111827] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-64 overflow-auto">
              {JSON.stringify(latestRun.response.headers || {}, null, 2)}
            </pre>
          )}

          {responseTab === 'cookies' && (
            <pre className="text-xs font-mono text-[#111827] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-64 overflow-auto">
              {Object.keys(latestRun.response.cookies || {}).length > 0
                ? JSON.stringify(latestRun.response.cookies, null, 2)
                : 'No cookies returned in Set-Cookie header.'}
            </pre>
          )}

          {responseTab === 'assertions' && (
            <div className="divide-y divide-[#E5E7EB]">
              {latestRun.assertions.map((a) => (
                <div key={a.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2">
                    {a.passed ? (
                      <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 text-[#EF4444] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-medium text-[#111827]">{a.label}</p>
                      <p className="font-mono text-[11px] text-[#64748B]">
                        Expected: {a.expected} · Actual: {a.actual}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={a.passed ? 'Passed' : 'Failed'} />
                </div>
              ))}
            </div>
          )}

          {responseTab === 'extracted' && (
            <div className="space-y-2">
              {(latestRun.extractedVariables || []).length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  No variables extracted. Configure rules in the Extract (Chain) tab above.
                </p>
              ) : (
                (latestRun.extractedVariables || []).map((ev, i) => (
                  <div
                    key={`${ev.key}-${i}`}
                    className="flex items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-3 py-2 text-xs font-mono"
                  >
                    <span className="flex items-center gap-1.5 font-semibold text-[#111827]">
                      {ev.isSecret && <Lock className="h-3.5 w-3.5 text-[#16A34A]" />}
                      {`{{${ev.key}}}`}
                    </span>
                    <span className={ev.found ? 'text-[#15803D]' : 'text-[#EF4444]'}>
                      {ev.maskedValue}
                      {ev.vaultPlaceholder ? ` (Saved as {{${ev.vaultPlaceholder}}})` : ''}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {responseTab === 'security' && (
            <div className="space-y-2">
              {(latestRun.reaSecurityAudit?.findings || []).length === 0 ? (
                <div className="rounded-[8px] bg-[#F0FDF4] border border-[#BBF7D0] px-3 py-2 text-xs text-[#15803D]">
                  Clean passive security check — no high-risk transport or secret leaks observed.
                </div>
              ) : (
                (latestRun.reaSecurityAudit?.findings || []).map((f) => (
                  <div
                    key={f.id}
                    className="border border-[#E5E7EB] rounded-[8px] p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111827]">{f.title}</span>
                      <StatusBadge
                        status={f.severity === 'high' ? 'Failed' : f.severity === 'medium' ? 'Running' : 'Passed'}
                      />
                    </div>
                    <p className="text-[#64748B]">{f.detail}</p>
                    <p className="text-[11px] text-[#475569]">Recommendation: {f.recommendation}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {responseTab === 'logs' && (
            <pre className="text-xs font-mono text-[#64748B] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-56 overflow-auto whitespace-pre-wrap">
              {latestRun.logs.join('\n')}
            </pre>
          )}
        </div>
      )}

      {/* Import cURL Modal */}
      <Modal
        open={curlModalOpen}
        onClose={() => setCurlModalOpen(false)}
        title="Import cURL Command"
        description="Paste a cURL command from Postman, Chrome DevTools, or terminal."
      >
        <div className="space-y-3">
          <textarea
            className={`${textareaClass} font-mono text-xs min-h-[150px]`}
            value={curlText}
            onChange={(e) => setCurlText(e.target.value)}
            placeholder={`curl -X POST "https://api.example.com/v1/login" -H "Content-Type: application/json" -d '{"email":"user@example.com"}'`}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCurlModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                const parsed = parseCurlCommand(curlText);
                if (parsed) {
                  if (parsed.method) setMethod(parsed.method);
                  if (parsed.endpoint) setEndpoint(parsed.endpoint);
                  if (parsed.headers) setHeaders(parsed.headers);
                  if (parsed.auth) setAuth(parsed.auth);
                  if (parsed.bodyType) setBodyType(parsed.bodyType);
                  if (parsed.body !== undefined) setBody(parsed.body);
                  setCurlModalOpen(false);
                  setCurlText('');
                }
              }}
              disabled={!curlText.trim()}
            >
              <Download className="h-3.5 w-3.5" />
              Import into Builder
            </Button>
          </div>
        </div>
      </Modal>

      {/* REA API Discovery & Security Audit Modal */}
      <Modal
        open={reaModalOpen}
        onClose={() => setReaModalOpen(false)}
        title="REA API Endpoint Discovery & Security Audit"
        description="Use REA to inspect a live web app / bundle or OpenAPI/Swagger JSON spec and import endpoints safely."
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3">
            <FormField label="Target Web App URL or OpenAPI/Swagger JSON URL">
              <div className="flex gap-2">
                <input
                  className={`${inputClass} flex-1 font-mono text-xs`}
                  value={reaTargetUrl}
                  onChange={(e) => setReaTargetUrl(e.target.value)}
                  placeholder="https://example.com or https://api.example.com/openapi.json"
                />
                <Button onClick={() => void handleRunReaDiscovery()} loading={reaScanning}>
                  <Radar className="h-3.5 w-3.5" />
                  Scan with REA
                </Button>
              </div>
            </FormField>
            <FormField label="Or Paste OpenAPI / Swagger JSON Spec (Optional)">
              <textarea
                className={`${textareaClass} font-mono text-xs min-h-[85px]`}
                value={reaOpenApiText}
                onChange={(e) => setReaOpenApiText(e.target.value)}
                placeholder='{"openapi":"3.0.0","paths":{"/users":{"get":{"summary":"List users"}}}}'
              />
            </FormField>
          </div>

          {reaDiscovery && (
            <div className="space-y-3 border-t border-[#E5E7EB] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#111827]">{reaDiscovery.summary}</span>
                {reaDiscovery.toolsUsed.length > 0 && (
                  <span className="font-mono text-[11px] text-[#4338CA]">
                    Tools: {reaDiscovery.toolsUsed.join(', ')}
                  </span>
                )}
              </div>

              {reaDiscovery.endpoints.length > 0 && (
                <div className="max-h-64 overflow-y-auto border border-[#E5E7EB] rounded-[10px] divide-y divide-[#E5E7EB]">
                  {reaDiscovery.endpoints.map((ep, idx) => (
                    <div
                      key={`${ep.method}-${ep.url}-${idx}`}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-[#F8FAFC]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#3B82F6] w-14">
                            {ep.method}
                          </span>
                          <span className="font-mono text-[#111827] truncate">{ep.url}</span>
                        </div>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {ep.source}
                          {ep.summary ? ` · ${ep.summary}` : ''}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setMethod(ep.method);
                          setEndpoint(ep.url);
                          setName(ep.summary || `${ep.method} ${ep.path}`);
                          if (ep.requiresAuth && auth.type === 'none') {
                            setAuth({ type: 'bearer', token: '{{VAULT_BEARER_TOKEN}}' });
                          }
                          setReaModalOpen(false);
                        }}
                      >
                        Use in Builder
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Governance Policy & Vault Modal */}
      {onUpdateGovernancePolicy && onSaveVaultEntry && onDeleteVaultEntry && (
        <Modal
          open={governanceModalOpen}
          onClose={() => setGovernanceModalOpen(false)}
          title="AI Data Security & Encrypted Credential Vault"
          description="Protect passwords, API keys, and tokens during API testing."
          maxWidth="max-w-3xl"
        >
          <GovernancePanel
            policy={governancePolicy}
            vault={credentialVault}
            onUpdatePolicy={onUpdateGovernancePolicy}
            onSaveVaultEntry={onSaveVaultEntry}
            onDeleteVaultEntry={onDeleteVaultEntry}
            onInsertPlaceholder={(placeholder) => {
              setEndpoint((prev) => `${prev}{{${placeholder}}}`);
              setGovernanceModalOpen(false);
            }}
            compact
          />
        </Modal>
      )}
    </div>
  );
};
