import React, { useMemo, useState } from 'react';
import {
  Plus,
  FolderKanban,
  Braces,
  Pencil,
  Trash2,
  ExternalLink,
  Play,
  Search,
  CheckCircle2,
  ArrowRight,
  KeyRound,
  Layers,
  Link2,
} from 'lucide-react';
import {
  ApiChain,
  ApiCollection,
  ApiEnvironment,
  ApiProject,
  ApiRun,
  ApiTest,
  EnvironmentType,
  PlaywrightCliStatus,
  WorkspaceView,
} from '../../types';
import { PlaywrightApiBadge } from './PlaywrightApiBadge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { ActivityChart } from '../ui/ActivityChart';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { formatDuration } from '../../utils/helpers';

/* -------------------------------------------------------------------------- */
/*                               API DASHBOARD                                */
/* -------------------------------------------------------------------------- */

interface ApiDashboardProps {
  projects: ApiProject[];
  environments?: ApiEnvironment[];
  collections?: ApiCollection[];
  tests: ApiTest[];
  chains?: ApiChain[];
  runs: ApiRun[];
  vaultCount?: number;
  cliStatus?: PlaywrightCliStatus | null;
  cliLoading?: boolean;
  onRefreshPlaywright?: () => Promise<void> | void;
  onCreateProject: () => void;
  onCreateTest: () => void;
  onNavigate?: (view: WorkspaceView) => void;
  onOpenProject: (id: string) => void;
  onOpenRun: (id: string) => void;
}

