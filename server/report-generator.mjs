import fs from 'node:fs/promises';
import path from 'node:path';
import { REPORTS_DIR, ensureDataDirs, resolveBrowserExecutable } from './playwright-env.mjs';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(ms) {
  if (!ms || ms <= 0) return '0ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function statusPillStyle(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'passed') return 'background:#dcfce7;color:#15803d;border:1px solid #86efac;';
  if (s === 'failed') return 'background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;';
  if (s === 'stopped') return 'background:#fef3c7;color:#b45309;border:1px solid #fcd34d;';
  if (s === 'skipped') return 'background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;';
  return 'background:#e0e7ff;color:#4338ca;border:1px solid #a5b4fc;';
}

export function buildRunHtmlReport(run) {
  const passed = (run.steps || []).filter((s) => s.status === 'Passed').length;
  const failed = (run.steps || []).filter((s) => s.status === 'Failed').length;
  const skipped = (run.steps || []).filter((s) => s.status === 'Skipped').length;
  const assertions = Array.isArray(run.assertions) ? run.assertions : [];
  const passedAssertions = assertions.filter((a) => a.passed).length;
  const failedAssertions = assertions.filter((a) => !a.passed).length;
  const generatedAt = new Date().toISOString();

  const assertionsHtml =
    assertions.length > 0
      ? `<section class="panel">
          <h2>Test Assertions — Expected vs Actual (${passedAssertions}/${assertions.length} passed)</h2>
          <table class="assert-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Assertion</th>
                <th>Target</th>
                <th>Expected</th>
                <th>Actual</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              ${assertions
                .map(
                  (a) => `<tr>
                    <td><span class="badge" style="${statusPillStyle(a.passed ? 'Passed' : 'Failed')}">${a.passed ? 'Passed' : 'Failed'}</span></td>
                    <td><strong>${escapeHtml(a.label)}</strong><div class="sub-type">${escapeHtml(a.type)}</div></td>
                    <td><code>${escapeHtml(a.target || '—')}</code></td>
                    <td><code class="exp-val">${escapeHtml(a.expected || '—')}</code></td>
                    <td><code class="${a.passed ? 'act-pass' : 'act-fail'}">${escapeHtml(a.actual || '—')}</code>${
                      a.error ? `<div class="err-note">${escapeHtml(a.error)}</div>` : ''
                    }</td>
                    <td>${escapeHtml(formatDuration(a.durationMs))}</td>
                  </tr>`
                )
                .join('\n')}
            </tbody>
          </table>
        </section>`
      : '';

  const stepsHtml = (run.steps || [])
    .map((step) => {
      const screenshotHtml = step.screenshotDataUrl
        ? `<div class="shot-wrap"><img src="${step.screenshotDataUrl}" alt="Step ${step.stepNumber} screenshot" /></div>`
        : `<div class="no-shot">No screenshot captured for this step.</div>`;

      const metaBadges = [
        step.skillUsed ? `<span class="meta-chip">Skill: ${escapeHtml(step.skillUsed)}</span>` : '',
        step.toolUsed ? `<span class="meta-chip">Tool: ${escapeHtml(step.toolUsed)}</span>` : '',
        step.attempts && step.attempts > 1 ? `<span class="meta-chip">Attempts: ${step.attempts}</span>` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const expectedActualHtml =
        step.expected || step.actual
          ? `<div class="ea-grid">
              <div class="ea-box"><span>Expected:</span> <code>${escapeHtml(step.expected || '—')}</code></div>
              <div class="ea-box"><span>Actual:</span> <code>${escapeHtml(step.actual || '—')}</code></div>
            </div>`
          : '';

      return `
      <div class="step-card">
        <div class="step-header">
          <div>
            <div class="step-title">Step ${step.stepNumber}: ${escapeHtml(step.action)}</div>
            <div class="step-time">
              Started: ${escapeHtml(step.startedAt || run.startedAt)}
              ${step.completedAt ? ` · Completed: ${escapeHtml(step.completedAt)}` : ''}
              · Duration: ${escapeHtml(formatDuration(step.durationMs))}
            </div>
          </div>
          <span class="badge" style="${statusPillStyle(step.status)}">${escapeHtml(step.status)}</span>
        </div>
        ${metaBadges ? `<div class="meta-row">${metaBadges}</div>` : ''}
        ${expectedActualHtml}
        ${
          step.detail
            ? `<div class="step-detail ${step.status === 'Failed' ? 'detail-error' : ''}">${escapeHtml(step.detail)}</div>`
            : ''
        }
        ${step.error && step.error !== step.detail ? `<div class="step-detail detail-error">${escapeHtml(step.error)}</div>` : ''}
        ${screenshotHtml}
      </div>`;
    })
    .join('\n');

  const errorsHtml =
    run.errors && run.errors.length > 0
      ? `<section class="panel error-panel">
          <h2>Errors (${run.errors.length})</h2>
          <ul>${run.errors.map((e) => `<li><code>${escapeHtml(e)}</code></li>`).join('')}</ul>
        </section>`
      : '';

  const consoleHtml =
    run.console && run.console.length > 0
      ? `<section class="panel">
          <h2>Browser Console (${run.console.length})</h2>
          <pre>${escapeHtml(run.console.join('\n'))}</pre>
        </section>`
      : '';

  const logsHtml = `<section class="panel">
      <h2>Execution Logs (${(run.logs || []).length})</h2>
      <pre>${escapeHtml((run.logs || []).join('\n') || 'No logs recorded.')}</pre>
    </section>`;

  const gov = run.governance;
  const govHtml = gov
    ? `<section class="panel" style="background:#f0fdf4;border-color:#bbf7d0;">
        <h2 style="color:#166534;margin-bottom:6px;">AI Data Security &amp; Governance Audit</h2>
        <div class="meta-grid" style="color:#14532d;">
          <div class="meta-item"><span>Governance Mode:</span> <strong>${escapeHtml(gov.mode)}</strong></div>
          <div class="meta-item"><span>LLM Zero-Retention / No-Memory:</span> <strong>${gov.zeroRetentionMode ? 'Enforced' : 'Off'}</strong></div>
          <div class="meta-item"><span>Raw Secrets Sent to LLM:</span> <strong>${gov.llmReceivedSecrets ? 'Yes' : 'No (0 bytes)'}</strong></div>
          <div class="meta-item"><span>Sensitive Items Redacted:</span> <strong>${gov.redactedCount ?? 0}</strong>${
            Array.isArray(gov.sensitiveCategories) && gov.sensitiveCategories.length > 0
              ? ` (${escapeHtml(gov.sensitiveCategories.join(', '))})`
              : ''
          }</div>
          ${
            run.reaAnalysis
              ? `<div class="meta-item"><span>REA Inspection:</span> <strong>${run.reaAnalysis.connected ? `Connected (${escapeHtml((run.reaAnalysis.toolsUsed || []).join(', '))})` : 'Unavailable'}</strong></div>`
              : ''
          }
          ${
            run.reaAnalysis?.securityAudit
              ? `<div class="meta-item"><span>REA Security Risk Level:</span> <strong>${escapeHtml(String(run.reaAnalysis.securityAudit.riskLevel || 'clean').toUpperCase())}</strong> (${(run.reaAnalysis.securityAudit.findings || []).length} finding(s))</div>`
              : ''
          }
        </div>
      </section>`
    : '';

  const engineMeta =
    run.engine === 'playwright-mcp'
      ? `Playwright MCP${run.mcpServerName ? ` (${run.mcpServerName})` : ''}`
      : `Playwright CLI${run.skillUsed ? ` (${run.skillUsed})` : ''}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Testora Automation Report — ${escapeHtml(run.testName)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      color: #111827;
      background: #f8fafc;
      line-height: 1.5;
    }
    .container { max-width: 1060px; margin: 0 auto; }
    .header {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 20px 24px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 16px;
    }
    .brand { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #635bff; }
    h1 { margin: 4px 0 6px; font-size: 20px; font-weight: 700; }
    .subtitle { font-size: 12px; color: #64748b; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .stat {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 10px;
      padding: 12px 14px;
    }
    .stat-label { font-size: 11px; color: #64748b; }
    .stat-val { font-size: 20px; font-weight: 700; margin-top: 2px; }
    .panel {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 16px 20px;
      margin-bottom: 16px;
    }
    .panel h2 { margin: 0 0 12px; font-size: 14px; font-weight: 600; color: #111827; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 20px;
      font-size: 12px;
    }
    .meta-item span { color: #64748b; }
    .assert-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .assert-table th, .assert-table td {
      border-bottom: 1px solid #e5e7eb;
      padding: 8px 10px;
      text-align: left;
      vertical-align: top;
    }
    .assert-table th {
      font-size: 11px;
      text-transform: uppercase;
      color: #64748b;
      background: #f8fafc;
    }
    .sub-type { font-size: 10px; color: #64748b; font-family: ui-monospace, Menlo, monospace; }
    .exp-val { background: #eff6ff; color: #1d4ed8; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .act-pass { background: #dcfce7; color: #15803d; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .act-fail { background: #fee2e2; color: #b91c1c; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .err-note { color: #b91c1c; font-size: 11px; margin-top: 4px; }
    .ea-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-top: 8px;
      font-size: 12px;
    }
    .ea-box {
      background: #f8fafc;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 6px 8px;
    }
    .ea-box span { color: #64748b; font-weight: 600; }
    .step-card {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 16px 18px;
      margin-bottom: 14px;
      page-break-inside: avoid;
    }
    .step-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .step-title { font-size: 14px; font-weight: 600; color: #111827; }
    .step-time { font-size: 11px; color: #64748b; margin-top: 2px; }
    .meta-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .meta-chip {
      font-size: 11px;
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 2px 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .step-detail {
      margin-top: 8px;
      font-size: 12px;
      color: #334155;
      background: #f8fafc;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 8px 10px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .detail-error {
      color: #b91c1c;
      background: #fef2f2;
      border-color: #fecaca;
    }
    .shot-wrap {
      margin-top: 10px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
    }
    .shot-wrap img { display: block; width: 100%; height: auto; max-height: 460px; object-fit: contain; }
    .no-shot {
      margin-top: 10px;
      font-size: 11px;
      color: #94a3b8;
      font-style: italic;
    }
    .error-panel { border-color: #fecaca; background: #fef2f2; }
    .error-panel h2 { color: #b91c1c; }
    .error-panel ul { margin: 0; padding-left: 18px; font-size: 12px; color: #b91c1c; }
    pre {
      margin: 0;
      background: #f8fafc;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 12px;
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: pre-wrap;
      word-break: break-word;
      color: #334155;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .step-card, .panel, .header, .stat { box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">Testora Web Automation Report</div>
        <h1>${escapeHtml(run.testName)}</h1>
        <div class="subtitle">
          Run ID: <code>${escapeHtml(run.id)}</code> · Generated: ${escapeHtml(generatedAt)}
          ${run.batchId ? ` · Batch: <code>${escapeHtml(run.batchId)}</code>${run.workerIndex ? ` (Worker #${run.workerIndex})` : ''}` : ''}
        </div>
      </div>
      <span class="badge" style="${statusPillStyle(run.status)}">${escapeHtml(run.status)}</span>
    </div>

    <div class="stats">
      <div class="stat"><div class="stat-label">Total Steps</div><div class="stat-val">${(run.steps || []).length}</div></div>
      <div class="stat"><div class="stat-label">Steps Passed</div><div class="stat-val" style="color:#15803d;">${passed}</div></div>
      <div class="stat"><div class="stat-label">Steps Failed</div><div class="stat-val" style="color:#b91c1c;">${failed}</div></div>
      <div class="stat"><div class="stat-label">Assertions</div><div class="stat-val" style="color:${failedAssertions > 0 ? '#b91c1c' : '#15803d'};">${passedAssertions}/${assertions.length}</div></div>
      <div class="stat"><div class="stat-label">Skipped Steps</div><div class="stat-val" style="color:#475569;">${skipped}</div></div>
      <div class="stat"><div class="stat-label">Duration</div><div class="stat-val">${escapeHtml(formatDuration(run.durationMs))}</div></div>
    </div>

    <section class="panel">
      <h2>Execution Summary</h2>
      <div class="meta-grid">
        <div class="meta-item"><span>Project:</span> ${escapeHtml(run.projectName)}</div>
        <div class="meta-item"><span>Engine:</span> ${escapeHtml(engineMeta)}</div>
        <div class="meta-item"><span>Browser:</span> ${escapeHtml(run.browser)} (${escapeHtml(run.executionMode)})</div>
        <div class="meta-item"><span>Target URL:</span> ${escapeHtml(run.targetUrl)}</div>
        <div class="meta-item"><span>Started At:</span> ${escapeHtml(run.startedAt)}</div>
        <div class="meta-item"><span>Completed At:</span> ${escapeHtml(run.completedAt || generatedAt)}</div>
      </div>
    </section>

    ${govHtml}
    ${assertionsHtml}

    <h2 style="font-size:15px;margin:16px 0 10px;">Executed Steps &amp; Screenshots</h2>
    ${stepsHtml || '<div class="panel">No steps recorded.</div>'}

    ${errorsHtml}
    ${consoleHtml}
    ${logsHtml}
  </div>
</body>
</html>`;
}

export function buildBatchHtmlReport(batch, runs = []) {
  const generatedAt = new Date().toISOString();
  const timeSavedMs = Math.max(0, (batch.cumulativeDurationMs || 0) - (batch.durationMs || 0));
  const totalAssertions = runs.reduce((acc, r) => acc + (r.assertions?.length || 0), 0);
  const passedAssertions = runs.reduce(
    (acc, r) => acc + (r.assertions || []).filter((a) => a.passed).length,
    0
  );

  const testSections = runs
    .map((run) => {
      const assertions = run.assertions || [];
      const aPassed = assertions.filter((a) => a.passed).length;
      const stepsPassed = (run.steps || []).filter((s) => s.status === 'Passed').length;
      return `
      <section class="panel">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
          <div>
            <h3 style="margin:0;font-size:15px;">${escapeHtml(run.testName)}</h3>
            <div style="font-size:11px;color:#64748b;">
              Run <code>${escapeHtml(run.id)}</code> · ${run.workerIndex ? `Worker #${run.workerIndex} · ` : ''}${escapeHtml(run.browser)} (${escapeHtml(run.executionMode)}) · ${escapeHtml(run.targetUrl)} · ${escapeHtml(formatDuration(run.durationMs))}
            </div>
          </div>
          <span class="badge" style="${statusPillStyle(run.status)}">${escapeHtml(run.status)}</span>
        </div>

        <div style="font-size:12px;color:#475569;margin-bottom:10px;">
          Steps: <strong>${stepsPassed}/${(run.steps || []).length}</strong> passed ·
          Assertions: <strong>${aPassed}/${assertions.length}</strong> passed
          ${run.reaAnalysis?.connected ? ` · REA Tools: <strong>${escapeHtml((run.reaAnalysis.toolsUsed || []).join(', ') || 'connected')}</strong> (${(run.reaAnalysis.evidenceIds || []).length} evidence)` : ''}
        </div>

        ${
          assertions.length > 0
            ? `<table class="assert-table" style="margin-bottom:12px;">
                <thead>
                  <tr><th>Status</th><th>Assertion</th><th>Expected</th><th>Actual</th></tr>
                </thead>
                <tbody>
                  ${assertions
                    .map(
                      (a) => `<tr>
                        <td><span class="badge" style="${statusPillStyle(a.passed ? 'Passed' : 'Failed')}">${a.passed ? 'Passed' : 'Failed'}</span></td>
                        <td>${escapeHtml(a.label)}</td>
                        <td><code class="exp-val">${escapeHtml(a.expected || '—')}</code></td>
                        <td><code class="${a.passed ? 'act-pass' : 'act-fail'}">${escapeHtml(a.actual || '—')}</code></td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
            : ''
        }

        <table class="assert-table">
          <thead>
            <tr><th>#</th><th>Step</th><th>Status</th><th>Detail / Expected vs Actual</th><th>Duration</th></tr>
          </thead>
          <tbody>
            ${(run.steps || [])
              .map(
                (s) => `<tr>
                  <td>${s.stepNumber}</td>
                  <td>${escapeHtml(s.action)}</td>
                  <td><span class="badge" style="${statusPillStyle(s.status)}">${escapeHtml(s.status)}</span></td>
                  <td>
                    ${escapeHtml(s.detail || s.error || '—')}
                    ${
                      s.expected || s.actual
                        ? `<div style="margin-top:4px;font-size:11px;"><strong>Expected:</strong> <code>${escapeHtml(s.expected || '—')}</code> · <strong>Actual:</strong> <code>${escapeHtml(s.actual || '—')}</code></div>`
                        : ''
                    }
                  </td>
                  <td>${escapeHtml(formatDuration(s.durationMs))}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`;
    })
    .join('\n');

  const reaSummaryHtml = batch.reaSummary
    ? `<div class="panel" style="background:#f5f3ff;border-color:#ddd6fe;">
        <div style="font-size:12px;font-weight:700;color:#4c1d95;margin-bottom:4px;">REA (Reverse Engineer Anything) Suite Intelligence</div>
        <div style="font-size:12px;color:#5b21b6;">
          Mode: <strong>${batch.reaSummary.enabled ? 'Enabled' : 'Disabled'}</strong> ·
          Runs Inspected: <strong>${batch.reaSummary.runsWithRea}/${batch.totalTests}</strong> ·
          Evidence Artifacts: <strong>${(batch.reaSummary.evidenceIds || []).length}</strong> ·
          Endpoint Candidates: <strong>${batch.reaSummary.endpointCandidatesCount || 0}</strong>
          ${(batch.reaSummary.toolsUsed || []).length > 0 ? `<div style="margin-top:4px;font-size:11px;">Tools: <code>${escapeHtml(batch.reaSummary.toolsUsed.join(', '))}</code></div>` : ''}
        </div>
      </div>`
    : '';

  const batchGovHtml = batch.governance
    ? `<div class="panel" style="background:#f0fdf4;border-color:#bbf7d0;">
        <div style="font-size:12px;font-weight:700;color:#166534;margin-bottom:4px;">AI Data Security &amp; Governance Audit</div>
        <div style="font-size:12px;color:#14532d;">
          Policy: <strong>${escapeHtml(batch.governance.mode)}</strong> ·
          Zero-Retention / No LLM Memory: <strong>${batch.governance.zeroRetentionMode ? 'Enforced' : 'Off'}</strong> ·
          Raw Secrets Sent to LLM: <strong>No</strong> ·
          Sensitive Items Redacted: <strong>${batch.governance.redactedCount ?? 0}</strong>
        </div>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Testora Suite Report — ${escapeHtml(batch.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 28px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif; color: #111827; background: #f8fafc; line-height: 1.5; }
    .container { max-width: 1080px; margin: 0 auto; }
    .header { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px 24px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 16px; }
    .brand { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #635bff; }
    h1 { margin: 4px 0 6px; font-size: 20px; }
    .subtitle { font-size: 12px; color: #64748b; }
    .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
    .stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
    .stat { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px 14px; }
    .stat-label { font-size: 11px; color: #64748b; }
    .stat-val { font-size: 19px; font-weight: 700; margin-top: 2px; }
    .panel { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px 20px; margin-bottom: 16px; page-break-inside: avoid; }
    .assert-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .assert-table th, .assert-table td { border-bottom: 1px solid #e5e7eb; padding: 7px 10px; text-align: left; vertical-align: top; }
    .assert-table th { font-size: 11px; text-transform: uppercase; color: #64748b; background: #f8fafc; }
    .exp-val { background: #eff6ff; color: #1d4ed8; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .act-pass { background: #dcfce7; color: #15803d; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .act-fail { background: #fee2e2; color: #b91c1c; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">Testora ${batch.mode === 'parallel' ? 'Parallel' : 'Sequential'} Suite Report</div>
        <h1>${escapeHtml(batch.name)}</h1>
        <div class="subtitle">
          Batch ID: <code>${escapeHtml(batch.id)}</code>${batch.suiteId ? ` · Suite ID: <code>${escapeHtml(batch.suiteId)}</code>` : ''} · Mode: <strong>${batch.mode === 'parallel' ? `Parallel (${batch.concurrency} workers)` : 'Sequential (One by One)'}</strong><br/>
          Started: ${escapeHtml(batch.startedAt)} · Completed: ${escapeHtml(batch.completedAt || generatedAt)} · Report Generated: ${escapeHtml(generatedAt)}
        </div>
      </div>
      <span class="badge" style="${statusPillStyle(batch.status)}">${escapeHtml(batch.status)}</span>
    </div>

    ${reaSummaryHtml}
    ${batchGovHtml}

    <div class="stats">
      <div class="stat"><div class="stat-label">Total Tests</div><div class="stat-val">${batch.totalTests}</div></div>
      <div class="stat"><div class="stat-label">Passed</div><div class="stat-val" style="color:#15803d;">${batch.passedTests}</div></div>
      <div class="stat"><div class="stat-label">Failed</div><div class="stat-val" style="color:#b91c1c;">${batch.failedTests}</div></div>
      <div class="stat"><div class="stat-label">Assertions</div><div class="stat-val">${passedAssertions}/${totalAssertions}</div></div>
      <div class="stat"><div class="stat-label">Wall Duration</div><div class="stat-val">${escapeHtml(formatDuration(batch.durationMs))}</div></div>
      <div class="stat"><div class="stat-label">${batch.mode === 'parallel' ? 'Time Saved' : 'Cumulative'}</div><div class="stat-val">${escapeHtml(formatDuration(batch.mode === 'parallel' ? timeSavedMs : batch.cumulativeDurationMs))}</div></div>
    </div>

    ${testSections || '<div class="panel">No test runs recorded in this batch.</div>'}
  </div>
</body>
</html>`;
}

// Serialize PDF rendering with bounded concurrency (max 2) so parallel test bursts stay memory-safe
let activePdfRenders = 0;
const pdfRenderQueue = [];

function runWithPdfLimit(fn) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activePdfRenders++;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          activePdfRenders--;
          const next = pdfRenderQueue.shift();
          if (next) next();
        });
    };
    if (activePdfRenders < 2) start();
    else pdfRenderQueue.push(start);
  });
}

