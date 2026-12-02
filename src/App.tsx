import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe,
  Braces,
  Plus,
  Play,
  Trash2,
  PlayCircle,
  Layers,
  ListOrdered,
  ShieldCheck,
} from 'lucide-react';
import {
  AiAgentId,
  AiAgentInfo,
  ApiChain,
  ApiChainRun,
  ApiCollection,
  ApiEnvironment,
  ApiProject,
  ApiRun,
  ApiTest,
  AppNotification,
  AppPreferences,
  AppState,
  BatchExecutionMode,
  GovernanceCredential,
  GovernancePolicy,
  HttpMethod,
  LlmConfig,
  McpServerConfig,
  PlaywrightCliStatus,
  ReaStatusInfo,
  SavedTestCase,
  TestCaseFolder,
  TestingApproach,
  WebBatchRun,
  WebProject,
  WebRun,
  WebTest,
  WebTestSuite,
  WorkspaceView,
} from './types';
import { ApproachSelection } from './components/ApproachSelection';
import { AppShell } from './components/layout/AppShell';
import {
  WebDashboard,
  WebProjectDetail,
  WebProjectModal,
  WebProjectsView,
} from './components/web/WebDashboardAndProjects';
import { WebTestBuilder } from './components/web/WebTestBuilder';
import {
  savedTestCaseToRunnableWebTest,
  WebTestCasesView,
} from './components/web/WebTestCasesView';
import { WebTestSuitesView } from './components/web/WebTestSuitesView';
import { WebTestRunsView } from './components/web/WebTestRunsView';
import { PlaywrightCliView, PlaywrightMcpView } from './components/web/PlaywrightConfig';
import {
  WebBatchExecutionView,
  WebExecutionView,
  WebParallelExecutionView,
  WebReportsView,
} from './components/web/WebExecutionAndReports';
import {
  ApiDashboard,
  ApiProjectDetail,
  ApiProjectModal,
  ApiProjectsView,
} from './components/api/ApiDashboardAndProjects';
import { ApiTestBuilder } from './components/api/ApiTestBuilder';
import {
  ApiCollectionsView,
  ApiEnvironmentsView,
} from './components/api/ApiCollectionsAndEnvs';
import { ApiExecutionView, ApiReportsView } from './components/api/ApiExecutionAndReports';
import { ApiChainsView } from './components/api/ApiChainsView';
import { HelpView, SettingsView } from './components/shared/SettingsAndHelp';
import {
  isLlmConfigured,
  LLM_NOT_CONFIGURED_MESSAGE,
  LlmRequiredDialog,
  QuickLlmConfigModal,
} from './components/shared/LlmRequiredModal';
import { Button } from './components/ui/Button';
import { StatusBadge } from './components/ui/StatusBadge';
import { EmptyState } from './components/ui/EmptyState';
import { DashboardSkeleton } from './components/ui/Skeleton';
import { ToastContainer } from './components/ui/ToastContainer';
import { LiveTimestamp } from './components/ui/LiveTimestamp';
import { InteractionFeedbackProvider, useConfirm } from './components/ui/InteractionFeedbackProvider';
import { formatDateTime, formatDuration, uid } from './utils/helpers';
import { DEFAULT_CLIENT_GOVERNANCE_POLICY } from './utils/governance';

const INITIAL_STATE: AppState = {
  lastApproach: null,
  webProjects: [],
  webTests: [],
  webTestCases: [],
  webTestCaseFolders: [],
  webSuites: [],
  webRuns: [],
  webBatchRuns: [],
  mcpServers: [],
  apiProjects: [],
  apiTests: [],
  apiCollections: [],
  apiEnvironments: [],
  apiRuns: [],
  apiChains: [],
  apiChainRuns: [],
  activeApiEnvironmentId: '',
  llmConfig: {
    providerId: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    availableModels: [],
    lastVerifiedAt: null,
    status: 'unconfigured',
  },
  governancePolicy: DEFAULT_CLIENT_GOVERNANCE_POLICY,
  credentialVault: [],
  preferences: {
    compactDensity: false,
    autoSaveTests: true,
    defaultBrowser: 'Chromium',
    defaultExecutionMode: 'Headless',
    defaultTimeoutMs: 15000,
    maxRetries: 2,
    selectedCliSkillId: '',
    selectedAiAgentId: 'builtin-llm',
  },
};

