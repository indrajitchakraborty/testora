import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  FileText,
  KeyRound,
  Link2,
  Lock,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AiAgentId,
  AiAgentInfo,
  ApiChain,
  ApiChainRun,
  ApiChainStep,
  ApiEnvironment,
  ApiExtractionRule,
  ApiExtractionSource,
  ApiProject,
  ApiTest,
  GovernanceCredential,
  GovernancePolicy,
  LlmConfig,
  PlaywrightCliStatus,
} from '../../types';
import { PlaywrightApiBadge } from './PlaywrightApiBadge';
import { ApiExecutionGraphic } from './ApiExecutionGraphic';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { StatusBadge } from '../ui/StatusBadge';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { AiAgentSelectorBar } from '../web/AiAgentSelectorBar';
import { GovernancePromptBanner } from '../web/GovernancePromptBanner';
import { GovernancePanel } from '../shared/GovernancePanel';
import { isLlmConfigured, LlmRequiredBanner } from '../shared/LlmRequiredModal';
import { Modal } from '../ui/Modal';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import {
  DEFAULT_CLIENT_GOVERNANCE_POLICY,
  detectSensitiveDataInPrompt,
  governanceModeLabel,
} from '../../utils/governance';
import { formatDuration, uid } from '../../utils/helpers';

