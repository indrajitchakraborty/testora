import React, { useState } from 'react';
import {
  Cpu,
  Plus,
  Pencil,
  Trash2,
  PlugZap,
  Terminal,
  Copy,
  Check,
  RefreshCw,
  Wrench,
  Upload,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Search,
} from 'lucide-react';
import { McpServerConfig, PlaywrightCliStatus } from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { FormField, inputClass, textareaClass } from '../ui/FormControls';

/* -------------------------------------------------------------------------- */
/*                         PLAYWRIGHT MCP CONFIGURATION                       */
/* -------------------------------------------------------------------------- */

interface PlaywrightMcpViewProps {
  servers: McpServerConfig[];
  onSaveServer: (server: Omit<McpServerConfig, 'id' | 'status'> & { id?: string }) => void;
  onDeleteServer: (id: string) => void;
  onDeleteServers?: (ids: string[]) => void;
  onTestConnection: (server: McpServerConfig) => Promise<void>;
  onToggleConnect: (server: McpServerConfig) => Promise<void>;
}

export const PlaywrightMcpView: React.FC<PlaywrightMcpViewProps> = ({
  servers,
  onSaveServer,
  onDeleteServer,
  onDeleteServers,
  onTestConnection,
  onToggleConnect,
}) => {
  const confirm = useConfirm();
  const [selectedServerIds, setSelectedServerIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(servers.length === 0);
  const [name, setName] = useState('playwright-mcp');
  const [command, setCommand] = useState('npx');
  const [argsText, setArgsText] = useState('-y @playwright/mcp@latest');
  const [envText, setEnvText] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [expandedToolsIds, setExpandedToolsIds] = useState<Record<string, boolean>>({});
  const [toolFilter, setToolFilter] = useState<Record<string, string>>({});

  const parsedArgs = argsText.split(/\s+/).filter(Boolean);
  const parsedEnv: Record<string, string> = {};
  for (const line of envText.split('\n')) {
    const idx = line.indexOf('=');
    if (idx > 0) {
      parsedEnv[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }

  const previewConfig = {
    mcpServers: {
      [name.trim() || 'playwright']: {
        command: command.trim() || 'npx',
        args: parsedArgs,
        ...(Object.keys(parsedEnv).length > 0 ? { env: parsedEnv } : {}),
      },
    },
  };

  const handleEdit = (srv: McpServerConfig) => {
    setEditingId(srv.id);
    setName(srv.name);
    setCommand(srv.command);
    setArgsText(srv.args.join(' '));
    setEnvText(
      Object.entries(srv.env || {})
        .map(([k, v]) => `${k}=${v}`)
        .join('\n')
    );
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !command.trim()) return;
    onSaveServer({
      id: editingId || undefined,
      name: name.trim(),
      command: command.trim(),
      args: parsedArgs,
      env: parsedEnv,
    });
    setEditingId(null);
    setShowForm(false);
  };

  const handleTestAndExpand = async (srv: McpServerConfig) => {
    setTestingId(srv.id);
    try {
      await onTestConnection(srv);
      setExpandedToolsIds((prev) => ({ ...prev, [srv.id]: true }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">Playwright MCP</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Register stdio MCP servers and dynamically discover exposed browser automation tools.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedServerIds.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              data-has-confirm="true"
              onClick={async () => {
                const ok = await confirm({
                  title: `Delete ${selectedServerIds.length} MCP Server(s)`,
                  message: `Remove ${selectedServerIds.length} selected Playwright MCP server(s)?`,
                  confirmLabel: `Delete ${selectedServerIds.length} Server(s)`,
                  variant: 'danger',
                });
                if (!ok) return;
                if (onDeleteServers) onDeleteServers(selectedServerIds);
                else selectedServerIds.forEach((id) => onDeleteServer(id));
                setSelectedServerIds([]);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedServerIds.length})
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              onSaveServer({
                name: 'playwright-mcp',
                command: 'npx',
                args: ['-y', '@playwright/mcp@latest'],
                env: {},
              });
              setShowForm(false);
            }}
          >
            <Cpu className="h-4 w-4 text-[#635BFF]" />
            Add Default Playwright MCP
          </Button>
          <Button
            onClick={() => {
              setEditingId(null);
              setName('playwright-mcp');
              setCommand('npx');
              setArgsText('-y @playwright/mcp@latest');
              setEnvText('');
              setShowForm(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add MCP Server
          </Button>
        </div>
      </div>

      {showForm && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-[#111827]">
              {editingId ? 'Edit MCP Server' : 'New MCP Server'}
            </h2>
            <FormField label="Server Name" required>
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="playwright-mcp"
                required
              />
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Command" required>
                <input
                  className={inputClass}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="npx"
                  required
                />
              </FormField>
              <FormField label="Arguments" hint="Space-separated">
                <input
                  className={inputClass}
                  value={argsText}
                  onChange={(e) => setArgsText(e.target.value)}
                  placeholder="-y @playwright/mcp@latest"
                />
              </FormField>
            </div>
            <FormField label="Environment Variables" hint="KEY=VALUE per line">
              <textarea
                className={`${textareaClass} font-mono text-xs`}
                rows={3}
                value={envText}
                onChange={(e) => setEnvText(e.target.value)}
                placeholder="PLAYWRIGHT_HEADLESS=true"
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
              <Button variant="secondary" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button type="submit">{editingId ? 'Update Server' : 'Save Server'}</Button>
            </div>
          </form>

          <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 flex flex-col">
            <h2 className="text-sm font-semibold text-[#111827] mb-3">Configuration Preview</h2>
            <pre className="flex-1 p-3.5 rounded-[10px] bg-[#F8FAFC] border border-[#E5E7EB] font-mono text-xs text-[#111827] overflow-auto">
              {JSON.stringify(previewConfig, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {servers.length === 0 ? (
        <EmptyState
          icon={Cpu}
          message="No Playwright MCP servers configured yet."
          actionLabel="Add MCP Server"
          onAction={() => setShowForm(true)}
        />
      ) : (
        <div className="space-y-3">
          <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
              <input
                type="checkbox"
                checked={servers.length > 0 && servers.every((s) => selectedServerIds.includes(s.id))}
                onChange={(e) =>
                  setSelectedServerIds(e.target.checked ? servers.map((s) => s.id) : [])
                }
                className="h-4 w-4 accent-[#635BFF] cursor-pointer"
              />
              <span>Select All MCP Servers ({servers.length})</span>
            </label>
            {selectedServerIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedServerIds([])}
                className="text-xs text-[#635BFF] hover:underline cursor-pointer"
              >
                Clear ({selectedServerIds.length})
              </button>
            )}
          </div>
          {servers.map((srv) => {
            const tools = srv.tools || [];
            const isExpanded = expandedToolsIds[srv.id] ?? (srv.status === 'Connected' && tools.length > 0);
            const q = (toolFilter[srv.id] || '').toLowerCase();
            const filteredTools = q
              ? tools.filter(
                  (t) =>
                    t.name.toLowerCase().includes(q) ||
                    (t.description || '').toLowerCase().includes(q)
                )
              : tools;

            return (
              <div
                key={srv.id}
                className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden"
              >
                <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      aria-label={`Select MCP server ${srv.name}`}
                      checked={selectedServerIds.includes(srv.id)}
                      onChange={(e) =>
                        setSelectedServerIds((prev) =>
                          e.target.checked
                            ? [...prev, srv.id]
                            : prev.filter((id) => id !== srv.id)
                        )
                      }
                      className="mt-1 h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-sm font-semibold text-[#111827]">{srv.name}</span>
                        <StatusBadge status={srv.status} />
                        {srv.status === 'Connected' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
                            <Wrench className="h-3 w-3" />
                            {tools.length} tool{tools.length === 1 ? '' : 's'}
                          </span>
                        )}
                        {srv.serverInfo?.name && (
                          <span className="text-[11px] text-[#64748B]">
                            {srv.serverInfo.name} {srv.serverInfo.version || ''}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-[#64748B] truncate">
                        {srv.command} {srv.args.join(' ')}
                      </p>
                      {srv.lastCheckedAt && (
                        <LiveTimestamp iso={srv.lastCheckedAt} prefix="Checked:" />
                      )}
                      {srv.lastError && srv.status === 'Connection Failed' && (
                        <p className="text-xs text-[#EF4444]">{srv.lastError}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={testingId === srv.id}
                      onClick={() => handleTestAndExpand(srv)}
                    >
                      <PlugZap className="h-3.5 w-3.5" />
                      {srv.status === 'Connected' ? 'Refresh Tools' : 'Test Connection'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        setTestingId(srv.id);
                        try {
                          await onToggleConnect(srv);
                          if (srv.status !== 'Connected') {
                            setExpandedToolsIds((prev) => ({ ...prev, [srv.id]: true }));
                          }
                        } finally {
                          setTestingId(null);
                        }
                      }}
                    >
                      {srv.status === 'Connected' ? 'Disconnect' : 'Connect'}
                    </Button>
                    {tools.length > 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setExpandedToolsIds((prev) => ({ ...prev, [srv.id]: !isExpanded }))
                        }
                      >
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        Tools ({tools.length})
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => handleEdit(srv)} aria-label="Edit">
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-has-confirm="true"
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Delete MCP Server',
                          message: `Delete MCP server "${srv.name}"?`,
                          confirmLabel: 'Delete Server',
                          variant: 'danger',
                        });
                        if (!ok) return;
                        setSelectedServerIds((prev) => prev.filter((id) => id !== srv.id));
                        onDeleteServer(srv.id);
                      }}
                      className="hover:text-[#EF4444]"
                      aria-label="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {srv.status === 'Connected' && isExpanded && (
                  <div className="border-t border-[#E5E7EB] bg-[#F8FAFC]/60 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                          Dynamically Discovered MCP Tools ({tools.length})
                        </h3>
                        <p className="text-[11px] text-[#64748B]">
                          Fetched live via JSON-RPC <code className="font-mono text-[#111827]">tools/list</code> from {srv.name}
                        </p>
                      </div>
                      {tools.length > 6 && (
                        <div className="relative w-56">
                          <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="search"
                            value={toolFilter[srv.id] || ''}
                            onChange={(e) =>
                              setToolFilter((prev) => ({ ...prev, [srv.id]: e.target.value }))
                            }
                            placeholder="Filter tools..."
                            className="w-full h-8 pl-8 pr-2.5 text-xs bg-white border border-[#E5E7EB] rounded-[8px] text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#635BFF]"
                          />
                        </div>
                      )}
                    </div>

                    {filteredTools.length === 0 ? (
                      <p className="text-xs text-[#64748B]">
                        {tools.length === 0
                          ? 'Server connected but exposed 0 tools.'
                          : 'No tools match your filter.'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-1">
                        {filteredTools.map((tool) => {
                          const schemaProps = Object.keys(
                            (tool.inputSchema?.properties as Record<string, unknown>) || {}
                          );
                          const requiredProps = Array.isArray(tool.inputSchema?.required)
                            ? (tool.inputSchema.required as string[])
                            : [];
                          return (
                            <div
                              key={tool.name}
                              className="bg-white border border-[#E5E7EB] rounded-[10px] p-3 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <code className="text-xs font-mono font-semibold text-[#635BFF] truncate">
                                  {tool.name}
                                </code>
                                {schemaProps.length > 0 && (
                                  <span className="text-[10px] text-[#64748B] shrink-0">
                                    {schemaProps.length} arg{schemaProps.length === 1 ? '' : 's'}
                                  </span>
                                )}
                              </div>
                              {tool.description && (
                                <p className="text-[11px] text-[#64748B] line-clamp-2">
                                  {tool.description}
                                </p>
                              )}
                              {schemaProps.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {schemaProps.slice(0, 5).map((prop) => (
                                    <span
                                      key={prop}
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                        requiredProps.includes(prop)
                                          ? 'bg-[#635BFF]/10 text-[#635BFF]'
                                          : 'bg-[#F1F5F9] text-[#64748B]'
                                      }`}
                                    >
                                      {prop}
                                      {requiredProps.includes(prop) ? '*' : ''}
                                    </span>
                                  ))}
                                  {schemaProps.length > 5 && (
                                    <span className="text-[10px] text-[#94A3B8]">
                                      +{schemaProps.length - 5}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                         PLAYWRIGHT CLI CONFIGURATION                       */
/* -------------------------------------------------------------------------- */

interface PlaywrightCliViewProps {
  status: PlaywrightCliStatus | null;
  loading: boolean;
  selectedSkillId: string;
  onSelectSkill: (skillId: string) => void;
  onUploadSkill: (payload: { name: string; filename: string; content: string }) => Promise<void>;
  onDeleteSkill: (skillId: string) => Promise<void>;
  onDeleteSkills?: (skillIds: string[]) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export const PlaywrightCliView: React.FC<PlaywrightCliViewProps> = ({
  status,
  loading,
  selectedSkillId,
  onSelectSkill,
  onUploadSkill,
  onDeleteSkill,
  onDeleteSkills,
  onRefresh,
}) => {
  const confirm = useConfirm();
  const [selectedCustomSkillIds, setSelectedCustomSkillIds] = useState<string[]>([]);
  const [copiedIdx, setCopiedIdx] = useState<string | number | null>(null);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [skillName, setSkillName] = useState('');
  const [skillFilename, setSkillFilename] = useState('custom-skill.md');
  const [skillContent, setSkillContent] = useState('');
  const [uploading, setUploading] = useState(false);

  const installedSkills = status?.installedSkills || [];
  const customSkills = status?.customSkills || [];
  const allSkills = [...installedSkills, ...customSkills];
  const activeSkill =
    allSkills.find((s) => s.id === selectedSkillId) || installedSkills[0] || customSkills[0] || null;
  const browsers = status?.browsers || [];
  const installedBrowserCount = browsers.filter((b) => b.installed).length;

  const steps = [
    {
      num: 1,
      title: 'Install Playwright CLI',
      command: 'npm install -g @playwright/cli@latest',
      done: Boolean(status?.cliInstalled),
      detail: status?.cliInstalled
        ? `Detected: ${status.cliVersion || 'Playwright CLI installed'}${status.cliPath ? ` (${status.cliPath})` : ''}`
        : 'Not detected on PATH',
    },
    {
      num: 2,
      title: 'Install Playwright & Browsers',
      command: 'npx playwright install chromium',
      done: Boolean(status?.playwrightInstalled && installedBrowserCount > 0),
      detail:
        status?.playwrightInstalled && installedBrowserCount > 0
          ? `Playwright ${status.playwrightCoreVersion || status.playwrightGlobalVersion || ''} · ${installedBrowserCount}/${browsers.length} browsers ready`
          : 'Playwright runtime or browser binaries missing',
    },
    {
      num: 3,
      title: 'Install or Upload Playwright Skill',
      command: 'npx skills add playwright-cli',
      done: allSkills.length > 0,
      detail:
        allSkills.length > 0
          ? `Active skill: ${activeSkill?.displayName || 'playwright-cli'}`
          : 'No installed or custom skill detected',
    },
    {
      num: 4,
      title: 'Ready to Execute',
      command: '',
      done: Boolean(status?.playwrightInstalled && installedBrowserCount > 0 && allSkills.length > 0),
      detail:
        status?.playwrightInstalled && installedBrowserCount > 0
          ? 'Local Playwright environment verified and ready for Web AI Test Builder runs'
          : 'Resolve the missing installation guidance items above, then click Verify Installation',
    },
  ];

  const handleCopy = async (cmd: string, idx: string | number) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setSkillFilename(file.name);
    if (!skillName.trim()) {
      setSkillName(file.name.replace(/\.(md|txt)$/i, ''));
    }
    setSkillContent(text);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillContent.trim()) return;
    setUploading(true);
    try {
      await onUploadSkill({
        name: skillName.trim() || skillFilename.replace(/\.(md|txt)$/i, '') || 'custom-skill',
        filename: skillFilename || 'SKILL.md',
        content: skillContent,
      });
      setSkillName('');
      setSkillFilename('custom-skill.md');
      setSkillContent('');
      setShowUploadForm(false);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">Playwright CLI & Local Runtime</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Local Playwright detection, installed browser binaries, and custom skill management.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" loading={loading} onClick={onRefresh}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Status
          </Button>
          <Button loading={loading} onClick={onRefresh}>
            Verify Installation
          </Button>
        </div>
      </div>

      {/* Local Playwright Detection Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#64748B]">Playwright CLI</p>
            <StatusBadge status={status?.cliInstalled ? 'Installed' : 'Not Installed'} />
          </div>
          <p className="text-sm font-semibold text-[#111827]">
            {status?.cliVersion || 'Not detected'}
          </p>
          {status?.cliPath && (
            <p className="text-[11px] font-mono text-[#64748B] truncate" title={status.cliPath}>
              {status.cliPath}
            </p>
          )}
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#64748B]">Playwright Runtime</p>
            <StatusBadge status={status?.playwrightInstalled ? 'Installed' : 'Not Installed'} />
          </div>
          <p className="text-sm font-semibold text-[#111827]">
            {status?.playwrightCoreVersion
              ? `playwright-core v${status.playwrightCoreVersion}`
              : status?.playwrightGlobalVersion || 'Not detected'}
          </p>
          <p className="text-[11px] text-[#64748B] truncate">
            {status?.playwrightGlobalVersion
              ? `Global: ${status.playwrightGlobalVersion}`
              : status?.platform || 'Local runtime'}
            {status?.nodeVersion ? ` · Node ${status.nodeVersion}` : ''}
          </p>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#64748B]">Active CLI Skill</p>
            <StatusBadge status={allSkills.length > 0 ? 'Installed' : 'Not Installed'} />
          </div>
          <p className="text-sm font-semibold text-[#111827] truncate">
            {activeSkill?.name || 'None'}
          </p>
          <p className="text-[11px] text-[#64748B] truncate">
            {activeSkill
              ? `${activeSkill.source === 'custom' ? 'User Uploaded' : 'Default Installed'} · ${installedSkills.length} default, ${customSkills.length} custom`
              : 'Install or upload a skill'}
          </p>
        </div>
      </div>

      {/* Installed Browsers Detection */}
      {browsers.length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">Local Browser Binaries</h2>
              {status?.browsersRoot && (
                <p className="text-[11px] font-mono text-[#64748B]">{status.browsersRoot}</p>
              )}
            </div>
            <span className="text-xs text-[#64748B]">
              {installedBrowserCount}/{browsers.length} available
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {browsers.map((b) => (
              <div
                key={b.name}
                className="border border-[#E5E7EB] rounded-[10px] p-3 bg-[#F8FAFC]/50 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#111827]">{b.name}</span>
                  <StatusBadge status={b.installed ? 'Installed' : 'Not Installed'} />
                </div>
                <p className="text-[11px] text-[#64748B]">
                  {b.installed ? `${b.revision || 'Ready'} (${b.source})` : 'Binary missing'}
                </p>
                {b.executablePath && (
                  <p className="text-[10px] font-mono text-[#64748B] truncate" title={b.executablePath}>
                    {b.executablePath}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Missing Installation Guidance */}
      {status?.guidance && status.guidance.length > 0 && (
        <div className="space-y-2.5">
          {status.guidance.map((g, idx) => (
            <div
              key={idx}
              className={`border rounded-[12px] p-4 flex flex-wrap items-center justify-between gap-3 ${
                g.level === 'error'
                  ? 'bg-[#EF4444]/5 border-[#EF4444]/30'
                  : g.level === 'warning'
                    ? 'bg-[#F59E0B]/5 border-[#F59E0B]/30'
                    : 'bg-white border-[#E5E7EB]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className={`h-4 w-4 mt-0.5 shrink-0 ${
                    g.level === 'error' ? 'text-[#EF4444]' : 'text-[#F59E0B]'
                  }`}
                />
                <div>
                  <p className="text-xs font-semibold text-[#111827]">{g.title}</p>
                  <p className="text-xs text-[#64748B] mt-0.5">{g.message}</p>
                </div>
              </div>
              {g.command && (
                <div className="flex items-center gap-2 bg-white border border-[#E5E7EB] rounded-[8px] px-2.5 py-1.5">
                  <code className="text-[11px] font-mono text-[#111827]">{g.command}</code>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleCopy(g.command!, `guide-${idx}`)}
                  >
                    {copiedIdx === `guide-${idx}` ? (
                      <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Skills & Custom Skill Upload */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">Playwright CLI Skills</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Choose between the default installed skill or upload your own custom <code className="font-mono">SKILL.md</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedCustomSkillIds.length > 0 && (
              <Button
                size="sm"
                variant="danger"
                data-has-confirm="true"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Delete ${selectedCustomSkillIds.length} Custom Skill(s)`,
                    message: `Remove ${selectedCustomSkillIds.length} selected custom CLI skill(s)?`,
                    confirmLabel: `Delete ${selectedCustomSkillIds.length} Skill(s)`,
                    variant: 'danger',
                  });
                  if (!ok) return;
                  if (onDeleteSkills) {
                    await onDeleteSkills(selectedCustomSkillIds);
                  } else {
                    for (const sid of selectedCustomSkillIds) {
                      await onDeleteSkill(sid);
                    }
                  }
                  setSelectedCustomSkillIds([]);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected ({selectedCustomSkillIds.length})
              </Button>
            )}
            <Button size="sm" onClick={() => setShowUploadForm((v) => !v)}>
              <Upload className="h-3.5 w-3.5" />
              {showUploadForm ? 'Cancel Upload' : 'Upload Custom Skill'}
            </Button>
          </div>
        </div>

        {showUploadForm && (
          <form
            onSubmit={handleUploadSubmit}
            className="p-4 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Skill Name" required>
                <input
                  className={inputClass}
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="my-ecommerce-skill"
                  required
                />
              </FormField>
              <FormField label="Upload Skill File (.md / .txt)">
                <input
                  type="file"
                  accept=".md,.txt,text/markdown,text/plain"
                  onChange={handleFileChange}
                  className="block w-full text-xs text-[#64748B] file:mr-3 file:py-1.5 file:px-3 file:rounded-[8px] file:border file:border-[#E5E7EB] file:text-xs file:font-medium file:bg-white file:text-[#111827] hover:file:bg-[#F8FAFC] cursor-pointer"
                />
              </FormField>
            </div>
            <FormField label="Skill Instructions (Markdown)" required>
              <textarea
                className={`${textareaClass} font-mono text-xs`}
                rows={6}
                value={skillContent}
                onChange={(e) => setSkillContent(e.target.value)}
                placeholder={'---\nname: my-custom-skill\ndescription: Custom Playwright CLI rules\n---\n- Always snapshot before interacting\n- Wait for network idle after form submissions\n- Scroll elements into view before clicking'}
                required
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setShowUploadForm(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={uploading}>
                Save Custom Skill
              </Button>
            </div>
          </form>
        )}

        {allSkills.length === 0 ? (
          <EmptyState
            icon={Terminal}
            message="No Playwright CLI skills found. Install the default skill or upload a custom SKILL.md."
            actionLabel="Upload Custom Skill"
            onAction={() => setShowUploadForm(true)}
          />
        ) : (
          <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-[10px]">
            {allSkills.map((skill) => {
              const isActive = activeSkill?.id === skill.id;
              return (
                <div
                  key={skill.id}
                  className={`p-3.5 flex flex-wrap items-start justify-between gap-3 transition-colors ${
                    isActive ? 'bg-[#635BFF]/5' : 'bg-white'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {skill.source === 'custom' && (
                      <input
                        type="checkbox"
                        aria-label={`Select custom skill ${skill.displayName}`}
                        checked={selectedCustomSkillIds.includes(skill.id)}
                        onChange={(e) =>
                          setSelectedCustomSkillIds((prev) =>
                            e.target.checked
                              ? [...prev, skill.id]
                              : prev.filter((id) => id !== skill.id)
                          )
                        }
                        className="mt-1 h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[#111827]">{skill.displayName}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                            skill.source === 'custom'
                              ? 'bg-[#3B82F6]/10 text-[#3B82F6]'
                              : 'bg-[#16A34A]/10 text-[#16A34A]'
                          }`}
                        >
                          {skill.source === 'custom' ? 'User Uploaded' : 'Default Installed'}
                        </span>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#635BFF]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Selected Default
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#64748B]">{skill.description}</p>
                      {skill.uploadedAt && (
                        <LiveTimestamp iso={skill.uploadedAt} prefix="Uploaded:" />
                      )}
                      {skill.path && (
                        <p className="text-[11px] font-mono text-[#94A3B8] truncate">{skill.path}</p>
                      )}
                      {skill.directives?.summary && skill.directives.summary.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {skill.directives.summary.map((rule) => (
                            <span
                              key={rule}
                              className="px-1.5 py-0.5 rounded text-[10px] bg-[#F1F5F9] text-[#475569]"
                            >
                              {rule}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant={isActive ? 'secondary' : 'primary'}
                      onClick={() => onSelectSkill(skill.id)}
                      disabled={isActive}
                    >
                      {isActive ? 'Active' : 'Use Skill'}
                    </Button>
                    {skill.source === 'custom' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-has-confirm="true"
                        className="hover:text-[#EF4444]"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Delete Custom Skill',
                            message: `Delete custom skill "${skill.displayName}"?`,
                            confirmLabel: 'Delete Skill',
                            variant: 'danger',
                          });
                          if (!ok) return;
                          setSelectedCustomSkillIds((prev) => prev.filter((id) => id !== skill.id));
                          await onDeleteSkill(skill.id);
                        }}
                        aria-label="Delete custom skill"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4-Step Wizard */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
        {steps.map((step) => (
          <div key={step.num} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className={`h-6 w-6 rounded-full text-xs font-semibold flex items-center justify-center ${
                    step.done
                      ? 'bg-[#16A34A]/15 text-[#16A34A]'
                      : 'bg-[#F1F5F9] text-[#64748B]'
                  }`}
                >
                  {step.done ? <Check className="h-3.5 w-3.5" /> : step.num}
                </span>
                <div>
                  <h3 className="text-sm font-medium text-[#111827]">{step.title}</h3>
                  <p className="text-xs text-[#64748B]">{step.detail}</p>
                </div>
              </div>
              <StatusBadge status={step.done ? 'Passed' : 'Pending'} />
            </div>

            {step.command && (
              <div className="ml-9 flex items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-3 py-2">
                <code className="text-xs font-mono text-[#111827] truncate">{step.command}</code>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleCopy(step.command, step.num)}
                >
                  {copiedIdx === step.num ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Command
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
