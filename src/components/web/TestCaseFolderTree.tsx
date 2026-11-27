import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
} from 'lucide-react';
import { GeneratedTestCase, SavedTestCase, TestCaseFolder } from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { FormField, inputClass, selectClass } from '../ui/FormControls';
import { useConfirm } from '../ui/InteractionFeedbackProvider';

export interface HierarchicalFolderOption {
  id: string;
  name: string;
  path: string;
  depth: number;
  parentId: string | null;
}

export function buildFolderPathMap(folders: TestCaseFolder[]): Map<string, string> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const paths = new Map<string, string>();

  const resolve = (id: string, stack = new Set<string>()): string => {
    if (paths.has(id)) return paths.get(id)!;
    const f = byId.get(id);
    if (!f) return '';
    if (stack.has(id)) return f.name;
    stack.add(id);
    const parentPath = f.parentId ? resolve(f.parentId, stack) : '';
    const fullPath = parentPath ? `${parentPath} / ${f.name}` : f.name;
    paths.set(id, fullPath);
    return fullPath;
  };

  for (const f of folders) resolve(f.id);
  return paths;
}

export function getFolderDescendantIds(folderId: string, folders: TestCaseFolder[]): Set<string> {
  const result = new Set<string>([folderId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of folders) {
      if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        added = true;
      }
    }
  }
  return result;
}

export function buildHierarchicalFolderOptions(
  folders: TestCaseFolder[]
): HierarchicalFolderOption[] {
  const pathMap = buildFolderPathMap(folders);
  const byParent = new Map<string, TestCaseFolder[]>();
  const validIds = new Set(folders.map((f) => f.id));

  for (const f of folders) {
    const pKey = f.parentId && validIds.has(f.parentId) && f.parentId !== f.id ? f.parentId : '__root__';
    const arr = byParent.get(pKey) || [];
    arr.push(f);
    byParent.set(pKey, arr);
  }
  for (const arr of byParent.values()) {
    arr.sort((a, b) => a.name.localeCompare(b.name));
  }

  const out: HierarchicalFolderOption[] = [];
  const visited = new Set<string>();
  const walk = (parentKey: string, depth: number) => {
    const children = byParent.get(parentKey) || [];
    for (const f of children) {
      if (visited.has(f.id)) continue;
      visited.add(f.id);
      out.push({
        id: f.id,
        name: f.name,
        path: pathMap.get(f.id) || f.name,
        depth,
        parentId: parentKey === '__root__' ? null : parentKey,
      });
      walk(f.id, depth + 1);
    }
  };
  walk('__root__', 0);
  return out;
}

interface TestCaseFolderSidebarProps {
  folders: TestCaseFolder[];
  testCases: SavedTestCase[];
  selectedFolderFilter: string; // '__all__' | '__unfiled__' | folderId
  onSelectFolderFilter: (next: string) => void;
  onSaveFolder: (draft: { id?: string; name: string; parentId?: string | null }) => TestCaseFolder;
  onDeleteFolder: (folderId: string) => void;
}