interface ApiChainsViewProps {
  chains: ApiChain[];
  chainRuns: ApiChainRun[];
  projects: ApiProject[];
  tests: ApiTest[];
  environments: ApiEnvironment[];
  activeEnvironmentId?: string;
  aiAgents: AiAgentInfo[];
  agentsLoading?: boolean;
  selectedAiAgentId: AiAgentId;
  llmConfig: LlmConfig;
  governancePolicy?: GovernancePolicy;
  credentialVault?: GovernanceCredential[];
  cliStatus?: PlaywrightCliStatus | null;
  cliLoading?: boolean;
  onRefreshPlaywright?: () => Promise<void> | void;
  onSaveChain: (
    draft: Omit<ApiChain, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => ApiChain;
  onDeleteChain: (id: string) => void;
  onRunChain: (chain: ApiChain) => Promise<ApiChainRun | null>;
  onDeleteChainRuns: (ids: string[]) => void;
  onSelectAiAgent: (id: AiAgentId) => void;
  onRefreshAgents: () => Promise<void>;
  onTestAgent: (id: AiAgentId) => Promise<void>;
  onUpdateGovernancePolicy?: (next: GovernancePolicy) => void;
  onSaveVaultEntry?: (entry: {
    name: string;
    category: GovernanceCredential['category'];
    value: string;
    description?: string;
  }) => Promise<GovernanceCredential | null>;
  onDeleteVaultEntry?: (id: string) => Promise<void>;
  onOpenTestBuilder: (testId?: string) => void;
  onConfigureLlm: () => void;
}

export const ApiChainsView: React.FC<ApiChainsViewProps> = ({
  chains,
  chainRuns,
  projects,
  tests,
  environments,
  activeEnvironmentId = '',
  aiAgents,
  agentsLoading = false,
  selectedAiAgentId,
  llmConfig,
  governancePolicy = DEFAULT_CLIENT_GOVERNANCE_POLICY,
  credentialVault = [],
  onSaveChain,
  onDeleteChain,
  onRunChain,
  onDeleteChainRuns,
  onSelectAiAgent,
  onRefreshAgents,
  onTestAgent,
  onUpdateGovernancePolicy,
  onSaveVaultEntry,
  onDeleteVaultEntry,
  onOpenTestBuilder,
  onConfigureLlm,
  cliStatus = null,
  cliLoading = false,
  onRefreshPlaywright,
}) => {
  const confirm = useConfirm();
  const [selectedChainId, setSelectedChainId] = useState<string>(chains[0]?.id || '');
  const [editingNew, setEditingNew] = useState(chains.length === 0);

  const editingChain = editingNew ? null : chains.find((c) => c.id === selectedChainId) || chains[0] || null;

  const [name, setName] = useState(editingChain?.name || 'Auth -> Resource Chain');
  const [description, setDescription] = useState(editingChain?.description || '');
  const [projectId, setProjectId] = useState(editingChain?.projectId || projects[0]?.id || '');
  const [environmentId, setEnvironmentId] = useState(
    editingChain?.environmentId || activeEnvironmentId || environments[0]?.id || ''
  );
  const [stopOnFailure, setStopOnFailure] = useState(editingChain?.stopOnFailure ?? true);
  const [aiAgentId, setAiAgentId] = useState<AiAgentId>(
    editingChain?.aiAgentId || selectedAiAgentId || 'builtin-llm'
  );
  const [instructions, setInstructions] = useState(editingChain?.instructions || '');
  const [steps, setSteps] = useState<ApiChainStep[]>(editingChain?.steps || []);
  const [addTestId, setAddTestId] = useState(tests[0]?.id || '');

  const [running, setRunning] = useState(false);
  const [activeRun, setActiveRun] = useState<ApiChainRun | null>(chainRuns[0] || null);
  const [expandedStepRun, setExpandedStepRun] = useState<Record<string, boolean>>({});
  const [govModalOpen, setGovModalOpen] = useState(false);
  const [protecting, setProtecting] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  const isLocalOnlyPolicy = governancePolicy.mode === 'local-only';
  const chainHasPrompts =
    Boolean(instructions.trim()) ||
    steps.some((st) => {
      if (st.enabled === false) return false;
      const t = tests.find((x) => x.id === st.testId);
      return Boolean(t?.instructions?.trim());
    });

  const loadChainIntoForm = (c: ApiChain | null) => {
    setEditingNew(!c);
    setSelectedChainId(c?.id || '');
    setName(c?.name || 'New API Chain');
    setDescription(c?.description || '');
    setProjectId(c?.projectId || projects[0]?.id || '');
    setEnvironmentId(c?.environmentId || activeEnvironmentId || environments[0]?.id || '');
    setStopOnFailure(c?.stopOnFailure ?? true);
    setAiAgentId(c?.aiAgentId || selectedAiAgentId || 'builtin-llm');
    setInstructions(c?.instructions || '');
    setSteps(c?.steps || []);
  };

  const promptScan = detectSensitiveDataInPrompt(instructions, governancePolicy);

  const handleSave = (): ApiChain | null => {
    if (!name.trim()) return null;
    const saved = onSaveChain({
      id: editingNew ? undefined : editingChain?.id,
      name: name.trim(),
      description: description.trim(),
      projectId: projectId || undefined,
      environmentId: environmentId || undefined,
      stopOnFailure,
      aiAgentId,
      instructions: instructions.trim(),
      steps,
      lastStatus: editingChain?.lastStatus,
      lastExecutedAt: editingChain?.lastExecutedAt,
    });
    setEditingNew(false);
    setSelectedChainId(saved.id);
    return saved;
  };

  const handleRun = async () => {
    if (chainHasPrompts && !isLocalOnlyPolicy && !isLlmConfigured(llmConfig)) {
      setLlmError(
        'LLM is not configured in Settings. Configure an AI provider and model (or switch Governance Mode to Local-Only) before running an API chain with AI prompts.'
      );
      await onRunChain({
        id: editingNew ? uid('achain_pending') : editingChain?.id || uid('achain_pending'),
        name: name.trim() || 'API Chain',
        description: description.trim(),
        projectId: projectId || undefined,
        environmentId: environmentId || undefined,
        stopOnFailure,
        aiAgentId,
        instructions: instructions.trim(),
        steps,
        createdAt: editingChain?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return;
    }
    setLlmError(null);
    const saved = handleSave();
    if (!saved || saved.steps.length === 0) return;
    setRunning(true);
    try {
      const run = await onRunChain(saved);
      if (run) setActiveRun(run);
    } finally {
      setRunning(false);
    }
  };

  const addStep = () => {
    const tid = addTestId || tests[0]?.id;
    if (!tid) return;
    setSteps((prev) => [
      ...prev,
      {
        id: uid('cstep'),
        testId: tid,
        enabled: true,
        delayMs: 0,
        extractions: [],
      },
    ]);
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    setSteps((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const addStepExtraction = (stepId: string) => {
    const newRule: ApiExtractionRule = {
      id: uid('ext'),
      variableName: 'TOKEN',
      source: 'json_body',
      path: 'access_token',
      isSecret: true,
      saveToVault: false,
      enabled: true,
    };
    setSteps((prev) =>
      prev.map((s) =>
        s.id === stepId ? { ...s, extractions: [...(s.extractions || []), newRule] } : s
      )
    );
  };

  const updateStepExtraction = (
    stepId: string,
    ruleId: string,
    patch: Partial<ApiExtractionRule>
  ) => {
    setSteps((prev) =>
      prev.map((s) =>
        s.id === stepId
          ? {
              ...s,
              extractions: (s.extractions || []).map((r) =>
                r.id === ruleId ? { ...r, ...patch } : r
              ),
            }
          : s
      )
    );
  };

  const removeStepExtraction = (stepId: string, ruleId: string) => {
    setSteps((prev) =>
      prev.map((s) =>
        s.id === stepId
          ? { ...s, extractions: (s.extractions || []).filter((r) => r.id !== ruleId) }
          : s
      )
    );
  };

  if (tests.length === 0) {
    return (
      <div className="space-y-5 animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-[#111827]">API Chaining Studio</h1>
            <p className="text-[13px] text-[#64748B] mt-0.5">
              Chain API requests sequentially, extract tokens/IDs from responses, and protect secrets.
            </p>
          </div>
          <PlaywrightApiBadge
            cliStatus={cliStatus}
            cliLoading={cliLoading}
            onRefresh={onRefreshPlaywright}
            variant="pill"
          />
        </div>
        <EmptyState
          icon={Link2}
          message="Create at least one API Test first, then chain multiple API calls together here."
          actionLabel="Create API Test"
          onAction={() => onOpenTestBuilder()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">API Chaining Studio</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Run multi-step API workflows sequentially, extract secrets/tokens from responses, and pass{' '}
            <code className="font-mono text-xs bg-[#F1F5F9] px-1 py-0.5 rounded">{'{{VAR}}'}</code>{' '}
            into subsequent requests without exposing secrets to AI.
          </p>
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
            onClick={() => setGovModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] hover:bg-[#DCFCE7] cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{governanceModeLabel(governancePolicy.mode)}</span>
          </button>
          <Button variant="secondary" onClick={() => loadChainIntoForm(null)}>
            <Plus className="h-4 w-4" />
            New Chain
          </Button>
          <Button variant="secondary" onClick={handleSave} disabled={!name.trim()}>
            Save Chain
          </Button>
          <Button
            onClick={() => void handleRun()}
            loading={running}
            disabled={steps.length === 0 || !name.trim()}
          >
            <Play className="h-4 w-4" />
            Run Chain ({steps.filter((s) => s.enabled !== false).length})
          </Button>
        </div>
      </div>

      {/* Saved Chains Selector Strip */}
      {chains.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-white border border-[#E5E7EB] rounded-[12px] p-3">
          <span className="text-xs font-medium text-[#64748B] mr-1">Saved Chains:</span>
          {chains.map((c) => {
            const active = !editingNew && editingChain?.id === c.id;
            return (
              <div
                key={c.id}
                className={`inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-xs ${
                  active
                    ? 'border-[#635BFF] bg-[#635BFF]/10 text-[#635BFF] font-semibold'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#111827]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => loadChainIntoForm(c)}
                  className="cursor-pointer flex items-center gap-1.5"
                >
                  <Link2 className="h-3 w-3" />
                  <span>{c.name}</span>
                  <span className="text-[10px] opacity-75">({c.steps.length})</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await confirm({
                      title: 'Delete API Chain',
                      message: `Delete API chain "${c.name}"?`,
                      confirmLabel: 'Delete',
                      variant: 'danger',
                    });
                    if (!ok) return;
                    onDeleteChain(c.id);
                    if (editingChain?.id === c.id) {
                      loadChainIntoForm(chains.find((x) => x.id !== c.id) || null);
                    }
                  }}
                  className="text-[#94A3B8] hover:text-[#EF4444] cursor-pointer ml-1"
                  aria-label={`Delete ${c.name}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Governance & AI Agent Bar */}
      <GovernancePromptBanner
        policy={governancePolicy}
        matches={promptScan.matches}
        categories={promptScan.categories}
        vaultCount={credentialVault.length}
        protecting={protecting}
        onOpenGovernanceSettings={() => setGovModalOpen(true)}
        onProtectInVault={
          onSaveVaultEntry && promptScan.matches.length > 0
            ? async () => {
                setProtecting(true);
                try {
                  let updated = instructions;
                  for (let i = 0; i < promptScan.matches.length; i++) {
                    const m = promptScan.matches[i];
                    const saved = await onSaveVaultEntry({
                      name: `${m.suggestedName}_${i + 1}`,
                      category: m.category,
                      value: m.value,
                    });
                    if (saved?.placeholder) {
                      updated = updated.split(m.value).join(`{{${saved.placeholder}}}`);
                    }
                  }
                  setInstructions(updated);
                } finally {
                  setProtecting(false);
                }
              }
            : undefined
        }
      />

      {!isLocalOnlyPolicy && !isLlmConfigured(llmConfig) && (llmError || chainHasPrompts) && (
        <LlmRequiredBanner
          isError={Boolean(llmError)}
          message={
            llmError ||
            'LLM is not configured. Configure your AI provider and model (or select Local-Only mode) to evaluate AI prompts in API Chains.'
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

      {/* Chain Configuration & Steps */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="Chain Name" required>
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Auth -> Fetch Profile -> Update"
              />
            </FormField>
            <FormField label="Project">
              <select
                className={selectClass}
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">Any Project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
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
            <FormField label="Failure Behavior">
              <select
                className={selectClass}
                value={stopOnFailure ? 'stop' : 'continue'}
                onChange={(e) => setStopOnFailure(e.target.value === 'stop')}
              >
                <option value="stop">Stop Chain on Failure</option>
                <option value="continue">Continue Remaining Steps</option>
              </select>
            </FormField>
          </div>

          {/* Add Step Toolbar */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E7EB]">
            <select
              className={`${selectClass} flex-1 min-w-[220px] h-9 text-xs`}
              value={addTestId}
              onChange={(e) => setAddTestId(e.target.value)}
            >
              {tests.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.method}] {t.name} — {t.endpoint}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={addStep}>
              <Plus className="h-3.5 w-3.5" />
              Add API Step
            </Button>
          </div>

          {/* Ordered Chain Steps */}
          {steps.length === 0 ? (
            <div className="border border-dashed border-[#CBD5E1] rounded-[10px] p-6 text-center text-xs text-[#64748B]">
              Select an API Test above and click <strong>Add API Step</strong> to build your sequential chain.
            </div>
          ) : (
            <div className="space-y-3">
              {steps.map((step, idx) => {
                const linkedTest = tests.find((t) => t.id === step.testId);
                // Collect variables extracted in earlier steps
                const priorVars = steps
                  .slice(0, idx)
                  .flatMap((prevStep) => {
                    const prevTest = tests.find((t) => t.id === prevStep.testId);
                    return [...(prevTest?.extractions || []), ...(prevStep.extractions || [])];
                  })
                  .filter((r) => r.enabled !== false && r.variableName);

                return (
                  <div
                    key={step.id}
                    className={`border rounded-[10px] p-3.5 space-y-3 ${
                      step.enabled !== false
                        ? 'border-[#E5E7EB] bg-[#F8FAFC]/60'
                        : 'border-[#E5E7EB] bg-[#F1F5F9]/60 opacity-65'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-[#635BFF] text-white text-[11px] font-semibold shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          type="checkbox"
                          checked={step.enabled !== false}
                          onChange={(e) =>
                            setSteps((prev) =>
                              prev.map((s) =>
                                s.id === step.id ? { ...s, enabled: e.target.checked } : s
                              )
                            )
                          }
                          className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                          title="Enable/disable step"
                        />
                        {linkedTest ? (
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-semibold text-[#3B82F6]">
                                {linkedTest.method}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenTestBuilder(linkedTest.id)}
                                className="text-xs font-semibold text-[#111827] hover:text-[#635BFF] cursor-pointer truncate"
                              >
                                {linkedTest.name}
                              </button>
                            </div>
                            <p className="text-[11px] font-mono text-[#64748B] truncate">
                              {step.overrideEndpoint?.trim() || linkedTest.endpoint}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-[#EF4444]">Missing API test ({step.testId})</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveStep(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 text-[#64748B] hover:text-[#111827] disabled:opacity-30 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveStep(idx, 1)}
                          disabled={idx === steps.length - 1}
                          className="p-1 text-[#64748B] hover:text-[#111827] disabled:opacity-30 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => addStepExtraction(step.id)}
                          title="Extract a variable or secret from this step's response"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-[#635BFF]" />
                          Extract Var
                        </Button>
                        <button
                          type="button"
                          onClick={() => setSteps((prev) => prev.filter((s) => s.id !== step.id))}
                          className="p-1 text-[#64748B] hover:text-[#EF4444] cursor-pointer"
                          title="Remove step"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {priorVars.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569]">
                        <span className="font-medium">Available from prior steps:</span>
                        {priorVars.map((v) => (
                          <code
                            key={v.id}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0] font-mono text-[10px]"
                          >
                            {v.isSecret && <Lock className="h-2.5 w-2.5 text-[#16A34A]" />}
                            {`{{${v.variableName}}}`}
                          </code>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        className={`${inputClass} h-8 text-xs font-mono sm:col-span-2`}
                        value={step.overrideEndpoint || ''}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((s) =>
                              s.id === step.id ? { ...s, overrideEndpoint: e.target.value } : s
                            )
                          )
                        }
                        placeholder="Optional URL override (e.g. {{BASE_URL}}/users/{{USER_ID}})"
                      />
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        className={`${inputClass} h-8 text-xs font-mono`}
                        value={step.delayMs || 0}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((s) =>
                              s.id === step.id ? { ...s, delayMs: Number(e.target.value) || 0 } : s
                            )
                          )
                        }
                        placeholder="Delay ms (0)"
                      />
                    </div>

                    {/* Built-in test extractions notice */}
                    {(linkedTest?.extractions?.length || 0) > 0 && (
                      <div className="text-[11px] text-[#64748B] flex flex-wrap items-center gap-1.5">
                        <span>Inherited test extractions:</span>
                        {linkedTest!.extractions!.map((ex) => (
                          <span
                            key={ex.id}
                            className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA] font-mono text-[10px]"
                          >
                            {ex.variableName} ← {ex.source}:{ex.path}
                            {ex.isSecret ? ' 🔒' : ''}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Step-specific Extractions */}
                    {(step.extractions || []).length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {(step.extractions || []).map((rule) => (
                          <div
                            key={rule.id}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center bg-white border border-[#E5E7EB] rounded-[8px] p-2"
                          >
                            <input
                              className={`${inputClass} h-7 text-[11px] font-mono sm:col-span-3`}
                              value={rule.variableName}
                              placeholder="VAR_NAME"
                              onChange={(e) =>
                                updateStepExtraction(step.id, rule.id, {
                                  variableName: e.target.value.replace(/\s+/g, '_'),
                                })
                              }
                            />
                            <select
                              className={`${selectClass} h-7 text-[11px] sm:col-span-2`}
                              value={rule.source}
                              onChange={(e) =>
                                updateStepExtraction(step.id, rule.id, {
                                  source: e.target.value as ApiExtractionSource,
                                })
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
                              value={rule.path}
                              placeholder="data.token"
                              onChange={(e) =>
                                updateStepExtraction(step.id, rule.id, { path: e.target.value })
                              }
                            />
                            <label className="inline-flex items-center gap-1 text-[11px] text-[#111827] sm:col-span-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={rule.isSecret}
                                onChange={(e) =>
                                  updateStepExtraction(step.id, rule.id, {
                                    isSecret: e.target.checked,
                                  })
                                }
                                className="accent-[#16A34A]"
                              />
                              <span>Secret</span>
                            </label>
                            <label className="inline-flex items-center gap-1 text-[11px] text-[#111827] sm:col-span-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(rule.saveToVault)}
                                onChange={(e) =>
                                  updateStepExtraction(step.id, rule.id, {
                                    saveToVault: e.target.checked,
                                  })
                                }
                                className="accent-[#635BFF]"
                                title="Save extracted value into Encrypted Vault"
                              />
                              <span>Vault</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => removeStepExtraction(step.id, rule.id)}
                              className="p-1 text-[#94A3B8] hover:text-[#EF4444] justify-self-end cursor-pointer sm:col-span-1"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Chain AI Goal & Vault Reference */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#635BFF]" />
              <h2 className="text-sm font-semibold text-[#111827]">Chain AI Validation Goal</h2>
            </div>
            <FormField label="Description">
              <input
                className={inputClass}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="End-to-end authenticated API workflow"
              />
            </FormField>
            <FormField label="AI Chain Summary Prompt (Optional)">
              <textarea
                className={`${textareaClass} min-h-[110px] text-xs`}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Example: Verify login succeeds and issues an auth token, then confirm profile fetch returns the authenticated user without exposing secrets."
              />
            </FormField>
            <p className="text-[11px] text-[#64748B] leading-relaxed">
              Only redacted step statuses and field shapes are shared with the AI Agent. Extracted secrets stay in local memory only and are scrubbed from logs &amp; reports.
            </p>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Vault Secrets ({credentialVault.length})
              </h3>
              <button
                type="button"
                onClick={() => setGovModalOpen(true)}
                className="text-xs text-[#635BFF] hover:underline cursor-pointer"
              >
                Manage Vault
              </button>
            </div>
            {credentialVault.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                No Vault secrets yet. Add API keys or passwords in Vault to reference{' '}
                <code className="font-mono">{'{{VAULT_*}}'}</code> in chained tests.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {credentialVault.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 text-xs bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-2.5 py-1.5"
                  >
                    <code className="font-mono text-[11px] text-[#111827] truncate">
                      {`{{${v.placeholder}}}`}
                    </code>
                    <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                      {v.maskedPreview}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Animated Chain Execution Banner */}
      {running && (
        <ApiExecutionGraphic
          compact
          method="CHAIN"
          url={`${name || 'API Chain'} (${steps.filter((s) => s.enabled).length} steps)`}
          playwrightVersion={cliStatus?.playwrightCoreVersion}
          aiAgentName={aiAgents.find((a) => a.id === aiAgentId)?.name || aiAgentId}
          status="Running"
          activeStepAction="Executing chained Playwright API steps and extracting runtime variables..."
          completedSteps={0}
          totalSteps={steps.filter((s) => s.enabled).length || 1}
        />
      )}

      {/* Chain Execution Result & History */}
      {activeRun && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB]">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111827]">
                  Chain Execution: {activeRun.chainName}
                </h2>
                <StatusBadge status={activeRun.status} />
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0FDF4] border border-[#BBF7D0] text-[10px] font-semibold text-[#15803D]">
                  <ShieldCheck className="h-3 w-3" />
                  LLM Received Secrets: NO
                </span>
                {activeRun.engineInfo && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF2FF] border border-[#C7D2FE] text-[10px] font-mono font-medium text-[#4338CA]"
                    title={
                      activeRun.engineInfo.playwrightCorePath || 'Local Playwright APIRequestContext'
                    }
                  >
                    Playwright API{' '}
                    {activeRun.engineInfo.playwrightCoreVersion
                      ? `v${activeRun.engineInfo.playwrightCoreVersion.replace(/^v/i, '')}`
                      : 'Local'}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Total Duration: {formatDuration(activeRun.durationMs)} · Steps:{' '}
                {activeRun.steps.filter((s) => s.status === 'Passed').length}/{activeRun.steps.length} passed
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/reports/${encodeURIComponent(activeRun.id)}/html?download=1`}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
              >
                <Download className="h-3.5 w-3.5" />
                HTML
              </a>
              <a
                href={`/api/reports/${encodeURIComponent(activeRun.id)}/pdf?download=1`}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
              >
                <FileText className="h-3.5 w-3.5" />
                PDF
              </a>
              <LiveTimestamp iso={activeRun.startedAt} />
            </div>
          </div>

          {activeRun.aiSummary && (
            <div className="rounded-[10px] border border-[#E0E7FF] bg-[#EEF2FF]/60 p-3 text-xs text-[#1E1B4B]">
              <strong className="font-semibold">AI Agent Chain Summary:</strong> {activeRun.aiSummary}
            </div>
          )}

          <div className="space-y-2.5">
            {activeRun.steps.map((sr) => {
              const isOpen = expandedStepRun[sr.stepId] ?? sr.status === 'Failed';
              return (
                <div
                  key={sr.stepId}
                  className="border border-[#E5E7EB] rounded-[10px] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedStepRun((prev) => ({ ...prev, [sr.stepId]: !isOpen }))
                    }
                    className="w-full px-4 py-2.5 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {sr.status === 'Passed' ? (
                        <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-[#EF4444] shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-[#111827]">
                        Step {sr.stepIndex}: {sr.testName}
                      </span>
                      <span className="font-mono text-[11px] text-[#3B82F6]">{sr.method}</span>
                      <span className="font-mono text-[11px] text-[#64748B] truncate max-w-md">
                        {sr.url}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs">
                      <span className="font-mono text-[#64748B]">
                        HTTP {sr.statusCode || 'ERR'} · {formatDuration(sr.durationMs)}
                      </span>
                      <StatusBadge status={sr.status === 'Skipped' ? 'Stopped' : sr.status} />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="p-4 space-y-3 bg-white border-t border-[#E5E7EB]">
                      {sr.extractedVariables.length > 0 && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1.5">
                            Extracted Chain Variables
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {sr.extractedVariables.map((ev, i) => (
                              <div
                                key={`${ev.key}-${i}`}
                                className="inline-flex items-center gap-1.5 text-xs bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-2.5 py-1 font-mono"
                              >
                                {ev.isSecret && <Lock className="h-3 w-3 text-[#16A34A]" />}
                                <span className="font-semibold text-[#111827]">{ev.key}</span>
                                <span className="text-[#64748B]">=</span>
                                <span className={ev.found ? 'text-[#15803D]' : 'text-[#EF4444]'}>
                                  {ev.maskedValue}
                                </span>
                                {ev.vaultPlaceholder && (
                                  <span className="text-[10px] text-[#635BFF]">
                                    (Saved: {`{{${ev.vaultPlaceholder}}}`})
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                            Assertions ({sr.assertions.filter((a) => a.passed).length}/
                            {sr.assertions.length})
                          </p>
                          <div className="space-y-1">
                            {sr.assertions.map((a) => (
                              <div
                                key={a.id}
                                className="flex items-center justify-between gap-2 text-xs bg-[#F8FAFC] rounded px-2.5 py-1.5"
                              >
                                <span className="truncate">{a.label}</span>
                                <StatusBadge status={a.passed ? 'Passed' : 'Failed'} />
                              </div>
                            ))}
                          </div>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                            Masked Response Body
                          </p>
                          <pre className="text-[11px] font-mono bg-[#F8FAFC] border border-[#E5E7EB] rounded p-2.5 max-h-40 overflow-auto whitespace-pre-wrap">
                            {sr.response.body || sr.error || 'Empty body'}
                          </pre>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent Chain Runs */}
      {chainRuns.length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111827]">
              Chain Execution History ({chainRuns.length})
            </h2>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                const ok = await confirm({
                  title: 'Clear Chain History',
                  message: `Delete all ${chainRuns.length} chain execution run(s)?`,
                  confirmLabel: 'Clear History',
                  variant: 'danger',
                });
                if (!ok) return;
                onDeleteChainRuns(chainRuns.map((r) => r.id));
                setActiveRun(null);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear History
            </Button>
          </div>
          <div className="divide-y divide-[#E5E7EB]">
            {chainRuns.slice(0, 10).map((cr) => (
              <button
                key={cr.id}
                type="button"
                onClick={() => setActiveRun(cr)}
                className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] cursor-pointer"
              >
                <div>
                  <p className="text-xs font-semibold text-[#111827]">{cr.chainName}</p>
                  <p className="text-[11px] text-[#64748B]">
                    {cr.steps.length} step(s) · {formatDuration(cr.durationMs)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <LiveTimestamp iso={cr.startedAt} />
                  <StatusBadge status={cr.status} />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Governance Policy & Vault Modal */}
      {onUpdateGovernancePolicy && onSaveVaultEntry && onDeleteVaultEntry && (
        <Modal
          open={govModalOpen}
          onClose={() => setGovModalOpen(false)}
          title="AI Data Security & Encrypted Vault"
          description="Control how secrets and PII are protected during API Testing & Chaining."
          maxWidth="max-w-3xl"
        >
          <GovernancePanel
            policy={governancePolicy}
            vault={credentialVault}
            onUpdatePolicy={onUpdateGovernancePolicy}
            onSaveVaultEntry={onSaveVaultEntry}
            onDeleteVaultEntry={onDeleteVaultEntry}
            compact
          />
        </Modal>
      )}
    </div>
  );
};
