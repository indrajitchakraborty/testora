import React from 'react';
import { AlertTriangle, CheckCircle2, Settings, Sparkles } from 'lucide-react';
import { LlmConfig } from '../../types';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { BUILT_IN_LLM_PROVIDERS, LlmProviderPanel } from './LlmProviderPanel';

export const LLM_NOT_CONFIGURED_MESSAGE =
  'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before running prompt-based tests, prompt enhancements, or REA AI test generation.';

export function isLlmConfigured(config?: LlmConfig | null): boolean {
  if (!config || config.status === 'unconfigured' || !config.model?.trim()) return false;
  const preset = BUILT_IN_LLM_PROVIDERS.find((p) => p.id === config.providerId);
  if (!preset) return false;
  const effectiveBaseUrl = (config.baseUrl || preset.defaultBaseUrl || '').trim();
  if (!effectiveBaseUrl) return false;
  if (preset.requiresApiKey && !config.apiKey?.trim() && !config.apiKeyConfigured) return false;
  return true;
}

interface LlmRequiredBannerProps {
  message?: string | null;
  isError?: boolean;
  onConfigureLlm: () => void;
  onDismiss?: () => void;
}

export const LlmRequiredBanner: React.FC<LlmRequiredBannerProps> = ({
  message,
  isError = false,
  onConfigureLlm,
  onDismiss,
}) => {
  const tone = isError
    ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
    : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]';
  const subTone = isError ? 'text-[#B91C1C]' : 'text-[#A16207]';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-xs ${tone}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-semibold">
            {isError ? 'LLM Not Configured — Action Blocked' : 'LLM Configuration Required for Prompt Execution'}
          </div>
          <p className={`mt-0.5 leading-relaxed ${subTone}`}>
            {message || LLM_NOT_CONFIGURED_MESSAGE}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {onDismiss && (
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        )}
        <Button size="sm" variant="primary" onClick={onConfigureLlm}>
          <Sparkles className="h-3.5 w-3.5" />
          Configure LLM
        </Button>
      </div>
    </div>
  );
};

interface LlmRequiredDialogProps {
  open: boolean;
  message: string;
  actionLabel?: string;
  onClose: () => void;
  onConfigureNow: () => void;
  onOpenSettings: () => void;
}

export const LlmRequiredDialog: React.FC<LlmRequiredDialogProps> = ({
  open,
  message,
  actionLabel,
  onClose,
  onConfigureNow,
  onOpenSettings,
}) => (
  <Modal
    open={open}
    onClose={onClose}
    title="LLM Configuration Required"
    description={
      actionLabel
        ? `Cannot ${actionLabel} because no LLM provider is configured.`
        : 'Cannot run prompt-based AI execution until an LLM provider is configured.'
    }
    maxWidth="max-w-lg"
  >
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
        <AlertTriangle className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-[13px]">LLM is not configured in Settings</p>
          <p className="leading-relaxed text-[#B91C1C]">
            {message || LLM_NOT_CONFIGURED_MESSAGE}
          </p>
        </div>
      </div>
      <p className="text-xs text-[#64748B] leading-relaxed">
        Click <strong className="text-[#111827]">Configure LLM Now</strong> to set up your provider, API key, and model right here without losing your prompt or test setup.
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="secondary" onClick={onOpenSettings}>
          <Settings className="h-3.5 w-3.5" />
          Open Settings
        </Button>
        <Button onClick={onConfigureNow}>
          <Sparkles className="h-3.5 w-3.5" />
          Configure LLM Now
        </Button>
      </div>
    </div>
  </Modal>
);

interface QuickLlmConfigModalProps {
  open: boolean;
  config: LlmConfig;
  onClose: () => void;
  onSave: (next: LlmConfig) => void;
  onNotify: (title: string, variant: 'info' | 'success' | 'error' | 'warning', desc?: string) => void;
  onOpenFullSettings: () => void;
}

export const QuickLlmConfigModal: React.FC<QuickLlmConfigModalProps> = ({
  open,
  config,
  onClose,
  onSave,
  onNotify,
  onOpenFullSettings,
}) => {
  const ready = isLlmConfigured(config);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Configure LLM Provider"
      description="Configure your AI provider and model right here so you can run prompt-based tests and REA AI generation immediately."
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {ready && (
          <div className="flex items-center gap-2 rounded-[10px] border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2 text-xs text-[#15803D]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              LLM is configured (<strong>{config.model}</strong>). Click{' '}
              <strong>Done &amp; Continue</strong> to run your test.
            </span>
          </div>
        )}
        <LlmProviderPanel config={config} onSave={onSave} onNotify={onNotify} />
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
          <Button variant="ghost" onClick={onOpenFullSettings}>
            <Settings className="h-3.5 w-3.5" />
            Open Full Settings
          </Button>
          <Button variant={ready ? 'primary' : 'secondary'} onClick={onClose}>
            {ready ? 'Done & Continue' : 'Close'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