export const TestCaseFolderSidebar: React.FC<TestCaseFolderSidebarProps> = ({
  folders,
  testCases,
  selectedFolderFilter,
  onSelectFolderFilter,
  onSaveFolder,
  onDeleteFolder,
}) => {
  const confirm = useConfirm();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<TestCaseFolder | null>(null);
  const [parentFolderId, setParentFolderId] = useState<string>('');
  const [folderName, setFolderName] = useState('');

  const validFolderIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);
  const unfiledCount = useMemo(
    () => testCases.filter((tc) => !tc.folderId || !validFolderIds.has(tc.folderId)).length,
    [testCases, validFolderIds]
  );

  const countForFolderTree = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of folders) {
      const ids = getFolderDescendantIds(f.id, folders);
      map.set(
        f.id,
        testCases.filter((tc) => tc.folderId && ids.has(tc.folderId)).length
      );
    }
    return map;
  }, [folders, testCases]);

  const byParent = useMemo(() => {
    const map = new Map<string, TestCaseFolder[]>();
    for (const f of folders) {
      const key = f.parentId && validFolderIds.has(f.parentId) && f.parentId !== f.id ? f.parentId : '__root__';
      const arr = map.get(key) || [];
      arr.push(f);
      map.set(key, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => a.name.localeCompare(b.name));
    }
    return map;
  }, [folders, validFolderIds]);

  const hierarchicalOptions = useMemo(() => buildHierarchicalFolderOptions(folders), [folders]);

  const openCreateModal = (parentId = '') => {
    setEditingFolder(null);
    setParentFolderId(parentId);
    setFolderName('');
    setFolderModalOpen(true);
  };

  const openRenameModal = (folder: TestCaseFolder) => {
    setEditingFolder(folder);
    setParentFolderId(folder.parentId || '');
    setFolderName(folder.name);
    setFolderModalOpen(true);
  };

  const handleFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = folderName.trim();
    if (!trimmed) return;
    const saved = onSaveFolder({
      id: editingFolder?.id,
      name: trimmed,
      parentId: parentFolderId || null,
    });
    if (parentFolderId) {
      setExpanded((prev) => ({ ...prev, [parentFolderId]: true }));
    }
    onSelectFolderFilter(saved.id);
    setFolderModalOpen(false);
  };

  const renderBranch = (parentKey: string, depth: number): React.ReactNode => {
    const list = byParent.get(parentKey) || [];
    if (list.length === 0) return null;

    return list.map((folder) => {
      const children = byParent.get(folder.id) || [];
      const hasChildren = children.length > 0;
      const isExpanded = expanded[folder.id] ?? true;
      const active = selectedFolderFilter === folder.id;
      const count = countForFolderTree.get(folder.id) || 0;

      return (
        <div key={folder.id}>
          <div
            className={`group flex items-center justify-between gap-1 rounded-[8px] px-2 py-1.5 text-xs transition-colors ${
              active
                ? 'bg-[#635BFF]/10 text-[#635BFF] font-semibold'
                : 'text-[#334155] hover:bg-[#F8FAFC]'
            }`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) => ({ ...prev, [folder.id]: !isExpanded }))
                  }
                  className="p-0.5 text-[#64748B] hover:text-[#111827] cursor-pointer shrink-0"
                  aria-label={isExpanded ? 'Collapse subfolder' : 'Expand subfolder'}
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}

              <button
                type="button"
                onClick={() => onSelectFolderFilter(folder.id)}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                {active ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#635BFF]" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                )}
                <span className="truncate">{folder.name}</span>
                <span className="ml-auto text-[10px] font-mono text-[#64748B] px-1.5 py-0.2 rounded bg-[#F1F5F9]">
                  {count}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => openCreateModal(folder.id)}
                className="p-1 rounded hover:bg-[#EEF2FF] text-[#64748B] hover:text-[#635BFF] cursor-pointer"
                title={`Create subfolder inside "${folder.name}"`}
                aria-label={`Create subfolder in ${folder.name}`}
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => openRenameModal(folder)}
                className="p-1 rounded hover:bg-[#F1F5F9] text-[#64748B] hover:text-[#111827] cursor-pointer"
                title={`Rename "${folder.name}"`}
                aria-label={`Rename ${folder.name}`}
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                data-has-confirm="true"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Delete Folder "${folder.name}"`,
                    message: `Delete folder "${folder.name}"? Subfolders will move up and any saved test cases inside will stay safe as Unfiled.`,
                    confirmLabel: 'Delete Folder',
                    variant: 'danger',
                  });
                  if (!ok) return;
                  if (selectedFolderFilter === folder.id) {
                    onSelectFolderFilter('__all__');
                  }
                  onDeleteFolder(folder.id);
                }}
                className="p-1 rounded hover:bg-[#FEF2F2] text-[#64748B] hover:text-[#EF4444] cursor-pointer"
                title={`Delete "${folder.name}"`}
                aria-label={`Delete ${folder.name}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>

          {hasChildren && isExpanded && renderBranch(folder.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E5E7EB]">
        <div className="flex items-center gap-1.5">
          <Folder className="h-4 w-4 text-[#635BFF]" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
            Folders &amp; Subfolders
          </h2>
        </div>
        <Button size="sm" variant="secondary" onClick={() => openCreateModal('')}>
          <FolderPlus className="h-3.5 w-3.5" />
          New Folder
        </Button>
      </div>

      <div className="space-y-1">
        <button
          type="button"
          onClick={() => onSelectFolderFilter('__all__')}
          className={`w-full flex items-center justify-between rounded-[8px] px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
            selectedFolderFilter === '__all__'
              ? 'bg-[#635BFF]/10 text-[#635BFF] font-semibold'
              : 'text-[#334155] hover:bg-[#F8FAFC]'
          }`}
        >
          <span>All Test Cases</span>
          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#F1F5F9] text-[#475569]">
            {testCases.length}
          </span>
        </button>

        {unfiledCount > 0 && (
          <button
            type="button"
            onClick={() => onSelectFolderFilter('__unfiled__')}
            className={`w-full flex items-center justify-between rounded-[8px] px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
              selectedFolderFilter === '__unfiled__'
                ? 'bg-[#635BFF]/10 text-[#635BFF] font-semibold'
                : 'text-[#64748B] hover:bg-[#F8FAFC]'
            }`}
          >
            <span>Unfiled (No Folder)</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#F1F5F9] text-[#475569]">
              {unfiledCount}
            </span>
          </button>
        )}

        {folders.length === 0 ? (
          <p className="text-[11px] text-[#94A3B8] px-2.5 py-2">
            No folders created yet. Save REA cases into a folder or click New Folder.
          </p>
        ) : (
          <div className="pt-1 space-y-0.5">{renderBranch('__root__', 0)}</div>
        )}
      </div>

      <Modal
        open={folderModalOpen}
        onClose={() => setFolderModalOpen(false)}
        title={
          editingFolder
            ? `Rename Folder "${editingFolder.name}"`
            : parentFolderId
              ? 'Create Subfolder'
              : 'Create Test Cases Folder'
        }
        description="Organize generated and saved test cases cleanly into folders and nested subfolders."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleFolderSubmit} className="space-y-4">
          <FormField label="Folder Name" required>
            <input
              className={inputClass}
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder={parentFolderId ? 'e.g. Negative Cases' : 'e.g. Login Flows'}
              autoFocus
              required
            />
          </FormField>

          <FormField label="Parent Folder" hint="Optional — select a parent to create a subfolder">
            <select
              className={selectClass}
              value={parentFolderId}
              onChange={(e) => setParentFolderId(e.target.value)}
            >
              <option value="">Top-Level Folder (Root)</option>
              {hierarchicalOptions
                .filter((opt) => !editingFolder || opt.id !== editingFolder.id)
                .map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.path}
                  </option>
                ))}
            </select>
          </FormField>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
            <Button variant="secondary" onClick={() => setFolderModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">
              {editingFolder ? 'Save Folder' : parentFolderId ? 'Create Subfolder' : 'Create Folder'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

interface SaveTestCasesFolderModalProps {
  open: boolean;
  casesToSave: GeneratedTestCase[];
  folders: TestCaseFolder[];
  defaultFolderName?: string;
  onClose: () => void;
  onConfirmSave: (selection: {
    folderId: string | null;
    newFolderName?: string;
    newParentFolderId?: string | null;
  }) => void;
}

export const SaveTestCasesFolderModal: React.FC<SaveTestCasesFolderModalProps> = ({
  open,
  casesToSave,
  folders,
  defaultFolderName = '',
  onClose,
  onConfirmSave,
}) => {
  const folderOptions = useMemo(() => buildHierarchicalFolderOptions(folders), [folders]);
  const [mode, setMode] = useState<'new' | 'existing'>(folders.length > 0 ? 'existing' : 'new');
  const [selectedFolderId, setSelectedFolderId] = useState<string>(folderOptions[0]?.id || '');
  const [newFolderName, setNewFolderName] = useState<string>(defaultFolderName);
  const [newParentFolderId, setNewParentFolderId] = useState<string>('');

  React.useEffect(() => {
    if (open) {
      setMode(folders.length === 0 ? 'new' : 'new');
      setSelectedFolderId(folderOptions[0]?.id || '');
      setNewFolderName(defaultFolderName);
      setNewParentFolderId('');
    }
  }, [open, folders.length, defaultFolderName, folderOptions]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'new') {
      const trimmed = newFolderName.trim();
      if (!trimmed) return;
      onConfirmSave({
        folderId: null,
        newFolderName: trimmed,
        newParentFolderId: newParentFolderId || null,
      });
    } else {
      onConfirmSave({
        folderId: selectedFolderId || null,
      });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Save Generated Test Cases to Folder"
      description={`Choose or create a folder to organize ${casesToSave.length} generated test case(s) inside Test Cases.`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5 rounded-[10px] bg-[#F8FAFC] border border-[#E5E7EB] p-1">
          <button
            type="button"
            onClick={() => setMode('new')}
            className={`flex-1 px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
              mode === 'new'
                ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Create New Folder / Subfolder
          </button>
          <button
            type="button"
            onClick={() => setMode('existing')}
            disabled={folders.length === 0}
            className={`flex-1 px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 ${
              mode === 'existing'
                ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Existing Folder ({folders.length})
          </button>
        </div>

        {mode === 'new' ? (
          <div className="space-y-3">
            <FormField label="Folder Name" required>
              <input
                className={inputClass}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="e.g. Login Positive Suite, Checkout Validations"
                autoFocus
                required
              />
            </FormField>

            {folderOptions.length > 0 && (
              <FormField
                label="Parent Folder"
                hint="Optional — pick a parent folder to save this as a Subfolder"
              >
                <select
                  className={selectClass}
                  value={newParentFolderId}
                  onChange={(e) => setNewParentFolderId(e.target.value)}
                >
                  <option value="">Top-Level Folder (Root)</option>
                  {folderOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.path}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
          </div>
        ) : (
          <FormField label="Select Destination Folder / Subfolder" required>
            <select
              className={selectClass}
              value={selectedFolderId}
              onChange={(e) => setSelectedFolderId(e.target.value)}
            >
              <option value="">Unfiled (No Folder)</option>
              {folderOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.path}
                </option>
              ))}
            </select>
          </FormField>
        )}

        <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F8FAFC] p-3 space-y-1.5">
          <p className="text-[11px] font-semibold text-[#475569]">
            Test Cases to Save ({casesToSave.length}):
          </p>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {casesToSave.map((tc) => (
              <span
                key={tc.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#E5E7EB] text-[11px] text-[#111827]"
              >
                <span className="font-mono font-semibold text-[#4338CA]">{tc.id}</span>
                <span className="truncate max-w-[180px]">{tc.title}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={mode === 'new' && !newFolderName.trim()}
          >
            Save {casesToSave.length} Test Case{casesToSave.length === 1 ? '' : 's'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
