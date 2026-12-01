# Testora — AI Web & API Testing Workbench (with REA & Security Governance)

**Testora** is a local-first, AI-powered **Web & API Testing Workbench** that combines:
- **Playwright** (Chromium, Firefox, WebKit) for real browser automation
- **REA (Reverse Engineer Anything)** (`rea-agents` v6.10.1, 263 MCP tools) for deep, passive page/bundle inspection and security auditing
- **Strict AI Data Security & Governance** so **passwords, API keys, tokens, and PII are never sent to external AI/LLMs, never stored in AI memory, and never saved in plaintext in logs, state files, or reports**

---

## Table of Contents

1. [Who Is This For & Big Picture](#1-who-is-this-for--big-picture)
2. [How a User Uses Testora (User Perspective)](#2-how-a-user-uses-testora-user-perspective)
3. [System Architecture Diagram](#3-system-architecture-diagram)
4. [How Testora Works Internally (Step by Step)](#4-how-testora-works-internally-step-by-step)
5. [How REA Works Inside Testora](#5-how-rea-works-inside-testora)
6. [Security, Privacy & Governance Deep-Dive (with Diagram)](#6-security-privacy--governance-deep-dive)
7. [Tech Stack & Project Structure](#7-tech-stack--project-structure)
8. [Running Testora](#8-running-testora)

---

## 1. Who Is This For & Big Picture

Anyone on a team—QA engineers, developers, or reviewers—can test websites and APIs in plain English without writing boilerplate test scripts from scratch.

At the same time, Testora treats **data security as a hard rule**:
- If a test prompt contains a password, email, bearer token, or API key, Testora **vaults or redacts it locally before any AI model ever sees it**.
- External AI models only see safe placeholders like `{{SEC_PASSWORD_1}}` or `{{VAULT_PASSWORD_1}}`.
- The real secret is only unlocked inside your local Playwright browser for the split second it needs to type into a login form, and is scrubbed from screenshots, logs, console captures, and HTML/PDF reports.

---

## 2. How a User Uses Testora (User Perspective)

When you open Testora (`http://localhost:5173` in dev mode or `http://localhost:4173` in production build), you start on the **Testing Approach Selection** screen (`src/components/ApproachSelection.tsx`):

```
+-------------------------------------------------------------------+
|                  What would you like to test?                     |
+---------------------------------+---------------------------------+
|   Web Application Testing       |   API Testing                   |
|   - Browser automation          |   - REST API testing            |
|   - UI & End-to-end testing     |   - HTTP methods (GET/POST/...) |
|   - Cross-browser testing       |   - Headers & authentication    |
|   - Screenshots & reports       |   - Request/response validation |
+---------------------------------+---------------------------------+
```

### A. Web Application Testing — Two Ways to Test

Inside **Web Tests -> Builder**, you can switch between two workflows:

1. **Direct AI Automation (`Prompt -> Run`)**
   - Enter your target **Website URL** and describe what to test in plain English (for example: *"Open login page, sign in with `{{VAULT_MY_PASS}}`, verify welcome banner"*).
   - Optionally click **REA Scan & Audit** to inspect the target page's real buttons, inputs, accessibility tree, API endpoints, and security risks before running.
   - Choose your **Browser** (`Chromium`, `Firefox`, or `WebKit`), **Mode** (`Headless` or `Headed`), **Engine** (`playwright-cli` or `playwright-mcp`), and **AI Agent** (`Built-in LLM` or local CLI agents).
   - Click **Run** — if you typed a raw password or secret in your prompt, Testora automatically moves it into the encrypted vault (`{{VAULT_*}}`) before saving or executing.
   - Watch **live step progress, live preview frames, console logs, and download HTML/PDF reports**.

2. **AI Test Case Generator (`REA + Inspect -> Approve`)**
   - Enter the URL, functionality area, and categories (`Positive`, `Negative`, `Boundary`, `Validation`).
   - Testora launches Playwright + REA to inspect the **actual live website first**, then asks AI (or runs 100% locally in **Local-Only** mode) to generate grounded test cases tied to real buttons/inputs on that page.
   - Review and edit the generated test cases, **Approve** them into organized folders/suites, and run them individually or in **Sequential / Parallel Batches**.

### B. API Testing

- Create **API Projects**, **Collections**, and **Environments** (`src/components/api/`).
- Build HTTP requests (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, etc.) with params, headers, auth, JSON/form bodies, and natural-language validation prompts.
- Execute against live endpoints (`POST /api/execute-api`) with automatic governance sanitization on AI assertion evaluation and persistent storage.

### C. Governance & Vault Settings

- Open the **Governance Policy & Vault** panel (`src/components/shared/GovernancePanel.tsx` / **Settings**):
  - Pick your **Governance Mode** (`Strict Redact & Tokenize`, `Block Sensitive Prompts`, or `Local-Only`).
  - Save reusable secrets in the **AES-256-GCM Encrypted Credential Vault** (`{{VAULT_*}}`).
  - Toggle **REA Passive Security Audit** and **Block Execution on High-Risk Pages**.

---

## 3. System Architecture Diagram

```mermaid
flowchart LR
    U["User Browser (React 19 + Vite UI)"] <-->|"HTTP REST & Live SSE Stream"| S["Testora Express Server (server/index.mjs)"]

    subgraph LocalEngine["Local Execution & Security Boundary (Your Machine)"]
        S --> GOV["Security & Governance Engine (server/security-governance.mjs)"]
        GOV --> VAULT["AES-256-GCM Encrypted Vault (data/.vault-key + testora-state.json)"]
        S --> INSP["Website Inspector (server/website-inspector.mjs)"]
        INSP --> PW["Playwright Browser (Chromium / Firefox / WebKit)"]
        INSP <-->|"MCP Stdio + CDP"| REA["REA Engine (rea-agents v6.10.1 / 263 tools)"]
        S --> GEN["Test Case Generator (server/test-case-generator.mjs)"]
        S --> RUN["Web & MCP Runners (web-runner.mjs / mcp-client.mjs)"]
        RUN --> PW
        S --> REP["HTML / PDF Report Generator (server/report-generator.mjs)"]
        S --> BRIDGE["Zero-Retention LLM Bridge (server/llm-bridge.mjs)"]
    end

    GOV -->|"Only {{SEC_*}} & {{VAULT_*}} tokens (Never raw secrets)"| LLM["External LLM Provider (OpenAI / Anthropic / Gemini / Ollama)"]
    BRIDGE -->|"Scrubbed + Memory-Blocked"| LLM
    PW <-->|"Local Real Secret Injection Only at Runtime"| TARGET["Target Web App Under Test"]
```

---

## 4. How Testora Works Internally (Step by Step)

Whether you run a **Direct AI Test** or **Generate Test Cases**, the backend (`server/index.mjs`) runs a predictable, security-checked pipeline:

1. **Pre-Flight Governance Scan**
   - Every prompt, URL, and saved vault reference is passed through `createEphemeralGovernanceSession()` (`server/security-governance.mjs`).
   - Any raw credentials (passwords, emails, API keys, Bearer/JWT tokens, URL `user:pass@` info, query secrets) are detected and replaced with temporary tokens like `{{SEC_PASSWORD_1}}` (or permanently stored in the encrypted vault as `{{VAULT_*}}` via `/api/governance/protect-text`).
   - In **`block-sensitive`** mode, if raw secrets exist, execution stops immediately with `GOVERNANCE_BLOCKED`.

2. **Grounded Site Inspection (Playwright + REA)**
   - `inspectWebsiteWithPlaywrightAndRea()` (`server/website-inspector.mjs`) opens the target URL in a temporary headless Chromium context with a local Chrome DevTools Protocol (CDP) port.
   - Playwright collects real DOM forms, inputs, buttons, links, navigation routes, and console/page errors.
   - Simultaneously, REA connects passively to the CDP port (`server/rea-client.mjs`) to analyze accessibility trees, scripts/bundles, API endpoint candidates, WebMCP tools, and security risks.
   - All collected inspection output is **sanitized before any AI sees it** (`sanitizeInspectionForLlm`).

3. **High-Risk Security Gate**
   - `buildReaSecurityAudit()` evaluates the target page's posture (`clean`, `low`, `medium`, `high`).
   - If **Block on High-Risk Exposure** (`blockOnHighRiskExposure`) is enabled and the site leaks secrets or uses insecure credential forms, `evaluateHighRiskExposureDecision()` blocks the run (`GOVERNANCE_HIGH_RISK_BLOCKED`) before sending data to an external LLM.

4. **AI Planning / Test Case Generation (Sanitized)**
   - In **`strict-redact`** mode, only the sanitized prompt (`{{SEC_*}}` / `{{VAULT_*}}`) and redacted inspection summary go to your configured LLM or CLI agent (through `llm-bridge.mjs` with telemetry disabled and zero-retention headers/directives).
   - In **`local-only`** mode, Testora skips external AI completely and uses deterministic local planners (`parseWebStepsDeterministic` and `synthesizeGroundedFallbackCases`).
   - For test case generation, `autoVaultIssuedSecrets()` automatically saves detected secrets into the encrypted vault and converts `{{SEC_*}}` placeholders into reusable `{{VAULT_*}}` placeholders (`replaceTokensWithVaultPlaceholders`).

5. **Safe Runtime Execution & Masked Reporting**
   - During execution (`server/web-runner.mjs` / `server/mcp-client.mjs`), `rehydrateStepForRuntime()` and `rehydrateAssertionForRuntime()` resolve `{{VAULT_*}}` and `{{SEC_*}}` placeholders **in memory only**, solely inside the Playwright call (`fill`, `type`, `goto`, assertions).
   - Immediately after each step, `maskText()` strips all real secret values out of step details, console logs, error messages, page snapshots, SSE live streams, saved JSON state, and generated HTML/PDF reports (`server/report-generator.mjs`).
   - Finally, `governanceSession.destroy()` wipes temporary secret maps from memory.

---

## 5. How REA Works Inside Testora

**REA (Reverse Engineer Anything)** runs as a local MCP server child process managed by `server/rea-client.mjs` (`npx rea-agents` / v6.10.1, exposing 263 MCP tools).

Instead of guessing what a webpage looks like or clicking blindly, Testora uses REA's **passive browser inspection tools** over CDP:

```mermaid
flowchart TD
    A["Testora opens URL in Playwright Chromium (CDP Port)"] --> B["REA: list_browser_targets"]
    B --> C["REA: inspect_web_page (Passive — zero JS mutation)"]
    B --> D["REA: analyze_web_bundle"]
    B --> E["REA: discover_webmcp_tools"]
    C --> F["DOM Nodes, Accessibility Tree, Redacted Storage & Network Metadata"]
    D --> G["Discovered Route Count & Backend API Endpoint Candidates"]
    E --> H["Exposed WebMCP / Agent Tools on the Page"]
    F & G & H --> I["Passive Security Audit (buildReaSecurityAudit)"]
    I --> J["Grounded Test Cases, Direct AI Plan & Security Report"]
```

### What REA Checks During Passive Security Audits

- **`sec-get-credential-form` (`high`)**: Flags forms containing `<input type="password">` that use `method="GET"` (which exposes passwords in browser URLs, history, and server logs).
- **`sec-rea-exposed-tokens` (`high`)**: Flags leaked API keys, Bearer tokens, JWTs, or private secrets spotted in console logs, page errors, bundle analysis, or network metadata (without showing the raw leaked secret).
- **`sec-rea-mixed-content` (`medium`)**: Flags plain `http://` subrequests loaded inside an `https://` page.
- **`sec-sensitive-fields` (`low` / `medium`)**: Inventories password/credential inputs and storage keys (`localStorage`/`sessionStorage` key names only—values stay redacted) so Testora knows where sensitive flows exist.

> **Verified Live Inspection Snapshot:** Running Testora's inspector (`POST /api/web-tests/inspect`) against the live running app (`http://localhost:4173/`) returned `connected: true` using `list_browser_targets`, `inspect_web_page`, `analyze_web_bundle`, and `discover_webmcp_tools` (4 verified evidence records, 147 DOM nodes, 106 accessibility nodes, Chrome `159.0.8154.6`, and `securityAudit.riskLevel: "clean"` with `redactedForLlm: true`).

---

## 6. Security, Privacy & Governance Deep-Dive

Testora enforces defense-in-depth at **every hop** from UI -> Server -> LLM -> Browser -> Storage/Reports:

```mermaid
sequenceDiagram
    actor User
    participant UI as "Testora UI (React)"
    participant Guard as "Governance Engine & AES Vault"
    participant Bridge as "LLM Bridge / Sandbox"
    participant LLM as "External AI / LLM"
    participant Browser as "Local Playwright Browser"
    participant Store as "Logs, State JSON & Reports"

    User->>UI: Enters prompt with password/API key
    UI->>Guard: Auto-protect secrets (protect-text)
    Guard->>Guard: Encrypts raw value with AES-256-GCM -> returns {{VAULT_PASSWORD_1}}
    UI->>Guard: Sends run / generate request

    Guard->>Guard: Tokenizes any remaining secrets -> {{SEC_*}}
    Note over Guard,LLM: External AI NEVER sees raw secret or vault secret!
    Guard->>Bridge: Sanitized prompt + ZERO_RETENTION directive
    Bridge->>Bridge: Blocks memory-extraction prompts locally ({"memories":[]})
    Bridge->>LLM: Clean prompt with {{SEC_*}} / {{VAULT_*}}
    LLM-->>Guard: Action plan / test cases using placeholders

    Guard->>Browser: Rehydrates real secret ONLY inside local browser step
    Browser->>Browser: Types real password into target app form
    Guard->>Store: Masks all steps, console, errors & snapshots before saving
    Note over Store: Zero raw passwords stored on disk or in HTML/PDF reports
```

### Security Controls Used Across Testora

| Layer | Protection Mechanism | Where Implemented |
| :--- | :--- | :--- |
| **Client Pre-Scan** | Instant browser-side secret detection + governance banners before submit; auto-vaults prompt credentials before Save/Run | [src/utils/governance.ts](src/utils/governance.ts), [WebTestBuilder.tsx](src/components/web/WebTestBuilder.tsx) |
| **Vault Encryption** | Credentials & LLM API keys encrypted at rest with **AES-256-GCM** using a machine-local key (`data/.vault-key`, mode `0600`) | [server/security-governance.mjs](server/security-governance.mjs) |
| **Prompt Tokenization** | Replaces passwords, keys, bearer/JWTs, emails, URL userinfo & query tokens with `{{SEC_*}}` while ignoring benign UI wording (`"valid credentials"`, `"password field"`) | [server/security-governance.mjs](server/security-governance.mjs) |
| **LLM Memory & Telemetry Block** | Injects `ZERO_RETENTION_SYSTEM_DIRECTIVE`, scrubs requests at the bridge right before send, intercepts memory-extraction calls (`{"memories":[]}`), and runs CLI agents in isolated `tmp` dirs with `DO_NOT_TRACK=1`, `NO_TELEMETRY=1`, and `--ephemeral` | [server/llm-bridge.mjs](server/llm-bridge.mjs), [server/ai-agents.mjs](server/ai-agents.mjs) |
| **Runtime-Only Rehydration** | Resolves `{{VAULT_*}}` / `{{SEC_*}}` strictly inside Playwright execution (`step.value`, `step.text`, `step.toolArgs`, assertions) and never returns decrypted vault secrets to the client (`resolveEphemeralSecTokensOnly`) | [server/web-runner.mjs](server/web-runner.mjs), [server/mcp-client.mjs](server/mcp-client.mjs), [server/index.mjs](server/index.mjs) |
| **Output & Storage Scrubbing** | Masks every secret from live SSE streams, run console/errors, page snapshots, `data/testora-state.json`, and HTML/PDF reports | [server/index.mjs](server/index.mjs), [server/report-generator.mjs](server/report-generator.mjs) |

### Choosing a Governance Mode

1. **Strict Redact & Tokenize (`strict-redact`, Default):** Automatically replaces secrets with `{{SEC_*}}` / `{{VAULT_*}}` before sending prompts to AI, rehydrates locally in the browser, and scrubs outputs. Best balance of AI power and security.
2. **Block Sensitive Prompts (`block-sensitive`):** Refuses to call external AI whenever unvaulted raw secrets/PII appear in a prompt (`GOVERNANCE_BLOCKED`). Forces teams to put secrets in the Encrypted Vault (`{{VAULT_*}}`) first.
3. **Local-Only (`local-only`):** **Zero external AI/LLM calls.** Uses Testora's built-in deterministic step planner and REA-grounded test case synthesizer entirely offline on your machine.

---

## 7. Tech Stack & Project Structure

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS 4, `lucide-react` ([src/App.tsx](src/App.tsx))
- **Backend:** Node.js, Express 5 (`server/index.mjs` on port `4173`)
- **Browser Automation:** `playwright-core` (CLI runner in [server/web-runner.mjs](server/web-runner.mjs) and MCP runner in [server/mcp-client.mjs](server/mcp-client.mjs))
- **Deep Web Inspection & Audit:** `rea-agents` v6.10.1 ([server/rea-client.mjs](server/rea-client.mjs), [server/website-inspector.mjs](server/website-inspector.mjs))
- **Security & Governance:** [server/security-governance.mjs](server/security-governance.mjs), [server/llm-bridge.mjs](server/llm-bridge.mjs), [src/components/shared/GovernancePanel.tsx](src/components/shared/GovernancePanel.tsx)
- **Test Generation & Reports:** [server/test-case-generator.mjs](server/test-case-generator.mjs), [server/report-generator.mjs](server/report-generator.mjs)

---

## 8. Running Testora

```bash
# Install dependencies
npm install

# Development mode (starts Express backend on :4173 and Vite UI on :5173)
npm run dev

# Production build (TypeScript check + Vite bundle -> dist/)
npm run build

# Production server (serves built dist/ UI and API on :4173)
npm start
```

- **UI (Development):** `http://localhost:5173`
- **Backend API & Production UI:** `http://localhost:4173`
- **Persistent Data Directory:** `data/` (`testora-state.json`, `.vault-key`, `reports/`, `skills/`)