async function renderHtmlToPdf(html, pdfPath) {
  return runWithPdfLimit(async () => {
    let browser = null;
    try {
      const resolved = await resolveBrowserExecutable('Chromium');
      browser = await resolved.engine.launch({
        headless: true,
        executablePath: resolved.executablePath,
      });
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      await page.pdf({
        path: pdfPath,
        format: 'A4',
        printBackground: true,
        margin: { top: '12mm', right: '10mm', bottom: '12mm', left: '10mm' },
      });
      return { pdfReady: true, pdfError: null };
    } catch (err) {
      return { pdfReady: false, pdfError: err?.message || 'Could not render PDF report.' };
    } finally {
      if (browser) {
        await browser.close().catch(() => {});
      }
    }
  });
}

export async function saveStepScreenshotFile(runId, stepKey, pngBuffer) {
  if (!pngBuffer) return null;
  await ensureDataDirs();
  const safeKey = String(stepKey).replace(/[^a-zA-Z0-9_-]/g, '');
  const runDir = path.join(REPORTS_DIR, path.basename(runId));
  await fs.mkdir(runDir, { recursive: true });
  const filePath = path.join(runDir, `step-${safeKey}.png`);
  await fs.writeFile(filePath, pngBuffer);
  return `/api/reports/${encodeURIComponent(runId)}/screenshots/${encodeURIComponent(safeKey)}`;
}

