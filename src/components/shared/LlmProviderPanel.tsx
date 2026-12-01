import React, { useEffect, useState } from 'react';
import { Sparkles, RefreshCw, PlugZap, Eye, EyeOff, CheckCircle2, AlertCircle } from 'lucide-react';
import { LlmConfig, LlmModelOption, LlmProviderId, LlmProviderPreset } from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { FormField, inputClass, selectClass } from '../ui/FormControls';

export const BUILT_IN_LLM_PROVIDERS: LlmProviderPreset[] = [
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

interface LlmProviderPanelProps {
  config: LlmConfig;
  onSave: (next: LlmConfig) => void;
  onNotify: (title: string, variant: 'info' | 'success' | 'error' | 'warning', desc?: string) => void;
}

export const LlmProviderPanel: React.FC<LlmProviderPanelProps> = ({
  config,
  onSave,
  onNotify,
}) => {
  const [providerId, setProviderId] = useState<LlmProviderId>(config.providerId || 'openai');
  const [baseUrl, setBaseUrl] = useState(config.baseUrl || 'https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState(config.apiKey || '');
  const [model, setModel] = useState(config.model || '');
  const [models, setModels] = useState<LlmModelOption[]>(config.availableModels || []);
  const [showKey, setShowKey] = useState(false);
  const [manualModel, setManualModel] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setProviderId(config.providerId || 'openai');
    setBaseUrl(config.baseUrl || 'https://api.openai.com/v1');
    setApiKey(config.apiKey || '');
    setModel(config.model || '');
    setModels(config.availableModels || []);
  }, [config]);

  const preset =
    BUILT_IN_LLM_PROVIDERS.find((p) => p.id === providerId) || BUILT_IN_LLM_PROVIDERS[0];

  const handleProviderChange = (nextId: LlmProviderId) => {
    const nextPreset =
      BUILT_IN_LLM_PROVIDERS.find((p) => p.id === nextId) || BUILT_IN_LLM_PROVIDERS[0];
    setProviderId(nextId);
    setBaseUrl(nextPreset.defaultBaseUrl);
    setModels([]);
    setModel(nextPreset.defaultModel);
    setManualModel(nextId === 'custom');
    setStatusMessage(null);
  };

  const isVaultSentinel = apiKey === '__SAVED_IN_VAULT__';
  const displayedApiKey = isVaultSentinel ? '' : apiKey;

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/llm/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, baseUrl, apiKey }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const errText = data.error || 'Could not fetch models from provider.';
        setStatusMessage({ ok: false, text: errText });
        onNotify('Model fetch failed', 'error', errText);
        return;
      }

      const fetched: LlmModelOption[] = data.models || [];
      setModels(fetched);
      setManualModel(false);
      if (fetched.length > 0 && !fetched.some((m) => m.id === model)) {
        setModel(fetched[0].id);
      }
      setStatusMessage({ ok: true, text: `Fetched ${fetched.length} models from ${preset.name}.` });
      onNotify('Models fetched', 'success', `${fetched.length} models available`);
    } catch {
      const errText = 'Could not reach Testora backend to fetch models.';
      setStatusMessage({ ok: false, text: errText });
      onNotify('Model fetch failed', 'error', errText);
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestConnection = async () => {
    if (!model.trim()) {
      setStatusMessage({ ok: false, text: 'Select or enter a model before testing.' });
      return;
    }
    setTesting(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/llm/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, baseUrl, apiKey, model }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const errText = data.error || 'Connection test failed.';
        setStatusMessage({ ok: false, text: errText });
        onSave({
          providerId,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          model: model.trim(),
          availableModels: models,
          status: 'error',
          lastError: errText,
        });
        onNotify('LLM connection failed', 'error', errText);
        return;
      }

      const now = new Date().toISOString();
      const successText = `Connected to ${model} (${data.latencyMs}ms)`;
      setStatusMessage({ ok: true, text: successText });
      onSave({
        providerId,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
        availableModels: models,
        lastVerifiedAt: now,
        status: 'connected',
      });
      onNotify('LLM connected', 'success', successText);
    } catch {
      setStatusMessage({ ok: false, text: 'Failed to reach Testora server.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      providerId,
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim(),
      model: model.trim(),
      availableModels: models,
      lastVerifiedAt: config.lastVerifiedAt,
      status: model.trim() ? 'configured' : 'unconfigured',
    });
    onNotify('LLM provider saved', 'success', `${preset.name}${model ? ` · ${model}` : ''}`);
  };

  const badgeStatus =
    config.status === 'connected'
      ? 'Connected'
      : config.status === 'error'
        ? 'Connection Failed'
        : config.status === 'configured'
          ? 'Passed'
          : 'Disconnected';

  return (
    <form
      onSubmit={handleSave}
      className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-[8px] bg-[#635BFF]/10 text-[#635BFF] flex items-center justify-center">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">LLM Provider</h2>
            <p className="text-xs text-[#64748B]">
              Powers AI prompt enhancement, browser step planning, and API assertion generation.
            </p>
          </div>
        </div>
        <StatusBadge status={badgeStatus} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <FormField label="Provider" required>
          <select
            className={selectClass}
            value={providerId}
            onChange={(e) => handleProviderChange(e.target.value as LlmProviderId)}
          >
            {BUILT_IN_LLM_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="Base URL" required>
          <input
            type="url"
            className={`${inputClass} font-mono text-xs`}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            required
          />
        </FormField>
      </div>

      <FormField
        label="API Key"
        required={preset.requiresApiKey && !isVaultSentinel}
        hint={
          isVaultSentinel
            ? `Saved in encrypted server vault (${config.apiKeyMasked || '••••'}) — enter a new key only to replace it`
            : preset.requiresApiKey
              ? 'Encrypted locally on server (never stored in browser localStorage)'
              : 'Optional for local endpoints'
        }
      >
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            className={`${inputClass} pr-10 font-mono text-xs`}
            value={displayedApiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              isVaultSentinel
                ? `Saved in vault (${config.apiKeyMasked || '••••••••'}) — leave blank to keep`
                : preset.placeholderKey
            }
          />
          <button
            type="button"
            onClick={() => setShowKey((prev) => !prev)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111827] cursor-pointer"
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
          >
            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </FormField>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#111827]">
            Model {models.length > 0 && <span className="text-[#64748B]">({models.length} fetched)</span>}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setManualModel((prev) => !prev)}
              className="text-[11px] text-[#635BFF] hover:underline cursor-pointer"
            >
              {manualModel ? 'Use fetched list' : 'Enter model ID manually'}
            </button>
            <Button
              size="sm"
              variant="secondary"
              loading={fetchingModels}
              onClick={handleFetchModels}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Fetch Models
            </Button>
          </div>
        </div>

        {!manualModel && models.length > 0 ? (
          <select
            className={`${selectClass} font-mono text-xs`}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label && m.label !== m.id ? `${m.id} (${m.label})` : m.id}
              </option>
            ))}
          </select>
        ) : (
          <input
            className={`${inputClass} font-mono text-xs`}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={preset.defaultModel || 'Enter model ID (e.g. gpt-4o-mini, llama3.2)'}
          />
        )}
      </div>

      {statusMessage && (
        <div
          className={`flex items-start gap-2 rounded-[8px] px-3 py-2 text-xs ${
            statusMessage.ok
              ? 'bg-[#16A34A]/10 text-[#16A34A]'
              : 'bg-[#EF4444]/10 text-[#EF4444]'
          }`}
        >
          {statusMessage.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
        <Button size="sm" variant="secondary" loading={testing} onClick={handleTestConnection}>
          <PlugZap className="h-3.5 w-3.5" />
          Test Connection
        </Button>
        <Button size="sm" type="submit">
          Save Provider
        </Button>
      </div>
    </form>
  );
};
