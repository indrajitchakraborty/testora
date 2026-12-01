import net from 'node:net';
import crypto from 'node:crypto';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from './playwright-env.mjs';
import { inspectCdpTargetWithRea } from './rea-client.mjs';
import { saveStepScreenshotFile } from './report-generator.mjs';
import { createEphemeralGovernanceSession, scanPromptForSensitivePreview } from './security-governance.mjs';

function allocateFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => {
        if (port) resolve(port);
        else reject(new Error('Failed to allocate CDP debugging port.'));
      });
    });
  });
}

async function extractDomInventory(page) {
  return page.evaluate(() => {
    const cleanText = (v, max = 120) =>
      String(v || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);

    const isVisible = (el) => {
      if (!el || !(el instanceof Element)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const buildSelector = (el) => {
      if (!el) return '';
      const testId = el.getAttribute('data-testid') || el.getAttribute('data-test');
      if (testId) return `[data-testid="${testId}"]`;
      if (el.id && /^[a-zA-Z][\w-]*$/.test(el.id)) return `#${el.id}`;
      const name = el.getAttribute('name');
      if (name) return `${el.tagName.toLowerCase()}[name="${name.replace(/"/g, '\\"')}"]`;
      const aria = el.getAttribute('aria-label');
      if (aria) return `${el.tagName.toLowerCase()}[aria-label="${aria.replace(/"/g, '\\"')}"]`;
      const placeholder = el.getAttribute('placeholder');
      if (placeholder) return `${el.tagName.toLowerCase()}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`;
      return el.tagName.toLowerCase();
    };

    const findLabelText = (el) => {
      if (el.id) {
        const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl) return cleanText(lbl.innerText);
      }
      const parentLabel = el.closest('label');
      if (parentLabel) return cleanText(parentLabel.innerText);
      const aria = el.getAttribute('aria-label');
      if (aria) return cleanText(aria);
      return cleanText(el.getAttribute('placeholder') || el.getAttribute('name') || '');
    };

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter(isVisible)
      .slice(0, 20)
      .map((el) => ({
        level: el.tagName.toLowerCase(),
        text: cleanText(el.innerText, 140),
      }))
      .filter((h) => h.text);

    const forms = Array.from(document.querySelectorAll('form'))
      .slice(0, 12)
      .map((form, idx) => ({
        index: idx + 1,
        id: form.id || '',
        name: form.getAttribute('name') || '',
        action: form.getAttribute('action') || '',
        method: (form.getAttribute('method') || 'GET').toUpperCase(),
        fieldCount: form.querySelectorAll('input, textarea, select, button').length,
      }));

    const inputs = Array.from(document.querySelectorAll('input, textarea'))
      .filter((el) => isVisible(el) && el.getAttribute('type') !== 'hidden')
      .slice(0, 35)
      .map((el) => {
        const type = (el.getAttribute('type') || (el.tagName === 'TEXTAREA' ? 'textarea' : 'text')).toLowerCase();
        return {
          tag: el.tagName.toLowerCase(),
          type,
          name: el.getAttribute('name') || '',
          id: el.id || '',
          label: findLabelText(el),
          placeholder: cleanText(el.getAttribute('placeholder'), 80),
          required: Boolean(el.required || el.getAttribute('aria-required') === 'true'),
          disabled: Boolean(el.disabled),
          minLength: el.minLength > 0 ? el.minLength : null,
          maxLength: el.maxLength > 0 && el.maxLength < 100000 ? el.maxLength : null,
          pattern: el.getAttribute('pattern') || null,
          selector: buildSelector(el),
        };
      });

    const selects = Array.from(document.querySelectorAll('select'))
      .filter(isVisible)
      .slice(0, 15)
      .map((el) => ({
        name: el.getAttribute('name') || '',
        id: el.id || '',
        label: findLabelText(el),
        required: Boolean(el.required),
        selector: buildSelector(el),
        options: Array.from(el.options)
          .slice(0, 12)
          .map((opt) => ({
            text: cleanText(opt.text, 60),
            value: cleanText(opt.value, 60),
          })),
      }));

    const buttons = Array.from(
      document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"]')
    )
      .filter(isVisible)
      .slice(0, 30)
      .map((el) => ({
        text: cleanText(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title'), 80),
        type: el.getAttribute('type') || 'button',
        id: el.id || '',
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        selector: buildSelector(el),
      }))
      .filter((b) => b.text || b.id || b.selector);

    const links = Array.from(document.querySelectorAll('a[href]'))
      .filter(isVisible)
      .slice(0, 30)
      .map((el) => ({
        text: cleanText(el.innerText || el.getAttribute('aria-label'), 80),
        href: el.getAttribute('href') || '',
      }))
      .filter((l) => l.text && !l.href.startsWith('javascript:'));

    const bodyTextExcerpt = cleanText(document.body?.innerText || '', 1800);

    return {
      headings,
      forms,
      inputs,
      selects,
      buttons,
      links,
      bodyTextExcerpt,
    };
  });
}

function detectObservedCapabilities(dom) {
  const inputHints = (dom.inputs || [])
    .map((i) => `${i.type} ${i.name} ${i.id} ${i.label} ${i.placeholder}`.toLowerCase())
    .join(' ');
  const buttonHints = (dom.buttons || []).map((b) => `${b.text} ${b.id}`.toLowerCase()).join(' ');
  const combined = `${inputHints} ${buttonHints}`;

  return {
    hasPasswordField: (dom.inputs || []).some((i) => i.type === 'password'),
    hasLoginHints:
      (dom.inputs || []).some((i) => i.type === 'password') &&
      /(login|log in|sign in|username|email)/i.test(combined),
    hasRegistrationHints: /(register|sign up|signup|create account|confirm password)/i.test(combined),
    hasSearchHints:
      (dom.inputs || []).some((i) => i.type === 'search' || /search/i.test(`${i.name} ${i.placeholder} ${i.label}`)) ||
      /search/i.test(buttonHints),
    hasCheckoutHints: /(checkout|cart|billing|shipping|payment|card number|order)/i.test(combined),
    hasFormElements: (dom.inputs || []).length > 0 || (dom.selects || []).length > 0 || (dom.forms || []).length > 0,
  };
}

export function buildReaSecurityAudit({
  finalUrl,
  dom,
  reaAnalysis,
  consoleErrors = [],
  pageErrors = [],
}) {
  const findings = [];
  let parsed = null;
  try {
    parsed = new URL(finalUrl);
  } catch {
    parsed = null;
  }

  const isLocalHost = parsed && ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  const inputs = Array.isArray(dom?.inputs) ? dom.inputs : [];
  const forms = Array.isArray(dom?.forms) ? dom.forms : [];
  const passwordInputs = inputs.filter((i) => i.type === 'password');
  const sensitiveInputs = inputs.filter((i) =>
    /password|passcode|pin|secret|token|api[\s_-]?key|auth|card|cvv|ssn|credit/i.test(
      `${i.type} ${i.name} ${i.id} ${i.label} ${i.placeholder}`
    )
  );

  if (parsed && parsed.protocol === 'http:' && !isLocalHost && (passwordInputs.length > 0 || sensitiveInputs.length > 0)) {
    findings.push({
      id: 'sec-http-creds',
      severity: 'high',
      category: 'Transport Security',
      source: 'Transport',
      title: 'Sensitive input form served over unencrypted HTTP',
      detail: `Detected ${passwordInputs.length} password and ${sensitiveInputs.length} sensitive field(s) on ${parsed.origin} without HTTPS.`,
      recommendation: 'Serve authentication/sensitive forms exclusively over HTTPS and avoid using real production credentials during testing.',
    });
  }

  if (passwordInputs.length > 0 && forms.some((f) => String(f.method || '').toUpperCase() === 'GET')) {
    findings.push({
      id: 'sec-get-credential-form',
      severity: 'high',
      category: 'Form Security',
      source: 'DOM',
      title: 'Credential/password form uses HTTP GET method',
      detail: 'Detected a form using method=GET alongside password input(s), which can expose credentials in browser history, URLs, and server logs.',
      recommendation: 'Use POST over HTTPS for credential submission and never pass secrets in query parameters.',
    });
  }

  if (sensitiveInputs.length > 0) {
    const labels = sensitiveInputs
      .slice(0, 5)
      .map((i) => i.label || i.name || i.id || i.type)
      .filter(Boolean);
    findings.push({
      id: 'sec-sensitive-fields',
      severity: 'info',
      category: 'Credential Fields',
      source: 'DOM',
      title: `${sensitiveInputs.length} sensitive/credential input field(s) detected`,
      detail: `Observed fields: ${labels.join(', ') || 'password/credential inputs'}. Governance will tokenize any values before LLM planning and mask logs/reports.`,
      recommendation: 'Store test credentials in the Governance Credential Vault ({{VAULT_*}}) or rely on strict redaction.',
    });
  }

  // Check REA observed network requests, DOM URLs, bundle endpoints, console/page errors, and page text for exposed secrets
  const reaNetUrls = (reaAnalysis?.pageInspection?.networkRequests || []).map((r) => r?.url || '').filter(Boolean);
  const reaDomUrls = (reaAnalysis?.pageInspection?.domUrls || []).filter(Boolean);
  const reaBundleEps = (reaAnalysis?.bundleAnalysis?.endpointCandidates || []).filter(Boolean);
  const probeBlob = [
    finalUrl,
    ...reaNetUrls,
    ...reaDomUrls,
    ...reaBundleEps,
    ...consoleErrors,
    ...pageErrors,
    dom?.bodyTextExcerpt || '',
  ].join('\n');
  const exposureScan = scanPromptForSensitivePreview(probeBlob);

  const highRiskSecretCategories = new Set(['api_key', 'private_key', 'jwt', 'bearer_token', 'url_secret', 'password']);
  const hasHighRiskExposure = exposureScan.categories.some((c) => highRiskSecretCategories.has(c));

  if (exposureScan.hasSensitiveData) {
    findings.push({
      id: 'sec-rea-exposed-tokens',
      severity: hasHighRiskExposure ? 'high' : 'medium',
      category: 'REA Exposure Scan',
      source: 'REA',
      title: `REA observed ${exposureScan.count} sensitive pattern(s) (${exposureScan.categories.join(', ')})`,
      detail: 'Potential token, API key, credential, or PII pattern detected in page/network/bundle inspection. Automatically redacted before AI/LLM processing.',
      recommendation: 'Inspect endpoint URLs and client bundles for unintended secret exposure; Testora masked these values from LLM context.',
    });
  }

  if (parsed && parsed.protocol === 'https:') {
    const insecureSubrequests = reaNetUrls.filter((u) => /^http:\/\/(?!localhost\b|127\.0\.0\.1\b)/i.test(u));
    if (insecureSubrequests.length > 0) {
      findings.push({
        id: 'sec-rea-mixed-content',
        severity: 'medium',
        category: 'Mixed Content',
        source: 'REA',
        title: `REA observed ${insecureSubrequests.length} unencrypted HTTP request(s) on HTTPS page`,
        detail: `Insecure HTTP endpoints observed during page load (${insecureSubrequests.slice(0, 3).join(', ')}).`,
        recommendation: 'Upgrade all API calls and subresources to HTTPS.',
      });
    }
  }

  const storageKeys = reaAnalysis?.pageInspection?.storageKeys || [];
  const authStorageKeys = storageKeys.filter((k) => /token|auth|session|jwt|key|secret|user/i.test(String(k)));
  if (authStorageKeys.length > 0) {
    findings.push({
      id: 'sec-rea-storage-keys',
      severity: 'info',
      category: 'Browser Storage Inventory',
      source: 'REA',
      title: `REA detected ${authStorageKeys.length} auth/session storage key(s)`,
      detail: `Keys: ${authStorageKeys.slice(0, 6).join(', ')} (values excluded by REA).`,
      recommendation: 'Ensure session/auth tokens are cleared or isolated between test runs.',
    });
  }

  const hasHigh = findings.some((f) => f.severity === 'high');
  const hasMedium = findings.some((f) => f.severity === 'medium');
  const riskLevel = hasHigh ? 'high' : hasMedium ? 'medium' : findings.length > 0 ? 'low' : 'clean';

  return {
    riskLevel,
    findings,
    sensitiveFieldsDetected: sensitiveInputs.length,
    passwordInputsCount: passwordInputs.length,
    exposedSecretsCount: exposureScan.count,
    storageKeysCount: storageKeys.length,
    redactedForLlm: true,
    auditedAt: new Date().toISOString(),
  };
}

/**
 * Inspects a live website using Playwright (real Chromium DOM, UI controls, console, screenshot)
 * paired with REA's passive CDP web-inspection tools (`list_browser_targets`, `inspect_web_page`,
 * `analyze_web_bundle`, `discover_webmcp_tools`) against the same browser session.
 */
export async function inspectWebsiteWithPlaywrightAndRea({
  url,
  timeoutMs = 22000,
  includeRea = true,
  includeSecurityAudit = true,
  logs = [],
}) {
  const startedAtPerf = performance.now();
  const normalizedUrl = /^https?:\/\//i.test(String(url || '').trim())
    ? String(url).trim()
    : `https://${String(url || '').trim()}`;

  try {
    new URL(normalizedUrl);
  } catch {
    return {
      reachable: false,
      requestedUrl: url,
      finalUrl: normalizedUrl,
      statusCode: 0,
      title: '',
      durationMs: Math.round(performance.now() - startedAtPerf),
      dom: null,
      capabilities: null,
      consoleErrors: [],
      pageErrors: [],
      screenshotUrl: null,
      reaAnalysis: null,
      error: `Invalid URL: "${url}". Please enter a valid http(s) URL.`,
    };
  }

  let browserInstance = null;
  let context = null;
  let page = null;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const browserInfo = await resolveBrowserExecutable('Chromium');
    if (!browserInfo?.installed) {
      throw new Error(
        'Chromium is not installed or resolvable in the Playwright environment. Install Chromium from Settings.'
      );
    }

    const debugPort = includeRea ? await allocateFreePort().catch(() => 0) : 0;
    const launchArgs = [
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      ...(debugPort ? [`--remote-debugging-port=${debugPort}`] : []),
    ];

    const launchOpts = {
      headless: true,
      args: launchArgs,
      ...(browserInfo.executablePath ? { executablePath: browserInfo.executablePath } : {}),
    };

    browserInstance = await chromium.launch(launchOpts);
    context = await browserInstance.newContext({
      viewport: { width: 1280, height: 800 },
      ignoreHTTPSErrors: true,
    });
    page = await context.newPage();
    page.setDefaultTimeout(Math.min(Math.max(timeoutMs, 10000), 35000));

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text().slice(0, 300));
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err?.message || err).slice(0, 300));
    });

    const resp = await page.goto(normalizedUrl, {
      waitUntil: 'domcontentloaded',
      timeout: Math.min(Math.max(timeoutMs, 10000), 30000),
    });
    await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => {});
    const initialBodyLen = await page
      .evaluate(() => (document.body?.innerText || '').trim().length)
      .catch(() => 0);
    if (initialBodyLen < 40) {
      await page.waitForTimeout(600).catch(() => {});
    }

    const statusCode = resp ? resp.status() : 200;
    const finalUrl = page.url();
    const title = await page.title().catch(() => '');

    const cdpEndpoint = debugPort ? `http://127.0.0.1:${debugPort}` : '';
    const [dom, pngBuffer, reaAnalysis] = await Promise.all([
      extractDomInventory(page),
      page.screenshot({ type: 'png', timeout: 8000 }).catch(() => null),
      includeRea && cdpEndpoint
        ? inspectCdpTargetWithRea({ cdpEndpoint, targetUrl: finalUrl, logs })
        : Promise.resolve(
            includeRea
              ? { connected: false, error: 'CDP port unavailable for REA inspection.', toolsUsed: [], evidenceIds: [] }
              : null
          ),
    ]);

    const inspectionId = `inspection-${crypto.randomUUID().slice(0, 10)}`;
    const screenshotUrl = pngBuffer
      ? await saveStepScreenshotFile(inspectionId, 'page', pngBuffer).catch(() => null)
      : null;

    const capabilities = detectObservedCapabilities(dom);
    const securityAudit = includeSecurityAudit
      ? buildReaSecurityAudit({
          finalUrl,
          dom,
          reaAnalysis,
          consoleErrors: consoleErrors.slice(0, 20),
          pageErrors: pageErrors.slice(0, 20),
        })
      : null;
    const reachable = statusCode < 400 || Boolean(dom?.headings?.length || dom?.inputs?.length || dom?.buttons?.length);

    // Always sanitize raw inspection output so exposed secrets in DOM/URLs/network never leak into stored state or AI prompts
    const sanitizer = createEphemeralGovernanceSession();
    const safeInspection = sanitizer.sanitizeInspectionForLlm({
      reachable,
      requestedUrl: normalizedUrl,
      finalUrl,
      statusCode,
      title,
      durationMs: Math.round(performance.now() - startedAtPerf),
      dom,
      capabilities,
      securityAudit,
      consoleErrors: consoleErrors.slice(0, 20),
      pageErrors: pageErrors.slice(0, 20),
      screenshotUrl,
      reaAnalysis,
      error: statusCode >= 400 ? `Website returned HTTP ${statusCode} (${sanitizer.maskTextForStorage(finalUrl)}).` : null,
    });
    sanitizer.destroy();

    logs.push(
      `[${new Date().toISOString()}] Website inspection completed: ${safeInspection.finalUrl} (HTTP ${statusCode}, inputs=${dom.inputs.length}, buttons=${dom.buttons.length}, links=${dom.links.length}, rea=${reaAnalysis?.connected ? 'connected' : 'unavailable'}, securityRisk=${securityAudit?.riskLevel || 'disabled'})`
    );

    return safeInspection;
  } catch (err) {
    const message = err?.message || `Failed to inspect ${normalizedUrl}`;
    logs.push(`[${new Date().toISOString()}] Website inspection error: ${message}`);
    return {
      reachable: false,
      requestedUrl: normalizedUrl,
      finalUrl: normalizedUrl,
      statusCode: 0,
      title: '',
      durationMs: Math.round(performance.now() - startedAtPerf),
      dom: null,
      capabilities: null,
      consoleErrors: consoleErrors.slice(0, 20),
      pageErrors: pageErrors.slice(0, 20),
      screenshotUrl: null,
      reaAnalysis: { connected: false, error: message, toolsUsed: [], evidenceIds: [] },
      error: message,
    };
  } finally {
    if (context) await context.close().catch(() => {});
    if (browserInstance) await browserInstance.close().catch(() => {});
  }
}

