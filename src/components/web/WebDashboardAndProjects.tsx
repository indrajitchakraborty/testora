import React, { useMemo, useState } from 'react';
import {
  Plus,
  FolderKanban,
  Globe,
  Pencil,
  Trash2,
  ExternalLink,
  Play,
  Search,
  FileBarChart2,
  Layers,
  ListOrdered,
  ShieldCheck,
} from 'lucide-react';
import {
  BatchExecutionMode,
  EnvironmentType,
  WebProject,
  WebRun,
  WebTest,
} from '../../types';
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
/*                               WEB DASHBOARD                                */
/* -------------------------------------------------------------------------- */

interface WebDashboardProps {
  projects: WebProject[];
  tests: WebTest[];
  runs: WebRun[];
  onCreateProject: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenRun: (runId: string) => void;
  onCreateTest: () => void;
}

export const WebDashboard: React.FC<WebDashboardProps> = ({
  projects,
  tests,
  runs,
  onCreateProject,
  onOpenProject,
  onOpenRun,
  onCreateTest,
}) => {
  const passedCount = runs.filter((r) => r.status === 'Passed').length;
  const failedCount = runs.filter((r) => r.status === 'Failed').length;

  const activityPoints = useMemo(() => {
    const recent = runs.slice(0, 7).reverse();
    if (recent.length === 0) return [];
    return recent.map((r, i) => ({
      label: `#${i + 1}`,
      passed: r.status === 'Passed' ? 1 : 0,
      failed: r.status === 'Failed' ? 1 : 0,
    }));
  }, [runs]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">Web Testing Workspace</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Automate browser journeys with natural language and Playwright.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {projects.length > 0 && (
            <Button variant="secondary" onClick={onCreateTest}>
              <Plus className="h-4 w-4" />
              New Web Test
            </Button>
          )}
          <Button onClick={onCreateProject}>
            <Plus className="h-4 w-4" />
            Create Project
          </Button>
        </div>
      </div>

      {/* Compact Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Projects', value: projects.length },
          { label: 'Total Tests', value: tests.length },
          { label: 'Passed Tests', value: passedCount, accent: 'text-[#16A34A]' },
          { label: 'Failed Tests', value: failedCount, accent: 'text-[#EF4444]' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3.5"
          >
            <p className="text-xs font-medium text-[#64748B]">{stat.label}</p>
            <p className={`mt-1 text-2xl font-semibold tracking-tight ${stat.accent || 'text-[#111827]'}`}>
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {activityPoints.length > 0 && (
        <ActivityChart points={activityPoints} title="Recent Execution Activity" />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Recent Executions */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111827]">Recent Executions</h2>
          </div>
          {runs.length === 0 ? (
            <EmptyState
              icon={Play}
              message="No web test executions yet."
              actionLabel={projects.length > 0 ? 'Create Web Test' : 'Create Project'}
              onAction={projects.length > 0 ? onCreateTest : onCreateProject}
            />
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
              {runs.slice(0, 5).map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => onOpenRun(run.id)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer first:rounded-t-[12px] last:rounded-b-[12px]"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[#111827] truncate">{run.testName}</p>
                    <p className="text-xs text-[#64748B] truncate">
                      {run.projectName} · {run.browser} · {formatDuration(run.durationMs)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <StatusBadge status={run.status} />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Recent Projects */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111827]">Recent Projects</h2>
          </div>
          {projects.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              message="No web projects created yet."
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
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer first:rounded-t-[12px] last:rounded-b-[12px]"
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
/*                                WEB PROJECTS                                */
/* -------------------------------------------------------------------------- */

interface WebProjectModalProps {
  open: boolean;
  onClose: () => void;
  initial?: WebProject | null;
  onSave: (values: {
    name: string;
    description: string;
    baseUrl: string;
    environment: EnvironmentType;
  }) => void;
}

export const WebProjectModal: React.FC<WebProjectModalProps> = ({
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
      title={initial ? 'Edit Web Project' : 'Create Web Project'}
      description="Configure target URL and environment for your web test suite."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Project Name" required>
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Storefront Checkout"
            required
          />
        </FormField>

        <FormField label="Description">
          <textarea
            className={textareaClass}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short summary of what this project covers"
          />
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Base URL" required>
            <input
              type="url"
              className={inputClass}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://example.com"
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

interface WebProjectsViewProps {
  projects: WebProject[];
  tests: WebTest[];
  runs: WebRun[];
  searchQuery: string;
  compact: boolean;
  onCreateProject: () => void;
  onOpenProject: (id: string) => void;
  onEditProject: (project: WebProject) => void;
  onDeleteProject: (id: string) => void;
  onDeleteProjects?: (ids: string[]) => void;
}

export const WebProjectsView: React.FC<WebProjectsViewProps> = ({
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

  const handleSingleDelete = async (project: WebProject) => {
    const ok = await confirm({
      title: 'Delete Web Project',
      message: `Delete "${project.name}" and all tests belonging to it?`,
      details: `Base URL: ${project.baseUrl}`,
      confirmLabel: 'Delete Project',
      variant: 'danger',
    });
    if (!ok) return;
    setSelectedIds((prev) => prev.filter((id) => id !== project.id));
    onDeleteProject(project.id);
  };

  const handleMultiDelete = async () => {
    if (selectedIds.length === 0) return;
    const ok = await confirm({
      title: `Delete ${selectedIds.length} Web Project(s)`,
      message: `Permanently delete ${selectedIds.length} selected project(s) and their associated tests?`,
      details: projects
        .filter((p) => selectedIds.includes(p.id))
        .map((p) => p.name)
        .join(', '),
      confirmLabel: `Delete ${selectedIds.length} Project(s)`,
      variant: 'danger',
    });
    if (!ok) return;
    if (onDeleteProjects) {
      onDeleteProjects(selectedIds);
    } else {
      selectedIds.forEach((id) => onDeleteProject(id));
    }
    setSelectedIds([]);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">Web Projects</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Organize web applications, environments, and browser test suites.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selectedIds.length > 0 && (
            <Button size="sm" variant="danger" data-has-confirm="true" onClick={() => void handleMultiDelete()}>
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
              ? 'No web projects yet. Create your first project to start testing.'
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
                    aria-label="Select all web projects"
                    checked={filtered.length > 0 && filtered.every((p) => selectedIds.includes(p.id))}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filtered.map((p) => p.id) : [])
                    }
                    className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                  />
                </th>
                <th className="px-4 py-2.5">Project Name</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5">Tests</th>
                <th className="px-4 py-2.5">Last Status</th>
                <th className="px-4 py-2.5">Created / Updated</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
              {filtered.map((project) => {
                const projectTests = tests.filter((t) => t.projectId === project.id);
                const latestRun = runs.find((r) => r.projectId === project.id);
                return (
                  <tr key={project.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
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
                    <td className={`${cellPad} text-[#64748B] max-w-xs truncate`}>
                      {project.description || '—'}
                    </td>
                    <td className={`${cellPad} text-[#111827]`}>{projectTests.length}</td>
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
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onOpenProject(project.id)}
                          title="Open Project"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onEditProject(project)}
                          title="Edit Project"
                          aria-label="Edit Project"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          data-has-confirm="true"
                          onClick={() => void handleSingleDelete(project)}
                          title="Delete Project"
                          aria-label="Delete Project"
                          className="hover:text-[#EF4444]"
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
/*                            WEB PROJECT DETAILS                             */
/* -------------------------------------------------------------------------- */

interface WebProjectDetailProps {
  project: WebProject;
  tests: WebTest[];
  runs: WebRun[];
  onCreateTest: (projectId: string) => void;
  onOpenTest: (testId: string) => void;
  onRunTest: (test: WebTest) => void;
  onRunBatch: (tests: WebTest[], mode: BatchExecutionMode, concurrency: number, suiteName?: string) => void;
  onDeleteTest: (testId: string) => void;
  onDeleteTests?: (testIds: string[]) => void;
  onDeleteRuns?: (runIds: string[]) => void;
  onOpenRun: (runId: string) => void;
  onUpdateProject: (project: WebProject) => void;
}

export const WebProjectDetail: React.FC<WebProjectDetailProps> = ({
  project,
  tests,
  runs,
  onCreateTest,
  onOpenTest,
  onRunTest,
  onRunBatch,
  onDeleteTest,
  onDeleteTests,
  onDeleteRuns,
  onOpenRun,
  onUpdateProject,
}) => {
  const confirm = useConfirm();
  const [tab, setTab] = useState<'overview' | 'tests' | 'runs' | 'reports' | 'settings'>('overview');
  const [query, setQuery] = useState('');
  const [browserFilter, setBrowserFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [selectedRunIds, setSelectedRunIds] = useState<string[]>([]);
  const [concurrency, setConcurrency] = useState<number>(3);

  const [editName, setEditName] = useState(project.name);
  const [editDesc, setEditDesc] = useState(project.description);
  const [editUrl, setEditUrl] = useState(project.baseUrl);
  const [editEnv, setEditEnv] = useState<EnvironmentType>(project.environment);

  const projectTests = tests.filter((t) => t.projectId === project.id);
  const projectRuns = runs.filter((r) => r.projectId === project.id);
  const passedCount = projectRuns.filter((r) => r.status === 'Passed').length;
  const failedCount = projectRuns.filter((r) => r.status === 'Failed').length;

  const filteredTests = projectTests.filter((t) => {
    const matchesQ = t.name.toLowerCase().includes(query.toLowerCase());
    const matchesB = browserFilter === 'ALL' || t.browser === browserFilter;
    const matchesS = statusFilter === 'ALL' || (t.lastStatus || 'None') === statusFilter;
    return matchesQ && matchesB && matchesS;
  });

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
          Create Test
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[#E5E7EB] overflow-x-auto">
        {(
          [
            ['overview', 'Overview'],
            ['tests', 'Tests'],
            ['runs', 'Test Runs'],
            ['reports', 'Reports'],
            ['settings', 'Settings'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === id
                ? 'border-[#635BFF] text-[#635BFF]'
                : 'border-transparent text-[#64748B] hover:text-[#111827]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
              <p className="text-xs font-medium text-[#64748B]">Total Tests</p>
              <p className="text-2xl font-semibold text-[#111827] mt-1">{projectTests.length}</p>
            </div>
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
              <p className="text-xs font-medium text-[#64748B]">Passed</p>
              <p className="text-2xl font-semibold text-[#16A34A] mt-1">{passedCount}</p>
            </div>
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
              <p className="text-xs font-medium text-[#64748B]">Failed</p>
              <p className="text-2xl font-semibold text-[#EF4444] mt-1">{failedCount}</p>
            </div>
          </div>

          <div className="space-y-2.5">
            <h2 className="text-sm font-semibold text-[#111827]">Recent Executions</h2>
            {projectRuns.length === 0 ? (
              <EmptyState
                icon={Play}
                message="No executions recorded for this project yet."
                actionLabel="Create Test"
                onAction={() => onCreateTest(project.id)}
              />
            ) : (
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
                {projectRuns.slice(0, 6).map((run) => (
                    <div key={run.id} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#F8FAFC]">
                      <button
                        type="button"
                        onClick={() => onOpenRun(run.id)}
                        className="flex-1 text-left cursor-pointer min-w-0"
                      >
                        <p className="text-[13px] font-medium text-[#111827]">{run.testName}</p>
                        <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5">
                          <span>{run.browser} · {formatDuration(run.durationMs)}</span>
                          <span>·</span>
                          <LiveTimestamp iso={run.startedAt} />
                        </p>
                      </button>
                      <StatusBadge status={run.status} />
                    </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'tests' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-48 max-w-xs">
              <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                className={`${inputClass} pl-8`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter tests..."
              />
            </div>
            <select
              className={`${selectClass} w-36`}
              value={browserFilter}
              onChange={(e) => setBrowserFilter(e.target.value)}
            >
              <option value="ALL">All Browsers</option>
              <option value="Chromium">Chromium</option>
              <option value="Firefox">Firefox</option>
              <option value="WebKit">WebKit</option>
            </select>
            <select
              className={`${selectClass} w-36`}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="Passed">Passed</option>
              <option value="Failed">Failed</option>
            </select>
          </div>

          {filteredTests.length === 0 ? (
            <EmptyState
              icon={Globe}
              message="No web tests found for this project."
              actionLabel="Create Test"
              onAction={() => onCreateTest(project.id)}
            />
          ) : (
            <div className="space-y-3">
              {/* Parallel / Sequential Batch Runner Bar */}
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span className="font-medium text-[#111827]">
                    {selectedTestIds.length > 0
                      ? `${selectedTestIds.length} test(s) selected`
                      : `All ${filteredTests.length} visible test(s)`}
                  </span>
                  {selectedTestIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTestIds([])}
                      className="text-[#635BFF] hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                    <span>Workers:</span>
                    <select
                      className={`${selectClass} h-8 text-xs w-20`}
                      value={concurrency}
                      onChange={(e) => setConcurrency(Number(e.target.value) || 3)}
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
                    onClick={() => {
                      const chosen =
                        selectedTestIds.length > 0
                          ? filteredTests.filter((t) => selectedTestIds.includes(t.id))
                          : filteredTests;
                      onRunBatch(chosen, 'parallel', concurrency, `${project.name} — Parallel Run`);
                    }}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Run Parallel
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const chosen =
                        selectedTestIds.length > 0
                          ? filteredTests.filter((t) => selectedTestIds.includes(t.id))
                          : filteredTests;
                      onRunBatch(chosen, 'sequential', 1, `${project.name} — Sequential Run`);
                    }}
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
                    Run One by One
                  </Button>
                  {selectedTestIds.length > 0 && (
                    <Button
                      size="sm"
                      variant="danger"
                      data-has-confirm="true"
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Delete ${selectedTestIds.length} Web Test(s)`,
                          message: `Permanently delete ${selectedTestIds.length} selected test(s) from "${project.name}"?`,
                          confirmLabel: `Delete ${selectedTestIds.length} Test(s)`,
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
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-[11px] font-medium uppercase tracking-wider text-[#64748B] bg-[#F8FAFC]/60">
                      <th className="px-4 py-2.5 w-10">
                        <input
                          type="checkbox"
                          aria-label="Select all tests"
                          checked={
                            filteredTests.length > 0 &&
                            filteredTests.every((t) => selectedTestIds.includes(t.id))
                          }
                          onChange={(e) =>
                            setSelectedTestIds(
                              e.target.checked ? filteredTests.map((t) => t.id) : []
                            )
                          }
                          className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                        />
                      </th>
                      <th className="px-4 py-2.5">Test Name</th>
                      <th className="px-4 py-2.5">Browser</th>
                      <th className="px-4 py-2.5">Assertions</th>
                      <th className="px-4 py-2.5">Execution Engine</th>
                      <th className="px-4 py-2.5">Last Status</th>
                      <th className="px-4 py-2.5">Last Executed</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
                    {filteredTests.map((t) => {
                      const assertionCount = (t.assertions || []).filter((a) => a.enabled).length;
                      return (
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
                          <td className="px-4 py-3 text-[#64748B]">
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
                                    title: 'Delete Web Test',
                                    message: `Delete test "${t.name}"?`,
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
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {(tab === 'runs' || tab === 'reports') && (
        <div className="space-y-3">
          {projectRuns.length > 0 && onDeleteRuns && (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    projectRuns.length > 0 &&
                    projectRuns.every((r) => selectedRunIds.includes(r.id))
                  }
                  onChange={(e) =>
                    setSelectedRunIds(e.target.checked ? projectRuns.map((r) => r.id) : [])
                  }
                  className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                />
                <span>Select All ({projectRuns.length})</span>
              </label>
              {selectedRunIds.length > 0 && (
                <Button
                  size="sm"
                  variant="danger"
                  data-has-confirm="true"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Delete ${selectedRunIds.length} Run(s)`,
                      message: `Delete ${selectedRunIds.length} selected run record(s) and their generated reports?`,
                      confirmLabel: `Delete ${selectedRunIds.length} Run(s)`,
                      variant: 'danger',
                    });
                    if (!ok) return;
                    onDeleteRuns(selectedRunIds);
                    setSelectedRunIds([]);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected ({selectedRunIds.length})
                </Button>
              )}
            </div>
          )}

          {projectRuns.length === 0 ? (
            <EmptyState
              icon={FileBarChart2}
              message={`No ${tab === 'runs' ? 'test runs' : 'reports'} generated yet.`}
              actionLabel="Create Test"
              onAction={() => onCreateTest(project.id)}
            />
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
              {projectRuns.map((run) => (
                <div
                  key={run.id}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {onDeleteRuns && (
                      <input
                        type="checkbox"
                        checked={selectedRunIds.includes(run.id)}
                        onChange={(e) =>
                          setSelectedRunIds((prev) =>
                            e.target.checked
                              ? [...prev, run.id]
                              : prev.filter((id) => id !== run.id)
                          )
                        }
                        className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenRun(run.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-[13px] font-medium text-[#111827] truncate">{run.testName}</p>
                      <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5">
                        <span>
                          {run.steps.filter((s) => s.status === 'Passed').length}/{run.steps.length} steps passed ·{' '}
                          {formatDuration(run.durationMs)}
                        </span>
                        <span>·</span>
                        <LiveTimestamp iso={run.startedAt} />
                      </p>
                    </button>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={run.status} />
                    {onDeleteRuns && (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-has-confirm="true"
                        className="hover:text-[#EF4444]"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Delete Test Run',
                            message: `Delete run "${run.testName}" (${run.id})?`,
                            confirmLabel: 'Delete Run',
                            variant: 'danger',
                          });
                          if (!ok) return;
                          setSelectedRunIds((prev) => prev.filter((id) => id !== run.id));
                          onDeleteRuns([run.id]);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'settings' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onUpdateProject({
              ...project,
              name: editName.trim() || project.name,
              description: editDesc.trim(),
              baseUrl: editUrl.trim() || project.baseUrl,
              environment: editEnv,
              updatedAt: new Date().toISOString(),
            });
          }}
          className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 max-w-xl space-y-4"
        >
          <FormField label="Project Name" required>
            <input
              className={inputClass}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Description">
            <textarea
              className={textareaClass}
              rows={2}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Base URL" required>
              <input
                type="url"
                className={inputClass}
                value={editUrl}
                onChange={(e) => setEditUrl(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Environment">
              <select
                className={selectClass}
                value={editEnv}
                onChange={(e) => setEditEnv(e.target.value as EnvironmentType)}
              >
                <option value="Development">Development</option>
                <option value="Staging">Staging</option>
                <option value="Production">Production</option>
              </select>
            </FormField>
          </div>
          <div className="flex justify-end">
            <Button type="submit">Save Project Settings</Button>
          </div>
        </form>
      )}
    </div>
  );
};
