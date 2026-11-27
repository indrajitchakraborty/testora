import React, { useState } from 'react';
import {
  Play,
  Save,
  Sparkles,
  Plus,
  Trash2,
  ChevronRight,
  Wand2,
} from 'lucide-react';
import {
  ApiAuthConfig,
  ApiCollection,
  ApiEnvironment,
  ApiProject,
  ApiTest,
  AuthType,
  BodyFormat,
  HttpMethod,
  KeyValuePair,
  LlmConfig,
} from '../../types';
import { Button } from '../ui/Button';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { isLlmConfigured, LlmRequiredBanner } from '../shared/LlmRequiredModal';
import { uid } from '../../utils/helpers';

const API_EXAMPLE_PROMPTS = [
  'Send a POST request to the login endpoint, verify that the response status is 200, and validate that the response contains a valid access_token.',
  'Send a GET request to fetch the user profile, verify status is 200, and ensure response time is under 1000ms.',
  'Send a DELETE request to remove the test resource and verify that status is 204 or 200.',
];

interface ApiTestBuilderProps {
  projects: ApiProject[];
  collections: ApiCollection[];
  environments: ApiEnvironment[];
  selectedProject: ApiProject | null;
  test: ApiTest | null;
  llmConfig: LlmConfig;
  onConfigureLlm: () => void;
  onSaveTest: (draft: Omit<ApiTest, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => ApiTest;
  onRunTest: (test: ApiTest, environmentId?: string) => void;
  onEnhancePrompt: (prompt: string, url: string, method: HttpMethod) => Promise<string>;
  onOpenProject: (projectId: string) => void;
}

export const ApiTestBuilder: React.FC<ApiTestBuilderProps> = ({
  projects,
  collections,
  environments,
  selectedProject,
  test,
  llmConfig,
  onConfigureLlm,
  onSaveTest,
  onRunTest,
  onEnhancePrompt,
  onOpenProject,
}) => {
  const initialProject =
    projects.find((p) => p.id === (test?.projectId || selectedProject?.id)) || projects[0] || null;

  const [projectId, setProjectId] = useState(initialProject?.id || '');
  const [collectionId, setCollectionId] = useState(test?.collectionId || '');
  const [environmentId, setEnvironmentId] = useState(environments[0]?.id || '');
  const [name, setName] = useState(test?.name || 'Untitled API Test');
  const [method, setMethod] = useState<HttpMethod>(test?.method || 'GET');
  const [endpoint, setEndpoint] = useState(
    test?.endpoint || (initialProject?.baseUrl ? `${initialProject.baseUrl.replace(/\/$/, '')}/` : 'https://')
  );
  const [requestTab, setRequestTab] = useState<'params' | 'headers' | 'auth' | 'body'>('params');

  const [params, setParams] = useState<KeyValuePair[]>(test?.params || []);
  const [headers, setHeaders] = useState<KeyValuePair[]>(test?.headers || []);
  const [auth, setAuth] = useState<ApiAuthConfig>(test?.auth || { type: 'none' });
  const [bodyType, setBodyType] = useState<BodyFormat>(test?.bodyType || 'json');
  const [body, setBody] = useState(test?.body || '{\n  \n}');
  const [formData, setFormData] = useState<KeyValuePair[]>(test?.formData || []);
  const [instructions, setInstructions] = useState(test?.instructions || '');
  const [enhancing, setEnhancing] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [llmError, setLlmError] = useState<string | null>(null);

  const activeProject = projects.find((p) => p.id === projectId) || initialProject;

  const formatJsonBody = () => {
    try {
      const parsed = JSON.parse(body || '{}');
      setBody(JSON.stringify(parsed, null, 2));
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON syntax');
    }
  };

  const handleSave = (): ApiTest | null => {
    if (!projectId && projects.length === 0) return null;
    return onSaveTest({
      id: test?.id,
      projectId: projectId || projects[0].id,
      collectionId: collectionId || undefined,
      name: name.trim() || 'Untitled API Test',
      method,
      endpoint: endpoint.trim(),
      params,
      headers,
      auth,
      bodyType,
      body,
      formData,
      instructions,
      lastStatus: test?.lastStatus,
      lastExecutedAt: test?.lastExecutedAt,
    });
  };

  const handleRun = () => {
    if (instructions.trim() && !isLlmConfigured(llmConfig)) {
      setLlmError(
        'LLM is not configured in Settings. Your validation prompt cannot be evaluated by AI until you configure an LLM provider, API key (if required), and model.'
      );
      onRunTest(
        {
          id: test?.id || uid('atest_pending'),
          projectId: projectId || projects[0]?.id || '',
          collectionId: collectionId || undefined,
          name: name.trim() || 'Untitled API Test',
          method,
          endpoint: endpoint.trim(),
          params,
          headers,
          auth,
          bodyType,
          body,
          formData,
          instructions,
          createdAt: test?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        environmentId || undefined
      );
      return;
    }
    setLlmError(null);
    const saved = handleSave();
    if (saved) {
      onRunTest(saved, environmentId || undefined);
    }
  };

  const handleEnhance = async () => {
    if (!instructions.trim()) return;
    if (!isLlmConfigured(llmConfig)) {
      setLlmError(
        'LLM is not configured in Settings. Configure an AI provider and model to enhance your API prompt with AI.'
      );
      await onEnhancePrompt(instructions, endpoint, method);
      return;
    }
    setLlmError(null);
    setEnhancing(true);
    try {
      const enhanced = await onEnhancePrompt(instructions, endpoint, method);
      setInstructions(enhanced);
    } finally {
      setEnhancing(false);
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
            className={`${inputClass} h-8 text-xs font-mono`}
            value={row.value}
            placeholder="Value"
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
  );

  return (
    <div className="space-y-5 animate-fade-in">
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onConfigureLlm}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] hover:text-[#111827] hover:border-[#3B82F6]/40 transition-colors cursor-pointer"
            title="Configure LLM Provider"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span>{llmConfig.model ? `LLM: ${llmConfig.model}` : 'Configure LLM'}</span>
          </button>
          <Button variant="secondary" onClick={handleSave} disabled={projects.length === 0}>
            <Save className="h-4 w-4" />
            Save Test
          </Button>
          <Button onClick={handleRun} disabled={projects.length === 0 || !endpoint.trim()}>
            <Play className="h-4 w-4" />
            Run Test
          </Button>
        </div>
      </div>

      {!isLlmConfigured(llmConfig) && (llmError || instructions.trim().length > 0) && (
        <LlmRequiredBanner
          isError={Boolean(llmError)}
          message={
            llmError ||
            'LLM is not configured. Configure your AI provider and model to run API tests with validation prompts or AI prompt enhancement.'
          }
          onConfigureLlm={onConfigureLlm}
          onDismiss={llmError ? () => setLlmError(null) : undefined}
        />
      )}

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

        <FormField label="Environment">
          <select
            className={selectClass}
            value={environmentId}
            onChange={(e) => setEnvironmentId(e.target.value)}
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

      {/* Balanced Two-Column Builder: Request Config + AI Instruction Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Request Configuration */}
        <div className="lg:col-span-7 bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#111827]">Request Configuration</h2>

          <div className="flex items-center gap-2">
            <select
              className={`${selectClass} w-28 font-mono font-semibold text-[#3B82F6]`}
              value={method}
              onChange={(e) => setMethod(e.target.value as HttpMethod)}
            >
              {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as HttpMethod[]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              className={`${inputClass} flex-1 font-mono text-xs`}
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="https://api.example.com/v1/users"
            />
          </div>

          <div className="flex items-center gap-1 border-b border-[#E5E7EB]">
            {(
              [
                ['params', `Params (${params.length})`],
                ['headers', `Headers (${headers.length})`],
                ['auth', 'Authorization'],
                ['body', 'Body'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRequestTab(id)}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  requestTab === id
                    ? 'border-[#3B82F6] text-[#3B82F6]'
                    : 'border-transparent text-[#64748B] hover:text-[#111827]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {requestTab === 'params' && renderKeyValueEditor(params, setParams, 'Add Param')}
          {requestTab === 'headers' && renderKeyValueEditor(headers, setHeaders, 'Add Header')}

          {requestTab === 'auth' && (
            <div className="space-y-3">
              <FormField label="Authentication Type">
                <select
                  className={selectClass}
                  value={auth.type}
                  onChange={(e) => setAuth({ ...auth, type: e.target.value as AuthType })}
                >
                  <option value="none">None</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="basic">Basic Auth</option>
                  <option value="apikey">API Key</option>
                </select>
              </FormField>

              {auth.type === 'bearer' && (
                <FormField label="Bearer Token">
                  <input
                    className={`${inputClass} font-mono text-xs`}
                    value={auth.token || ''}
                    onChange={(e) => setAuth({ ...auth, token: e.target.value })}
                    placeholder="{{API_TOKEN}} or raw token"
                  />
                </FormField>
              )}

              {auth.type === 'basic' && (
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Username">
                    <input
                      className={inputClass}
                      value={auth.username || ''}
                      onChange={(e) => setAuth({ ...auth, username: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Password">
                    <input
                      type="password"
                      className={inputClass}
                      value={auth.password || ''}
                      onChange={(e) => setAuth({ ...auth, password: e.target.value })}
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
                      className={inputClass}
                      value={auth.keyValue || ''}
                      onChange={(e) => setAuth({ ...auth, keyValue: e.target.value })}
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
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {(['json', 'raw', 'form-data'] as BodyFormat[]).map((fmt) => (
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
                      {fmt === 'json' ? 'JSON' : fmt === 'raw' ? 'Raw' : 'Form Data'}
                    </button>
                  ))}
                </div>

                {bodyType === 'json' && (
                  <Button size="sm" variant="ghost" onClick={formatJsonBody}>
                    <Wand2 className="h-3.5 w-3.5" />
                    Format JSON
                  </Button>
                )}
              </div>

              {bodyType === 'form-data' ? (
                renderKeyValueEditor(formData, setFormData, 'Add Field')
              ) : (
                <div className="space-y-1.5">
                  <textarea
                    className={`${textareaClass} font-mono text-xs min-h-[160px]`}
                    value={body}
                    onChange={(e) => {
                      setBody(e.target.value);
                      setJsonError(null);
                    }}
                    placeholder={bodyType === 'json' ? '{\n  "email": "user@example.com"\n}' : 'Raw request body...'}
                  />
                  {jsonError && <p className="text-xs text-[#EF4444]">JSON syntax: {jsonError}</p>}
                </div>
              )}
            </div>
          )}
        </div>

        {/* AI Instruction Editor */}
        <div className="lg:col-span-5 bg-white border border-[#E5E7EB] rounded-[12px] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#111827]">
                Describe what you want to validate
              </h2>
              <Button
                size="sm"
                variant="secondary"
                onClick={handleEnhance}
                loading={enhancing}
                disabled={!instructions.trim()}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#3B82F6]" />
                AI Enhance Prompt
              </Button>
            </div>

            <textarea
              className={`${textareaClass} min-h-[200px] text-[13px] leading-relaxed`}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Example: Send a POST request to the login endpoint, verify that the response status is 200, and validate that the response contains a valid access token."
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
          </div>

          <div className="pt-3 border-t border-[#E5E7EB] flex items-center justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={handleSave} disabled={projects.length === 0}>
              Save Test
            </Button>
            <Button size="sm" onClick={handleRun} disabled={projects.length === 0 || !endpoint.trim()}>
              <Play className="h-3.5 w-3.5" />
              Run Test
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
