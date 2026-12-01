import React from 'react';
import { Globe, Braces, Cpu, Terminal, CheckCircle2 } from 'lucide-react';
import {
  AppPreferences,
  BrowserType,
  ExecutionMode,
  GovernanceCredential,
  GovernancePolicy,
  LlmConfig,
  TestingApproach,
} from '../../types';
import { Button } from '../ui/Button';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { FormField, inputClass, selectClass } from '../ui/FormControls';
import { LlmProviderPanel } from './LlmProviderPanel';
import { GovernancePanel } from './GovernancePanel';
import { DEFAULT_CLIENT_GOVERNANCE_POLICY } from '../../utils/governance';

interface SettingsViewProps {
  llmConfig: LlmConfig;
  onUpdateLlm: (next: LlmConfig) => void;
  governancePolicy?: GovernancePolicy;
  credentialVault?: GovernanceCredential[];
  onUpdateGovernancePolicy?: (next: GovernancePolicy) => void;
  onSaveVaultEntry?: (entry: {
    name: string;
    category: GovernanceCredential['category'];
    value: string;
    description?: string;
  }) => Promise<GovernanceCredential | null>;
  onDeleteVaultEntry?: (id: string) => Promise<void>;
  preferences: AppPreferences;
  onUpdate: (next: AppPreferences) => void;
  onNotify: (title: string, variant: 'info' | 'success' | 'error' | 'warning', desc?: string) => void;
  onResetWorkspace?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  llmConfig,
  onUpdateLlm,
  governancePolicy = DEFAULT_CLIENT_GOVERNANCE_POLICY,
  credentialVault = [],
  onUpdateGovernancePolicy,
  onSaveVaultEntry,
  onDeleteVaultEntry,
  preferences,
  onUpdate,
  onNotify,
  onResetWorkspace,
}) => {
  const confirm = useConfirm();
  return (
    <div className="max-w-3xl space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-semibold text-[#111827]">Settings & Preferences</h1>
        <p className="text-[13px] text-[#64748B] mt-1">
          Configure your AI model provider, data security governance, and default execution preferences across Testora.
        </p>
      </div>

      <LlmProviderPanel config={llmConfig} onSave={onUpdateLlm} onNotify={onNotify} />

      {onUpdateGovernancePolicy && onSaveVaultEntry && onDeleteVaultEntry && (
        <GovernancePanel
          policy={governancePolicy}
          vault={credentialVault}
          onUpdatePolicy={onUpdateGovernancePolicy}
          onSaveVaultEntry={onSaveVaultEntry}
          onDeleteVaultEntry={onDeleteVaultEntry}
        />
      )}

      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#111827]">Execution Defaults</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Default Browser">
            <select
              className={selectClass}
              value={preferences.defaultBrowser}
              onChange={(e) =>
                onUpdate({ ...preferences, defaultBrowser: e.target.value as BrowserType })
              }
            >
              <option value="Chromium">Chromium</option>
              <option value="Firefox">Firefox</option>
              <option value="WebKit">WebKit</option>
            </select>
          </FormField>

          <FormField label="Default Execution Mode">
            <select
              className={selectClass}
              value={preferences.defaultExecutionMode}
              onChange={(e) =>
                onUpdate({
                  ...preferences,
                  defaultExecutionMode: e.target.value as ExecutionMode,
                })
              }
            >
              <option value="Headless">Headless</option>
              <option value="Headed">Headed</option>
            </select>
          </FormField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Default Request / Step Timeout (ms)">
            <input
              type="number"
              min={3000}
              max={120000}
              step={1000}
              className={inputClass}
              value={preferences.defaultTimeoutMs}
              onChange={(e) =>
                onUpdate({ ...preferences, defaultTimeoutMs: Number(e.target.value) || 15000 })
              }
            />
          </FormField>

          <FormField label="Max Transient Retries (0–3)">
            <input
              type="number"
              min={0}
              max={3}
              step={1}
              className={inputClass}
              value={preferences.maxRetries ?? 2}
              onChange={(e) =>
                onUpdate({
                  ...preferences,
                  maxRetries: Math.max(0, Math.min(3, Number(e.target.value) || 0)),
                })
              }
            />
          </FormField>
        </div>

        <div className="pt-2 space-y-3 border-t border-[#E5E7EB]">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-[13px] font-medium text-[#111827]">Auto-save before running tests</p>
              <p className="text-xs text-[#64748B]">Persist test edits automatically on Run Test.</p>
            </div>
            <input
              type="checkbox"
              checked={preferences.autoSaveTests}
              onChange={(e) => onUpdate({ ...preferences, autoSaveTests: e.target.checked })}
              className="h-4 w-4 accent-[#635BFF] cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-[13px] font-medium text-[#111827]">Compact table density</p>
              <p className="text-xs text-[#64748B]">Use tighter row padding in project and run tables.</p>
            </div>
            <input
              type="checkbox"
              checked={preferences.compactDensity}
              onChange={(e) => onUpdate({ ...preferences, compactDensity: e.target.checked })}
              className="h-4 w-4 accent-[#635BFF] cursor-pointer"
            />
          </label>
        </div>
      </div>

      {onResetWorkspace && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">Clear Workspace Data</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Remove all locally saved projects, tests, collections, environments, and reports.
            </p>
          </div>
          <Button
            variant="danger"
            size="sm"
            data-has-confirm="true"
            onClick={async () => {
              const ok = await confirm({
                title: 'Clear All Workspace Data',
                message: 'Permanently remove all saved projects, tests, suites, collections, environments, and reports?',
                confirmLabel: 'Clear All Data',
                variant: 'danger',
              });
              if (!ok) return;
              onResetWorkspace();
            }}
          >
            Clear Data
          </Button>
        </div>
      )}
    </div>
  );
};