export function formatInspectionForPrompt(rawInspection, governanceSession = null) {
  if (!rawInspection?.dom) return 'No DOM inspection data available.';
  const tempSession = governanceSession || createEphemeralGovernanceSession();
  const inspection = tempSession.sanitizeInspectionForLlm(rawInspection);
  const { dom, reaAnalysis } = inspection;

  const lines = [
    `Inspected URL: ${inspection.finalUrl} (HTTP ${inspection.statusCode})`,
    `Page Title: ${inspection.title || '(empty)'}`,
  ];

  if (dom.headings?.length) {
    lines.push(
      `Headings:\n${dom.headings
        .slice(0, 10)
        .map((h) => `  - <${h.level}> ${h.text}`)
        .join('\n')}`
    );
  }
  if (dom.forms?.length) {
    lines.push(
      `Forms (${dom.forms.length}):\n${dom.forms
        .map((f) => `  - Form #${f.index} id="${f.id}" name="${f.name}" method=${f.method} action="${f.action}" (${f.fieldCount} controls)`)
        .join('\n')}`
    );
  }
  if (dom.inputs?.length) {
    lines.push(
      `Visible Inputs / Textareas (${dom.inputs.length}):\n${dom.inputs
        .map(
          (i) =>
            `  - [${i.type}] label="${i.label || ''}" placeholder="${i.placeholder || ''}" name="${i.name}" id="${i.id}" selector="${i.selector}"${i.required ? ' REQUIRED' : ''}${i.minLength ? ` minLength=${i.minLength}` : ''}${i.maxLength ? ` maxLength=${i.maxLength}` : ''}`
        )
        .join('\n')}`
    );
  }
  if (dom.selects?.length) {
    lines.push(
      `Select Dropdowns (${dom.selects.length}):\n${dom.selects
        .map(
          (s) =>
            `  - label="${s.label}" selector="${s.selector}" options=[${s.options.map((o) => `"${o.text}"`).join(', ')}]`
        )
        .join('\n')}`
    );
  }
  if (dom.buttons?.length) {
    lines.push(
      `Visible Buttons (${dom.buttons.length}):\n${dom.buttons
        .map((b) => `  - "${b.text}" (type=${b.type}, selector="${b.selector}"${b.disabled ? ', DISABLED' : ''})`)
        .join('\n')}`
    );
  }
  if (dom.links?.length) {
    lines.push(
      `Visible Navigation Links (top ${Math.min(dom.links.length, 15)}):\n${dom.links
        .slice(0, 15)
        .map((l) => `  - "${l.text}" -> ${l.href}`)
        .join('\n')}`
    );
  }
  if (inspection.capabilities) {
    const activeCaps = Object.entries(inspection.capabilities)
      .filter(([, val]) => Boolean(val))
      .map(([k]) => k.replace(/^has/, '').replace(/Hints$/, ''));
    if (activeCaps.length > 0) {
      lines.push(`Detected Functional Capabilities: ${activeCaps.join(', ')}`);
    }
  }
  if (reaAnalysis?.connected) {
    lines.push(
      `REA CDP Analysis (Tools: ${(reaAnalysis.toolsUsed || []).join(', ') || 'inspect_web_page'} · Evidence: ${(reaAnalysis.evidenceIds || []).join(', ') || 'attached'}):`
    );
    if (reaAnalysis.pageInspection) {
      lines.push(
        `  - DOM nodes: ${reaAnalysis.pageInspection.domNodeCount ?? 'n/a'}, Accessibility nodes: ${reaAnalysis.pageInspection.accessibilityNodeCount ?? 'n/a'}, Network requests: ${reaAnalysis.pageInspection.networkRequestCount}, Console events: ${reaAnalysis.pageInspection.consoleEventCount}`
      );
      if (reaAnalysis.pageInspection.accessibilityPreview?.length) {
        lines.push(
          `  - Interactive & Semantic A11y Nodes: ${reaAnalysis.pageInspection.accessibilityPreview.slice(0, 18).join(' | ')}`
        );
      }
      if (reaAnalysis.pageInspection.networkRequests?.length) {
        const netLines = reaAnalysis.pageInspection.networkRequests
          .filter((r) => r?.url)
          .slice(0, 12)
          .map((r) => `${r.method || 'GET'} ${r.url}${r.status ? ` [${r.status}]` : ''}`);
        if (netLines.length > 0) {
          lines.push(`  - Observed Network Requests: ${netLines.join(' | ')}`);
        }
      }
      if (reaAnalysis.pageInspection.domUrls?.length) {
        lines.push(
          `  - Form/DOM Destination URLs: ${reaAnalysis.pageInspection.domUrls.slice(0, 10).join(', ')}`
        );
      }
    }
    if (reaAnalysis.bundleAnalysis?.endpointCandidates?.length) {
      lines.push(
        `  - Observed Endpoints/Bundles: ${reaAnalysis.bundleAnalysis.endpointCandidates.slice(0, 12).join(', ')}`
      );
    }
    if (Array.isArray(reaAnalysis.webMcpTools) && reaAnalysis.webMcpTools.length > 0) {
      lines.push(
        `  - Discovered WebMCP Tools: ${reaAnalysis.webMcpTools
          .slice(0, 10)
          .map((t) => (typeof t === 'string' ? t : t?.name || JSON.stringify(t)))
          .join(', ')}`
      );
    }
  }
  if (dom.bodyTextExcerpt) {
    lines.push(`Visible Page Copy Excerpt:\n${dom.bodyTextExcerpt.slice(0, 800)}`);
  }

  const formatted = tempSession.sanitizeForLlm(lines.join('\n\n'));
  if (!governanceSession) tempSession.destroy();
  return formatted;
}
