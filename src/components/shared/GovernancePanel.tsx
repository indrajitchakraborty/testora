import React, { useState } from 'react';
import {
  Copy,
  Check,
  KeyRound,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { GovernanceCredential, GovernanceMode, GovernancePolicy } from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { FormField, inputClass, selectClass } from '../ui/FormControls';

interface GovernancePanelProps {
  policy: GovernancePolicy;
  vault: GovernanceCredential[];
  onUpdatePolicy: (next: GovernancePolicy) => void;
  onSaveVaultEntry: (entry: {
    name: string;
    category: GovernanceCredential['category'];
    value: string;
    description?: string;
  }) => Promise<GovernanceCredential | null>;
  onDeleteVaultEntry: (id: string) => Promise<void>;
  onInsertPlaceholder?: (placeholder: string) => void;
  compact?: boolean;
}

const MODE_OPTIONS: Array<{
  value: GovernanceMode;
  title: string;
  desc: string;
}> = [
  {
    value: 'strict-redact',
    title: 'Strict Redact & Tokenize (Recommended)',
    desc: 'Automatically replaces passwords, tokens, API keys, and PII with ephemeral {{SEC_*}} tokens before any LLM/AI CLI call. Secrets are rehydrated locally in Playwright and masked in all logs, reports, and storage.',
  },
  {
    value: 'block-sensitive',
    title: 'Block Prompts Containing Raw Secrets',
    desc: 'Blocks sending prompts to external LLMs if raw credentials are detected. Requires using encrypted Vault placeholders ({{VAULT_*}}) or removing raw secrets.',
  },
  {
    value: 'local-only',
    title: 'Local-Only (Zero External LLM Calls)',
    desc: 'Runs deterministic local Playwright + REA inspection, planning, and test case synthesis with zero data sent to external LLM providers or AI CLIs.',
  },
];

export const GovernancePanel: React.FC<GovernancePanelProps> = ({
  policy,
  vault,
  onUpdatePolicy,
  onSaveVaultEntry,
  onDeleteVaultEntry,
  onInsertPlaceholder,
  compact = false,
}) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<GovernanceCredential['category']>('password');
  const [secretValue, setSecretValue] = useState('');
  const [description, setDescription] = useState('');
  const [savingVault, setSavingVault] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleAddSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !secretValue.trim()) return;
    setSavingVault(true);
    try {
      const saved = await onSaveVaultEntry({
        name: name.trim(),
        category,
        value: secretValue,
        description: description.trim(),
      });
      if (saved) {
        setName('');
        setSecretValue('');
        setDescription('');
      }
    } finally {
      setSavingVault(false);
    }
  };

  const copyPlaceholder = async (id: string, placeholder: string) => {
    const token = `{{${placeholder}}}`;
    try {
      await navigator.clipboard.writeText(token);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-[8px] bg-[#16A34A]/10 text-[#16A34A] flex items-center justify-center">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">
              AI Data Security &amp; Governance
            </h2>
            <p className="text-xs text-[#64748B]">
              Prevents credentials and sensitive data from entering LLM prompts, AI memory, shared context, logs, or reports.
            </p>
          </div>
        </div>
        <StatusBadge status={policy.mode === 'local-only' ? 'Connected' : 'Passed'} />
      </div>

      {/* Mode Selection */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-[#111827]">AI Data Protection Policy</span>
        <div className="grid grid-cols-1 gap-2">
          {MODE_OPTIONS.map((opt) => {
            const active = policy.mode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onUpdatePolicy({ ...policy, mode: opt.value })}
                className={`text-left rounded-[10px] border px-3.5 py-2.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#16A34A]/50 bg-[#F0FDF4]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] hover:border-[#CBD5E1]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#111827]">{opt.title}</span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      active ? 'bg-[#16A34A] text-white' : 'bg-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {active ? 'Active' : 'Select'}
                  </span>
                </div>
                {!compact && <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">{opt.desc}</p>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Governance Toggles */}
      <div className="pt-2 space-y-2.5 border-t border-[#E5E7EB]">
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-[13px] font-medium text-[#111827]">
              Zero-Retention / No LLM Memory Mode
            </p>
            <p className="text-xs text-[#64748B]">
              Enforces ephemeral no-memory directives, disables telemetry/session storage on AI CLIs, and sets <code className="font-mono">store: false</code> where supported.
            </p>
          </div>
          <input
            type="checkbox"
            checked={policy.zeroRetentionMode}
            onChange={(e) => onUpdatePolicy({ ...policy, zeroRetentionMode: e.target.checked })}
            className="h-4 w-4 accent-[#16A34A] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-[13px] font-medium text-[#111827]">
              Mask Secrets in Logs, Console &amp; HTML/PDF Reports
            </p>
            <p className="text-xs text-[#64748B]">
              Automatically scrubs credentials and tokens from execution logs, error messages, and saved reports.
            </p>
          </div>
          <input
            type="checkbox"
            checked={policy.redactPersistentStorage}
            onChange={(e) =>
              onUpdatePolicy({ ...policy, redactPersistentStorage: e.target.checked })
            }
            className="h-4 w-4 accent-[#16A34A] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-[13px] font-medium text-[#111827]">
              Redact PII (Emails, SSNs, Credit Cards) in AI Prompts
            </p>
            <p className="text-xs text-[#64748B]">
              Tokenizes email addresses and PII before sending prompts or REA DOM excerpts to AI models.
            </p>
          </div>
          <input
            type="checkbox"
            checked={policy.redactPiiInAiPrompts}
            onChange={(e) =>
              onUpdatePolicy({ ...policy, redactPiiInAiPrompts: e.target.checked })
            }
            className="h-4 w-4 accent-[#16A34A] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-[13px] font-medium text-[#111827]">
              REA Passive Security &amp; Secret-Exposure Audit
            </p>
            <p className="text-xs text-[#64748B]">
              Uses REA CDP inspection to detect password forms, insecure HTTP auth, exposed bundle tokens, and auth storage keys.
            </p>
          </div>
          <input
            type="checkbox"
            checked={policy.reaSecurityAudit}
            onChange={(e) => onUpdatePolicy({ ...policy, reaSecurityAudit: e.target.checked })}
            className="h-4 w-4 accent-[#16A34A] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-[13px] font-medium text-[#111827]">
              Block External AI Testing on High-Risk Security Exposure
            </p>
            <p className="text-xs text-[#64748B]">
              Blocks external LLM planning/generation if REA detects high-risk findings (HTTP credential forms, GET password forms, or leaked API keys/JWTs).
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(policy.blockOnHighRiskExposure)}
            onChange={(e) =>
              onUpdatePolicy({ ...policy, blockOnHighRiskExposure: e.target.checked })
            }
            className="h-4 w-4 accent-[#16A34A] cursor-pointer"
          />
        </label>
      </div>

      {/* Encrypted Credential Vault */}
      <div className="pt-3 border-t border-[#E5E7EB] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#635BFF]" />
            <div>
              <h3 className="text-xs font-semibold text-[#111827]">
                Encrypted Credential Vault ({vault.length})
              </h3>
              <p className="text-[11px] text-[#64748B]">
                AES-256-GCM encrypted locally. Use <code className="font-mono">{'{{VAULT_NAME}}'}</code> in any prompt — injected only into Playwright, never sent to AI.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleAddSecret} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3">
          <div className="sm:col-span-3">
            <FormField label="Credential Name" required>
              <input
                className={`${inputClass} text-xs font-mono`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="QA_PASSWORD"
                required
              />
            </FormField>
          </div>
          <div className="sm:col-span-3">
            <FormField label="Category">
              <select
                className={`${selectClass} text-xs`}
                value={category}
                onChange={(e) => setCategory(e.target.value as GovernanceCredential['category'])}
              >
                <option value="password">Password</option>
                <option value="credential">Username / Credential</option>
                <option value="api_key">API Key</option>
                <option value="token">Bearer / Auth Token</option>
                <option value="pii">PII / Email</option>
              </select>
            </FormField>
          </div>
          <div className="sm:col-span-4">
            <FormField label="Secret Value" required>
              <input
                type="password"
                className={`${inputClass} text-xs font-mono`}
                value={secretValue}
                onChange={(e) => setSecretValue(e.target.value)}
                placeholder="••••••••••••"
                required
              />
            </FormField>
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" loading={savingVault} className="w-full">
              <Plus className="h-3.5 w-3.5" />
              Save
            </Button>
          </div>
        </form>

        {vault.length > 0 ? (
          <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-[10px] overflow-hidden">
            {vault.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound className="h-3.5 w-3.5 text-[#635BFF] shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-[#111827]">{item.name}</span>
                      <code className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA] font-mono text-[11px]">
                        {`{{${item.placeholder}}}`}
                      </code>
                      <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">
                        {item.category}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#64748B]">
                      Encrypted: {item.maskedPreview || '••••••'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onInsertPlaceholder && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onInsertPlaceholder(`{{${item.placeholder}}}`)}
                    >
                      Insert
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => copyPlaceholder(item.id, item.placeholder)}
                    title="Copy placeholder token"
                  >
                    {copiedId === item.id ? (
                      <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="hover:text-[#EF4444]"
                    onClick={() => void onDeleteVaultEntry(item.id)}
                    title="Delete vaulted credential"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[11px] text-[#64748B] bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-[8px] px-3 py-2">
            <ShieldAlert className="h-3.5 w-3.5 text-[#635BFF] shrink-0" />
            <span>
              No vaulted credentials yet. Even without vault entries, Testora automatically redacts raw credentials detected in prompts before any AI/LLM call.
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