async function prepareRunReportHtml(run) {
  await ensureDataDirs();
  const runDir = path.join(REPORTS_DIR, path.basename(run.id));
  await fs.mkdir(runDir, { recursive: true });

  // Hydrate step & assertion screenshots from disk if compacted from JSON state
  const hydratedSteps = await Promise.all(
    (run.steps || []).map(async (step) => {
      if (step.screenshotDataUrl) return step;
      try {
        const png = await fs.readFile(path.join(runDir, `step-${step.stepNumber}.png`));
        return { ...step, screenshotDataUrl: `data:image/png;base64,${png.toString('base64')}` };
      } catch {
        return step;
      }
    })
  );

  const hydratedAssertions = await Promise.all(
    (run.assertions || []).map(async (assertion, idx) => {
      if (assertion.screenshotDataUrl || !assertion.screenshotUrl) return assertion;
      try {
        const png = await fs.readFile(path.join(runDir, `step-assert-${idx + 1}.png`));
        return { ...assertion, screenshotDataUrl: `data:image/png;base64,${png.toString('base64')}` };
      } catch {
        return assertion;
      }
    })
  );

  const html = buildRunHtmlReport({ ...run, steps: hydratedSteps, assertions: hydratedAssertions });
  const htmlPath = path.join(runDir, 'report.html');
  await fs.writeFile(htmlPath, html, 'utf8');
  return { html, runDir };
}

