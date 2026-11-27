import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright-core';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const SKILLS_DIR = path.join(DATA_DIR, 'skills');
export const REPORTS_DIR = path.join(DATA_DIR, 'reports');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');

export async function ensureDataDirs() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(SKILLS_DIR, { recursive: true });
  await fs.mkdir(REPORTS_DIR, { recursive: true });
  await fs.mkdir(TMP_DIR, { recursive: true });
}

export async function checkCommand(cmd, args, timeoutMs = 6000) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: timeoutMs,
      windowsHide: true,
      shell: process.platform === 'win32',
    });
    return { ok: true, output: (stdout || stderr || '').trim() };
  } catch (err) {
    return {
      ok: false,
      output: ((err && err.stderr) || (err && err.message) || 'Command failed').trim(),
    };
  }
}

export async function resolveCommandPath(cmd) {
  if (process.platform === 'win32') {
    const appDataNpm = process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '';
    const localBin = path.join(os.homedir(), '.local', 'bin');
    const quickCandidates = [
      localBin ? path.join(localBin, `${cmd}.exe`) : '',
      appDataNpm ? path.join(appDataNpm, `${cmd}.cmd`) : '',
      appDataNpm ? path.join(appDataNpm, `${cmd}.exe`) : '',
    ].filter(Boolean);
    for (const candidate of quickCandidates) {
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        // continue
      }
    }
  }
  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  const res = await checkCommand(locator, [cmd], 6000);
  if (!res.ok || !res.output) return null;
  const firstLine = res.output.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
  return firstLine || null;
}

export function getPlaywrightBrowsersRoot() {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== '0') {
    return process.env.PLAYWRIGHT_BROWSERS_PATH;
  }
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(home, 'AppData', 'Local', 'ms-playwright');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Caches', 'ms-playwright');
  }
  return path.join(home, '.cache', 'ms-playwright');
}

let browserDetectionCache = null;
let browserDetectionAt = 0;
let browserDetectionPromise = null;
const BROWSER_CACHE_TTL_MS = 60_000;

export async function detectInstalledBrowsers(force = false) {
  if (!force && browserDetectionCache && Date.now() - browserDetectionAt < BROWSER_CACHE_TTL_MS) {
    return browserDetectionCache;
  }
  if (!browserDetectionPromise) {
    browserDetectionPromise = detectInstalledBrowsersUncached();
  }
  try {
    browserDetectionCache = await browserDetectionPromise;
    browserDetectionAt = Date.now();
    return browserDetectionCache;
  } finally {
    browserDetectionPromise = null;
  }
}

