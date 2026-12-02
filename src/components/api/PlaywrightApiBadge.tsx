import React, { useState } from 'react';
import { CheckCircle2, RefreshCw, Terminal, AlertTriangle } from 'lucide-react';
import { PlaywrightCliStatus } from '../../types';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { LiveTimestamp } from '../ui/LiveTimestamp';

interface PlaywrightApiBadgeProps {
  cliStatus: PlaywrightCliStatus | null;
  cliLoading?: boolean;
  onRefresh?: () => Promise<void> | void;
  variant?: 'pill' | 'card';
}

export function formatPlaywrightApiVersionLabel(cliStatus: PlaywrightCliStatus | null): string {
  if (!cliStatus) return 'Checking Playwright...';
  if (cliStatus.playwrightCoreVersion) {
    return `Playwright API v${cliStatus.playwrightCoreVersion}`;
  }
  if (cliStatus.playwrightGlobalVersion) {
    const clean = cliStatus.playwrightGlobalVersion.replace(/^version\s+/i, '');
    return `Playwright API v${clean}`;
  }
  return 'Playwright Not Detected';
}

export const PlaywrightApiBadge: React.FC<PlaywrightApiBadgeProps> = ({
  cliStatus,
  cliLoading = false,
  onRefresh,
  variant = 'pill',
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const installed = Boolean(cliStatus?.playwrightInstalled);
  const label = formatPlaywrightApiVersionLabel(cliStatus);

  const handleRefresh = async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      {variant === 'card' ? (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`h-9 w-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                installed
                  ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                  : 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
              }`}
            >
              <Terminal className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111827]">
                  Local Playwright API Testing Engine
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    installed
                      ? 'bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]'
                      : 'bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]'
                  }`}
                >
                  {installed ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  {label}
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>
                  Runtime:{' '}
                  <code className="font-mono text-[#111827]">
                    {cliStatus?.playwrightCoreVersion
                      ? `playwright-core v${cliStatus.playwrightCoreVersion}`
                      : 'N/A'}
                  </code>
                </span>
                {cliStatus?.playwrightGlobalVersion && (
                  <span>
                    Global Playwright:{' '}
                    <code className="font-mono text-[#111827]">
                      {cliStatus.playwrightGlobalVersion}
                    </code>
                  </span>
                )}
                {cliStatus?.cliVersion && (
                  <span>
                    Playwright CLI:{' '}
                    <code className="font-mono text-[#111827]">{cliStatus.cliVersion}</code>
                  </span>
                )}
                {cliStatus?.nodeVersion && (
                  <span>
                    Node: <code className="font-mono text-[#111827]">{cliStatus.nodeVersion}</code>
                  </span>
                )}
                {cliStatus?.platform && (
                  <span>
                    OS: <code className="font-mono text-[#111827]">{cliStatus.platform}</code>
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="secondary" onClick={() => setModalOpen(true)}>
              Inspect Details
            </Button>
            {onRefresh && (
              <Button
                size="sm"
                variant="ghost"
                loading={refreshing || cliLoading}
                onClick={() => void handleRefresh()}
                title="Re-detect local Playwright installation"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium border transition-colors cursor-pointer ${
            installed
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D] hover:bg-[#DCFCE7]'
              : cliStatus === null
                ? 'bg-[#F8FAFC] border-[#E5E7EB] text-[#64748B]'
                : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
          }`}
          title={
            installed
              ? `Executing API requests via local Playwright APIRequestContext (${label}) — Click for version & path details`
              : 'Local Playwright details — Click to inspect'
          }
        >
          <Terminal className="h-3.5 w-3.5" />
          <span>{label}</span>
        </button>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Local Playwright API Engine Details"
        description="API requests execute locally using Playwright's APIRequestContext installed on this machine."
        maxWidth="max-w-xl"
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Local API Engine
              </p>
              <p className="font-mono font-semibold text-[#111827]">
                Playwright APIRequestContext
              </p>
              <p className="text-[#64748B]">
                playwright-core:{' '}
                <strong className="font-mono text-[#15803D]">
                  {cliStatus?.playwrightCoreVersion
                    ? `v${cliStatus.playwrightCoreVersion}`
                    : 'Not installed'}
                </strong>
              </p>
            </div>

            <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Global Playwright &amp; CLI
              </p>
              <p className="text-[#64748B]">
                Global Playwright:{' '}
                <strong className="font-mono text-[#111827]">
                  {cliStatus?.playwrightGlobalVersion || 'Not installed'}
                </strong>
              </p>
              <p className="text-[#64748B]">
                Playwright CLI:{' '}
                <strong className="font-mono text-[#111827]">
                  {cliStatus?.cliVersion || 'Not installed'}
                </strong>
              </p>
            </div>
          </div>

          <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 space-y-1.5 font-mono text-[11px]">
            <p className="font-sans text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Local Paths &amp; Runtime Environment
            </p>
            <div className="truncate text-[#111827]">
              <span className="text-[#64748B]">Core Path: </span>
              {cliStatus?.playwrightCorePath || '—'}
            </div>
            <div className="truncate text-[#111827]">
              <span className="text-[#64748B]">Global Path: </span>
              {cliStatus?.playwrightGlobalPath || '—'}
            </div>
            <div className="truncate text-[#111827]">
              <span className="text-[#64748B]">CLI Path: </span>
              {cliStatus?.cliPath || '—'}
            </div>
            <div className="text-[#111827]">
              <span className="text-[#64748B]">Node / OS: </span>
              {cliStatus?.nodeVersion || '—'} · {cliStatus?.platform || '—'}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB]">
            <div className="text-[#64748B]">
              {cliStatus?.checkedAt && <LiveTimestamp iso={cliStatus.checkedAt} prefix="Checked:" />}
            </div>
            <div className="flex items-center gap-2">
              {onRefresh && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={refreshing || cliLoading}
                  onClick={() => void handleRefresh()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Version
                </Button>
              )}
              <Button size="sm" onClick={() => setModalOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
};
