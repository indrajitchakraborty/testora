import React, { useState } from 'react';
import {
  Layers,
  KeyRound,
  Plus,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  ChevronRight,
  Play,
  Lock,
  CheckCircle2,
  Link2,
} from 'lucide-react';
import {
  ApiCollection,
  ApiEnvironment,
  ApiEnvironmentVariable,
  ApiProject,
  ApiTest,
} from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { uid } from '../../utils/helpers';

const VAULT_SENTINEL = '__SAVED_IN_VAULT__';

/* -------------------------------------------------------------------------- */
/*                               API COLLECTIONS                              */
/* -------------------------------------------------------------------------- */

interface ApiCollectionsViewProps {
  collections: ApiCollection[];
  projects?: ApiProject[];
  tests: ApiTest[];
  onSaveCollection: (col: Omit<ApiCollection, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => void;
  onDeleteCollection: (id: string) => void;
  onDeleteCollections?: (ids: string[]) => void;
  onOpenTest: (testId: string) => void;
  onRunTest: (test: ApiTest) => void;
  onRunCollection?: (col: ApiCollection) => void;
}

export const ApiCollectionsView: React.FC<ApiCollectionsViewProps> = ({
  collections,
  projects = [],
  tests,
  onSaveCollection,
  onDeleteCollection,
  onDeleteCollections,
  onOpenTest,
  onRunTest,
  onRunCollection,
}) => {
  const confirm = useConfirm();
  const [checkedColIds, setCheckedColIds] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApiCollection | null>(null);
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [description, setDescription] = useState('');
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const openModal = (col?: ApiCollection) => {
    setEditing(col || null);
    setName(col?.name || '');
    setProjectId(col?.projectId || projects[0]?.id || '');
    setDescription(col?.description || '');
    const initialIds = col
      ? Array.from(
          new Set([
            ...(col.testIds || []),
            ...tests.filter((t) => t.collectionId === col.id).map((t) => t.id),
          ])
        )
      : [];
    setSelectedTestIds(initialIds);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSaveCollection({
      id: editing?.id,
      projectId: projectId || undefined,
      name: name.trim(),
      description: description.trim(),
      testIds: selectedTestIds,
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">API Collections</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Group related endpoints into reusable suites.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {checkedColIds.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              data-has-confirm="true"
              onClick={async () => {
                const ok = await confirm({
                  title: `Delete ${checkedColIds.length} Collection(s)`,
                  message: `Delete ${checkedColIds.length} selected API collection(s)?`,
                  confirmLabel: `Delete (${checkedColIds.length})`,
                  variant: 'danger',
                });
                if (!ok) return;
                if (onDeleteCollections) onDeleteCollections(checkedColIds);
                else checkedColIds.forEach((id) => onDeleteCollection(id));
                setCheckedColIds([]);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({checkedColIds.length})
            </Button>
          )}
          <Button onClick={() => openModal()}>
            <Plus className="h-4 w-4" />
            Create Collection
          </Button>
        </div>
      </div>

      {collections.length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
            <input
              type="checkbox"
              checked={collections.length > 0 && collections.every((c) => checkedColIds.includes(c.id))}
              onChange={(e) =>
                setCheckedColIds(e.target.checked ? collections.map((c) => c.id) : [])
              }
              className="h-4 w-4 accent-[#635BFF] cursor-pointer"
            />
            <span>Select All Collections ({collections.length})</span>
          </label>
          {checkedColIds.length > 0 && (
            <button
              type="button"
              onClick={() => setCheckedColIds([])}
              className="text-xs text-[#635BFF] hover:underline cursor-pointer"
            >
              Clear ({checkedColIds.length})
            </button>
          )}
        </div>
      )}

      {collections.length === 0 ? (
        <EmptyState
          icon={Layers}
          message="No API collections created yet."
          actionLabel="Create Collection"
          onAction={() => openModal()}
        />
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
          {collections.map((col) => {
            const colTests = tests.filter(
              (t) => col.testIds.includes(t.id) || t.collectionId === col.id
            );
            const isOpen = expanded[col.id] ?? true;

            return (
              <div key={col.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Select collection ${col.name}`}
                      checked={checkedColIds.includes(col.id)}
                      onChange={(e) =>
                        setCheckedColIds((prev) =>
                          e.target.checked
                            ? [...prev, col.id]
                            : prev.filter((id) => id !== col.id)
                        )
                      }
                      className="mt-1 h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => setExpanded((prev) => ({ ...prev, [col.id]: !isOpen }))}
                      className="flex items-center gap-2 text-left cursor-pointer"
                    >
                      <ChevronRight
                        className={`h-4 w-4 text-[#64748B] transition-transform duration-150 ${
                          isOpen ? 'rotate-90' : ''
                        }`}
                      />
                      <div>
                        <h3 className="text-sm font-semibold text-[#111827]">
                          {col.name}{' '}
                          <span className="text-xs font-normal text-[#64748B]">
                            ({colTests.length})
                          </span>
                        </h3>
                        {col.description && (
                          <p className="text-xs text-[#64748B]">{col.description}</p>
                        )}
                        <div className="flex flex-wrap gap-x-3 mt-0.5">
                          <LiveTimestamp iso={col.createdAt} prefix="Cr:" showRelative={false} />
                          <LiveTimestamp iso={col.updatedAt} prefix="Upd:" />
                        </div>
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {onRunCollection && colTests.length > 0 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onRunCollection(col)}
                        title="Run all tests in this collection sequentially (with chaining)"
                      >
                        <Link2 className="h-3.5 w-3.5 text-[#635BFF]" />
                        Run Sequence
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => openModal(col)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-has-confirm="true"
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Delete Collection',
                          message: `Delete API collection "${col.name}"?`,
                          confirmLabel: 'Delete Collection',
                          variant: 'danger',
                        });
                        if (!ok) return;
                        setCheckedColIds((prev) => prev.filter((id) => id !== col.id));
                        onDeleteCollection(col.id);
                      }}
                      className="hover:text-[#EF4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {isOpen && colTests.length > 0 && (
                  <div className="mt-3 ml-6 border-l border-[#E5E7EB] pl-4 space-y-1.5">
                    {colTests.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-[8px] hover:bg-[#F8FAFC]"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenTest(t.id)}
                          className="flex items-center gap-2 text-left min-w-0 cursor-pointer"
                        >
                          <span className="font-mono text-[11px] font-semibold text-[#3B82F6] w-14">
                            {t.method}
                          </span>
                          <span className="text-[13px] text-[#111827] truncate">{t.name}</span>
                        </button>
                        <Button size="sm" variant="ghost" onClick={() => onRunTest(t)}>
                          <Play className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Collection' : 'Create Collection'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField label="Collection Name" required>
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. User Authentication"
              required
            />
          </FormField>
          {projects.length > 0 && (
            <FormField label="Project">
              <select
                className={selectClass}
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          <FormField label="Description">
            <textarea
              className={textareaClass}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>
          {tests.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#111827]">Include API Tests</span>
              <div className="max-h-40 overflow-y-auto border border-[#E5E7EB] rounded-[10px] divide-y divide-[#E5E7EB]">
                {tests.map((t) => (
                  <label
                    key={t.id}
                    className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-[#F8FAFC]"
                  >
                    <input
                      type="checkbox"
                      checked={selectedTestIds.includes(t.id)}
                      onChange={(e) =>
                        setSelectedTestIds((prev) =>
                          e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                        )
                      }
                      className="accent-[#635BFF]"
                    />
                    <span className="font-mono font-semibold text-[#3B82F6]">{t.method}</span>
                    <span className="text-[#111827] truncate">{t.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Create Collection'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                              API ENVIRONMENTS                              */
/* -------------------------------------------------------------------------- */

interface ApiEnvironmentsViewProps {
  environments: ApiEnvironment[];
  activeEnvironmentId?: string;
  onSetActiveEnvironment?: (id: string) => void;
  onSaveEnvironment: (
    env: Omit<ApiEnvironment, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => void;
  onDeleteEnvironment: (id: string) => void;
  onDeleteEnvironments?: (ids: string[]) => void;
}

export const ApiEnvironmentsView: React.FC<ApiEnvironmentsViewProps> = ({
  environments,
  activeEnvironmentId = '',
  onSetActiveEnvironment,
  onSaveEnvironment,
  onDeleteEnvironment,
  onDeleteEnvironments,
}) => {
  const confirm = useConfirm();
  const [selectedEnvIds, setSelectedEnvIds] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApiEnvironment | null>(null);
  const [name, setName] = useState('Development');
  const [baseUrl, setBaseUrl] = useState('https://');
  const [variables, setVariables] = useState<ApiEnvironmentVariable[]>([]);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  const openModal = (env?: ApiEnvironment) => {
    setEditing(env || null);
    setName(env?.name || 'Development');
    setBaseUrl(env?.baseUrl || 'https://');
    setVariables(env?.variables || [{ id: uid('var'), key: 'API_KEY', value: '', sensitive: true }]);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSaveEnvironment({
      id: editing?.id,
      name: name.trim(),
      baseUrl: baseUrl.trim(),
      variables: variables.filter((v) => v.key.trim()),
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">API Environments</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Define Development, Staging, or Production variables with masked secrets.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selectedEnvIds.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              data-has-confirm="true"
              onClick={async () => {
                const ok = await confirm({
                  title: `Delete ${selectedEnvIds.length} Environment(s)`,
                  message: `Delete ${selectedEnvIds.length} selected API environment(s)?`,
                  confirmLabel: `Delete (${selectedEnvIds.length})`,
                  variant: 'danger',
                });
                if (!ok) return;
                if (onDeleteEnvironments) onDeleteEnvironments(selectedEnvIds);
                else selectedEnvIds.forEach((id) => onDeleteEnvironment(id));
                setSelectedEnvIds([]);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedEnvIds.length})
            </Button>
          )}
          <Button onClick={() => openModal()}>
            <Plus className="h-4 w-4" />
            Add Environment
          </Button>
        </div>
      </div>

      {environments.length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
            <input
              type="checkbox"
              checked={
                environments.length > 0 &&
                environments.every((env) => selectedEnvIds.includes(env.id))
              }
              onChange={(e) =>
                setSelectedEnvIds(e.target.checked ? environments.map((env) => env.id) : [])
              }
              className="h-4 w-4 accent-[#635BFF] cursor-pointer"
            />
            <span>Select All Environments ({environments.length})</span>
          </label>
          {selectedEnvIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedEnvIds([])}
              className="text-xs text-[#635BFF] hover:underline cursor-pointer"
            >
              Clear ({selectedEnvIds.length})
            </button>
          )}
        </div>
      )}

      {environments.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          message="No API environments configured yet."
          actionLabel="Add Environment"
          onAction={() => openModal()}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {environments.map((env) => (
            <div
              key={env.id}
              className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    aria-label={`Select environment ${env.name}`}
                    checked={selectedEnvIds.includes(env.id)}
                    onChange={(e) =>
                      setSelectedEnvIds((prev) =>
                        e.target.checked
                          ? [...prev, env.id]
                          : prev.filter((id) => id !== env.id)
                      )
                    }
                    className="mt-1 h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#111827]">{env.name}</h3>
                      {activeEnvironmentId === env.id && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0FDF4] border border-[#BBF7D0] text-[10px] font-semibold text-[#15803D]">
                          <CheckCircle2 className="h-3 w-3" />
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-[#64748B] mt-0.5 truncate">{env.baseUrl}</p>
                    <div className="flex flex-wrap gap-x-3 mt-1">
                      <LiveTimestamp iso={env.createdAt} prefix="Cr:" showRelative={false} />
                      <LiveTimestamp iso={env.updatedAt} prefix="Upd:" />
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {onSetActiveEnvironment && activeEnvironmentId !== env.id && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onSetActiveEnvironment(env.id)}
                    >
                      Set Active
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => openModal(env)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    data-has-confirm="true"
                    onClick={async () => {
                      const ok = await confirm({
                        title: 'Delete Environment',
                        message: `Delete API environment "${env.name}"?`,
                        confirmLabel: 'Delete Environment',
                        variant: 'danger',
                      });
                      if (!ok) return;
                      setSelectedEnvIds((prev) => prev.filter((id) => id !== env.id));
                      onDeleteEnvironment(env.id);
                    }}
                    className="hover:text-[#EF4444]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {env.variables.length > 0 && (
                <div className="border-t border-[#E5E7EB] pt-2.5 space-y-1.5">
                  {env.variables.map((v) => {
                    const isEncrypted = v.sensitive && v.value === VAULT_SENTINEL;
                    const isShown = (revealed[v.id] || !v.sensitive) && !isEncrypted;
                    return (
                      <div key={v.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-[#111827] flex items-center gap-1">
                          {v.sensitive && <Lock className="h-3 w-3 text-[#16A34A]" />}
                          {`{{${v.key}}}`}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[#64748B]">
                            {isEncrypted
                              ? v.maskedPreview || 'AES-256 Encrypted'
                              : isShown
                                ? v.value || '—'
                                : '••••••••'}
                          </span>
                          {v.sensitive && !isEncrypted && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealed((prev) => ({ ...prev, [v.id]: !prev[v.id] }))
                              }
                              className="p-0.5 text-[#64748B] hover:text-[#111827] cursor-pointer"
                              aria-label={isShown ? 'Hide value' : 'Reveal value'}
                            >
                              {isShown ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Environment' : 'Create Environment'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Environment Name" required>
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Development / Staging / Production"
                required
              />
            </FormField>
            <FormField label="Base URL">
              <input
                type="url"
                className={inputClass}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.staging.example.com"
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#111827]">Variables</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setVariables((prev) => [
                    ...prev,
                    { id: uid('var'), key: '', value: '', sensitive: true },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Variable
              </Button>
            </div>
            {variables.map((v) => (
              <div key={v.id} className="flex items-center gap-2">
                <input
                  className={`${inputClass} h-8 text-xs font-mono`}
                  value={v.key}
                  placeholder="KEY"
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((item) =>
                        item.id === v.id ? { ...item, key: e.target.value } : item
                      )
                    )
                  }
                />
                <input
                  type={v.sensitive ? 'password' : 'text'}
                  className={`${inputClass} h-8 text-xs font-mono`}
                  value={v.value === VAULT_SENTINEL ? '' : v.value}
                  placeholder={
                    v.value === VAULT_SENTINEL
                      ? `Encrypted (${v.maskedPreview || '••••'}) — type to replace`
                      : 'Value'
                  }
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((item) =>
                        item.id === v.id ? { ...item, value: e.target.value } : item
                      )
                    )
                  }
                />
                <label className="flex items-center gap-1 text-[11px] text-[#64748B] shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={v.sensitive}
                    onChange={(e) =>
                      setVariables((prev) =>
                        prev.map((item) =>
                          item.id === v.id ? { ...item, sensitive: e.target.checked } : item
                        )
                      )
                    }
                    className="accent-[#635BFF]"
                  />
                  Secret
                </label>
                <button
                  type="button"
                  onClick={() => setVariables((prev) => prev.filter((item) => item.id !== v.id))}
                  className="p-1 text-[#64748B] hover:text-[#EF4444] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Environment' : 'Create Environment'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