export async function generateRunHtmlReportOnly(run) {
  await prepareRunReportHtml(run);
  return {
    htmlReady: true,
    pdfReady: false,
    pdfError: null,
    htmlUrl: `/api/reports/${encodeURIComponent(run.id)}/html`,
    pdfUrl: `/api/reports/${encodeURIComponent(run.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateRunPdfReportOnly(run) {
  const { html, runDir } = await prepareRunReportHtml(run);
  const pdfPath = path.join(runDir, 'report.pdf');
  const { pdfReady, pdfError } = await renderHtmlToPdf(html, pdfPath);
  return {
    htmlReady: true,
    pdfReady,
    pdfError,
    htmlUrl: `/api/reports/${encodeURIComponent(run.id)}/html`,
    pdfUrl: `/api/reports/${encodeURIComponent(run.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateRunReports(run) {
  const { html, runDir } = await prepareRunReportHtml(run);
  const pdfPath = path.join(runDir, 'report.pdf');
  const { pdfReady, pdfError } = await renderHtmlToPdf(html, pdfPath);

  return {
    htmlReady: true,
    pdfReady,
    pdfError,
    htmlUrl: `/api/reports/${encodeURIComponent(run.id)}/html`,
    pdfUrl: `/api/reports/${encodeURIComponent(run.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateBatchHtmlReportOnly(batch, runs = []) {
  await ensureDataDirs();
  const batchDir = path.join(REPORTS_DIR, path.basename(batch.id));
  await fs.mkdir(batchDir, { recursive: true });
  const html = buildBatchHtmlReport(batch, runs);
  await fs.writeFile(path.join(batchDir, 'report.html'), html, 'utf8');
  return {
    htmlReady: true,
    pdfReady: false,
    pdfError: null,
    htmlUrl: `/api/batch-reports/${encodeURIComponent(batch.id)}/html`,
    pdfUrl: `/api/batch-reports/${encodeURIComponent(batch.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateBatchReports(batch, runs = []) {
  await ensureDataDirs();
  const batchDir = path.join(REPORTS_DIR, path.basename(batch.id));
  await fs.mkdir(batchDir, { recursive: true });

  const html = buildBatchHtmlReport(batch, runs);
  const htmlPath = path.join(batchDir, 'report.html');
  await fs.writeFile(htmlPath, html, 'utf8');

  const pdfPath = path.join(batchDir, 'report.pdf');
  const { pdfReady, pdfError } = await renderHtmlToPdf(html, pdfPath);

  return {
    htmlReady: true,
    pdfReady,
    pdfError,
    htmlUrl: `/api/batch-reports/${encodeURIComponent(batch.id)}/html`,
    pdfUrl: `/api/batch-reports/${encodeURIComponent(batch.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

const REPORT_BASE_CSS = `
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      color: #111827;
      background: #f8fafc;
      line-height: 1.5;
    }
    .container { max-width: 1060px; margin: 0 auto; }
    .header {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 20px 24px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 16px;
    }
    .brand { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #635bff; }
    h1 { margin: 4px 0 6px; font-size: 20px; font-weight: 700; }
    .subtitle { font-size: 12px; color: #64748b; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .stat {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 10px;
      padding: 12px 14px;
    }
    .stat-label { font-size: 11px; color: #64748b; }
    .stat-val { font-size: 20px; font-weight: 700; margin-top: 2px; }
    .panel {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 16px 20px;
      margin-bottom: 16px;
    }
    .panel h2 { margin: 0 0 12px; font-size: 14px; font-weight: 600; color: #111827; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 20px;
      font-size: 12px;
    }
    .meta-item span { color: #64748b; }
    .assert-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .assert-table th, .assert-table td {
      border-bottom: 1px solid #e5e7eb;
      padding: 8px 10px;
      text-align: left;
      vertical-align: top;
    }
    .assert-table th {
      font-size: 11px;
      text-transform: uppercase;
      color: #64748b;
      background: #f8fafc;
    }
    .sub-type { font-size: 10px; color: #64748b; font-family: ui-monospace, Menlo, monospace; }
    .exp-val { background: #eff6ff; color: #1d4ed8; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .act-pass { background: #dcfce7; color: #15803d; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .act-fail { background: #fee2e2; color: #b91c1c; padding: 2px 6px; border-radius: 4px; word-break: break-word; }
    .err-note { color: #b91c1c; font-size: 11px; margin-top: 4px; }
    .ea-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-top: 8px;
      font-size: 12px;
    }
    .ea-box {
      background: #f8fafc;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 6px 8px;
    }
    .ea-box span { color: #64748b; font-weight: 600; }
    .step-card {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 16px 18px;
      margin-bottom: 14px;
      page-break-inside: avoid;
    }
    .step-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .step-title { font-size: 14px; font-weight: 600; color: #111827; }
    .step-time { font-size: 11px; color: #64748b; margin-top: 2px; }
    .meta-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .meta-chip {
      font-size: 11px;
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 2px 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .step-detail {
      margin-top: 8px;
      font-size: 12px;
      color: #334155;
      background: #f8fafc;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 8px 10px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .detail-error {
      color: #b91c1c;
      background: #fef2f2;
      border-color: #fecaca;
    }
    .shot-wrap {
      margin-top: 10px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
    }
    .shot-wrap img { display: block; width: 100%; height: auto; max-height: 460px; object-fit: contain; }
    .no-shot {
      margin-top: 10px;
      font-size: 11px;
      color: #94a3b8;
      font-style: italic;
    }
    .error-panel { border-color: #fecaca; background: #fef2f2; }
    .error-panel h2 { color: #b91c1c; }
    .error-panel ul { margin: 0; padding-left: 18px; font-size: 12px; color: #b91c1c; }
    pre {
      margin: 0;
      background: #f8fafc;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 12px;
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: pre-wrap;
      word-break: break-word;
      color: #334155;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .step-card, .panel, .header, .stat { box-shadow: none; }
    }
`;

export function buildApiRunHtmlReport(run) {
  const assertions = Array.isArray(run.assertions) ? run.assertions : [];
  const passedAssertions = assertions.filter((a) => a.passed).length;
  const steps = Array.isArray(run.steps) ? run.steps : [];
  const passedSteps = steps.filter((s) => s.status === 'Passed').length;
  const extracted = Array.isArray(run.extractedVariables) ? run.extractedVariables : [];
  const generatedAt = new Date().toISOString();
  const pwVer = run.engineInfo?.playwrightCoreVersion
    ? `Playwright APIRequestContext v${run.engineInfo.playwrightCoreVersion}`
    : run.engineInfo?.engine || 'Playwright APIRequestContext';

  const gov = run.governance;
  const govHtml = gov
    ? `<section class="panel" style="background:#f0fdf4;border-color:#bbf7d0;">
        <h2 style="color:#166534;margin-bottom:6px;">AI Data Security &amp; Governance Audit</h2>
        <div class="meta-grid" style="color:#14532d;">
          <div class="meta-item"><span>Governance Mode:</span> <strong>${escapeHtml(gov.mode)}</strong></div>
          <div class="meta-item"><span>Zero-Retention / No-Memory:</span> <strong>${gov.zeroRetentionMode ? 'Enforced' : 'Off'}</strong></div>
          <div class="meta-item"><span>Raw Secrets Sent to LLM:</span> <strong>${gov.llmReceivedSecrets ? 'Yes' : 'No (0 bytes)'}</strong></div>
          <div class="meta-item"><span>Sensitive Items Redacted:</span> <strong>${gov.redactedCount ?? 0}</strong></div>
          ${
            run.reaSecurityAudit
              ? `<div class="meta-item"><span>REA Security Audit:</span> <strong>${escapeHtml(String(run.reaSecurityAudit.riskLevel || 'clean').toUpperCase())}</strong> (${(run.reaSecurityAudit.findings || []).length} finding(s))</div>`
              : ''
          }
        </div>
      </section>`
    : '';

  const assertionsHtml =
    assertions.length > 0
      ? `<section class="panel">
          <h2>Test Assertions — Expected vs Actual (${passedAssertions}/${assertions.length} passed)</h2>
          <table class="assert-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Assertion</th>
                <th>Expected</th>
                <th>Actual</th>
              </tr>
            </thead>
            <tbody>
              ${assertions
                .map(
                  (a) => `<tr>
                    <td><span class="badge" style="${statusPillStyle(a.passed ? 'Passed' : 'Failed')}">${a.passed ? 'Passed' : 'Failed'}</span></td>
                    <td><strong>${escapeHtml(a.label)}</strong><div class="sub-type">${escapeHtml(a.type)}</div></td>
                    <td><code class="exp-val">${escapeHtml(a.expected || '—')}</code></td>
                    <td><code class="${a.passed ? 'act-pass' : 'act-fail'}">${escapeHtml(a.actual || '—')}</code></td>
                  </tr>`
                )
                .join('\n')}
            </tbody>
          </table>
        </section>`
      : '';

  const stepsHtml =
    steps.length > 0
      ? `<h2 style="font-size:15px;margin:16px 0 10px;">Execution Steps</h2>` +
        steps
          .map(
            (step) => `
      <div class="step-card">
        <div class="step-header">
          <div>
            <div class="step-title">Step ${step.stepNumber}: ${escapeHtml(step.action)}</div>
            <div class="step-time">
              Duration: ${escapeHtml(formatDuration(step.durationMs))}
              ${step.toolUsed ? ` · Tool: <code>${escapeHtml(step.toolUsed)}</code>` : ''}
            </div>
          </div>
          <span class="badge" style="${statusPillStyle(step.status)}">${escapeHtml(step.status)}</span>
        </div>
        ${
          step.expected || step.actual
            ? `<div class="ea-grid">
                <div class="ea-box"><span>Expected:</span> <code>${escapeHtml(step.expected || '—')}</code></div>
                <div class="ea-box"><span>Actual:</span> <code>${escapeHtml(step.actual || '—')}</code></div>
              </div>`
            : ''
        }
        ${step.detail ? `<div class="step-detail ${step.status === 'Failed' ? 'detail-error' : ''}">${escapeHtml(step.detail)}</div>` : ''}
      </div>`
          )
          .join('\n')
      : '';

  const extractedHtml =
    extracted.length > 0
      ? `<section class="panel">
          <h2>Extracted Chain Variables (${extracted.length})</h2>
          <table class="assert-table">
            <thead><tr><th>Variable</th><th>Source</th><th>Path</th><th>Value (Masked)</th></tr></thead>
            <tbody>
              ${extracted
                .map(
                  (ev) => `<tr>
                    <td><code>{{${escapeHtml(ev.key)}}}</code></td>
                    <td>${escapeHtml(ev.source)}</td>
                    <td><code>${escapeHtml(ev.path)}</code></td>
                    <td><code>${escapeHtml(ev.maskedValue)}</code></td>
                  </tr>`
                )
                .join('\n')}
            </tbody>
          </table>
        </section>`
      : '';

  const secHtml =
    run.reaSecurityAudit?.findings?.length > 0
      ? `<section class="panel">
          <h2>REA Security Audit Findings (${run.reaSecurityAudit.findings.length})</h2>
          <ul>
            ${run.reaSecurityAudit.findings
              .map(
                (f) => `<li style="margin-bottom:6px;font-size:12px;">
                  <strong>[${escapeHtml(String(f.severity || '').toUpperCase())}] ${escapeHtml(f.title)}</strong>
                  <div style="color:#475569;">${escapeHtml(f.detail)}</div>
                </li>`
              )
              .join('\n')}
          </ul>
        </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Testora API Automation Report — ${escapeHtml(run.testName)}</title>
  <style>${REPORT_BASE_CSS}</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">Testora API Automation Report</div>
        <h1>${escapeHtml(run.testName)}</h1>
        <div class="subtitle">
          Run ID: <code>${escapeHtml(run.id)}</code> · ${escapeHtml(run.request?.method || 'GET')} <code>${escapeHtml(run.request?.url || '')}</code> · Generated: ${escapeHtml(generatedAt)}
        </div>
      </div>
      <span class="badge" style="${statusPillStyle(run.status)}">${escapeHtml(run.status)}</span>
    </div>

    <div class="stats">
      <div class="stat"><div class="stat-label">Execution Status</div><div class="stat-val" style="color:${run.status === 'Passed' ? '#15803d' : '#b91c1c'};">${escapeHtml(run.status)}</div></div>
      <div class="stat"><div class="stat-label">HTTP Status</div><div class="stat-val">${escapeHtml(String(run.response?.statusCode || 'ERR'))}</div></div>
      <div class="stat"><div class="stat-label">Assertions</div><div class="stat-val" style="color:${passedAssertions === assertions.length ? '#15803d' : '#b91c1c'};">${passedAssertions}/${assertions.length}</div></div>
      <div class="stat"><div class="stat-label">Steps Passed</div><div class="stat-val">${steps.length > 0 ? `${passedSteps}/${steps.length}` : '—'}</div></div>
      <div class="stat"><div class="stat-label">Latency</div><div class="stat-val">${escapeHtml(formatDuration(run.response?.durationMs || 0))}</div></div>
      <div class="stat"><div class="stat-label">Payload Size</div><div class="stat-val">${escapeHtml(String(run.response?.sizeBytes || 0))} B</div></div>
    </div>

    <section class="panel">
      <h2>Execution Summary</h2>
      <div class="meta-grid">
        <div class="meta-item"><span>Project:</span> ${escapeHtml(run.projectName || 'API Project')}</div>
        <div class="meta-item"><span>Environment:</span> ${escapeHtml(run.environmentName || 'Default')}</div>
        <div class="meta-item"><span>Execution Engine:</span> ${escapeHtml(pwVer)}</div>
        <div class="meta-item"><span>AI Agent:</span> ${escapeHtml(run.aiAgentName || run.aiAgentId || 'Built-in LLM')}${run.llmModel ? ` (${escapeHtml(run.llmModel)})` : ''}</div>
        <div class="meta-item"><span>Started At:</span> ${escapeHtml(run.startedAt)}</div>
        <div class="meta-item"><span>Completed At:</span> ${escapeHtml(run.completedAt || generatedAt)}</div>
      </div>
    </section>

    ${govHtml}
    ${assertionsHtml}
    ${stepsHtml}
    ${extractedHtml}
    ${secHtml}

    <section class="panel">
      <h2>Request &amp; Masked Response Payload</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
        <div>
          <p style="font-size:12px;font-weight:600;margin:0 0 6px;">Request Headers &amp; Body</p>
          <pre style="max-height:240px;overflow:auto;">${escapeHtml(JSON.stringify(run.request?.headers || {}, null, 2))}\n\n${escapeHtml(run.request?.body || 'Empty body')}</pre>
        </div>
        <div>
          <p style="font-size:12px;font-weight:600;margin:0 0 6px;">Response Headers &amp; Body (Masked)</p>
          <pre style="max-height:240px;overflow:auto;">${escapeHtml(String(run.response?.body || run.error || 'Empty response').slice(0, 6000))}</pre>
        </div>
      </div>
    </section>

    ${run.error ? `<section class="panel error-panel"><h2>Error Details</h2><p style="font-size:12px;margin:0;"><code>${escapeHtml(run.error)}</code></p></section>` : ''}

    <section class="panel">
      <h2>Execution Logs (${(run.logs || []).length})</h2>
      <pre>${escapeHtml((run.logs || []).join('\n') || 'No logs recorded.')}</pre>
    </section>
  </div>
</body>
</html>`;
}

export function buildApiChainHtmlReport(chainRun) {
  const generatedAt = new Date().toISOString();
  const steps = Array.isArray(chainRun.steps) ? chainRun.steps : [];
  const passedSteps = steps.filter((s) => s.status === 'Passed').length;
  const totalAssertions = steps.reduce((acc, s) => acc + (s.assertions?.length || 0), 0);
  const passedAssertions = steps.reduce(
    (acc, s) => acc + (s.assertions || []).filter((a) => a.passed).length,
    0
  );

  const stepSections = steps
    .map(
      (sr) => `<section class="panel">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:8px;">
          <div>
            <h3 style="margin:0;font-size:15px;">Step ${sr.stepIndex}: ${escapeHtml(sr.testName)}</h3>
            <div style="font-size:11px;color:#64748b;">
              <code>${escapeHtml(sr.method)} ${escapeHtml(sr.url)}</code> · HTTP ${escapeHtml(String(sr.statusCode || 'ERR'))} · ${escapeHtml(formatDuration(sr.durationMs))}
            </div>
          </div>
          <span class="badge" style="${statusPillStyle(sr.status === 'Skipped' ? 'Stopped' : sr.status)}">${escapeHtml(sr.status)}</span>
        </div>
        ${
          sr.assertions?.length > 0
            ? `<table class="assert-table">
                <thead><tr><th>Status</th><th>Assertion</th><th>Expected</th><th>Actual</th></tr></thead>
                <tbody>
                  ${sr.assertions
                    .map(
                      (a) => `<tr>
                        <td><span class="badge" style="${statusPillStyle(a.passed ? 'Passed' : 'Failed')}">${a.passed ? 'Passed' : 'Failed'}</span></td>
                        <td>${escapeHtml(a.label)}</td>
                        <td><code class="exp-val">${escapeHtml(a.expected || '—')}</code></td>
                        <td><code class="${a.passed ? 'act-pass' : 'act-fail'}">${escapeHtml(a.actual || '—')}</code></td>
                      </tr>`
                    )
                    .join('\n')}
                </tbody>
              </table>`
            : ''
        }
      </section>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Testora API Chain Report — ${escapeHtml(chainRun.chainName)}</title>
  <style>${REPORT_BASE_CSS}</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">Testora API Chain Automation Report</div>
        <h1>${escapeHtml(chainRun.chainName)}</h1>
        <div class="subtitle">
          Chain Run ID: <code>${escapeHtml(chainRun.id)}</code> · Engine: ${escapeHtml(chainRun.engineInfo?.playwrightCoreVersion ? `Playwright APIRequestContext v${chainRun.engineInfo.playwrightCoreVersion}` : 'Playwright APIRequestContext')} · Generated: ${escapeHtml(generatedAt)}
        </div>
      </div>
      <span class="badge" style="${statusPillStyle(chainRun.status)}">${escapeHtml(chainRun.status)}</span>
    </div>

    <div class="stats">
      <div class="stat"><div class="stat-label">Chain Status</div><div class="stat-val" style="color:${chainRun.status === 'Passed' ? '#15803d' : '#b91c1c'};">${escapeHtml(chainRun.status)}</div></div>
      <div class="stat"><div class="stat-label">Total Steps</div><div class="stat-val">${steps.length}</div></div>
      <div class="stat"><div class="stat-label">Steps Passed</div><div class="stat-val" style="color:#15803d;">${passedSteps}</div></div>
      <div class="stat"><div class="stat-label">Assertions</div><div class="stat-val">${passedAssertions}/${totalAssertions}</div></div>
      <div class="stat"><div class="stat-label">AI Agent</div><div class="stat-val" style="font-size:13px;">${escapeHtml(chainRun.aiAgentName || chainRun.aiAgentId || 'Built-in')}</div></div>
      <div class="stat"><div class="stat-label">Duration</div><div class="stat-val">${escapeHtml(formatDuration(chainRun.durationMs))}</div></div>
    </div>

    ${chainRun.aiSummary ? `<section class="panel" style="background:#eef2ff;border-color:#c7d2fe;"><h2>AI Agent Chain Summary</h2><p style="font-size:12px;margin:0;color:#1e1b4b;">${escapeHtml(chainRun.aiSummary)}</p></section>` : ''}
    ${stepSections || '<div class="panel">No chain steps recorded.</div>'}
  </div>
</body>
</html>`;
}

export async function generateApiRunHtmlReportOnly(run) {
  await ensureDataDirs();
  const runDir = path.join(REPORTS_DIR, path.basename(run.id));
  await fs.mkdir(runDir, { recursive: true });
  const html = buildApiRunHtmlReport(run);
  await fs.writeFile(path.join(runDir, 'report.html'), html, 'utf8');
  return {
    htmlReady: true,
    pdfReady: false,
    pdfError: null,
    htmlUrl: `/api/reports/${encodeURIComponent(run.id)}/html`,
    pdfUrl: `/api/reports/${encodeURIComponent(run.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateApiRunPdfReportOnly(run) {
  await ensureDataDirs();
  const runDir = path.join(REPORTS_DIR, path.basename(run.id));
  await fs.mkdir(runDir, { recursive: true });
  const html = buildApiRunHtmlReport(run);
  await fs.writeFile(path.join(runDir, 'report.html'), html, 'utf8');
  const { pdfReady, pdfError } = await renderHtmlToPdf(html, path.join(runDir, 'report.pdf'));
  return {
    htmlReady: true,
    pdfReady,
    pdfError,
    htmlUrl: `/api/reports/${encodeURIComponent(run.id)}/html`,
    pdfUrl: `/api/reports/${encodeURIComponent(run.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateApiRunReports(run) {
  return generateApiRunPdfReportOnly(run);
}

export async function generateApiChainHtmlReportOnly(chainRun) {
  await ensureDataDirs();
  const dir = path.join(REPORTS_DIR, path.basename(chainRun.id));
  await fs.mkdir(dir, { recursive: true });
  const html = buildApiChainHtmlReport(chainRun);
  await fs.writeFile(path.join(dir, 'report.html'), html, 'utf8');
  return {
    htmlReady: true,
    pdfReady: false,
    pdfError: null,
    htmlUrl: `/api/reports/${encodeURIComponent(chainRun.id)}/html`,
    pdfUrl: `/api/reports/${encodeURIComponent(chainRun.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateApiChainReports(chainRun) {
  await ensureDataDirs();
  const dir = path.join(REPORTS_DIR, path.basename(chainRun.id));
  await fs.mkdir(dir, { recursive: true });
  const html = buildApiChainHtmlReport(chainRun);
  await fs.writeFile(path.join(dir, 'report.html'), html, 'utf8');
  const { pdfReady, pdfError } = await renderHtmlToPdf(html, path.join(dir, 'report.pdf'));
  return {
    htmlReady: true,
    pdfReady,
    pdfError,
    htmlUrl: `/api/reports/${encodeURIComponent(chainRun.id)}/html`,
    pdfUrl: `/api/reports/${encodeURIComponent(chainRun.id)}/pdf`,
    generatedAt: new Date().toISOString(),
  };
}

export async function getReportFilePath(runId, kind) {
  const runDir = path.join(REPORTS_DIR, path.basename(runId));
  const filePath = path.join(runDir, kind === 'pdf' ? 'report.pdf' : 'report.html');
  await fs.access(filePath);
  return filePath;
}

export async function getStepScreenshotPath(runId, stepKey) {
  const safeKey = String(stepKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeKey) throw new Error('Invalid screenshot key');
  const runDir = path.join(REPORTS_DIR, path.basename(runId));
  const filePath = path.join(runDir, `step-${safeKey}.png`);
  await fs.access(filePath);
  return filePath;
}