const AppContent: React.FC = () => {
  const confirm = useConfirm();
  const [state, setState] = useState<AppState>(INITIAL_STATE);
  const [loading, setLoading] = useState(true);
  const [showApproachSelection, setShowApproachSelection] = useState(true);
  const [approach, setApproach] = useState<TestingApproach>('web');
  const [view, setView] = useState<WorkspaceView>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedWebProjectId, setSelectedWebProjectId] = useState<string | null>(null);
  const [selectedWebTestId, setSelectedWebTestId] = useState<string | null>(null);
  const [webBuilderInitialMode, setWebBuilderInitialMode] = useState<'direct' | 'generate'>('direct');
  const [selectedWebRunId, setSelectedWebRunId] = useState<string | null>(null);
  const [selectedWebRunIds, setSelectedWebRunIds] = useState<string[]>([]);
  const [selectedWebBatchId, setSelectedWebBatchId] = useState<string | null>(null);
  const [executionTab, setExecutionTab] = useState<'single' | 'suite'>('single');
  const [selectedWebTestIds, setSelectedWebTestIds] = useState<string[]>([]);
  const [selectedBatchRunIds, setSelectedBatchRunIds] = useState<string[]>([]);
  const [selectedHistoryWebRunIds, setSelectedHistoryWebRunIds] = useState<string[]>([]);
  const [selectedApiTestIds, setSelectedApiTestIds] = useState<string[]>([]);
  const [selectedApiHistoryRunIds, setSelectedApiHistoryRunIds] = useState<string[]>([]);
  const [batchConcurrency, setBatchConcurrency] = useState<number>(3);

  const [selectedApiProjectId, setSelectedApiProjectId] = useState<string | null>(null);
  const [selectedApiTestId, setSelectedApiTestId] = useState<string | null>(null);
  const [selectedApiRunId, setSelectedApiRunId] = useState<string | null>(null);

  const [webProjectModalOpen, setWebProjectModalOpen] = useState(false);
  const [editingWebProject, setEditingWebProject] = useState<WebProject | null>(null);
  const [apiProjectModalOpen, setApiProjectModalOpen] = useState(false);
  const [editingApiProject, setEditingApiProject] = useState<ApiProject | null>(null);
  const [quickLlmModalOpen, setQuickLlmModalOpen] = useState(false);
  const [llmRequiredDialog, setLlmRequiredDialog] = useState<{
    open: boolean;
    message: string;
    actionLabel?: string;
  }>({ open: false, message: '' });

  const [cliStatus, setCliStatus] = useState<PlaywrightCliStatus | null>(null);
  const [cliLoading, setCliLoading] = useState(false);
  const [aiAgents, setAiAgents] = useState<AiAgentInfo[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [reaStatus, setReaStatus] = useState<ReaStatusInfo | null>(null);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toasts, setToasts] = useState<AppNotification[]>([]);

  const activeWebStreamsRef = useRef<Map<string, EventSource>>(new Map());
  const activeApiStreamsRef = useRef<Map<string, EventSource>>(new Map());
  const activeBatchStreamsRef = useRef<Map<string, EventSource>>(new Map());
  const localSaveTimerRef = useRef<number | null>(null);

  const compactStateForPersistence = useCallback((next: AppState): AppState => ({
    ...next,
    webRuns: next.webRuns.map((run) => ({
      ...run,
      screenshotDataUrl: undefined,
      steps: Array.isArray(run.steps)
        ? run.steps.map((s) => ({ ...s, screenshotDataUrl: undefined }))
        : [],
      assertions: Array.isArray(run.assertions)
        ? run.assertions.map((a) => ({ ...a, screenshotDataUrl: undefined }))
        : [],
    })),
  }), []);

  const notify = useCallback(
    (title: string, variant: AppNotification['variant'] = 'info', description?: string) => {
      const createdAt = new Date().toISOString();
      const timeLabel = formatDateTime(createdAt);
      const item: AppNotification = {
        id: uid('notif'),
        title,
        description: description ? `${description} · ${timeLabel}` : timeLabel,
        variant,
        createdAt,
        read: false,
      };
      setNotifications((prev) => [item, ...prev].slice(0, 30));
      setToasts((prev) => [item, ...prev].slice(0, 3));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, 3600);
    },
    []
  );

  const persistState = useCallback(
    (updater: (prev: AppState) => AppState) => {
      setState((prev) => {
        const next = updater(prev);
        const compact = compactStateForPersistence(next);
        if (localSaveTimerRef.current !== null) {
          window.clearTimeout(localSaveTimerRef.current);
        }
        localSaveTimerRef.current = window.setTimeout(() => {
          localSaveTimerRef.current = null;
          try {
            const safeLocalSnapshot: AppState = {
              ...compact,
              llmConfig: {
                ...compact.llmConfig,
                apiKey: compact.llmConfig?.apiKey ? '__SAVED_IN_VAULT__' : '',
              },
            };
            localStorage.setItem('testora_state_v1', JSON.stringify(safeLocalSnapshot));
          } catch {
            // ignore storage quota
          }
        }, 0);
        fetch('/api/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(compact),
        })
          .then(async (res) => {
            if (!res.ok) return;
            const synced: AppState = await res.json().catch(() => null);
            if (synced && synced.llmConfig) {
              setState((cur) => ({
                ...cur,
                llmConfig: synced.llmConfig,
                governancePolicy: synced.governancePolicy || cur.governancePolicy,
                credentialVault: synced.credentialVault || cur.credentialVault,
                apiEnvironments: synced.apiEnvironments || cur.apiEnvironments,
              }));
            }
          })
          .catch(() => {
            // offline fallback already scheduled for localStorage
          });
        return next;
      });
    },
    [compactStateForPersistence]
  );

  const handleUpdateGovernancePolicy = useCallback(
    (nextPolicy: GovernancePolicy) => {
      persistState((prev) => ({ ...prev, governancePolicy: nextPolicy }));
      notify('Data Governance policy updated', 'success', `Mode: ${nextPolicy.mode}`);
    },
    [persistState, notify]
  );

  const handleSaveVaultEntry = useCallback(
    async (entry: {
      name: string;
      category: GovernanceCredential['category'];
      value: string;
      description?: string;
    }): Promise<GovernanceCredential | null> => {
      try {
        const res = await fetch('/api/governance/vault', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save', entry }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          notify('Failed to save credential to Vault', 'error', data.error);
          return null;
        }
        const nextVault: GovernanceCredential[] = data.credentialVault || [];
        setState((prev) => ({ ...prev, credentialVault: nextVault }));
        const saved = nextVault[0] || null;
        notify('Credential encrypted in Vault', 'success', saved ? `{{${saved.placeholder}}}` : entry.name);
        return saved;
      } catch {
        notify('Could not reach server Credential Vault', 'error');
        return null;
      }
    },
    [notify]
  );

  const handleDeleteVaultEntry = useCallback(
    async (id: string) => {
      try {
        const res = await fetch('/api/governance/vault', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', id }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          setState((prev) => ({ ...prev, credentialVault: data.credentialVault || [] }));
          notify('Credential removed from Vault', 'info');
        }
      } catch {
        notify('Could not delete vaulted credential', 'error');
      }
    },
    [notify]
  );

  const handleSyncCredentialVault = useCallback((nextVault: GovernanceCredential[]) => {
    setState((prev) => ({ ...prev, credentialVault: nextVault }));
  }, []);

  const handleProtectPromptSecrets = useCallback(
    async (text: string, url: string) => {
      try {
        const res = await fetch('/api/governance/protect-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, url }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          if (Array.isArray(data.credentialVault)) {
            setState((prev) => ({ ...prev, credentialVault: data.credentialVault }));
          }
          if ((data.protectedCount || 0) > 0) {
            notify(
              `Protected ${data.protectedCount} credential(s) in Encrypted Vault`,
              'info',
              'Plaintext secrets were replaced with {{VAULT_*}} tokens before saving or running.'
            );
          }
          return {
            protectedText: typeof data.protectedText === 'string' ? data.protectedText : text,
            protectedUrl: typeof data.protectedUrl === 'string' ? data.protectedUrl : url,
            protectedCount: Number(data.protectedCount || 0),
          };
        }
      } catch {
        // Fall through to original values if protect-text fails transiently
      }
      return { protectedText: text, protectedUrl: url, protectedCount: 0 };
    },
    [notify]
  );

  const refreshPlaywrightStatus = useCallback(async (forceRefresh = false) => {
    setCliLoading(true);
    try {
      const res = await fetch(forceRefresh ? '/api/playwright/status?refresh=1' : '/api/playwright/status');
      if (res.ok) {
        const data: PlaywrightCliStatus = await res.json();
        setCliStatus(data);
      }
    } catch {
      // ignore if offline
    } finally {
      setCliLoading(false);
    }
  }, []);

  const refreshAiAgents = useCallback(async () => {
    setAgentsLoading(true);
    try {
      const res = await fetch('/api/agents/status');
      if (res.ok) {
        const data = await res.json();
        setAiAgents(data.agents || []);
      }
    } catch {
      // ignore if offline
    } finally {
      setAgentsLoading(false);
    }
  }, []);

  const refreshReaStatus = useCallback(async (forceRefresh = false) => {
    try {
      const res = await fetch(`/api/rea/status${forceRefresh ? '?refresh=1' : ''}`);
      if (res.ok) {
        const data: ReaStatusInfo = await res.json();
        setReaStatus(data);
      }
    } catch {
      // ignore if offline
    }
  }, []);

  const showLlmRequiredPrompt = useCallback(
    (message?: string, actionLabel?: string) => {
      const msg = message || LLM_NOT_CONFIGURED_MESSAGE;
      notify('LLM not configured', 'error', msg);
      setLlmRequiredDialog({
        open: true,
        message: msg,
        actionLabel,
      });
    },
    [notify]
  );

  const handleTestAiAgent = useCallback(
    async (agentId: AiAgentId) => {
      try {
        const res = await fetch('/api/agents/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentId, llmConfig: state.llmConfig }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          notify(
            `${data.agentName || 'AI Agent'} is ready`,
            'success',
            `${data.latencyMs}ms · ${data.reply || 'OK'}`
          );
        } else if (data.code === 'LLM_NOT_CONFIGURED') {
          showLlmRequiredPrompt(data.error, 'test AI agent');
        } else {
          notify('AI Agent check failed', 'error', data.error || 'Unable to run agent');
        }
      } catch {
        notify('Could not reach Testora backend to test AI agent', 'error');
      }
    },
    [state.llmConfig, notify, showLlmRequiredPrompt]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/state');
        if (res.ok) {
          const serverState: AppState = await res.json();
          if (active) {
            setState({ ...INITIAL_STATE, ...serverState });
            if (serverState.lastApproach) {
              setApproach(serverState.lastApproach);
            }
            const connectedMissingTools = (serverState.mcpServers || []).filter(
              (s) => s.status === 'Connected' && (!s.tools || s.tools.length === 0)
            );
            for (const srv of connectedMissingTools) {
              fetch('/api/playwright/test-mcp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  command: srv.command,
                  args: srv.args,
                  env: srv.env,
                  timeoutMs: 25000,
                }),
              })
                .then((r) => r.json())
                .then((data) => {
                  if (!active) return;
                  persistState((prev) => ({
                    ...prev,
                    mcpServers: prev.mcpServers.map((s) =>
                      s.id === srv.id
                        ? {
                            ...s,
                            status: data.status === 'Connected' ? 'Connected' : 'Connection Failed',
                            tools: data.status === 'Connected' ? data.tools || [] : [],
                            serverInfo: data.serverInfo || null,
                            lastError: data.status === 'Connected' ? undefined : data.detail,
                          }
                        : s
                    ),
                  }));
                })
                .catch(() => {});
            }
          }
        }
      } catch {
        try {
          const cached = localStorage.getItem('testora_state_v1');
          if (cached && active) {
            const parsed = JSON.parse(cached) as AppState;
            setState({ ...INITIAL_STATE, ...parsed });
            if (parsed.lastApproach) {
              setApproach(parsed.lastApproach);
            }
          }
        } catch {
          // ignore
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    refreshPlaywrightStatus();
    refreshAiAgents();
    refreshReaStatus();
    return () => {
      active = false;
    };
  }, [refreshPlaywrightStatus, refreshAiAgents, refreshReaStatus]);

  const handleSelectApproach = (nextApproach: TestingApproach) => {
    setApproach(nextApproach);
    setView('dashboard');
    setSearchQuery('');
    setShowApproachSelection(false);
    persistState((prev) => ({ ...prev, lastApproach: nextApproach }));
  };

  const handleSwitchApproach = (nextApproach: TestingApproach) => {
    if (nextApproach === approach) return;
    setApproach(nextApproach);
    setView('dashboard');
    setSearchQuery('');
    persistState((prev) => ({ ...prev, lastApproach: nextApproach }));
  };

  /* ------------------------------- WEB HANDLERS ------------------------------ */

  const handleSaveWebProject = (values: {
    name: string;
    description: string;
    baseUrl: string;
    environment: WebProject['environment'];
  }) => {
    const now = new Date().toISOString();
    if (editingWebProject) {
      persistState((prev) => ({
        ...prev,
        webProjects: prev.webProjects.map((p) =>
          p.id === editingWebProject.id ? { ...p, ...values, updatedAt: now } : p
        ),
      }));
      notify('Project updated', 'success', values.name);
      setEditingWebProject(null);
    } else {
      const created: WebProject = {
        id: uid('wproj'),
        ...values,
        createdAt: now,
        updatedAt: now,
      };
      persistState((prev) => ({
        ...prev,
        webProjects: [created, ...prev.webProjects],
      }));
      setSelectedWebProjectId(created.id);
      notify('Web project created', 'success', created.name);
    }
  };

  const handleDeleteWebProject = (projectId: string) => {
    handleDeleteWebProjects([projectId]);
  };

  const handleDeleteWebProjects = (projectIds: string[]) => {
    const idSet = new Set(projectIds);
    persistState((prev) => ({
      ...prev,
      webProjects: prev.webProjects.filter((p) => !idSet.has(p.id)),
      webTests: prev.webTests.filter((t) => !idSet.has(t.projectId)),
      webTestCases: (prev.webTestCases || []).filter((tc) => !idSet.has(tc.projectId)),
      webTestCaseFolders: (prev.webTestCaseFolders || []).filter(
        (f) => !f.projectId || !idSet.has(f.projectId)
      ),
      webSuites: (prev.webSuites || []).filter((s) => !s.projectId || !idSet.has(s.projectId)),
    }));
    if (selectedWebProjectId && idSet.has(selectedWebProjectId)) {
      setSelectedWebProjectId(null);
      setView('projects');
    }
    notify(`${projectIds.length} Web project(s) deleted`, 'info');
  };

  const handleDeleteWebTests = (testIds: string[]) => {
    const idSet = new Set(testIds);
    persistState((prev) => ({
      ...prev,
      webTests: prev.webTests.filter((t) => !idSet.has(t.id)),
      webSuites: (prev.webSuites || []).map((s) => ({
        ...s,
        testIds: s.testIds.filter((tid) => !idSet.has(tid)),
      })),
    }));
    setSelectedWebTestIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (selectedWebTestId && idSet.has(selectedWebTestId)) {
      setSelectedWebTestId(null);
    }
    notify(`${testIds.length} Web test(s) deleted`, 'info');
  };

  const handleSaveWebTestCase = (
    draft: Omit<SavedTestCase, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): SavedTestCase => {
    const now = new Date().toISOString();
    const existing = draft.id
      ? (state.webTestCases || []).find((tc) => tc.id === draft.id)
      : undefined;
    const saved: SavedTestCase = existing
      ? { ...existing, ...draft, updatedAt: now }
      : {
          ...draft,
          id: uid('wtc'),
          createdAt: now,
          updatedAt: now,
        };
    persistState((prev) => {
      const list = prev.webTestCases || [];
      const exists = list.some((tc) => tc.id === saved.id);
      return {
        ...prev,
        webTestCases: exists
          ? list.map((tc) => (tc.id === saved.id ? saved : tc))
          : [saved, ...list],
      };
    });
    notify(existing ? 'Test case updated' : 'Test case saved', 'success', `${saved.caseCode}: ${saved.title}`);
    return saved;
  };

  const handleSaveWebTestCasesBatch = (
    drafts: Array<Omit<SavedTestCase, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }>
  ): SavedTestCase[] => {
    if (drafts.length === 0) return [];
    const now = new Date().toISOString();
    const savedList: SavedTestCase[] = drafts.map((draft) => {
      const existing = draft.id
        ? (state.webTestCases || []).find((tc) => tc.id === draft.id)
        : undefined;
      return existing
        ? { ...existing, ...draft, updatedAt: now }
        : {
            ...draft,
            id: uid('wtc'),
            createdAt: now,
            updatedAt: now,
          };
    });
    const savedMap = new Map(savedList.map((s) => [s.id, s]));
    persistState((prev) => {
      const remaining = (prev.webTestCases || []).filter((tc) => !savedMap.has(tc.id));
      return {
        ...prev,
        webTestCases: [...savedList, ...remaining],
      };
    });
    notify(
      `Saved ${savedList.length} test case(s) to Test Cases`,
      'success',
      savedList.map((s) => s.caseCode).join(', ')
    );
    return savedList;
  };

  const handleDeleteWebTestCases = (caseIds: string[]) => {
    const idSet = new Set(caseIds);
    persistState((prev) => ({
      ...prev,
      webTestCases: (prev.webTestCases || []).filter((tc) => !idSet.has(tc.id)),
      webSuites: (prev.webSuites || []).map((s) => ({
        ...s,
        testIds: s.testIds.filter((tid) => !idSet.has(tid)),
      })),
    }));
    notify(`${caseIds.length} Test case(s) deleted`, 'info');
  };

  const handleSaveTestCaseFolder = (draft: {
    id?: string;
    name: string;
    parentId?: string | null;
    projectId?: string;
  }): TestCaseFolder => {
    const now = new Date().toISOString();
    const trimmedName = draft.name.trim() || 'Untitled Folder';
    const existing = draft.id
      ? (state.webTestCaseFolders || []).find((f) => f.id === draft.id)
      : undefined;
    const saved: TestCaseFolder = existing
      ? {
          ...existing,
          name: trimmedName,
          parentId: draft.parentId !== undefined ? draft.parentId : existing.parentId ?? null,
          projectId: draft.projectId !== undefined ? draft.projectId : existing.projectId,
          updatedAt: now,
        }
      : {
          id: uid('tcf'),
          name: trimmedName,
          parentId: draft.parentId ?? null,
          projectId: draft.projectId,
          createdAt: now,
          updatedAt: now,
        };
    persistState((prev) => {
      const list = prev.webTestCaseFolders || [];
      const exists = list.some((f) => f.id === saved.id);
      return {
        ...prev,
        webTestCaseFolders: exists
          ? list.map((f) => (f.id === saved.id ? saved : f))
          : [...list, saved],
      };
    });
    notify(existing ? 'Folder updated' : 'Folder created', 'success', saved.name);
    return saved;
  };

  const handleDeleteTestCaseFolder = (folderId: string) => {
    const target = (state.webTestCaseFolders || []).find((f) => f.id === folderId);
    persistState((prev) => {
      const folders = prev.webTestCaseFolders || [];
      const current = folders.find((f) => f.id === folderId);
      const fallbackParentId = current?.parentId ?? null;
      const now = new Date().toISOString();
      return {
        ...prev,
        webTestCaseFolders: folders
          .filter((f) => f.id !== folderId)
          .map((f) => (f.parentId === folderId ? { ...f, parentId: fallbackParentId, updatedAt: now } : f)),
        webTestCases: (prev.webTestCases || []).map((tc) =>
          tc.folderId === folderId ? { ...tc, folderId: null, updatedAt: now } : tc
        ),
      };
    });
    notify('Folder deleted', 'info', target ? `${target.name} removed (cases moved to Unfiled)` : undefined);
  };

  const findRunnableWebTarget = (testId: string): WebTest | null => {
    const t = state.webTests.find((x) => x.id === testId);
    if (t) return t;
    const tc = (state.webTestCases || []).find((c) => c.id === testId);
    return tc ? savedTestCaseToRunnableWebTest(tc) : null;
  };

  const handleSaveWebSuite = (
    draft: Omit<WebTestSuite, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): WebTestSuite => {
    const now = new Date().toISOString();
    const existing = draft.id ? (state.webSuites || []).find((s) => s.id === draft.id) : undefined;
    const saved: WebTestSuite = existing
      ? { ...existing, ...draft, updatedAt: now }
      : {
          ...draft,
          id: uid('wsuite'),
          createdAt: now,
          updatedAt: now,
        };

    persistState((prev) => {
      const list = prev.webSuites || [];
      const exists = list.some((s) => s.id === saved.id);
      return {
        ...prev,
        webSuites: exists ? list.map((s) => (s.id === saved.id ? saved : s)) : [saved, ...list],
      };
    });
    notify(existing ? 'Test suite updated' : 'Test suite created', 'success', saved.name);
    return saved;
  };

  const handleDeleteWebSuites = (suiteIds: string[]) => {
    const idSet = new Set(suiteIds);
    persistState((prev) => ({
      ...prev,
      webSuites: (prev.webSuites || []).filter((s) => !idSet.has(s.id)),
    }));
    notify(`${suiteIds.length} Test suite(s) deleted`, 'info');
  };

  const handleDeleteWebRuns = async (runIds: string[]) => {
    const idSet = new Set(runIds);
    setState((prev) => ({
      ...prev,
      webRuns: prev.webRuns.filter((r) => !idSet.has(r.id)),
    }));
    setSelectedHistoryWebRunIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (selectedWebRunId && idSet.has(selectedWebRunId)) {
      setSelectedWebRunId(null);
    }
    try {
      await fetch('/api/web-runs/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: runIds }),
      });
    } catch {
      // ignore network error; local state updated
    }
    notify(`${runIds.length} Web run(s) deleted`, 'info');
  };

  const handleDeleteWebBatches = async (batchIds: string[]) => {
    const idSet = new Set(batchIds);
    setState((prev) => ({
      ...prev,
      webBatchRuns: (prev.webBatchRuns || []).filter((b) => !idSet.has(b.id)),
    }));
    setSelectedBatchRunIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (selectedWebBatchId && idSet.has(selectedWebBatchId)) {
      setSelectedWebBatchId(null);
    }
    try {
      await fetch('/api/web-batch-runs/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: batchIds }),
      });
    } catch {
      // ignore network error
    }
    notify(`${batchIds.length} Suite run(s) deleted`, 'info');
  };

  const handleSaveWebTest = (
    draft: Omit<WebTest, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): WebTest => {
    const now = new Date().toISOString();
    const existing = draft.id ? state.webTests.find((t) => t.id === draft.id) : undefined;
    const saved: WebTest = existing
      ? { ...existing, ...draft, updatedAt: now }
      : {
          ...draft,
          id: uid('wtest'),
          createdAt: now,
          updatedAt: now,
        };

    persistState((prev) => {
      const exists = prev.webTests.some((t) => t.id === saved.id);
      return {
        ...prev,
        webTests: exists
          ? prev.webTests.map((t) => (t.id === saved.id ? saved : t))
          : [saved, ...prev.webTests],
        webProjects: prev.webProjects.map((p) =>
          p.id === saved.projectId ? { ...p, updatedAt: now } : p
        ),
      };
    });
    setSelectedWebTestId(saved.id);
    notify('Web test saved', 'success', saved.name);
    return saved;
  };

  const subscribeToWebRunStream = useCallback(
    (runId: string, options?: { testName?: string; updateTestStatus?: boolean; notifyOnDone?: boolean }) => {
      if (activeWebStreamsRef.current.has(runId)) return;
      const source = new EventSource(`/api/execute-web/stream/${encodeURIComponent(runId)}`);
      activeWebStreamsRef.current.set(runId, source);
      source.onmessage = (event) => {
        try {
          const updatedRun = JSON.parse(event.data) as WebRun;
          if (updatedRun.status !== 'Running') {
            setState((prev) => ({
              ...prev,
              webRuns: [
                updatedRun,
                ...prev.webRuns.filter((r) => r.id !== runId),
              ].slice(0, 120),
              webTests:
                options?.updateTestStatus && updatedRun.testId
                  ? prev.webTests.map((t) =>
                      t.id === updatedRun.testId
                        ? {
                            ...t,
                            lastStatus:
                              t.executionStrategy === 'Parallel' && t.lastStatus === 'Failed'
                                ? 'Failed'
                                : updatedRun.status,
                            lastExecutedAt: updatedRun.completedAt,
                          }
                        : t
                    )
                  : prev.webTests,
              webTestCases:
                options?.updateTestStatus && updatedRun.testId
                  ? (prev.webTestCases || []).map((tc) =>
                      tc.id === updatedRun.testId
                        ? {
                            ...tc,
                            lastStatus:
                              tc.executionStrategy === 'Parallel' && tc.lastStatus === 'Failed'
                                ? 'Failed'
                                : updatedRun.status,
                            lastExecutedAt: updatedRun.completedAt,
                            lastRunId: updatedRun.id,
                          }
                        : tc
                    )
                  : prev.webTestCases || [],
            }));
            if (options?.notifyOnDone !== false) {
              notify(
                `${updatedRun.browser} ${updatedRun.status === 'Passed' ? 'passed' : updatedRun.status === 'Stopped' ? 'stopped' : 'failed'}`,
                updatedRun.status === 'Passed'
                  ? 'success'
                  : updatedRun.status === 'Stopped'
                    ? 'warning'
                    : 'error',
                options?.testName || updatedRun.testName
              );
            }
          } else {
            setState((prev) => {
              const exists = prev.webRuns.some((r) => r.id === runId);
              return {
                ...prev,
                webRuns: exists
                  ? prev.webRuns.map((r) =>
                      r.id === runId
                        ? { ...updatedRun, previewFrameId: updatedRun.previewFrameId ?? r.previewFrameId }
                        : r
                    )
                  : [updatedRun, ...prev.webRuns],
              };
            });
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
      source.addEventListener('preview', (event) => {
        const previewFrameId = Number((event as MessageEvent).data);
        if (!Number.isFinite(previewFrameId)) return;
        setState((prev) => ({
          ...prev,
          webRuns: prev.webRuns.map((run) =>
            run.id === runId && run.executionMode === 'Headed'
              ? { ...run, previewFrameId }
              : run
          ),
        }));
      });
      const closeStream = () => {
        source.close();
        activeWebStreamsRef.current.delete(runId);
      };
      source.addEventListener('done', closeStream);
      source.onerror = closeStream;
    },
    [notify]
  );

  useEffect(() => {
    return () => {
      for (const s of activeWebStreamsRef.current.values()) s.close();
      activeWebStreamsRef.current.clear();
      for (const s of activeApiStreamsRef.current.values()) s.close();
      activeApiStreamsRef.current.clear();
      for (const s of activeBatchStreamsRef.current.values()) s.close();
      activeBatchStreamsRef.current.clear();
      if (localSaveTimerRef.current !== null) {
        window.clearTimeout(localSaveTimerRef.current);
      }
    };
  }, []);

  const handleRunWebTest = async (test: WebTest) => {
    const isLocalOnly = state.governancePolicy?.mode === 'local-only';
    if (!isLocalOnly && String(test.instructions || '').trim() && !isLlmConfigured(state.llmConfig)) {
      showLlmRequiredPrompt(
        `Cannot run "${test.name}" because LLM is not configured in Settings. Configure your AI provider and model to run prompt-based web tests.`,
        `run "${test.name}"`
      );
      return;
    }

    const project = state.webProjects.find((p) => p.id === test.projectId);
    const browsers =
      test.executionStrategy === 'Parallel'
        ? Array.from(new Set(test.browsers?.length ? test.browsers : [test.browser]))
        : [test.browser];
    if (browsers.length === 0) {
      notify('Select at least one browser', 'error');
      return;
    }

    const basePayload = {
      testId: test.id,
      testName: test.name,
      projectId: test.projectId,
      projectName: project?.name || 'Web Project',
      url: test.websiteUrl,
      executionMode: test.executionMode,
      engine: test.engine,
      aiAgentId: test.aiAgentId || state.preferences.selectedAiAgentId || 'builtin-llm',
      mcpServerId: test.mcpServerId,
      cliSkillId: test.cliSkillId || state.preferences.selectedCliSkillId || '',
      instructions: test.instructions,
      assertions: test.assertions || [],
      llmConfig: state.llmConfig,
      timeoutMs: test.timeoutMs || state.preferences.defaultTimeoutMs,
      maxRetries: test.maxRetries ?? state.preferences.maxRetries ?? 2,
      enableReaInspection: true,
    };

    let runs: { runId: string; run: WebRun }[] = [];
    if (browsers.length > 1) {
      try {
        const startRes = await fetch('/api/execute-web/start-parallel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...basePayload, browsers }),
        });
        const startData = await startRes.json();
        if (!startRes.ok) {
          if (startData.code === 'LLM_NOT_CONFIGURED') {
            showLlmRequiredPrompt(startData.error, `run "${test.name}"`);
            return;
          }
          const isGovernanceBlock =
            startData.code === 'GOVERNANCE_BLOCKED' ||
            startData.code === 'GOVERNANCE_HIGH_RISK_BLOCKED';
          notify(
            isGovernanceBlock ? 'Blocked by Data Governance' : 'Could not start parallel execution',
            'error',
            startData.error
          );
          return;
        }
        runs = (startData.runs || []) as { runId: string; run: WebRun }[];
      } catch {
        notify('Could not reach server for parallel execution', 'error');
        return;
      }
    } else {
      try {
        const startRes = await fetch('/api/execute-web/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...basePayload,
            browser: browsers[0],
            executionStrategy: test.executionStrategy || 'Individual',
          }),
        });
        const startData = await startRes.json();
        if (!startRes.ok) {
          if (startData.code === 'LLM_NOT_CONFIGURED') {
            showLlmRequiredPrompt(startData.error, `run "${test.name}"`);
            return;
          }
          const isGovernanceBlock =
            startData.code === 'GOVERNANCE_BLOCKED' ||
            startData.code === 'GOVERNANCE_HIGH_RISK_BLOCKED';
          notify(
            isGovernanceBlock ? 'Blocked by Data Governance' : `Could not start ${browsers[0]} run`,
            'error',
            startData.error
          );
          return;
        }
        runs = [startData as { runId: string; run: WebRun }];
      } catch {
        notify(`Could not reach server for ${browsers[0]} run`, 'error');
        return;
      }
    }

    if (runs.length === 0) return;

    const runIds = runs.map(({ runId }) => runId);
    setState((prev) => ({
      ...prev,
      webRuns: [...runs.map(({ run }) => run), ...prev.webRuns.filter((r) => !runIds.includes(r.id))],
      webTests: prev.webTests.map((t) =>
        t.id === test.id ? { ...t, lastStatus: 'Running' } : t
      ),
      webTestCases: (prev.webTestCases || []).map((tc) =>
        tc.id === test.id ? { ...tc, lastStatus: 'Running' } : tc
      ),
    }));
    setSelectedWebRunIds(runIds);
    setSelectedWebRunId(runIds.length > 1 ? null : runIds[0]);
    setExecutionTab('single');
    setView('execution');

    for (const { runId } of runs) {
      subscribeToWebRunStream(runId, {
        testName: test.name,
        updateTestStatus: true,
        notifyOnDone: true,
      });
    }
  };

  const handleRunWebBatch = async (
    testsOrIds: WebTest[] | string[],
    mode: BatchExecutionMode,
    concurrency: number,
    suiteName?: string,
    suiteOptions?: {
      suiteId?: string;
      useReaAnalysis?: boolean;
      browser?: WebTestSuite['browser'];
      browsers?: WebTestSuite['browsers'];
      browserMode?: WebTestSuite['browserMode'];
    }
  ) => {
    const baseTests: WebTest[] =
      typeof testsOrIds[0] === 'string'
        ? Array.from(new Set(testsOrIds as string[]))
            .map((id) => findRunnableWebTarget(id))
            .filter((t): t is WebTest => Boolean(t))
        : (testsOrIds as WebTest[]);

    const explicitBrowsers =
      suiteOptions?.browsers && suiteOptions.browsers.length > 0
        ? Array.from(new Set(suiteOptions.browsers))
        : suiteOptions?.browser
          ? [suiteOptions.browser]
          : undefined;

    const resolvedTests: WebTest[] = suiteOptions?.browserMode
      ? baseTests.map((t) => ({
          ...t,
          executionMode: suiteOptions.browserMode!,
        }))
      : baseTests;

    if (resolvedTests.length === 0) {
      notify('No web tests selected', 'warning', 'Select one or more tests to run.');
      return;
    }

    const isLocalOnly = state.governancePolicy?.mode === 'local-only';
    const promptBasedTest = resolvedTests.find((t) => String(t.instructions || '').trim().length > 0);
    if (!isLocalOnly && promptBasedTest && !isLlmConfigured(state.llmConfig)) {
      showLlmRequiredPrompt(
        `Suite "${suiteName || 'Selected tests'}" contains prompt-based test "${promptBasedTest.name}", which cannot run until an LLM provider and model are configured in Settings.`,
        `run "${suiteName || 'test suite'}"`
      );
      return;
    }

    try {
      const startRes = await fetch('/api/execute-web-batch/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          concurrency,
          name: suiteName,
          suiteId: suiteOptions?.suiteId,
          useReaAnalysis: suiteOptions?.useReaAnalysis ?? true,
          browsers: explicitBrowsers,
          browserMode: suiteOptions?.browserMode,
          tests: resolvedTests,
          llmConfig: state.llmConfig,
        }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) {
        if (startData.code === 'LLM_NOT_CONFIGURED') {
          showLlmRequiredPrompt(startData.error, `run "${suiteName || 'test suite'}"`);
          return;
        }
        const isGovernanceBlock =
          startData.code === 'GOVERNANCE_BLOCKED' ||
          startData.code === 'GOVERNANCE_HIGH_RISK_BLOCKED';
        notify(
          isGovernanceBlock ? 'Blocked by Data Governance' : 'Could not start suite execution',
          'error',
          startData.error
        );
        return;
      }

      const { batchId, batch } = startData as { batchId: string; batch: WebBatchRun };
      setState((prev) => ({
        ...prev,
        webBatchRuns: [batch, ...(prev.webBatchRuns || []).filter((b) => b.id !== batchId)],
      }));
      setSelectedWebBatchId(batchId);
      setExecutionTab('suite');
      setView('execution');

      const source = new EventSource(`/api/execute-web-batch/stream/${encodeURIComponent(batchId)}`);
      activeBatchStreamsRef.current.set(batchId, source);

      source.onmessage = async (event) => {
        try {
          const updatedBatch = JSON.parse(event.data) as WebBatchRun;
          setState((prev) => ({
            ...prev,
            webBatchRuns: (prev.webBatchRuns || []).map((b) =>
              b.id === batchId ? updatedBatch : b
            ),
          }));

          for (const item of updatedBatch.items || []) {
            if (item.runId && item.status === 'Running') {
              subscribeToWebRunStream(item.runId, {
                testName: item.testName,
                updateTestStatus: false,
                notifyOnDone: false,
              });
            }
          }

          if (updatedBatch.status !== 'Running') {
            try {
              const sRes = await fetch('/api/state');
              if (sRes.ok) {
                const latest: AppState = await sRes.json();
                setState((prev) => ({
                  ...prev,
                  webRuns: latest.webRuns || prev.webRuns,
                  webBatchRuns: latest.webBatchRuns || prev.webBatchRuns,
                  webTests: latest.webTests || prev.webTests,
                  webTestCases: latest.webTestCases || prev.webTestCases,
                  webSuites: latest.webSuites || prev.webSuites,
                }));
              }
            } catch {
              // ignore refresh error
            }
            notify(
              updatedBatch.status === 'Passed'
                ? 'Suite execution passed'
                : updatedBatch.status === 'Stopped'
                  ? 'Suite execution stopped'
                  : 'Suite execution finished with failures',
              updatedBatch.status === 'Passed'
                ? 'success'
                : updatedBatch.status === 'Stopped'
                  ? 'warning'
                  : 'error',
              `${updatedBatch.passedTests}/${updatedBatch.totalTests} tests passed (${updatedBatch.mode})`
            );
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };

      const closeBatchStream = () => {
        source.close();
        activeBatchStreamsRef.current.delete(batchId);
      };
      source.addEventListener('done', closeBatchStream);
      source.onerror = closeBatchStream;
    } catch {
      notify('Could not reach Testora batch runner', 'error');
    }
  };

  const handleInspectBatchRunItem = async (runId: string) => {
    setSelectedWebRunId(runId);
    setSelectedWebRunIds([runId]);
    setExecutionTab('single');
    setView('execution');
    if (!state.webRuns.some((r) => r.id === runId)) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`);
        if (res.ok) {
          const runData: WebRun = await res.json();
          setState((prev) => ({
            ...prev,
            webRuns: [runData, ...prev.webRuns.filter((r) => r.id !== runId)],
          }));
        }
      } catch {
        // ignore
      }
    }
  };

  const handleTestMcpConnection = async (server: McpServerConfig) => {
    try {
      const res = await fetch('/api/playwright/test-mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: server.command,
          args: server.args,
          env: server.env,
          timeoutMs: Math.max(25000, state.preferences.defaultTimeoutMs || 25000),
        }),
      });
      const data = await res.json();
      const nextStatus: McpServerConfig['status'] =
        data.status === 'Connected' ? 'Connected' : 'Connection Failed';
      persistState((prev) => ({
        ...prev,
        mcpServers: prev.mcpServers.map((s) =>
          s.id === server.id
            ? {
                ...s,
                status: nextStatus,
                lastCheckedAt: data.checkedAt || new Date().toISOString(),
                lastError: nextStatus === 'Connection Failed' ? data.detail : undefined,
                tools: nextStatus === 'Connected' ? data.tools || [] : [],
                serverInfo: data.serverInfo || null,
                protocolVersion: data.protocolVersion || null,
              }
            : s
        ),
      }));
      notify(
        `MCP Server ${nextStatus}`,
        nextStatus === 'Connected' ? 'success' : 'error',
        data.detail
      );
    } catch {
      notify('Could not reach Testora backend to test MCP server', 'error');
    }
  };

  const handleUploadCliSkill = async (payload: {
    name: string;
    filename: string;
    content: string;
  }) => {
    const res = await fetch('/api/playwright/skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      notify('Failed to upload skill', 'error', data.error);
      throw new Error(data.error || 'Upload failed');
    }
    persistState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, selectedCliSkillId: data.skill.id },
    }));
    await refreshPlaywrightStatus();
    notify('Custom CLI skill uploaded', 'success', data.skill.displayName);
  };

  const handleDeleteCliSkill = async (skillId: string) => {
    const res = await fetch(`/api/playwright/skills/${encodeURIComponent(skillId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      notify('Could not delete custom skill', 'error');
      return;
    }
    persistState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        selectedCliSkillId:
          prev.preferences.selectedCliSkillId === skillId ? '' : prev.preferences.selectedCliSkillId,
      },
    }));
    await refreshPlaywrightStatus();
    notify('Custom CLI skill deleted', 'info');
  };

  const handleDeleteCliSkills = async (skillIds: string[]) => {
    const res = await fetch('/api/playwright/skills/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: skillIds }),
    });
    if (!res.ok) {
      notify('Could not delete custom skill(s)', 'error');
      return;
    }
    const idSet = new Set(skillIds);
    persistState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        selectedCliSkillId: idSet.has(prev.preferences.selectedCliSkillId || '')
          ? ''
          : prev.preferences.selectedCliSkillId,
      },
    }));
    await refreshPlaywrightStatus();
    notify(`${skillIds.length} Custom CLI skill(s) deleted`, 'info');
  };

  /* ------------------------------- API HANDLERS ------------------------------ */

  const handleSaveApiProject = (values: {
    name: string;
    description: string;
    baseUrl: string;
    environment: ApiProject['environment'];
  }) => {
    const now = new Date().toISOString();
    if (editingApiProject) {
      persistState((prev) => ({
        ...prev,
        apiProjects: prev.apiProjects.map((p) =>
          p.id === editingApiProject.id ? { ...p, ...values, updatedAt: now } : p
        ),
      }));
      notify('API project updated', 'success', values.name);
      setEditingApiProject(null);
    } else {
      const created: ApiProject = {
        id: uid('aproj'),
        ...values,
        createdAt: now,
        updatedAt: now,
      };
      persistState((prev) => ({
        ...prev,
        apiProjects: [created, ...prev.apiProjects],
      }));
      setSelectedApiProjectId(created.id);
      notify('API project created', 'success', created.name);
    }
  };

  const handleDeleteApiProject = (projectId: string) => {
    handleDeleteApiProjects([projectId]);
  };

  const handleDeleteApiProjects = (projectIds: string[]) => {
    const idSet = new Set(projectIds);
    persistState((prev) => ({
      ...prev,
      apiProjects: prev.apiProjects.filter((p) => !idSet.has(p.id)),
      apiTests: prev.apiTests.filter((t) => !idSet.has(t.projectId)),
    }));
    if (selectedApiProjectId && idSet.has(selectedApiProjectId)) {
      setSelectedApiProjectId(null);
      setView('projects');
    }
    notify(`${projectIds.length} API project(s) deleted`, 'info');
  };

  const handleDeleteApiTests = (testIds: string[]) => {
    const idSet = new Set(testIds);
    persistState((prev) => ({
      ...prev,
      apiTests: prev.apiTests.filter((t) => !idSet.has(t.id)),
      apiCollections: prev.apiCollections.map((c) => ({
        ...c,
        testIds: c.testIds.filter((tid) => !idSet.has(tid)),
      })),
    }));
    setSelectedApiTestIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (selectedApiTestId && idSet.has(selectedApiTestId)) {
      setSelectedApiTestId(null);
    }
    notify(`${testIds.length} API test(s) deleted`, 'info');
  };

  const handleDeleteApiRuns = (runIds: string[]) => {
    const idSet = new Set(runIds);
    persistState((prev) => ({
      ...prev,
      apiRuns: prev.apiRuns.filter((r) => !idSet.has(r.id)),
    }));
    setSelectedApiHistoryRunIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (selectedApiRunId && idSet.has(selectedApiRunId)) {
      setSelectedApiRunId(null);
    }
    notify(`${runIds.length} API run(s) deleted`, 'info');
  };

  const handleSaveApiTest = (
    draft: Omit<ApiTest, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): ApiTest => {
    const now = new Date().toISOString();
    const existing = draft.id ? state.apiTests.find((t) => t.id === draft.id) : undefined;
    const saved: ApiTest = existing
      ? { ...existing, ...draft, updatedAt: now }
      : {
          ...draft,
          id: uid('atest'),
          createdAt: now,
          updatedAt: now,
        };

    persistState((prev) => {
      const exists = prev.apiTests.some((t) => t.id === saved.id);
      const nextCollections = prev.apiCollections.map((c) => {
        const has = c.testIds.includes(saved.id);
        if (saved.collectionId === c.id && !has) {
          return { ...c, testIds: [...c.testIds, saved.id], updatedAt: now };
        }
        if (saved.collectionId !== c.id && has) {
          return { ...c, testIds: c.testIds.filter((id) => id !== saved.id), updatedAt: now };
        }
        return c;
      });
      return {
        ...prev,
        apiTests: exists
          ? prev.apiTests.map((t) => (t.id === saved.id ? saved : t))
          : [saved, ...prev.apiTests],
        apiCollections: nextCollections,
        apiProjects: prev.apiProjects.map((p) =>
          p.id === saved.projectId ? { ...p, updatedAt: now } : p
        ),
      };
    });
    setSelectedApiTestId(saved.id);
    notify('API test saved', 'success', saved.name);
    return saved;
  };

  const handleStopApiRun = async (runId: string) => {
    try {
      await fetch(`/api/execute-api/stop/${encodeURIComponent(runId)}`, { method: 'POST' });
    } catch {
      // ignore
    }
  };

  const handleRunApiTest = async (
    test: ApiTest,
    environmentId?: string,
    navigateToExecution = true,
    onLiveRunUpdate?: (liveRun: ApiRun) => void
  ): Promise<ApiRun | null> => {
    const isLocalOnly = state.governancePolicy?.mode === 'local-only';
    const effectiveAgent = test.aiAgentId || state.preferences.selectedAiAgentId || 'builtin-llm';
    if (
      !isLocalOnly &&
      String(test.instructions || '').trim() &&
      !isLlmConfigured(state.llmConfig)
    ) {
      showLlmRequiredPrompt(
        `Cannot run "${test.name}" because LLM is not configured in Settings. Configure your AI provider and model (or switch Governance Mode to Local-Only).`,
        `run "${test.name}"`
      );
      return null;
    }

    const resolvedEnvId =
      environmentId !== undefined
        ? environmentId
        : state.activeApiEnvironmentId || state.apiEnvironments[0]?.id || '';
    const env = resolvedEnvId
      ? state.apiEnvironments.find((e) => e.id === resolvedEnvId) || null
      : null;

    try {
      const startRes = await fetch('/api/execute-api/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testId: test.id,
          name: test.name,
          projectId: test.projectId,
          environmentId: env?.id || '',
          method: test.method,
          endpoint: test.endpoint,
          url: test.endpoint,
          params: test.params,
          headers: test.headers,
          auth: test.auth,
          bodyType: test.bodyType,
          rawSubType: test.rawSubType,
          body: test.body,
          formData: test.formData,
          graphqlQuery: test.graphqlQuery,
          graphqlVariables: test.graphqlVariables,
          instructions: test.instructions,
          assertions: test.assertions || [],
          extractions: test.extractions || [],
          aiAgentId: effectiveAgent,
          llmConfig: state.llmConfig,
          timeoutMs: test.timeoutMs || state.preferences.defaultTimeoutMs,
          followRedirects: test.followRedirects ?? true,
          ignoreHttpsErrors: test.ignoreHttpsErrors ?? false,
        }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) {
        if (startData.code === 'LLM_NOT_CONFIGURED') {
          showLlmRequiredPrompt(startData.error, `run "${test.name}"`);
          return null;
        }
        notify(
          startData.code === 'GOVERNANCE_BLOCKED' ? 'Blocked by Data Governance' : 'API execution error',
          'error',
          startData.error || 'Invalid request configuration'
        );
        return null;
      }

      const { runId, run: initialRun } = startData as { runId: string; run: ApiRun };
      setState((prev) => ({
        ...prev,
        apiRuns: [initialRun, ...prev.apiRuns.filter((r) => r.id !== runId)].slice(0, 120),
        apiTests: prev.apiTests.map((t) => (t.id === test.id ? { ...t, lastStatus: 'Running' } : t)),
      }));
      setSelectedApiRunId(runId);
      onLiveRunUpdate?.(initialRun);
      if (navigateToExecution) {
        setView('execution');
      }

      return await new Promise<ApiRun | null>((resolve) => {
        let latestRun: ApiRun = initialRun;
        let settled = false;
        const source = new EventSource(`/api/execute-api/stream/${encodeURIComponent(runId)}`);
        activeApiStreamsRef.current.set(runId, source);

        const finish = (finalRun: ApiRun | null) => {
          if (settled) return;
          settled = true;
          source.close();
          activeApiStreamsRef.current.delete(runId);
          resolve(finalRun);
        };

        source.onmessage = async (event) => {
          try {
            const updatedRun = JSON.parse(event.data) as ApiRun;
            latestRun = updatedRun;
            onLiveRunUpdate?.(updatedRun);

            if (updatedRun.status !== 'Running') {
              setState((prev) => ({
                ...prev,
                apiRuns: [updatedRun, ...prev.apiRuns.filter((r) => r.id !== runId)].slice(0, 120),
                apiTests: prev.apiTests.map((t) =>
                  t.id === test.id
                    ? { ...t, lastStatus: updatedRun.status, lastExecutedAt: updatedRun.completedAt }
                    : t
                ),
              }));
              try {
                const sRes = await fetch('/api/state');
                if (sRes.ok) {
                  const latestState: AppState = await sRes.json();
                  setState((prev) => ({
                    ...prev,
                    credentialVault: latestState.credentialVault || prev.credentialVault,
                    apiRuns: latestState.apiRuns || prev.apiRuns,
                    apiTests: latestState.apiTests || prev.apiTests,
                  }));
                }
              } catch {
                // ignore refresh failure
              }
              notify(
                updatedRun.status === 'Passed'
                  ? 'API request passed'
                  : updatedRun.status === 'Stopped'
                    ? 'API request stopped'
                    : 'API request failed',
                updatedRun.status === 'Passed'
                  ? 'success'
                  : updatedRun.status === 'Stopped'
                    ? 'warning'
                    : 'error',
                `HTTP ${updatedRun.response?.statusCode || 'ERR'} · ${formatDuration(updatedRun.response?.durationMs || 0)}`
              );
              finish(updatedRun);
            } else {
              setState((prev) => ({
                ...prev,
                apiRuns: prev.apiRuns.some((r) => r.id === runId)
                  ? prev.apiRuns.map((r) => (r.id === runId ? updatedRun : r))
                  : [updatedRun, ...prev.apiRuns],
              }));
            }
          } catch {
            // ignore malformed SSE packet
          }
        };

        source.addEventListener('done', () => finish(latestRun));
        source.onerror = () => finish(latestRun);
      });
    } catch {
      notify('Could not reach Testora API runner', 'error');
      return null;
    }
  };

  const handleSaveApiChain = (
    draft: Omit<ApiChain, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): ApiChain => {
    const now = new Date().toISOString();
    const existing = draft.id ? (state.apiChains || []).find((c) => c.id === draft.id) : undefined;
    const saved: ApiChain = existing
      ? { ...existing, ...draft, updatedAt: now }
      : { ...draft, id: uid('achain'), createdAt: now, updatedAt: now };

    persistState((prev) => {
      const list = prev.apiChains || [];
      const exists = list.some((c) => c.id === saved.id);
      return {
        ...prev,
        apiChains: exists ? list.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...list],
      };
    });
    notify('API chain saved', 'success', saved.name);
    return saved;
  };

  const handleDeleteApiChain = (chainId: string) => {
    persistState((prev) => ({
      ...prev,
      apiChains: (prev.apiChains || []).filter((c) => c.id !== chainId),
    }));
    notify('API chain deleted', 'info');
  };

  const handleRunApiChain = async (chain: ApiChain): Promise<ApiChainRun | null> => {
    const isLocalOnly = state.governancePolicy?.mode === 'local-only';
    const chainHasPrompts =
      Boolean(String(chain.instructions || '').trim()) ||
      chain.steps.some((st) => {
        if (st.enabled === false) return false;
        const linked = state.apiTests.find((t) => t.id === st.testId);
        return Boolean(String(linked?.instructions || '').trim());
      });
    if (!isLocalOnly && chainHasPrompts && !isLlmConfigured(state.llmConfig)) {
      showLlmRequiredPrompt(
        `Cannot run "${chain.name}" because LLM is not configured in Settings. Configure your AI provider and model (or switch Governance Mode to Local-Only).`,
        `run "${chain.name}"`
      );
      return null;
    }

    try {
      const res = await fetch('/api/execute-api-chain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chain,
          environmentId: chain.environmentId || state.activeApiEnvironmentId || '',
          aiAgentId: chain.aiAgentId || state.preferences.selectedAiAgentId || 'builtin-llm',
          llmConfig: state.llmConfig,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (data.code === 'LLM_NOT_CONFIGURED') {
          showLlmRequiredPrompt(data.error, `run "${chain.name}"`);
          return null;
        }
        notify(
          data.code === 'GOVERNANCE_BLOCKED' ? 'Blocked by Data Governance' : 'API Chain failed',
          'error',
          data.error || 'Could not execute API chain'
        );
        return null;
      }

      const chainRun: ApiChainRun = data.chainRun;
      persistState((prev) => ({
        ...prev,
        credentialVault: Array.isArray(data.credentialVault)
          ? data.credentialVault
          : prev.credentialVault,
        apiChainRuns: [chainRun, ...(prev.apiChainRuns || [])],
        apiChains: (prev.apiChains || []).map((c) =>
          c.id === chain.id
            ? { ...c, lastStatus: chainRun.status, lastExecutedAt: chainRun.completedAt }
            : c
        ),
      }));
      notify(
        chainRun.status === 'Passed' ? 'API chain passed' : 'API chain failed',
        chainRun.status === 'Passed' ? 'success' : 'error',
        `${chainRun.steps.length} step(s) · ${formatDuration(chainRun.durationMs)}`
      );
      return chainRun;
    } catch {
      notify('Could not reach Testora API chain runner', 'error');
      return null;
    }
  };

  const handleDeleteApiChainRuns = (ids: string[]) => {
    const idSet = new Set(ids);
    persistState((prev) => ({
      ...prev,
      apiChainRuns: (prev.apiChainRuns || []).filter((r) => !idSet.has(r.id)),
    }));
    notify(`${ids.length} chain run(s) deleted`, 'info');
  };

  const handleRunCollectionAsChain = async (col: ApiCollection) => {
    const colTests = state.apiTests.filter(
      (t) => col.testIds.includes(t.id) || t.collectionId === col.id
    );
    if (colTests.length === 0) return;
    const tempChain: ApiChain = {
      id: `col_chain_${col.id}`,
      projectId: col.projectId,
      environmentId: state.activeApiEnvironmentId || state.apiEnvironments[0]?.id,
      name: `Collection: ${col.name}`,
      description: col.description,
      steps: colTests.map((t) => ({
        id: uid('cstep'),
        testId: t.id,
        enabled: true,
        delayMs: 0,
      })),
      aiAgentId: state.preferences.selectedAiAgentId || 'builtin-llm',
      stopOnFailure: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const run = await handleRunApiChain(tempChain);
    if (run) setView('api-chains');
  };

  const enhancePrompt = async (
    workspace: TestingApproach,
    prompt: string,
    url: string,
    method?: HttpMethod,
    agentId: AiAgentId = 'builtin-llm',
    webContext?: {
      engine?: string;
      mcpServerId?: string;
      cliSkillId?: string;
      browser?: string;
      executionMode?: string;
    }
  ): Promise<string> => {
    const isLocalOnly = state.governancePolicy?.mode === 'local-only';
    if (!isLocalOnly && !isLlmConfigured(state.llmConfig)) {
      showLlmRequiredPrompt(
        'Cannot enhance prompt with AI because LLM is not configured in Settings. Configure an AI provider and model first.',
        'enhance prompt with AI'
      );
      return prompt;
    }

    try {
      const res = await fetch('/api/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace,
          prompt,
          url,
          method,
          llmConfig: state.llmConfig,
          agentId,
          includeRea: true,
          ...(webContext || {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        notify(
          data.source === 'agent'
            ? `Processed by ${data.agentName || agentId}${data.llmModel ? ` (${data.llmModel})` : ''}`
            : data.source === 'llm'
              ? `Enhanced with ${data.model || 'LLM'}`
              : 'Prompt structured',
          'success'
        );
        return data.enhanced || prompt;
      }
      if (data.code === 'LLM_NOT_CONFIGURED') {
        showLlmRequiredPrompt(data.error, 'enhance prompt with AI');
        return prompt;
      }
      notify('AI Agent failed to process prompt', 'error', data.error || 'Unknown error');
    } catch {
      notify('Could not reach Testora backend to enhance prompt', 'error');
    }
    return prompt;
  };

  /* ------------------------------- BREADCRUMBS ------------------------------- */

  const breadcrumbs = useMemo(() => {
    const rootLabel = approach === 'web' ? 'Web Testing' : 'API Testing';
    const items: { label: string; onClick?: () => void }[] = [
      { label: rootLabel, onClick: () => setView('dashboard') },
    ];

    const viewLabels: Record<WorkspaceView, string> = {
      dashboard: 'Dashboard',
      projects: 'Projects',
      'project-detail': 'Project',
      tests: approach === 'web' ? 'Web Tests' : 'API Tests',
      'test-cases': 'Test Cases',
      'test-suites': 'Test Suites',
      'test-builder': approach === 'web' ? 'Web AI Test Builder' : 'API AI Test Builder',
      'api-chains': 'API Chains',
      'test-runs': 'Test Runs',
      execution: 'Execution',
      'playwright-mcp': 'Playwright MCP',
      'playwright-cli': 'Playwright CLI',
      collections: 'Collections',
      environments: 'Environments',
      reports: 'Reports',
      settings: 'Settings',
      help: 'Help & Documentation',
    };

    if (view === 'project-detail') {
      items.push({ label: 'Projects', onClick: () => setView('projects') });
      const projName =
        approach === 'web'
          ? state.webProjects.find((p) => p.id === selectedWebProjectId)?.name
          : state.apiProjects.find((p) => p.id === selectedApiProjectId)?.name;
      items.push({ label: projName || 'Project' });
    } else if (view !== 'dashboard') {
      items.push({ label: viewLabels[view] });
    } else {
      items.push({ label: 'Dashboard' });
    }

    return items;
  }, [approach, view, state.webProjects, state.apiProjects, selectedWebProjectId, selectedApiProjectId]);

  const navCounts = useMemo<Partial<Record<WorkspaceView, number>>>(() => {
    if (approach === 'web') {
      const totalWebRuns = state.webRuns.length + (state.webBatchRuns || []).length;
      return {
        projects: state.webProjects.length,
        tests: state.webTests.length,
        'test-cases': (state.webTestCases || []).length,
        'test-suites': (state.webSuites || []).length,
        'test-runs': totalWebRuns,
        'playwright-mcp': state.mcpServers.length,
        reports: totalWebRuns,
      };
    }
    const totalApiRuns = state.apiRuns.length + (state.apiChainRuns || []).length;
    return {
      projects: state.apiProjects.length,
      environments: state.apiEnvironments.length,
      collections: state.apiCollections.length,
      tests: state.apiTests.length,
      'api-chains': (state.apiChains || []).length,
      'test-runs': totalApiRuns,
      reports: totalApiRuns,
    };
  }, [
    approach,
    state.webProjects.length,
    state.webTests.length,
    state.webTestCases,
    state.webSuites,
    state.webRuns.length,
    state.webBatchRuns,
    state.mcpServers.length,
    state.apiProjects.length,
    state.apiEnvironments.length,
    state.apiCollections.length,
    state.apiTests.length,
    state.apiChains,
    state.apiRuns.length,
    state.apiChainRuns,
  ]);

  if (showApproachSelection) {
    return (
      <>
        <ApproachSelection onSelect={handleSelectApproach} />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const activeWebProject =
    state.webProjects.find((p) => p.id === selectedWebProjectId) || state.webProjects[0] || null;
  const activeWebTest = state.webTests.find((t) => t.id === selectedWebTestId) || null;
  const activeWebRun =
    state.webRuns.find((r) => r.id === selectedWebRunId) || state.webRuns[0] || null;
  const activeParallelRuns =
    selectedWebRunIds.length > 1
      ? selectedWebRunIds
          .map((runId) => state.webRuns.find((run) => run.id === runId))
          .filter((run): run is WebRun => run !== undefined)
      : [];
  const activeWebBatch =
    (state.webBatchRuns || []).find((b) => b.id === selectedWebBatchId) ||
    (state.webBatchRuns || [])[0] ||
    null;

  const activeApiProject =
    state.apiProjects.find((p) => p.id === selectedApiProjectId) || state.apiProjects[0] || null;
  const activeApiTest = state.apiTests.find((t) => t.id === selectedApiTestId) || null;
  const activeApiRun =
    state.apiRuns.find((r) => r.id === selectedApiRunId) || state.apiRuns[0] || null;

  return (
    <>
      <AppShell
        approach={approach}
        activeView={view}
        navCounts={navCounts}
        breadcrumbs={breadcrumbs}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onNavigate={(nextView) => {
          if (nextView === 'test-builder') {
            setSelectedWebTestId(null);
            setSelectedApiTestId(null);
            setWebBuilderInitialMode('direct');
          }
          setView(nextView);
        }}
        onSwitchApproach={handleSwitchApproach}
        onReturnToApproachSelection={() => setShowApproachSelection(true)}
        notifications={notifications}
        onMarkAllRead={() =>
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
        }
      >
        {loading ? (
          <DashboardSkeleton />
        ) : approach === 'web' ? (
          <>
            {view === 'dashboard' && (
              <WebDashboard
                projects={state.webProjects}
                tests={state.webTests}
                runs={state.webRuns}
                onCreateProject={() => {
                  setEditingWebProject(null);
                  setWebProjectModalOpen(true);
                }}
                onOpenProject={(id) => {
                  setSelectedWebProjectId(id);
                  setView('project-detail');
                }}
                onOpenRun={(id) => {
                  setSelectedWebRunId(id);
                  setSelectedWebRunIds([id]);
                  setView('execution');
                }}
                onCreateTest={() => {
                  setSelectedWebTestId(null);
                  setView('test-builder');
                }}
              />
            )}

            {view === 'projects' && (
              <WebProjectsView
                projects={state.webProjects}
                tests={state.webTests}
                runs={state.webRuns}
                searchQuery={searchQuery}
                compact={state.preferences.compactDensity}
                onCreateProject={() => {
                  setEditingWebProject(null);
                  setWebProjectModalOpen(true);
                }}
                onOpenProject={(id) => {
                  setSelectedWebProjectId(id);
                  setView('project-detail');
                }}
                onEditProject={(proj) => {
                  setEditingWebProject(proj);
                  setWebProjectModalOpen(true);
                }}
                onDeleteProject={handleDeleteWebProject}
                onDeleteProjects={handleDeleteWebProjects}
              />
            )}

            {view === 'project-detail' && activeWebProject && (
              <WebProjectDetail
                project={activeWebProject}
                tests={state.webTests}
                runs={state.webRuns}
                onCreateTest={(pid) => {
                  setSelectedWebProjectId(pid);
                  setSelectedWebTestId(null);
                  setView('test-builder');
                }}
                onOpenTest={(tid) => {
                  setSelectedWebTestId(tid);
                  setView('test-builder');
                }}
                onRunTest={handleRunWebTest}
                onRunBatch={handleRunWebBatch}
                onDeleteTest={(tid) => handleDeleteWebTests([tid])}
                onDeleteTests={handleDeleteWebTests}
                onDeleteRuns={handleDeleteWebRuns}
                onOpenRun={(rid) => {
                  setSelectedWebRunId(rid);
                  setSelectedWebRunIds([rid]);
                  setExecutionTab('single');
                  setView('execution');
                }}
                onUpdateProject={(updated) => {
                  persistState((prev) => ({
                    ...prev,
                    webProjects: prev.webProjects.map((p) => (p.id === updated.id ? updated : p)),
                  }));
                  notify('Project settings saved', 'success');
                }}
              />
            )}

            {view === 'tests' && (
              <div className="space-y-5 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-semibold text-[#111827]">Web Tests</h1>
                    <p className="text-[13px] text-[#64748B] mt-0.5">
                      Create tests with assertions and run them individually, sequentially, or in parallel.
                    </p>
                  </div>
                  <Button
                    onClick={() => {
                      if (state.webProjects.length === 0) {
                        setWebProjectModalOpen(true);
                      } else {
                        setSelectedWebTestId(null);
                        setView('test-builder');
                      }
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    {state.webProjects.length === 0 ? 'Create Project First' : 'Create Test'}
                  </Button>
                </div>

                {state.webTests.length === 0 ? (
                  <EmptyState
                    icon={Globe}
                    message="No web tests created yet."
                    actionLabel={state.webProjects.length === 0 ? 'Create Project' : 'Create Web Test'}
                    onAction={() => {
                      if (state.webProjects.length === 0) setWebProjectModalOpen(true);
                      else {
                        setSelectedWebTestId(null);
                        setView('test-builder');
                      }
                    }}
                  />
                ) : (
                  (() => {
                    const filteredTests = state.webTests.filter((t) =>
                      t.name.toLowerCase().includes(searchQuery.toLowerCase())
                    );
                    const chosenTests =
                      selectedWebTestIds.length > 0
                        ? filteredTests.filter((t) => selectedWebTestIds.includes(t.id))
                        : filteredTests;
                    return (
                      <div className="space-y-3">
                        {/* Parallel / One-by-One Execution Toolbar */}
                        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-xs text-[#64748B]">
                            <span className="font-medium text-[#111827]">
                              {selectedWebTestIds.length > 0
                                ? `${selectedWebTestIds.length} test(s) selected`
                                : `All ${filteredTests.length} test(s)`}
                            </span>
                            {selectedWebTestIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSelectedWebTestIds([])}
                                className="text-[#635BFF] hover:underline cursor-pointer"
                              >
                                Clear selection
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                              <span>Parallel Workers:</span>
                              <select
                                className="h-8 px-2 rounded-[8px] border border-[#E5E7EB] bg-white text-xs text-[#111827]"
                                value={batchConcurrency}
                                onChange={(e) => setBatchConcurrency(Number(e.target.value) || 3)}
                              >
                                <option value={2}>2</option>
                                <option value={3}>3</option>
                                <option value={4}>4</option>
                                <option value={5}>5</option>
                                <option value={8}>All (8)</option>
                              </select>
                            </label>
                            <Button
                              size="sm"
                              disabled={chosenTests.length === 0}
                              onClick={() =>
                                handleRunWebBatch(
                                  chosenTests,
                                  'parallel',
                                  batchConcurrency,
                                  `Parallel Suite (${chosenTests.length} tests)`
                                )
                              }
                            >
                              <Layers className="h-3.5 w-3.5" />
                              Run Parallel
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={chosenTests.length === 0}
                              onClick={() =>
                                handleRunWebBatch(
                                  chosenTests,
                                  'sequential',
                                  1,
                                  `Sequential Suite (${chosenTests.length} tests)`
                                )
                              }
                            >
                              <ListOrdered className="h-3.5 w-3.5" />
                              Run One by One
                            </Button>
                            {selectedWebTestIds.length > 0 && (
                              <Button
                                size="sm"
                                variant="danger"
                                data-has-confirm="true"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: `Delete ${selectedWebTestIds.length} Web Test(s)`,
                                    message: `Permanently delete ${selectedWebTestIds.length} selected web test(s)?`,
                                    confirmLabel: `Delete (${selectedWebTestIds.length})`,
                                    variant: 'danger',
                                  });
                                  if (!ok) return;
                                  handleDeleteWebTests(selectedWebTestIds);
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Delete Selected ({selectedWebTestIds.length})
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-[#E5E7EB] text-[11px] font-medium uppercase tracking-wider text-[#64748B] bg-[#F8FAFC]/60">
                                <th className="px-4 py-2.5 w-10">
                                  <input
                                    type="checkbox"
                                    aria-label="Select all web tests"
                                    checked={
                                      filteredTests.length > 0 &&
                                      filteredTests.every((t) => selectedWebTestIds.includes(t.id))
                                    }
                                    onChange={(e) =>
                                      setSelectedWebTestIds(
                                        e.target.checked ? filteredTests.map((t) => t.id) : []
                                      )
                                    }
                                    className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                                  />
                                </th>
                                <th className="px-4 py-2.5">Test Name</th>
                                <th className="px-4 py-2.5">Project</th>
                                <th className="px-4 py-2.5">Browser</th>
                                <th className="px-4 py-2.5">Assertions</th>
                                <th className="px-4 py-2.5">Engine</th>
                                <th className="px-4 py-2.5">Status</th>
                                <th className="px-4 py-2.5">Updated / Executed</th>
                                <th className="px-4 py-2.5 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
                              {filteredTests.map((t) => {
                                const proj = state.webProjects.find((p) => p.id === t.projectId);
                                const assertionCount = (t.assertions || []).filter((a) => a.enabled).length;
                                return (
                                  <tr key={t.id} className="hover:bg-[#F8FAFC]">
                                    <td className="px-4 py-3">
                                      <input
                                        type="checkbox"
                                        aria-label={`Select ${t.name}`}
                                        checked={selectedWebTestIds.includes(t.id)}
                                        onChange={(e) =>
                                          setSelectedWebTestIds((prev) =>
                                            e.target.checked
                                              ? [...prev, t.id]
                                              : prev.filter((id) => id !== t.id)
                                          )
                                        }
                                        className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                                      />
                                    </td>
                                    <td className="px-4 py-3 font-medium text-[#111827]">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedWebTestId(t.id);
                                          setView('test-builder');
                                        }}
                                        className="hover:text-[#635BFF] cursor-pointer text-left"
                                      >
                                        {t.name}
                                      </button>
                                    </td>
                                    <td className="px-4 py-3 text-[#64748B]">{proj?.name || '—'}</td>
                                    <td className="px-4 py-3 text-[#64748B]">
                                      {t.executionStrategy === 'Parallel' && t.browsers?.length
                                        ? `Parallel (${t.browsers.join(', ')})`
                                        : t.browser}{' '}
                                      · <span className="text-[11px]">{t.executionMode}</span>
                                    </td>
                                    <td className="px-4 py-3 text-[#64748B]">
                                      {assertionCount > 0 ? (
                                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#635BFF]">
                                          <ShieldCheck className="h-3.5 w-3.5" />
                                          {assertionCount}
                                        </span>
                                      ) : (
                                        <span className="text-xs text-[#94A3B8]">Inline</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-3 text-[#64748B]">
                                      {t.engine === 'playwright-mcp' ? 'Playwright MCP' : 'Playwright CLI'}
                                    </td>
                                    <td className="px-4 py-3">
                                      {t.lastStatus ? (
                                        <StatusBadge status={t.lastStatus} />
                                      ) : (
                                        <span className="text-xs text-[#94A3B8]">Not run</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-3">
                                      <LiveTimestamp iso={t.lastExecutedAt || t.updatedAt} />
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                      <div className="inline-flex items-center gap-1">
                                        <Button size="sm" variant="ghost" onClick={() => handleRunWebTest(t)}>
                                          <Play className="h-3.5 w-3.5" />
                                          Run
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() => {
                                            setSelectedWebTestId(t.id);
                                            setView('test-builder');
                                          }}
                                        >
                                          Edit
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          data-has-confirm="true"
                                          className="hover:text-[#EF4444]"
                                          onClick={async () => {
                                            const ok = await confirm({
                                              title: 'Delete Web Test',
                                              message: `Delete web test "${t.name}"?`,
                                              confirmLabel: 'Delete Test',
                                              variant: 'danger',
                                            });
                                            if (!ok) return;
                                            handleDeleteWebTests([t.id]);
                                          }}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {view === 'test-cases' && (
              <WebTestCasesView
                testCases={state.webTestCases || []}
                folders={state.webTestCaseFolders || []}
                projects={state.webProjects}
                runs={state.webRuns}
                batchRuns={state.webBatchRuns || []}
                defaultBrowser={state.preferences.defaultBrowser}
                defaultMode={state.preferences.defaultExecutionMode}
                searchQuery={searchQuery}
                llmConfig={state.llmConfig}
                governancePolicy={state.governancePolicy || DEFAULT_CLIENT_GOVERNANCE_POLICY}
                onConfigureLlm={() => setQuickLlmModalOpen(true)}
                onSaveTestCase={handleSaveWebTestCase}
                onDeleteTestCases={handleDeleteWebTestCases}
                onSaveFolder={handleSaveTestCaseFolder}
                onDeleteFolder={handleDeleteTestCaseFolder}
                onRunSingleTestCase={async (tc, chosenBrowser, chosenMode) => {
                  const runnable = savedTestCaseToRunnableWebTest({
                    ...tc,
                    browser: chosenBrowser,
                    browsers: [chosenBrowser],
                    executionStrategy: 'Individual',
                    executionMode: chosenMode,
                  });
                  await handleRunWebTest(runnable);
                }}
                onRunBatchTestCases={async (casesList, mode, browsers, executionMode, runLabel) => {
                  const runnableList = casesList.map((tc) =>
                    savedTestCaseToRunnableWebTest({
                      ...tc,
                      executionMode,
                    })
                  );
                  await handleRunWebBatch(
                    runnableList,
                    mode,
                    mode === 'sequential'
                      ? 1
                      : Math.min(Math.max(runnableList.length * browsers.length, 1), 6),
                    runLabel,
                    {
                      browsers,
                      browserMode: executionMode,
                      useReaAnalysis: true,
                    }
                  );
                }}
                onOpenRun={(runId) => {
                  setSelectedWebRunId(runId);
                  setSelectedWebRunIds([runId]);
                  setExecutionTab('single');
                  setView('execution');
                }}
                onViewReport={({ runId, batchId }) => {
                  if (runId) setSelectedWebRunId(runId);
                  if (batchId) setSelectedWebBatchId(batchId);
                  setView('reports');
                }}
                onOpenTestRuns={() => setView('test-runs')}
                onOpenReaGenerator={() => {
                  setSelectedWebTestId(null);
                  setWebBuilderInitialMode('generate');
                  setView('test-builder');
                }}
              />
            )}

            {view === 'test-suites' && (
              <WebTestSuitesView
                suites={state.webSuites || []}
                projects={state.webProjects}
                tests={state.webTests}
                testCases={state.webTestCases || []}
                folders={state.webTestCaseFolders || []}
                batchRuns={state.webBatchRuns || []}
                defaultBrowser={state.preferences.defaultBrowser}
                defaultMode={state.preferences.defaultExecutionMode}
                searchQuery={searchQuery}
                llmConfig={state.llmConfig}
                governancePolicy={state.governancePolicy || DEFAULT_CLIENT_GOVERNANCE_POLICY}
                onConfigureLlm={() => setQuickLlmModalOpen(true)}
                onSaveSuite={handleSaveWebSuite}
                onDeleteSuites={handleDeleteWebSuites}
                onRunSuite={(suite) => {
                  const activeBrowsers =
                    suite.runStrategy === 'standalone'
                      ? [suite.browser || state.preferences.defaultBrowser]
                      : suite.browsers && suite.browsers.length > 0
                        ? suite.browsers
                        : (['Chromium', 'Firefox', 'WebKit'] as const);
                  const mode = suite.runStrategy === 'sequential' ? 'sequential' : 'parallel';
                  const totalPlanned = suite.testIds.length * activeBrowsers.length;
                  return handleRunWebBatch(
                    suite.testIds,
                    mode,
                    mode === 'sequential' ? 1 : Math.min(Math.max(totalPlanned, 1), 6),
                    suite.name,
                    {
                      suiteId: suite.id,
                      useReaAnalysis: suite.useReaAnalysis ?? true,
                      browser: activeBrowsers[0],
                      browsers: [...activeBrowsers],
                      browserMode: suite.browserMode || state.preferences.defaultExecutionMode,
                    }
                  );
                }}
                onViewSuiteReport={(batchId) => {
                  setSelectedWebBatchId(batchId);
                  setView('reports');
                }}
                onCreateNewTest={() => {
                  setSelectedWebTestId(null);
                  setWebBuilderInitialMode('direct');
                  setView('test-builder');
                }}
                onNotify={notify}
              />
            )}

            {view === 'test-builder' && (
              <WebTestBuilder
                key={`${activeWebTest?.id || 'new-web-test'}-${webBuilderInitialMode}`}
                projects={state.webProjects}
                selectedProject={activeWebProject}
                test={activeWebTest}
                defaultBrowser={state.preferences.defaultBrowser}
                defaultMode={state.preferences.defaultExecutionMode}
                defaultTimeoutMs={state.preferences.defaultTimeoutMs}
                defaultMaxRetries={state.preferences.maxRetries ?? 2}
                selectedCliSkillId={state.preferences.selectedCliSkillId || ''}
                selectedAiAgentId={state.preferences.selectedAiAgentId || 'builtin-llm'}
                aiAgents={aiAgents}
                agentsLoading={agentsLoading}
                mcpServers={state.mcpServers}
                cliStatus={cliStatus}
                reaStatus={reaStatus}
                llmConfig={state.llmConfig}
                governancePolicy={state.governancePolicy || DEFAULT_CLIENT_GOVERNANCE_POLICY}
                credentialVault={state.credentialVault || []}
                onUpdateGovernancePolicy={handleUpdateGovernancePolicy}
                onSaveVaultEntry={handleSaveVaultEntry}
                onDeleteVaultEntry={handleDeleteVaultEntry}
                onSyncCredentialVault={handleSyncCredentialVault}
                onProtectPromptSecrets={handleProtectPromptSecrets}
                initialBuilderMode={webBuilderInitialMode}
                onConfigureLlm={() => setQuickLlmModalOpen(true)}
                onSaveTest={handleSaveWebTest}
                onSaveTestCases={handleSaveWebTestCasesBatch}
                folders={state.webTestCaseFolders || []}
                onSaveFolder={handleSaveTestCaseFolder}
                onOpenTestCases={() => setView('test-cases')}
                onRunTest={handleRunWebTest}
                onRunBatchTests={handleRunWebBatch}
                onRefreshRea={() => refreshReaStatus(true)}
                onConfigureMcp={() => setView('playwright-mcp')}
                onTestMcpConnection={handleTestMcpConnection}
                onConfigureCli={() => setView('playwright-cli')}
                onVerifyCli={() => refreshPlaywrightStatus(true)}
                onRefreshAgents={refreshAiAgents}
                onSelectAiAgent={(agentId) => {
                  persistState((prev) => ({
                    ...prev,
                    preferences: { ...prev.preferences, selectedAiAgentId: agentId },
                  }));
                }}
                onTestAgent={handleTestAiAgent}
                onEnhancePrompt={(prompt, url, agentId, context) =>
                  enhancePrompt('web', prompt, url, undefined, agentId, context)
                }
                onOpenProject={(pid) => {
                  setSelectedWebProjectId(pid);
                  setView('project-detail');
                }}
              />
            )}

            {view === 'test-runs' && (
              <WebTestRunsView
                runs={state.webRuns}
                batchRuns={state.webBatchRuns || []}
                tests={state.webTests}
                testCases={state.webTestCases || []}
                searchQuery={searchQuery}
                batchConcurrency={batchConcurrency}
                selectedBatchRunIds={selectedBatchRunIds}
                setSelectedBatchRunIds={setSelectedBatchRunIds}
                selectedHistoryWebRunIds={selectedHistoryWebRunIds}
                setSelectedHistoryWebRunIds={setSelectedHistoryWebRunIds}
                onOpenRun={(runId) => {
                  setSelectedWebRunId(runId);
                  setSelectedWebRunIds([runId]);
                  setExecutionTab('single');
                  setView('execution');
                }}
                onOpenBatch={(batchId) => {
                  setSelectedWebBatchId(batchId);
                  setExecutionTab('suite');
                  setView('execution');
                }}
                onViewReport={({ runId, batchId }) => {
                  if (runId) setSelectedWebRunId(runId);
                  if (batchId) setSelectedWebBatchId(batchId);
                  setView('reports');
                }}
                onRunAgain={(testId) => {
                  const target = findRunnableWebTarget(testId);
                  if (target) void handleRunWebTest(target);
                }}
                onRunAllParallel={() =>
                  handleRunWebBatch(
                    state.webTests,
                    'parallel',
                    batchConcurrency,
                    `Parallel All (${state.webTests.length} tests)`
                  )
                }
                onRunAllSequential={() =>
                  handleRunWebBatch(
                    state.webTests,
                    'sequential',
                    1,
                    `Sequential All (${state.webTests.length} tests)`
                  )
                }
                onDeleteRuns={handleDeleteWebRuns}
                onDeleteBatches={handleDeleteWebBatches}
                onOpenTestBuilder={() => {
                  setSelectedWebTestId(null);
                  setWebBuilderInitialMode('direct');
                  setView('test-builder');
                }}
                onOpenProjects={() => setWebProjectModalOpen(true)}
                hasProjects={state.webProjects.length > 0}
              />
            )}

            {view === 'execution' && (
              <div className="space-y-4">
                {((state.webBatchRuns || []).length > 0 || state.webRuns.length > 0) && (
                  <div className="inline-flex items-center bg-white border border-[#E5E7EB] rounded-[10px] p-0.5">
                    <button
                      type="button"
                      onClick={() => setExecutionTab('single')}
                      className={`px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                        executionTab === 'single'
                          ? 'bg-[#635BFF]/10 text-[#635BFF]'
                          : 'text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      Single Test Execution
                    </button>
                    <button
                      type="button"
                      onClick={() => setExecutionTab('suite')}
                      className={`px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                        executionTab === 'suite'
                          ? 'bg-[#635BFF]/10 text-[#635BFF]'
                          : 'text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      Parallel / Suite Monitor ({(state.webBatchRuns || []).length})
                    </button>
                  </div>
                )}

                {executionTab === 'suite' ? (
                  <WebBatchExecutionView
                    batch={activeWebBatch}
                    runs={state.webRuns}
                    onStopBatch={async (batchId) => {
                      const ok = await confirm({
                        title: 'Stop Suite Execution',
                        message: 'Stop all running tests in this suite execution?',
                        confirmLabel: 'Stop Suite',
                        variant: 'warning',
                      });
                      if (!ok) return;
                      fetch(`/api/execute-web-batch/stop/${encodeURIComponent(batchId)}`, {
                        method: 'POST',
                      }).catch(() => {});
                    }}
                    onStopItemRun={async (runId) => {
                      const ok = await confirm({
                        title: 'Stop Test Run',
                        message: 'Stop this running test worker?',
                        confirmLabel: 'Stop Test',
                        variant: 'warning',
                      });
                      if (!ok) return;
                      fetch(`/api/execute-web/stop/${encodeURIComponent(runId)}`, {
                        method: 'POST',
                      }).catch(() => {});
                    }}
                    onInspectRun={handleInspectBatchRunItem}
                    onViewSuiteReport={(batchId) => {
                      setSelectedWebBatchId(batchId);
                      setView('reports');
                    }}
                    onRerunBatch={(testIds, mode, concurrency, name, browsers, browserMode) =>
                      handleRunWebBatch(testIds, mode, concurrency, name, {
                        browsers,
                        browserMode,
                        useReaAnalysis: true,
                      })
                    }
                  />
                ) : activeParallelRuns.length > 1 && !selectedWebRunId ? (
                  <WebParallelExecutionView
                    runs={activeParallelRuns}
                    onStopRun={async (runId) => {
                      const ok = await confirm({
                        title: 'Stop Browser Run',
                        message: 'Stop this browser execution?',
                        confirmLabel: 'Stop',
                        variant: 'warning',
                      });
                      if (!ok) return;
                      fetch(`/api/execute-web/stop/${encodeURIComponent(runId)}`, {
                        method: 'POST',
                      }).catch(() => {});
                    }}
                    onStopAll={async (runIds) => {
                      const ok = await confirm({
                        title: 'Stop All Parallel Browsers',
                        message: `Stop all ${runIds.length} running browser execution(s)?`,
                        confirmLabel: 'Stop All',
                        variant: 'warning',
                      });
                      if (!ok) return;
                      fetch('/api/execute-web/stop-parallel', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ runIds }),
                      }).catch(() => {});
                    }}
                    onSelectRun={(runId) => {
                      setSelectedWebRunId(runId);
                    }}
                    onRunAgain={(testId) => {
                      const testToRun = findRunnableWebTarget(testId);
                      if (testToRun) void handleRunWebTest(testToRun);
                    }}
                    onViewReport={(runId) => {
                      setSelectedWebRunId(runId);
                      setView('reports');
                    }}
                  />
                ) : (
                  <WebExecutionView
                    run={activeWebRun}
                    onBackToParallel={
                      activeParallelRuns.length > 1 ? () => setSelectedWebRunId(null) : undefined
                    }
                    parallelCount={activeParallelRuns.length}
                    onStop={async () => {
                      if (!activeWebRun) return;
                      const ok = await confirm({
                        title: 'Stop Test Execution',
                        message: `Stop "${activeWebRun.testName}" execution now?`,
                        confirmLabel: 'Stop Execution',
                        variant: 'warning',
                      });
                      if (!ok) return;
                      fetch(`/api/execute-web/stop/${encodeURIComponent(activeWebRun.id)}`, {
                        method: 'POST',
                      }).catch(() => {});
                    }}
                    onRunAgain={(testId) => {
                      const t = findRunnableWebTarget(testId);
                      if (t) void handleRunWebTest(t);
                    }}
                    onViewReport={() => setView('reports')}
                  />
                )}
              </div>
            )}

            {view === 'playwright-mcp' && (
              <PlaywrightMcpView
                servers={state.mcpServers}
                onSaveServer={(draft) => {
                  const id = draft.id || uid('mcp');
                  persistState((prev) => {
                    const exists = prev.mcpServers.some((s) => s.id === id);
                    const nextServer: McpServerConfig = {
                      id,
                      name: draft.name,
                      command: draft.command,
                      args: draft.args,
                      env: draft.env,
                      status: 'Disconnected',
                    };
                    return {
                      ...prev,
                      mcpServers: exists
                        ? prev.mcpServers.map((s) => (s.id === id ? { ...s, ...nextServer } : s))
                        : [...prev.mcpServers, nextServer],
                    };
                  });
                  notify('MCP server saved', 'success', draft.name);
                }}
                onDeleteServer={(id) => {
                  persistState((prev) => ({
                    ...prev,
                    mcpServers: prev.mcpServers.filter((s) => s.id !== id),
                  }));
                  notify('MCP server deleted', 'info');
                }}
                onDeleteServers={(ids) => {
                  const idSet = new Set(ids);
                  persistState((prev) => ({
                    ...prev,
                    mcpServers: prev.mcpServers.filter((s) => !idSet.has(s.id)),
                  }));
                  notify(`${ids.length} MCP server(s) deleted`, 'info');
                }}
                onTestConnection={handleTestMcpConnection}
                onToggleConnect={async (server) => {
                  if (server.status === 'Connected') {
                    persistState((prev) => ({
                      ...prev,
                      mcpServers: prev.mcpServers.map((s) =>
                        s.id === server.id ? { ...s, status: 'Disconnected', tools: [] } : s
                      ),
                    }));
                    notify('MCP server disconnected', 'info', server.name);
                  } else {
                    await handleTestMcpConnection(server);
                  }
                }}
              />
            )}

            {view === 'playwright-cli' && (
              <PlaywrightCliView
                status={cliStatus}
                loading={cliLoading}
                selectedSkillId={state.preferences.selectedCliSkillId || ''}
                onSelectSkill={(skillId) => {
                  persistState((prev) => ({
                    ...prev,
                    preferences: { ...prev.preferences, selectedCliSkillId: skillId },
                  }));
                  notify('Default Playwright CLI skill updated', 'success');
                }}
                onUploadSkill={handleUploadCliSkill}
                onDeleteSkill={handleDeleteCliSkill}
                onDeleteSkills={handleDeleteCliSkills}
                onRefresh={() => refreshPlaywrightStatus(true)}
              />
            )}

            {view === 'reports' && (
              <WebReportsView
                runs={state.webRuns}
                batchRuns={state.webBatchRuns || []}
                selectedRunId={selectedWebRunId}
                selectedBatchId={selectedWebBatchId}
                onSelectRun={setSelectedWebRunId}
                onSelectBatch={setSelectedWebBatchId}
                onRunAgain={(testId) => {
                  const t = findRunnableWebTarget(testId);
                  if (t) void handleRunWebTest(t);
                }}
                onRetryFailed={(run) => {
                  const t = findRunnableWebTarget(run.testId);
                  if (t) void handleRunWebTest(t);
                }}
                onRerunBatch={(testIds, mode, concurrency, name, browsers, browserMode) =>
                  handleRunWebBatch(testIds, mode, concurrency, name, {
                    browsers,
                    browserMode,
                    useReaAnalysis: true,
                  })
                }
                onDeleteRuns={handleDeleteWebRuns}
                onDeleteBatches={handleDeleteWebBatches}
              />
            )}
          </>
        ) : (
          <>
            {view === 'dashboard' && (
              <ApiDashboard
                projects={state.apiProjects}
                environments={state.apiEnvironments}
                collections={state.apiCollections}
                tests={state.apiTests}
                chains={state.apiChains || []}
                runs={state.apiRuns}
                vaultCount={(state.credentialVault || []).length}
                cliStatus={cliStatus}
                cliLoading={cliLoading}
                onRefreshPlaywright={() => refreshPlaywrightStatus(true)}
                onCreateProject={() => {
                  setEditingApiProject(null);
                  setApiProjectModalOpen(true);
                }}
                onCreateTest={() => {
                  setSelectedApiTestId(null);
                  setView('test-builder');
                }}
                onNavigate={(nextView) => setView(nextView)}
                onOpenProject={(id) => {
                  setSelectedApiProjectId(id);
                  setView('project-detail');
                }}
                onOpenRun={(id) => {
                  setSelectedApiRunId(id);
                  setView('execution');
                }}
              />
            )}

            {view === 'projects' && (
              <ApiProjectsView
                projects={state.apiProjects}
                tests={state.apiTests}
                runs={state.apiRuns}
                searchQuery={searchQuery}
                compact={state.preferences.compactDensity}
                onCreateProject={() => {
                  setEditingApiProject(null);
                  setApiProjectModalOpen(true);
                }}
                onOpenProject={(id) => {
                  setSelectedApiProjectId(id);
                  setView('project-detail');
                }}
                onEditProject={(proj) => {
                  setEditingApiProject(proj);
                  setApiProjectModalOpen(true);
                }}
                onDeleteProject={handleDeleteApiProject}
                onDeleteProjects={handleDeleteApiProjects}
              />
            )}

            {view === 'project-detail' && activeApiProject && (
              <ApiProjectDetail
                project={activeApiProject}
                tests={state.apiTests}
                runs={state.apiRuns}
                onCreateTest={(pid) => {
                  setSelectedApiProjectId(pid);
                  setSelectedApiTestId(null);
                  setView('test-builder');
                }}
                onOpenTest={(tid) => {
                  setSelectedApiTestId(tid);
                  setView('test-builder');
                }}
                onRunTest={(t) => handleRunApiTest(t)}
                onDeleteTest={(tid) => handleDeleteApiTests([tid])}
                onDeleteTests={handleDeleteApiTests}
              />
            )}

            {view === 'tests' && (
              <div className="space-y-5 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-semibold text-[#111827]">API Tests</h1>
                    <p className="text-[13px] text-[#64748B] mt-0.5">
                      Build HTTP requests and validate responses with natural-language rules.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedApiTestIds.length > 0 && (
                      <Button
                        size="sm"
                        variant="danger"
                        data-has-confirm="true"
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Delete ${selectedApiTestIds.length} API Test(s)`,
                            message: `Delete ${selectedApiTestIds.length} selected API test(s)?`,
                            confirmLabel: `Delete (${selectedApiTestIds.length})`,
                            variant: 'danger',
                          });
                          if (!ok) return;
                          handleDeleteApiTests(selectedApiTestIds);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Selected ({selectedApiTestIds.length})
                      </Button>
                    )}
                    <Button
                      onClick={() => {
                        if (state.apiProjects.length === 0) setApiProjectModalOpen(true);
                        else {
                          setSelectedApiTestId(null);
                          setView('test-builder');
                        }
                      }}
                    >
                      <Plus className="h-4 w-4" />
                      {state.apiProjects.length === 0 ? 'Create Project First' : 'Create API Test'}
                    </Button>
                  </div>
                </div>

                {state.apiTests.length === 0 ? (
                  <EmptyState
                    icon={Braces}
                    message="No API tests created yet."
                    actionLabel={state.apiProjects.length === 0 ? 'Create Project' : 'Create API Test'}
                    onAction={() => {
                      if (state.apiProjects.length === 0) setApiProjectModalOpen(true);
                      else {
                        setSelectedApiTestId(null);
                        setView('test-builder');
                      }
                    }}
                  />
                ) : (
                  (() => {
                    const filteredApiTests = state.apiTests.filter(
                      (t) =>
                        t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        t.endpoint.toLowerCase().includes(searchQuery.toLowerCase())
                    );
                    return (
                      <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[#E5E7EB] text-[11px] font-medium uppercase tracking-wider text-[#64748B] bg-[#F8FAFC]/60">
                              <th className="px-4 py-2.5 w-10">
                                <input
                                  type="checkbox"
                                  aria-label="Select all API tests"
                                  checked={
                                    filteredApiTests.length > 0 &&
                                    filteredApiTests.every((t) => selectedApiTestIds.includes(t.id))
                                  }
                                  onChange={(e) =>
                                    setSelectedApiTestIds(
                                      e.target.checked ? filteredApiTests.map((t) => t.id) : []
                                    )
                                  }
                                  className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                                />
                              </th>
                              <th className="px-4 py-2.5">Test Name</th>
                              <th className="px-4 py-2.5">Method</th>
                              <th className="px-4 py-2.5">Endpoint</th>
                              <th className="px-4 py-2.5">Status</th>
                              <th className="px-4 py-2.5">Updated / Executed</th>
                              <th className="px-4 py-2.5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
                            {filteredApiTests.map((t) => (
                              <tr key={t.id} className="hover:bg-[#F8FAFC]">
                                <td className="px-4 py-3">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${t.name}`}
                                    checked={selectedApiTestIds.includes(t.id)}
                                    onChange={(e) =>
                                      setSelectedApiTestIds((prev) =>
                                        e.target.checked
                                          ? [...prev, t.id]
                                          : prev.filter((id) => id !== t.id)
                                      )
                                    }
                                    className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                                  />
                                </td>
                                <td className="px-4 py-3 font-medium text-[#111827]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedApiTestId(t.id);
                                      setView('test-builder');
                                    }}
                                    className="hover:text-[#635BFF] cursor-pointer text-left"
                                  >
                                    {t.name}
                                  </button>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs font-semibold text-[#3B82F6]">
                                  {t.method}
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-[#64748B] max-w-xs truncate">
                                  {t.endpoint}
                                </td>
                                <td className="px-4 py-3">
                                  {t.lastStatus ? (
                                    <StatusBadge status={t.lastStatus} />
                                  ) : (
                                    <span className="text-xs text-[#94A3B8]">Not run</span>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <LiveTimestamp iso={t.lastExecutedAt || t.updatedAt} />
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => handleRunApiTest(t)}
                                    >
                                      <Play className="h-3.5 w-3.5" />
                                      Run
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setSelectedApiTestId(t.id);
                                        setView('test-builder');
                                      }}
                                    >
                                      Edit
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      data-has-confirm="true"
                                      className="hover:text-[#EF4444]"
                                      onClick={async () => {
                                        const ok = await confirm({
                                          title: 'Delete API Test',
                                          message: `Delete API test "${t.name}"?`,
                                          confirmLabel: 'Delete Test',
                                          variant: 'danger',
                                        });
                                        if (!ok) return;
                                        handleDeleteApiTests([t.id]);
                                      }}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {view === 'test-suites' && (
              <WebTestSuitesView
                suites={state.webSuites || []}
                projects={state.webProjects}
                tests={state.webTests}
                testCases={state.webTestCases || []}
                folders={state.webTestCaseFolders || []}
                batchRuns={state.webBatchRuns || []}
                defaultBrowser={state.preferences.defaultBrowser}
                defaultMode={state.preferences.defaultExecutionMode}
                searchQuery={searchQuery}
                llmConfig={state.llmConfig}
                governancePolicy={state.governancePolicy || DEFAULT_CLIENT_GOVERNANCE_POLICY}
                onConfigureLlm={() => setQuickLlmModalOpen(true)}
                onSaveSuite={handleSaveWebSuite}
                onDeleteSuites={handleDeleteWebSuites}
                onRunSuite={(suite) => {
                  const activeBrowsers =
                    suite.runStrategy === 'standalone'
                      ? [suite.browser || state.preferences.defaultBrowser]
                      : suite.browsers && suite.browsers.length > 0
                        ? suite.browsers
                        : (['Chromium', 'Firefox', 'WebKit'] as const);
                  const mode = suite.runStrategy === 'sequential' ? 'sequential' : 'parallel';
                  const totalPlanned = suite.testIds.length * activeBrowsers.length;
                  return handleRunWebBatch(
                    suite.testIds,
                    mode,
                    mode === 'sequential' ? 1 : Math.min(Math.max(totalPlanned, 1), 6),
                    suite.name,
                    {
                      suiteId: suite.id,
                      useReaAnalysis: suite.useReaAnalysis ?? true,
                      browser: activeBrowsers[0],
                      browsers: [...activeBrowsers],
                      browserMode: suite.browserMode || state.preferences.defaultExecutionMode,
                    }
                  );
                }}
                onViewSuiteReport={(batchId) => {
                  setSelectedWebBatchId(batchId);
                  setView('reports');
                }}
                onCreateNewTest={() => {
                  setSelectedWebTestId(null);
                  setView('test-builder');
                }}
                onNotify={notify}
              />
            )}

            {view === 'test-builder' && (
              <ApiTestBuilder
                key={activeApiTest?.id || 'new-api-test'}
                projects={state.apiProjects}
                collections={state.apiCollections}
                environments={state.apiEnvironments}
                activeEnvironmentId={state.activeApiEnvironmentId || ''}
                onSelectEnvironment={(envId) =>
                  persistState((prev) => ({ ...prev, activeApiEnvironmentId: envId }))
                }
                selectedProject={activeApiProject}
                test={activeApiTest}
                aiAgents={aiAgents}
                agentsLoading={agentsLoading}
                selectedAiAgentId={state.preferences.selectedAiAgentId || 'builtin-llm'}
                reaStatus={reaStatus}
                llmConfig={state.llmConfig}
                governancePolicy={state.governancePolicy || DEFAULT_CLIENT_GOVERNANCE_POLICY}
                credentialVault={state.credentialVault || []}
                cliStatus={cliStatus}
                cliLoading={cliLoading}
                onRefreshPlaywright={() => refreshPlaywrightStatus(true)}
                onConfigureLlm={() => setQuickLlmModalOpen(true)}
                onNotifyLlmRequired={(message, actionLabel) =>
                  showLlmRequiredPrompt(message, actionLabel)
                }
                onSaveTest={handleSaveApiTest}
                onRunTest={(t, envId, onLive) => handleRunApiTest(t, envId, false, onLive)}
                onStopRun={(runId) => void handleStopApiRun(runId)}
                onEnhancePrompt={(prompt, url, method, agentId) =>
                  enhancePrompt('api', prompt, url, method, agentId)
                }
                onSelectAiAgent={(agentId) => {
                  persistState((prev) => ({
                    ...prev,
                    preferences: { ...prev.preferences, selectedAiAgentId: agentId },
                  }));
                }}
                onRefreshAgents={refreshAiAgents}
                onTestAgent={handleTestAiAgent}
                onUpdateGovernancePolicy={handleUpdateGovernancePolicy}
                onSaveVaultEntry={handleSaveVaultEntry}
                onDeleteVaultEntry={handleDeleteVaultEntry}
                onProtectPromptSecrets={handleProtectPromptSecrets}
                onOpenProject={(pid) => {
                  setSelectedApiProjectId(pid);
                  setView('project-detail');
                }}
                onOpenRunDetail={(rid) => {
                  setSelectedApiRunId(rid);
                  setView('execution');
                }}
              />
            )}

            {view === 'api-chains' && (
              <ApiChainsView
                chains={state.apiChains || []}
                chainRuns={state.apiChainRuns || []}
                projects={state.apiProjects}
                tests={state.apiTests}
                environments={state.apiEnvironments}
                activeEnvironmentId={state.activeApiEnvironmentId || ''}
                aiAgents={aiAgents}
                agentsLoading={agentsLoading}
                selectedAiAgentId={state.preferences.selectedAiAgentId || 'builtin-llm'}
                llmConfig={state.llmConfig}
                governancePolicy={state.governancePolicy || DEFAULT_CLIENT_GOVERNANCE_POLICY}
                credentialVault={state.credentialVault || []}
                cliStatus={cliStatus}
                cliLoading={cliLoading}
                onRefreshPlaywright={() => refreshPlaywrightStatus(true)}
                onSaveChain={handleSaveApiChain}
                onDeleteChain={handleDeleteApiChain}
                onRunChain={handleRunApiChain}
                onDeleteChainRuns={handleDeleteApiChainRuns}
                onSelectAiAgent={(agentId) => {
                  persistState((prev) => ({
                    ...prev,
                    preferences: { ...prev.preferences, selectedAiAgentId: agentId },
                  }));
                }}
                onRefreshAgents={refreshAiAgents}
                onTestAgent={handleTestAiAgent}
                onUpdateGovernancePolicy={handleUpdateGovernancePolicy}
                onSaveVaultEntry={handleSaveVaultEntry}
                onDeleteVaultEntry={handleDeleteVaultEntry}
                onOpenTestBuilder={(tid) => {
                  setSelectedApiTestId(tid || null);
                  setView('test-builder');
                }}
                onConfigureLlm={() => setQuickLlmModalOpen(true)}
              />
            )}

            {view === 'collections' && (
              <ApiCollectionsView
                collections={state.apiCollections}
                projects={state.apiProjects}
                tests={state.apiTests}
                onSaveCollection={(draft) => {
                  const now = new Date().toISOString();
                  const id = draft.id || uid('col');
                  const testIdSet = new Set(draft.testIds);
                  persistState((prev) => {
                    const exists = prev.apiCollections.some((c) => c.id === id);
                    const nextCol: ApiCollection = {
                      id,
                      projectId: draft.projectId,
                      name: draft.name,
                      description: draft.description,
                      testIds: draft.testIds,
                      createdAt: now,
                      updatedAt: now,
                    };
                    return {
                      ...prev,
                      apiCollections: exists
                        ? prev.apiCollections.map((c) =>
                            c.id === id ? { ...c, ...draft, updatedAt: now } : c
                          )
                        : [...prev.apiCollections, nextCol],
                      apiTests: prev.apiTests.map((t) => {
                        if (testIdSet.has(t.id)) return { ...t, collectionId: id };
                        if (t.collectionId === id && !testIdSet.has(t.id)) {
                          return { ...t, collectionId: undefined };
                        }
                        return t;
                      }),
                    };
                  });
                  notify('Collection saved', 'success', draft.name);
                }}
                onDeleteCollection={(id) => {
                  persistState((prev) => ({
                    ...prev,
                    apiCollections: prev.apiCollections.filter((c) => c.id !== id),
                    apiTests: prev.apiTests.map((t) =>
                      t.collectionId === id ? { ...t, collectionId: undefined } : t
                    ),
                  }));
                  notify('Collection deleted', 'info');
                }}
                onDeleteCollections={(ids) => {
                  const idSet = new Set(ids);
                  persistState((prev) => ({
                    ...prev,
                    apiCollections: prev.apiCollections.filter((c) => !idSet.has(c.id)),
                    apiTests: prev.apiTests.map((t) =>
                      t.collectionId && idSet.has(t.collectionId)
                        ? { ...t, collectionId: undefined }
                        : t
                    ),
                  }));
                  notify(`${ids.length} Collection(s) deleted`, 'info');
                }}
                onOpenTest={(tid) => {
                  setSelectedApiTestId(tid);
                  setView('test-builder');
                }}
                onRunTest={(t) => handleRunApiTest(t)}
                onRunCollection={(col) => void handleRunCollectionAsChain(col)}
              />
            )}

            {view === 'environments' && (
              <ApiEnvironmentsView
                environments={state.apiEnvironments}
                activeEnvironmentId={state.activeApiEnvironmentId || ''}
                onSetActiveEnvironment={(id) => {
                  persistState((prev) => ({ ...prev, activeApiEnvironmentId: id }));
                  notify('Active API environment updated', 'success');
                }}
                onSaveEnvironment={(draft) => {
                  const now = new Date().toISOString();
                  const id = draft.id || uid('env');
                  persistState((prev) => {
                    const exists = prev.apiEnvironments.some((e) => e.id === id);
                    const nextEnv: ApiEnvironment = {
                      id,
                      name: draft.name,
                      baseUrl: draft.baseUrl,
                      variables: draft.variables,
                      createdAt: now,
                      updatedAt: now,
                    };
                    return {
                      ...prev,
                      apiEnvironments: exists
                        ? prev.apiEnvironments.map((e) =>
                            e.id === id ? { ...e, ...draft, updatedAt: now } : e
                          )
                        : [...prev.apiEnvironments, nextEnv],
                    };
                  });
                  notify('Environment saved', 'success', draft.name);
                }}
                onDeleteEnvironment={(id) => {
                  persistState((prev) => ({
                    ...prev,
                    apiEnvironments: prev.apiEnvironments.filter((e) => e.id !== id),
                  }));
                  notify('Environment deleted', 'info');
                }}
                onDeleteEnvironments={(ids) => {
                  const idSet = new Set(ids);
                  persistState((prev) => ({
                    ...prev,
                    apiEnvironments: prev.apiEnvironments.filter((e) => !idSet.has(e.id)),
                  }));
                  notify(`${ids.length} Environment(s) deleted`, 'info');
                }}
              />
            )}

            {view === 'test-runs' && (
              <div className="space-y-5 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {state.apiRuns.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label="Select all API runs"
                        checked={
                          state.apiRuns.length > 0 &&
                          state.apiRuns.every((r) => selectedApiHistoryRunIds.includes(r.id))
                        }
                        onChange={(e) =>
                          setSelectedApiHistoryRunIds(
                            e.target.checked ? state.apiRuns.map((r) => r.id) : []
                          )
                        }
                        className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                      />
                    )}
                    <h1 className="text-xl font-semibold text-[#111827]">
                      API Test Runs ({state.apiRuns.length})
                    </h1>
                  </div>
                  {selectedApiHistoryRunIds.length > 0 && (
                    <Button
                      size="sm"
                      variant="danger"
                      data-has-confirm="true"
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Delete ${selectedApiHistoryRunIds.length} API Run(s)`,
                          message: `Delete ${selectedApiHistoryRunIds.length} selected API run(s)?`,
                          confirmLabel: `Delete (${selectedApiHistoryRunIds.length})`,
                          variant: 'danger',
                        });
                        if (!ok) return;
                        handleDeleteApiRuns(selectedApiHistoryRunIds);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Selected ({selectedApiHistoryRunIds.length})
                    </Button>
                  )}
                </div>
                {state.apiRuns.length === 0 ? (
                  <EmptyState
                    icon={PlayCircle}
                    message="No API test runs recorded yet."
                    actionLabel={state.apiTests.length > 0 ? 'Open Test Builder' : 'Create Project'}
                    onAction={() =>
                      state.apiTests.length > 0 ? setView('test-builder') : setApiProjectModalOpen(true)
                    }
                  />
                ) : (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
                    {state.apiRuns.map((run) => (
                      <div
                        key={run.id}
                        className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            aria-label={`Select API run ${run.testName}`}
                            checked={selectedApiHistoryRunIds.includes(run.id)}
                            onChange={(e) =>
                              setSelectedApiHistoryRunIds((prev) =>
                                e.target.checked
                                  ? [...prev, run.id]
                                  : prev.filter((id) => id !== run.id)
                              )
                            }
                            className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedApiRunId(run.id);
                              setView('execution');
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <p className="text-[13px] font-semibold text-[#111827] truncate">
                              <span className="font-mono text-xs text-[#3B82F6] mr-1.5">
                                {run.request.method}
                              </span>
                              {run.testName}
                            </p>
                            <p className="text-xs text-[#64748B] truncate font-mono mt-0.5">
                              {run.request.url}
                            </p>
                            <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1">
                              <span>Project: {run.projectName}</span>
                              <span>
                                HTTP {run.response.statusCode || 'ERR'} ·{' '}
                                {formatDuration(run.response.durationMs)}
                              </span>
                              <span>
                                Assertions: {run.assertions.filter((a) => a.passed).length}/
                                {run.assertions.length}
                              </span>
                              <LiveTimestamp iso={run.startedAt} prefix="Started:" />
                              {run.completedAt && (
                                <span title={formatDateTime(run.completedAt)}>
                                  · Completed: {formatDateTime(run.completedAt)}
                                </span>
                              )}
                            </p>
                            {run.error && (
                              <p className="text-[11px] text-[#DC2626] truncate mt-0.5">
                                {run.error}
                              </p>
                            )}
                          </button>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge status={run.status} />
                          <Button
                            size="sm"
                            variant="ghost"
                            data-has-confirm="true"
                            className="hover:text-[#EF4444]"
                            onClick={async () => {
                              const ok = await confirm({
                                title: 'Delete API Run',
                                message: `Delete API run "${run.testName}"?`,
                                confirmLabel: 'Delete',
                                variant: 'danger',
                              });
                              if (!ok) return;
                              handleDeleteApiRuns([run.id]);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {view === 'execution' && (
              <ApiExecutionView
                run={activeApiRun}
                onStop={() => activeApiRun && void handleStopApiRun(activeApiRun.id)}
                onRunAgain={(testId) => {
                  const t = state.apiTests.find((x) => x.id === testId);
                  if (t) void handleRunApiTest(t);
                }}
                onViewReports={() => setView('reports')}
              />
            )}

            {view === 'reports' && (
              <ApiReportsView
                runs={state.apiRuns}
                chainRuns={state.apiChainRuns || []}
                selectedRunId={selectedApiRunId}
                onSelectRun={(id) => setSelectedApiRunId(id)}
                onOpenRun={(id) => {
                  setSelectedApiRunId(id);
                  setView('execution');
                }}
                onRunAgain={(testId) => {
                  const t = state.apiTests.find((x) => x.id === testId);
                  if (t) void handleRunApiTest(t);
                }}
                onDeleteRuns={handleDeleteApiRuns}
                onDeleteChainRuns={handleDeleteApiChainRuns}
              />
            )}
          </>
        )}

        {!loading && view === 'settings' && (
          <SettingsView
            llmConfig={state.llmConfig}
            onUpdateLlm={(nextLlm: LlmConfig) => {
              persistState((prev) => ({ ...prev, llmConfig: nextLlm }));
            }}
            governancePolicy={state.governancePolicy || DEFAULT_CLIENT_GOVERNANCE_POLICY}
            credentialVault={state.credentialVault || []}
            onUpdateGovernancePolicy={handleUpdateGovernancePolicy}
            onSaveVaultEntry={handleSaveVaultEntry}
            onDeleteVaultEntry={handleDeleteVaultEntry}
            preferences={state.preferences}
            onUpdate={(nextPrefs: AppPreferences) => {
              persistState((prev) => ({ ...prev, preferences: nextPrefs }));
              notify('Preferences saved', 'success');
            }}
            onNotify={notify}
            onResetWorkspace={() => {
              setState(INITIAL_STATE);
              try {
                localStorage.removeItem('testora_state_v1');
              } catch {
                // ignore
              }
              fetch('/api/state/reset', { method: 'POST' }).catch(() => {});
              notify('Workspace data cleared', 'info');
            }}
          />
        )}

        {!loading && view === 'help' && <HelpView approach={approach} />}
      </AppShell>

      <WebProjectModal
        open={webProjectModalOpen}
        onClose={() => {
          setWebProjectModalOpen(false);
          setEditingWebProject(null);
        }}
        initial={editingWebProject}
        onSave={handleSaveWebProject}
      />

      <ApiProjectModal
        open={apiProjectModalOpen}
        onClose={() => {
          setApiProjectModalOpen(false);
          setEditingApiProject(null);
        }}
        initial={editingApiProject}
        onSave={handleSaveApiProject}
      />

      <LlmRequiredDialog
        open={llmRequiredDialog.open}
        message={llmRequiredDialog.message}
        actionLabel={llmRequiredDialog.actionLabel}
        onClose={() => setLlmRequiredDialog((prev) => ({ ...prev, open: false }))}
        onConfigureNow={() => {
          setLlmRequiredDialog((prev) => ({ ...prev, open: false }));
          setQuickLlmModalOpen(true);
        }}
        onOpenSettings={() => {
          setLlmRequiredDialog((prev) => ({ ...prev, open: false }));
          setView('settings');
        }}
      />

      <QuickLlmConfigModal
        open={quickLlmModalOpen}
        config={state.llmConfig}
        onClose={() => setQuickLlmModalOpen(false)}
        onSave={(nextLlm: LlmConfig) => {
          persistState((prev) => ({ ...prev, llmConfig: nextLlm }));
        }}
        onNotify={notify}
        onOpenFullSettings={() => {
          setQuickLlmModalOpen(false);
          setView('settings');
        }}
      />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
};

export const App: React.FC = () => (
  <InteractionFeedbackProvider activeViewLabel="Testora">
    <AppContent />
  </InteractionFeedbackProvider>
);

export default App;