async function detectInstalledBrowsersUncached() {
  const msPlaywrightDir = getPlaywrightBrowsersRoot();
  let dirs = [];
  try {
    dirs = await fs.readdir(msPlaywrightDir);
  } catch {
    dirs = [];
  }

  const browsers = [];

  // Chromium
  let chromiumFound = null;
  const chDirs = dirs.filter((d) => /^chromium-\d+/.test(d)).sort().reverse();
  for (const d of chDirs) {
    const candidates = [
      path.join(msPlaywrightDir, d, 'chrome-win64', 'chrome.exe'),
      path.join(msPlaywrightDir, d, 'chrome-win', 'chrome.exe'),
      path.join(msPlaywrightDir, d, 'chrome-linux', 'chrome'),
      path.join(msPlaywrightDir, d, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      path.join(msPlaywrightDir, d, 'chrome-mac-arm64', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
    ];
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        chromiumFound = {
          name: 'Chromium',
          installed: true,
          revision: d,
          executablePath: candidate,
          source: 'playwright-cache',
        };
        break;
      } catch {
        // continue
      }
    }
    if (chromiumFound) break;
  }

  if (!chromiumFound) {
    const systemChromes =
      process.platform === 'win32'
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : process.platform === 'darwin'
          ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
          : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
    for (const sys of systemChromes) {
      try {
        await fs.access(sys);
        chromiumFound = {
          name: 'Chromium',
          installed: true,
          revision: 'system-browser',
          executablePath: sys,
          source: 'system',
        };
        break;
      } catch {
        // continue
      }
    }
  }
  browsers.push(
    chromiumFound || {
      name: 'Chromium',
      installed: false,
      revision: null,
      executablePath: null,
      source: 'missing',
    }
  );

  // Firefox
  let firefoxFound = null;
  const ffDirs = dirs.filter((d) => /^firefox-\d+/.test(d)).sort().reverse();
  for (const d of ffDirs) {
    const candidates = [
      path.join(msPlaywrightDir, d, 'firefox', process.platform === 'win32' ? 'firefox.exe' : 'firefox'),
      path.join(msPlaywrightDir, d, 'firefox', 'Nightly.app', 'Contents', 'MacOS', 'firefox'),
    ];
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        firefoxFound = {
          name: 'Firefox',
          installed: true,
          revision: d,
          executablePath: candidate,
          source: 'playwright-cache',
        };
        break;
      } catch {
        // continue
      }
    }
    if (firefoxFound) break;
  }
  browsers.push(
    firefoxFound || {
      name: 'Firefox',
      installed: false,
      revision: null,
      executablePath: null,
      source: 'missing',
    }
  );

  // WebKit
  let webkitFound = null;
  const wkDirs = dirs.filter((d) => /^webkit-\d+/.test(d)).sort().reverse();
  for (const d of wkDirs) {
    const candidates = [
      path.join(msPlaywrightDir, d, process.platform === 'win32' ? 'Playwright.exe' : 'pw_run.sh'),
    ];
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        webkitFound = {
          name: 'WebKit',
          installed: true,
          revision: d,
          executablePath: candidate,
          source: 'playwright-cache',
        };
        break;
      } catch {
        // continue
      }
    }
    if (webkitFound) break;
  }
  browsers.push(
    webkitFound || {
      name: 'WebKit',
      installed: false,
      revision: null,
      executablePath: null,
      source: 'missing',
    }
  );

  return { browsersRoot: msPlaywrightDir, browsers };
}

export async function resolveBrowserExecutable(browserName = 'Chromium') {
  const { browsers } = await detectInstalledBrowsers();
  const normalized = String(browserName || 'Chromium').toLowerCase();
  const engine = normalized === 'firefox' ? firefox : normalized === 'webkit' ? webkit : chromium;
  const match = browsers.find((b) => b.name.toLowerCase() === normalized);
  return {
    engine,
    browserName: match?.name || browserName,
    installed: Boolean(match?.installed),
    executablePath: match?.executablePath || undefined,
    source: match?.source || 'missing',
    revision: match?.revision || null,
  };
}