export const ApiDashboard: React.FC<ApiDashboardProps> = ({
  projects,
  environments = [],
  collections = [],
  tests,
  chains = [],
  runs,
  vaultCount = 0,
  cliStatus = null,
  cliLoading = false,
  onRefreshPlaywright,
  onCreateProject,
  onCreateTest,
  onNavigate,
  onOpenProject,
  onOpenRun,
}) => {
  const passedRequests = runs.filter((r) => r.status === 'Passed').length;
  const failedRequests = runs.filter((r) => r.status === 'Failed').length;

  const activityPoints = useMemo(() => {
    const recent = runs.slice(0, 7).reverse();
    return recent.map((r, i) => ({
      label: `#${i + 1}`,
      passed: r.status === 'Passed' ? 1 : 0,
      failed: r.status === 'Failed' ? 1 : 0,
    }));
  }, [runs]);

  const workflowSteps = [
    {
      step: 1,
      title: 'Create Project',
      detail: projects.length > 0 ? `${projects.length} project(s) ready` : 'Define service & base URL',
      done: projects.length > 0,
      icon: FolderKanban,
      onClick: () => (projects.length > 0 && onNavigate ? onNavigate('projects') : onCreateProject()),
    },
    {
      step: 2,
      title: 'Environments & Secrets',
      detail:
        environments.length > 0 || vaultCount > 0
          ? `${environments.length} env(s) · ${vaultCount} vault secret(s)`
          : 'Set {{BASE_URL}} & encrypted secrets',
      done: environments.length > 0 || vaultCount > 0,
      icon: KeyRound,
      onClick: () => onNavigate?.('environments'),
    },
    {
      step: 3,
      title: 'Organize Collections',
      detail: collections.length > 0 ? `${collections.length} collection(s)` : 'Group related APIs',
      done: collections.length > 0,
      icon: Layers,
      onClick: () => onNavigate?.('collections'),
    },
    {
      step: 4,
      title: 'Create & Test APIs',
      detail: tests.length > 0 ? `${tests.length} test(s) configured` : 'Postman builder + AI prompt',
      done: tests.length > 0,
      icon: Braces,
      onClick: () => (projects.length > 0 ? onCreateTest() : onCreateProject()),
    },
    {
      step: 5,
      title: 'Chain APIs & Secrets',
      detail: chains.length > 0 ? `${chains.length} chain(s) built` : 'Pass tokens step-to-step',
      done: chains.length > 0,
      icon: Link2,
      onClick: () => onNavigate?.('api-chains'),
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">API Testing Workspace</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Follow the sequential workflow below: Projects → Environments &amp; Secrets → Collections → API Tests → API Chains.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {projects.length > 0 && (
            <Button variant="secondary" onClick={onCreateTest}>
              <Plus className="h-4 w-4" />
              New API Test
            </Button>
          )}
          <Button onClick={onCreateProject}>
            <Plus className="h-4 w-4" />
            Create Project
          </Button>
        </div>
      </div>

      <PlaywrightApiBadge
        cliStatus={cliStatus}
        cliLoading={cliLoading}
        onRefresh={onRefreshPlaywright}
        variant="card"
      />

      {/* Step-by-Step API Creation Workflow */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            Recommended Setup Order (Create One by One)
          </h2>
          <span className="text-[11px] text-[#15803D] font-medium">
            {workflowSteps.filter((s) => s.done).length}/5 stages configured
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {workflowSteps.map((st) => {
            const Icon = st.icon;
            return (
              <button
                key={st.step}
                type="button"
                onClick={st.onClick}
                className={`text-left rounded-[10px] border p-3 transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  st.done
                    ? 'border-[#BBF7D0] bg-[#F0FDF4]/60 hover:bg-[#F0FDF4]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] hover:border-[#635BFF]/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`inline-flex items-center justify-center h-5 w-5 rounded-full text-[10px] font-semibold ${
                      st.done ? 'bg-[#16A34A] text-white' : 'bg-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {st.step}
                  </span>
                  {st.done ? (
                    <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
                  ) : (
                    <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                  )}
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 text-[#635BFF] shrink-0" />
                    <span className="truncate">{st.title}</span>
                  </p>
                  <p className="text-[11px] text-[#64748B] mt-0.5 truncate">{st.detail}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Projects', value: projects.length },
          { label: 'Total API Tests', value: tests.length },
          { label: 'Passed Requests', value: passedRequests, accent: 'text-[#16A34A]' },
          { label: 'Failed Requests', value: failedRequests, accent: 'text-[#EF4444]' },
        ].map((stat) => (
          <div key={stat.label} className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3.5">
            <p className="text-xs font-medium text-[#64748B]">{stat.label}</p>
            <p className={`mt-1 text-2xl font-semibold tracking-tight ${stat.accent || 'text-[#111827]'}`}>
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {activityPoints.length > 0 && (
        <ActivityChart points={activityPoints} title="Recent Request Activity" />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#111827]">Recent Executions</h2>
          {runs.length === 0 ? (
            <EmptyState
              icon={Play}
              message="No API executions recorded yet."
              actionLabel={projects.length > 0 ? 'Create API Test' : 'Create Project'}
              onAction={projects.length > 0 ? onCreateTest : onCreateProject}
            />
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
              {runs.slice(0, 5).map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => onOpenRun(run.id)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] cursor-pointer first:rounded-t-[12px] last:rounded-b-[12px]"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[#111827] truncate">
                      <span className="font-mono text-xs text-[#3B82F6] mr-1.5">
                        {run.request.method}
                      </span>
                      {run.testName}
                    </p>
                    <p className="text-xs text-[#64748B] truncate">
                      HTTP {run.response.statusCode || 'ERR'} · {formatDuration(run.response.durationMs)}
                    </p>
                  </div>
                  <StatusBadge status={run.status} />
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#111827]">Recent Projects</h2>
          {projects.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              message="No API projects created yet."
              actionLabel="Create Project"
              onAction={onCreateProject}
            />
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
              {projects.slice(0, 5).map((proj) => {
                const count = tests.filter((t) => t.projectId === proj.id).length;
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => onOpenProject(proj.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] cursor-pointer first:rounded-t-[12px] last:rounded-b-[12px]"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[#111827] truncate">{proj.name}</p>
                      <p className="text-xs text-[#64748B] truncate">{proj.baseUrl}</p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-xs text-[#64748B]">{count} tests</span>
                      <StatusBadge status={proj.environment} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                                API PROJECTS                                */
/* -------------------------------------------------------------------------- */

interface ApiProjectModalProps {
  open: boolean;
  onClose: () => void;
  initial?: ApiProject | null;
  onSave: (values: {
    name: string;
    description: string;
    baseUrl: string;
    environment: EnvironmentType;
  }) => void;
}

export const ApiProjectModal: React.FC<ApiProjectModalProps> = ({
  open,
  onClose,
  initial,
  onSave,
}) => {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl || 'https://');
  const [environment, setEnvironment] = useState<EnvironmentType>(
    initial?.environment || 'Development'
  );

  React.useEffect(() => {
    if (open) {
      setName(initial?.name || '');
      setDescription(initial?.description || '');
      setBaseUrl(initial?.baseUrl || 'https://');
      setEnvironment(initial?.environment || 'Development');
    }
  }, [open, initial]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      description: description.trim(),
      baseUrl: baseUrl.trim(),
      environment,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? 'Edit API Project' : 'Create API Project'}
      description="Configure base API endpoint and environment."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Project Name" required>
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Auth & Billing API"
            required
          />
        </FormField>

        <FormField label="Description">
          <textarea
            className={textareaClass}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short summary of API endpoints covered"
          />
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Base API URL" required>
            <input
              type="url"
              className={inputClass}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              required
            />
          </FormField>

          <FormField label="Environment">
            <select
              className={selectClass}
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as EnvironmentType)}
            >
              <option value="Development">Development</option>
              <option value="Staging">Staging</option>
              <option value="Production">Production</option>
            </select>
          </FormField>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{initial ? 'Save Changes' : 'Create Project'}</Button>
        </div>
      </form>
    </Modal>
  );
};

interface ApiProjectsViewProps {
  projects: ApiProject[];
  tests: ApiTest[];
  runs: ApiRun[];
  searchQuery: string;
  compact: boolean;
  onCreateProject: () => void;
  onOpenProject: (id: string) => void;
  onEditProject: (project: ApiProject) => void;
  onDeleteProject: (id: string) => void;
  onDeleteProjects?: (ids: string[]) => void;
}

export const ApiProjectsView: React.FC<ApiProjectsViewProps> = ({
  projects,
  tests,
  runs,
  searchQuery,
  compact,
  onCreateProject,
  onOpenProject,
  onEditProject,
  onDeleteProject,
  onDeleteProjects,
}) => {
  const confirm = useConfirm();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const filtered = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.description.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const cellPad = compact ? 'px-4 py-2.5' : 'px-4 py-3.5';

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">API Projects</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Manage REST API services, base URLs, and endpoint tests.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selectedIds.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              data-has-confirm="true"
              onClick={async () => {
                const ok = await confirm({
                  title: `Delete ${selectedIds.length} API Project(s)`,
                  message: `Permanently delete ${selectedIds.length} selected API project(s) and their tests?`,
                  confirmLabel: `Delete (${selectedIds.length})`,
                  variant: 'danger',
                });
                if (!ok) return;
                if (onDeleteProjects) onDeleteProjects(selectedIds);
                else selectedIds.forEach((id) => onDeleteProject(id));
                setSelectedIds([]);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedIds.length})
            </Button>
          )}
          <Button onClick={onCreateProject}>
            <Plus className="h-4 w-4" />
            Create Project
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          message={
            projects.length === 0
              ? 'No API projects yet. Create a project to organize your API tests.'
              : 'No projects match your current search.'
          }
          actionLabel={projects.length === 0 ? 'Create Project' : undefined}
          onAction={projects.length === 0 ? onCreateProject : undefined}
        />
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E7EB] text-[11px] font-medium uppercase tracking-wider text-[#64748B] bg-[#F8FAFC]/60">
                <th className="px-4 py-2.5 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all API projects"
                    checked={filtered.length > 0 && filtered.every((p) => selectedIds.includes(p.id))}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filtered.map((p) => p.id) : [])
                    }
                    className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                  />
                </th>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">API Tests</th>
                <th className="px-4 py-2.5">Last Status</th>
                <th className="px-4 py-2.5">Created / Updated</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
              {filtered.map((project) => {
                const count = tests.filter((t) => t.projectId === project.id).length;
                const latestRun = runs.find((r) => r.projectId === project.id);
                return (
                  <tr key={project.id} className="hover:bg-[#F8FAFC]">
                    <td className={cellPad}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${project.name}`}
                        checked={selectedIds.includes(project.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked
                              ? [...prev, project.id]
                              : prev.filter((id) => id !== project.id)
                          )
                        }
                        className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                      />
                    </td>
                    <td className={cellPad}>
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="font-medium text-[#111827] hover:text-[#635BFF] cursor-pointer text-left"
                      >
                        {project.name}
                      </button>
                      <div className="text-xs text-[#64748B] truncate max-w-xs">
                        {project.baseUrl}
                      </div>
                    </td>
                    <td className={`${cellPad} text-[#111827]`}>{count}</td>
                    <td className={cellPad}>
                      {latestRun ? (
                        <StatusBadge status={latestRun.status} />
                      ) : (
                        <span className="text-xs text-[#94A3B8]">No runs</span>
                      )}
                    </td>
                    <td className={cellPad}>
                      <div className="flex flex-col gap-0.5">
                        <LiveTimestamp iso={project.updatedAt} prefix="Upd:" />
                        <LiveTimestamp iso={project.createdAt} prefix="Cr:" showRelative={false} />
                      </div>
                    </td>
                    <td className={`${cellPad} text-right`}>
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" onClick={() => onOpenProject(project.id)}>
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onEditProject(project)}
                          aria-label="Edit Project"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          data-has-confirm="true"
                          onClick={async () => {
                            const ok = await confirm({
                              title: 'Delete API Project',
                              message: `Delete API project "${project.name}" and its tests?`,
                              confirmLabel: 'Delete Project',
                              variant: 'danger',
                            });
                            if (!ok) return;
                            setSelectedIds((prev) => prev.filter((id) => id !== project.id));
                            onDeleteProject(project.id);
                          }}
                          className="hover:text-[#EF4444]"
                          aria-label="Delete Project"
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
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                            API PROJECT DETAILS                             */
/* -------------------------------------------------------------------------- */

interface ApiProjectDetailProps {
  project: ApiProject;
  tests: ApiTest[];
  runs: ApiRun[];
  onCreateTest: (projectId: string) => void;
  onOpenTest: (testId: string) => void;
  onRunTest: (test: ApiTest) => void;
  onDeleteTest: (testId: string) => void;
  onDeleteTests?: (testIds: string[]) => void;
}

export const ApiProjectDetail: React.FC<ApiProjectDetailProps> = ({
  project,
  tests,
  runs,
  onCreateTest,
  onOpenTest,
  onRunTest,
  onDeleteTest,
  onDeleteTests,
}) => {
  const confirm = useConfirm();
  const [query, setQuery] = useState('');
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const projectTests = tests.filter(
    (t) =>
      t.projectId === project.id &&
      (t.name.toLowerCase().includes(query.toLowerCase()) ||
        t.endpoint.toLowerCase().includes(query.toLowerCase()))
  );
  const projectRuns = runs.filter((r) => r.projectId === project.id);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-[#111827]">{project.name}</h1>
            <StatusBadge status={project.environment} />
          </div>
          <p className="text-[13px] text-[#64748B] mt-1">
            {project.description || project.baseUrl}
          </p>
        </div>
        <Button onClick={() => onCreateTest(project.id)}>
          <Plus className="h-4 w-4" />
          Create API Test
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
          <p className="text-xs text-[#64748B]">API Tests</p>
          <p className="text-2xl font-semibold text-[#111827] mt-1">{projectTests.length}</p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
          <p className="text-xs text-[#64748B]">Passed Requests</p>
          <p className="text-2xl font-semibold text-[#16A34A] mt-1">
            {projectRuns.filter((r) => r.status === 'Passed').length}
          </p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
          <p className="text-xs text-[#64748B]">Failed Requests</p>
          <p className="text-2xl font-semibold text-[#EF4444] mt-1">
            {projectRuns.filter((r) => r.status === 'Failed').length}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative max-w-xs w-full">
          <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className={`${inputClass} pl-8`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search API tests..."
          />
        </div>
        {selectedTestIds.length > 0 && (
          <Button
            size="sm"
            variant="danger"
            data-has-confirm="true"
            onClick={async () => {
              const ok = await confirm({
                title: `Delete ${selectedTestIds.length} API Test(s)`,
                message: `Delete ${selectedTestIds.length} selected API test(s) from "${project.name}"?`,
                confirmLabel: `Delete (${selectedTestIds.length})`,
                variant: 'danger',
              });
              if (!ok) return;
              if (onDeleteTests) onDeleteTests(selectedTestIds);
              else selectedTestIds.forEach((id) => onDeleteTest(id));
              setSelectedTestIds([]);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Selected ({selectedTestIds.length})
          </Button>
        )}
      </div>

      {projectTests.length === 0 ? (
        <EmptyState
          icon={Braces}
          message="No API tests in this project yet."
          actionLabel="Create API Test"
          onAction={() => onCreateTest(project.id)}
        />
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E7EB] text-[11px] font-medium uppercase tracking-wider text-[#64748B] bg-[#F8FAFC]/60">
                <th className="px-4 py-2.5 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all API tests"
                    checked={
                      projectTests.length > 0 &&
                      projectTests.every((t) => selectedTestIds.includes(t.id))
                    }
                    onChange={(e) =>
                      setSelectedTestIds(e.target.checked ? projectTests.map((t) => t.id) : [])
                    }
                    className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                  />
                </th>
                <th className="px-4 py-2.5">Test Name</th>
                <th className="px-4 py-2.5">Method</th>
                <th className="px-4 py-2.5">Endpoint</th>
                <th className="px-4 py-2.5">Last Status</th>
                <th className="px-4 py-2.5">Updated / Executed</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
              {projectTests.map((t) => (
                <tr key={t.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${t.name}`}
                      checked={selectedTestIds.includes(t.id)}
                      onChange={(e) =>
                        setSelectedTestIds((prev) =>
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
                      onClick={() => onOpenTest(t.id)}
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
                      <Button size="sm" variant="ghost" onClick={() => onRunTest(t)}>
                        <Play className="h-3.5 w-3.5" />
                        Run
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => onOpenTest(t.id)}>
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        data-has-confirm="true"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Delete API Test',
                            message: `Delete API test "${t.name}"?`,
                            confirmLabel: 'Delete Test',
                            variant: 'danger',
                          });
                          if (!ok) return;
                          setSelectedTestIds((prev) => prev.filter((id) => id !== t.id));
                          onDeleteTest(t.id);
                        }}
                        className="hover:text-[#EF4444]"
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
      )}
    </div>
  );
};