export const HelpView: React.FC<{ approach: TestingApproach }> = ({ approach }) => (
  <div className="max-w-3xl space-y-5 animate-fade-in">
    <div>
      <h1 className="text-xl font-semibold text-[#111827]">Help & Documentation</h1>
      <p className="text-[13px] text-[#64748B] mt-1">
        Quick reference for automating {approach === 'web' ? 'Web Applications' : 'REST APIs'} in Testora.
      </p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-2.5">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#111827]">
          <Globe className="h-4 w-4 text-[#635BFF]" />
          <span>Web Application Testing</span>
        </div>
        <p className="text-xs text-[#64748B] leading-relaxed">
          Create a Web project, open the Web AI Test Builder, write plain-English journeys, and run them in a real
          Chromium, Firefox, or WebKit browser via Playwright CLI or Playwright MCP.
        </p>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-2.5">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#111827]">
          <Braces className="h-4 w-4 text-[#3B82F6]" />
          <span>API Testing</span>
        </div>
        <p className="text-xs text-[#64748B] leading-relaxed">
          Configure HTTP methods, query parameters, headers, auth, and JSON bodies alongside natural-language
          validation rules. Use <code className="font-mono text-[#111827]">{'{{VAR}}'}</code> for environment variables.
        </p>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-2.5">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#111827]">
          <Cpu className="h-4 w-4 text-[#635BFF]" />
          <span>Playwright MCP</span>
        </div>
        <p className="text-xs text-[#64748B] leading-relaxed">
          Register any stdio Playwright MCP server command and verify its JSON-RPC handshake directly from the
          Playwright MCP screen.
        </p>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-2.5">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#111827]">
          <Terminal className="h-4 w-4 text-[#3B82F6]" />
          <span>LLM Providers</span>
        </div>
        <p className="text-xs text-[#64748B] leading-relaxed">
          Configure OpenAI, Anthropic, Gemini, Groq, OpenRouter, Together, Mistral, DeepSeek, Ollama, or any Custom
          OpenAI-Compatible endpoint under Settings to power prompt enhancement and step planning.
        </p>
      </div>
    </div>

    <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
        <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
        <span>Natural-Language Prompt Tips</span>
      </div>
      <ul className="text-xs text-[#64748B] space-y-1 list-disc list-inside">
        <li>Put one step per line or separate actions clearly with commas for accurate step breakdown.</li>
        <li>Wrap expected UI text or JSON fields in quotes (e.g. <code className="font-mono text-[#111827]">verify &quot;Dashboard&quot; is displayed</code>) for strict verification.</li>
        <li>Use <code className="font-mono text-[#111827]">status is 200</code> or <code className="font-mono text-[#111827]">under 500ms</code> in API prompts to generate automatic assertions.</li>
      </ul>
    </div>
  </div>
);