export function parseSkillFrontmatter(content = '') {
  const text = String(content || '');
  const match = text.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  let name = '';
  let description = '';
  if (match) {
    const fm = match[1];
    const nameMatch = fm.match(/^name:\s*(.+)$/m);
    if (nameMatch) name = nameMatch[1].replace(/^["']|["']$/g, '').trim();
    const descMatch = fm.match(/^description:\s*(.+)$/m);
    if (descMatch && !descMatch[1].trim().startsWith('>')) {
      description = descMatch[1].replace(/^["']|["']$/g, '').trim();
    } else {
      const multiline = fm.match(/description:\s*>\s*\r?\n([\s\S]*?)(?:\r?\n[a-zA-Z_-]+:|$)/);
      if (multiline) {
        description = multiline[1]
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .join(' ')
          .slice(0, 280);
      }
    }
  }
  if (!description) {
    const firstPara = text
      .replace(/^---[\s\S]*?---/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#') && !l.startsWith('```'));
    description = (firstPara || 'Playwright CLI automation skill').slice(0, 240);
  }
  return { name, description };
}

export function parseSkillDirectives(content = '') {
  const lower = String(content || '').toLowerCase();
  const slowMoMatch = content.match(/--slow-mo[=\s]+(\d+)/i);
  const timeoutMatch = content.match(/(?:timeout|wait)\s*(?:of|:|=)\s*(\d+)\s*(ms|s)/i);
  let timeoutHintMs = null;
  if (timeoutMatch) {
    timeoutHintMs = timeoutMatch[2].toLowerCase() === 's' ? Number(timeoutMatch[1]) * 1000 : Number(timeoutMatch[1]);
  }

  const directives = {
    preferredMode: lower.includes('always use --headed') || lower.includes('prefer --headed')
      ? 'Headed'
      : lower.includes('always use --headless')
        ? 'Headless'
        : null,
    slowMoMs: slowMoMatch ? Math.min(Number(slowMoMatch[1]) || 0, 1500) : 0,
    snapshotBeforeInteract: lower.includes('snapshot before') || lower.includes('snapshot first'),
    waitForNetworkIdle: lower.includes('networkidle') || lower.includes('network idle') || lower.includes('dynamic content'),
    scrollIntoView: lower.includes('scrollintoview') || lower.includes('scroll into view'),
    checkConsoleErrors: lower.includes('console') && lower.includes('error'),
    retryOnTransientFailure: lower.includes('retry') || lower.includes('adapt'),
    timeoutHintMs,
  };

  const summary = [];
  if (directives.snapshotBeforeInteract) summary.push('Snapshot-before-interact');
  if (directives.scrollIntoView) summary.push('Auto-scroll into view');
  if (directives.waitForNetworkIdle) summary.push('Network-idle settle');
  if (directives.checkConsoleErrors) summary.push('Console error monitoring');
  if (directives.slowMoMs > 0) summary.push(`Slow-mo ${directives.slowMoMs}ms`);
  if (directives.preferredMode) summary.push(`Mode hint: ${directives.preferredMode}`);

  // Extract concise plain-text rules for LLM step planning
  const excerpt = String(content || '')
    .replace(/^---[\s\S]*?---/, '')
    .replace(/```[\s\S]*?```/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && (l.startsWith('#') || l.startsWith('-') || /^\d+\./.test(l)))
    .slice(0, 24)
    .join('\n')
    .slice(0, 1600);

  return {
    ...directives,
    summary,
    excerpt,
  };
}

export async function listInstalledSkills() {
  const home = os.homedir();
  const candidates = [
    { id: 'installed-agents-playwright-cli', label: 'playwright-cli (Agents Default)', path: path.join(home, '.agents', 'skills', 'playwright-cli', 'SKILL.md') },
    { id: 'installed-claude-playwright-cli', label: 'playwright-cli (Claude Default)', path: path.join(home, '.claude', 'skills', 'playwright-cli', 'SKILL.md') },
    { id: 'installed-gemini-playwright-cli', label: 'playwright-cli (Gemini Default)', path: path.join(home, '.gemini', 'config', 'skills', 'playwright-cli', 'SKILL.md') },
    { id: 'installed-project-playwright-cli', label: 'playwright-cli (Workspace)', path: path.join(ROOT_DIR, '.agents', 'skills', 'playwright-cli', 'SKILL.md') },
  ];

  const found = [];
  for (const item of candidates) {
    try {
      const content = await fs.readFile(item.path, 'utf8');
      const meta = parseSkillFrontmatter(content);
      const directives = parseSkillDirectives(content);
      found.push({
        id: item.id,
        name: meta.name || 'playwright-cli',
        displayName: item.label,
        description: meta.description,
        filename: 'SKILL.md',
        path: item.path,
        source: 'installed',
        isDefault: found.length === 0,
        content,
        directives,
      });
    } catch {
      // not present
    }
  }
  return found;
}

export async function listCustomSkills() {
  await ensureDataDirs();
  let files = [];
  try {
    files = await fs.readdir(SKILLS_DIR);
  } catch {
    return [];
  }

  const skills = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const raw = await fs.readFile(path.join(SKILLS_DIR, file), 'utf8');
      const parsed = JSON.parse(raw);
      const directives = parseSkillDirectives(parsed.content || '');
      skills.push({
        ...parsed,
        source: 'custom',
        isDefault: false,
        directives,
      });
    } catch {
      // skip malformed skill file
    }
  }
  return skills.sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
}

export async function listAllSkills() {
  const [installedSkills, customSkills] = await Promise.all([
    listInstalledSkills(),
    listCustomSkills(),
  ]);
  return {
    installedSkills,
    customSkills,
    skills: [...installedSkills, ...customSkills],
  };
}

export async function saveCustomSkill({ name, filename, content, description }) {
  await ensureDataDirs();
  const cleanContent = String(content || '').trim();
  if (!cleanContent) {
    throw new Error('Skill content cannot be empty.');
  }
  const meta = parseSkillFrontmatter(cleanContent);
  const id = `custom_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
  const cleanName = (name || meta.name || (filename ? filename.replace(/\.(md|txt)$/i, '') : '') || 'custom-playwright-skill').trim();
  const cleanFilename = (filename || `${cleanName.toLowerCase().replace(/[^a-z0-9-_]+/g, '-')}.md`).trim();
  const skill = {
    id,
    name: cleanName,
    displayName: `${cleanName} (Uploaded)`,
    filename: cleanFilename,
    description: (description || meta.description || 'User-uploaded Playwright CLI skill').trim(),
    content: cleanContent,
    uploadedAt: new Date().toISOString(),
    source: 'custom',
    isDefault: false,
  };
  await fs.writeFile(path.join(SKILLS_DIR, `${id}.json`), JSON.stringify(skill, null, 2), 'utf8');
  return { ...skill, directives: parseSkillDirectives(cleanContent) };
}

export async function deleteCustomSkill(id) {
  await ensureDataDirs();
  const target = path.join(SKILLS_DIR, `${path.basename(id)}.json`);
  await fs.unlink(target);
}

export async function resolveSelectedSkill(selectedSkillId) {
  const { installedSkills, customSkills, skills } = await listAllSkills();
  if (selectedSkillId) {
    const match = skills.find((s) => s.id === selectedSkillId);
    if (match) return match;
  }
  if (installedSkills.length > 0) return installedSkills[0];
  if (customSkills.length > 0) return customSkills[0];
  return null;
}

let envStatusCache = null;
let envStatusAt = 0;
let envStatusPromise = null;
const ENV_STATUS_TTL_MS = 60_000;

export async function inspectPlaywrightEnvironment({ forceRefresh = false } = {}) {
  if (!forceRefresh && envStatusCache && Date.now() - envStatusAt < ENV_STATUS_TTL_MS) {
    return envStatusCache;
  }
  if (!forceRefresh && envStatusPromise) {
    return envStatusPromise;
  }

  const run = async () => {
    await ensureDataDirs();

    let playwrightCoreVersion = null;
    const playwrightCorePath = path.join(ROOT_DIR, 'node_modules', 'playwright-core');
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(playwrightCorePath, 'package.json'), 'utf8'));
      playwrightCoreVersion = pkg.version || null;
    } catch {
      playwrightCoreVersion = null;
    }

    const [
      cliVersionRes,
      cliPath,
      pwGlobalVersionRes,
      pwGlobalPath,
      browserInfo,
      skillsData,
    ] = await Promise.all([
      checkCommand('playwright-cli', ['--version'], 5000),
      resolveCommandPath('playwright-cli'),
      checkCommand('playwright', ['--version'], 5000),
      resolveCommandPath('playwright'),
      detectInstalledBrowsers(forceRefresh),
      listAllSkills(),
    ]);

  let localPwVersion = null;
  if (!pwGlobalVersionRes.ok) {
    const npxPw = await checkCommand('npx', ['--no-install', 'playwright', '--version'], 5000);
    if (npxPw.ok) localPwVersion = npxPw.output.split(/\r?\n/)[0];
  }

  const cliVersion = cliVersionRes.ok ? cliVersionRes.output.split(/\r?\n/)[0] : null;
  const playwrightGlobalVersion = pwGlobalVersionRes.ok
    ? pwGlobalVersionRes.output.split(/\r?\n/)[0]
    : localPwVersion;
  const playwrightInstalled = Boolean(playwrightCoreVersion || playwrightGlobalVersion);
  const installedBrowserCount = browserInfo.browsers.filter((b) => b.installed).length;
  const primarySkill = skillsData.installedSkills[0] || null;

  const guidance = [];
  if (!playwrightInstalled) {
    guidance.push({
      level: 'error',
      title: 'Playwright runtime not detected',
      message: 'Install Playwright locally or globally before running browser tests.',
      command: 'npm install -g playwright && npx playwright install',
    });
  }
  if (!cliVersionRes.ok) {
    guidance.push({
      level: 'warning',
      title: 'Playwright CLI (@playwright/cli) not detected on PATH',
      message: 'Install Playwright CLI globally to enable full CLI command execution.',
      command: 'npm install -g @playwright/cli@latest',
    });
  }
  if (installedBrowserCount === 0) {
    guidance.push({
      level: 'error',
      title: 'No Playwright browser binaries detected',
      message: `No Chromium, Firefox, or WebKit binaries were found in ${browserInfo.browsersRoot}.`,
      command: 'npx playwright install chromium',
    });
  } else {
    const missingBrowsers = browserInfo.browsers.filter((b) => !b.installed).map((b) => b.name);
    if (missingBrowsers.length > 0) {
      guidance.push({
        level: 'info',
        title: `Optional browsers not installed: ${missingBrowsers.join(', ')}`,
        message: 'Install additional browser engines if you plan to target them.',
        command: `npx playwright install ${missingBrowsers.map((b) => b.toLowerCase()).join(' ')}`,
      });
    }
  }
  if (skillsData.installedSkills.length === 0 && skillsData.customSkills.length === 0) {
    guidance.push({
      level: 'warning',
      title: 'No Playwright CLI skill installed',
      message: 'Install the default playwright-cli skill or upload a custom SKILL.md below.',
      command: 'npx skills add playwright-cli',
    });
  }

    const result = {
      cliInstalled: cliVersionRes.ok,
      cliVersion: cliVersion ? (cliVersion.startsWith('v') || cliVersion.toLowerCase().includes('version') ? cliVersion : `v${cliVersion}`) : null,
      cliDetail: cliVersionRes.ok
        ? `${cliVersion}${cliPath ? ` (${cliPath})` : ''}`
        : cliVersionRes.output,
      cliPath,
      playwrightInstalled,
      playwrightCoreVersion,
      playwrightCorePath: playwrightCoreVersion ? playwrightCorePath : null,
      playwrightGlobalInstalled: Boolean(playwrightGlobalVersion),
      playwrightGlobalVersion,
      playwrightGlobalPath: pwGlobalPath,
      skillInstalled: Boolean(primarySkill),
      skillPath: primarySkill?.path || null,
      installedSkills: skillsData.installedSkills.map(({ content: _c, ...rest }) => rest),
      customSkills: skillsData.customSkills.map(({ content: _c, ...rest }) => rest),
      browsersRoot: browserInfo.browsersRoot,
      browsers: browserInfo.browsers,
      nodeVersion: process.version,
      platform: `${process.platform} (${process.arch})`,
      guidance,
      checkedAt: new Date().toISOString(),
    };
    envStatusCache = result;
    envStatusAt = Date.now();
    return result;
  };

  envStatusPromise = run();
  try {
    return await envStatusPromise;
  } finally {
    envStatusPromise = null;
  }
}
