import React from 'react';
import { Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { GovernanceCredential, GovernancePolicy } from '../../types';
import { Button } from '../ui/Button';
import { ClientSecretMatch, governanceModeLabel } from '../../utils/governance';

interface GovernancePromptBannerProps {
  policy: GovernancePolicy;
  matches: ClientSecretMatch[];
  categories: string[];
  onProtectInVault?: () => Promise<void>;
  protecting?: boolean;
  onOpenGovernanceSettings?: () => void;
  vaultCount?: number;
}

export const GovernancePromptBanner: React.FC<GovernancePromptBannerProps> = ({
  policy,
  matches,
  categories,
  onProtectInVault,
  protecting = false,
  onOpenGovernanceSettings,
  vaultCount = 0,
}) => {
  const hasSecrets = matches.length > 0;
  const isBlockedMode = policy.mode === 'block-sensitive' && hasSecrets;
  const isLocalOnly = policy.mode === 'local-only';

  const toneClass = isBlockedMode
    ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
    : hasSecrets
      ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]';

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3.5 py-2 text-xs ${toneClass}`}
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        {isBlockedMode ? (
          <ShieldAlert className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
        ) : (
          <ShieldCheck
            className={`h-4 w-4 shrink-0 mt-0.5 ${hasSecrets ? 'text-[#059669]' : 'text-[#635BFF]'}`}
          />
        )}
        <div className="min-w-0">
          <div className="font-semibold flex flex-wrap items-center gap-1.5">
            <span>
              {isBlockedMode
                ? `Governance Blocked: ${matches.length} raw credential/sensitive value(s) detected (${categories.join(', ')})`
                : hasSecrets
                  ? `Data Governance Active: ${matches.length} credential/sensitive value(s) protected (${categories.join(', ')})`
                  : `AI Data Governance: ${governanceModeLabel(policy.mode)}`}
            </span>
            {policy.zeroRetentionMode && (
              <span className="px-1.5 py-0.5 rounded bg-white/80 border border-current/15 text-[10px] font-medium">
                Zero-Retention / No LLM Memory
              </span>
            )}
            {vaultCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-white/80 border border-current/15 text-[10px] font-medium">
                {vaultCount} Vault Secret(s)
              </span>
            )}
          </div>
          <p className="text-[11px] opacity-90 mt-0.5 leading-snug">
            {isBlockedMode
              ? 'Your current policy blocks sending prompts containing raw secrets to external AI. Move them to the Encrypted Vault or switch to Strict Redact / Local-Only.'
              : hasSecrets
                ? isLocalOnly
                  ? 'Local-Only mode is active: execution runs deterministically with REA + Playwright without sending anything to external LLMs.'
                  : 'Raw secrets will be tokenized ({{SEC_*}}) before LLM planning, never stored in AI memory, injected only locally into Playwright, and masked in logs/reports.'
                : 'REA + Playwright inspection outputs and prompt inputs are automatically scrubbed before any AI/LLM call.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {hasSecrets && onProtectInVault && (
          <Button
            size="sm"
            variant="secondary"
            loading={protecting}
            onClick={() => void onProtectInVault()}
            title="Encrypt detected secrets in the local server Vault and replace them with {{VAULT_*}} placeholders"
          >
            <Lock className="h-3.5 w-3.5 text-[#635BFF]" />
            Move to Encrypted Vault
          </Button>
        )}
        {onOpenGovernanceSettings && (
          <Button size="sm" variant="ghost" onClick={onOpenGovernanceSettings}>
            Policy &amp; Vault
          </Button>
        )}
      </div>
    </div>
  );
};

export async function protectMatchesInPrompt(
  promptText: string,
  matches: ClientSecretMatch[],
  onSaveVaultEntry: (entry: {
    name: string;
    category: GovernanceCredential['category'];
    value: string;
  }) => Promise<GovernanceCredential | null>
): Promise<string> {
  let updated = promptText;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const saved = await onSaveVaultEntry({
      name: `${m.suggestedName}_${i + 1}`,
      category: m.category,
      value: m.value,
    });
    if (saved?.placeholder) {
      updated = updated.split(m.value).join(`{{${saved.placeholder}}}`);
    }
  }
  return updated;
}
