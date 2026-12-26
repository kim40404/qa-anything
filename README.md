<div align="center">

# qa-anything

**Autonomous Adversarial QA & Playwright Regression Test Synthesizer for Web Applications**

Point it at any local dev server or staging URL. It crawls every reachable route, clicks safe interactive controls, bypasses client-side HTML5 constraints to fuzz forms with boundary and injection payloads, captures full-page evidence screenshots, and synthesizes **deterministic Playwright regression tests that fail while the bug exists and pass the moment you fix it**.

[![CI](https://github.com/kim40404/qa-anything/actions/workflows/ci.yml/badge.svg)](https://github.com/kim40404/qa-anything/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/kim40404/qa-anything/badge)](https://scorecard.dev/viewer/?uri=github.com/kim40404/qa-anything)
[![npm version](https://img.shields.io/npm/v/qa-anything?color=cb3837&logo=npm)](https://www.npmjs.com/package/qa-anything)
[![Live Showcase](https://img.shields.io/badge/live%20demo-vercel-000000?logo=vercel)](https://kimsang-agent-suite.vercel.app/#qa-anything)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8%20(strict)-3178C6?logo=typescript&logoColor=white)](./tsconfig.json)
[![Engine: Playwright](https://img.shields.io/badge/Engine-Playwright%20Chromium-2EAD33?logo=playwright&logoColor=white)](https://playwright.dev)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518.17-339933?logo=nodedotjs&logoColor=white)](./package.json)
[![Regression Tests](https://img.shields.io/badge/Regression%20Tests-Auto--Generated-7C3AED)](#generated-test-architecture)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

```bash
npx qa-anything http://localhost:3000
```

</div>

<p align="center">
  <a href="./docs/media/qa-anything-motion.mp4">
    <img src="./docs/media/qa-anything-motion.gif" alt="qa-anything — Autonomous Web Fuzzing & Playwright Test Synthesis Walkthrough" width="100%" />
  </a>
  <br/>
  <sub>▶ Autonomous crawling, form fuzzing, XSS detection & Playwright regression synthesis walkthrough — <a href="./docs/media/qa-anything-motion.mp4">watch full HD MP4</a></sub>
</p>

```text
qa-anything → http://localhost:3000/  (reads, clicks and fuzzes forms)

Score 0/100 · 13 bugs (5 critical, 3 high, 4 medium, 1 low) on 8 pages in 18.6s

  CRITICAL Clicking "Add to cart" throws an exception                                 /
  CRITICAL Form submit with 5,000-character input → HTTP 500                           /contact
  CRITICAL Form submit with quotes, SQL and Unicode (' OR '1'='1 🚀 مرحبا) → HTTP 500  /contact
  CRITICAL Reflected XSS: user input runs as HTML/JavaScript                           /search
  CRITICAL API call fails with HTTP 500                                                /pricing
  HIGH     Console error on load                                                       /about
  HIGH     Image does not load                                                         /gallery
  HIGH     Link leads to HTTP 404                                                      /about
  MEDIUM   1 form field(s) without a label                                             /contact
  MEDIUM   1 image(s) without alt text                                                 /gallery
  MEDIUM   Page has no <title>                                                         /pricing
  MEDIUM   Page is wider than the desktop window (1408px)                              /pricing
  LOW      2 <h1> headings (expected 1)                                                /pricing

Report: qa-report/index.html
Tests:  qa-report/tests/qa-anything.spec.ts  (npx playwright test -c qa-report/tests)
```

Try it immediately against the built-in planted-bug benchmark server:

```bash
git clone https://github.com/kim40404/qa-anything.git
cd qa-anything
npm install && npx playwright install chromium
npm run demo
```

---

## In Plain English — What Problem Does This Solve?

### The Real Problem

When you ship a web app — especially when moving fast or building features with AI coding agents — you usually click through the happy path on your laptop and deploy. Nobody manually tests what happens when a user pastes 5,000 characters into a contact form, submits quotes and emoji (`' OR '1'='1 🚀`), bypasses browser HTML5 validation, opens a pricing table on a 390px phone screen, or types HTML into a search box. Writing Playwright E2E tests by hand for every route and edge case takes hours, so most teams skip it — and real users hit the crashes first.

### How `qa-anything` Solves It

Give `qa-anything` one URL (`npx qa-anything http://localhost:3000`). It opens a real headless Chromium browser and systematically tries to break your app like a dedicated QA engineer:
- Crawls your pages automatically and clicks non-destructive UI buttons while watching for uncaught JavaScript errors and failed background API calls.
- Disables client-side HTML5 form guards (`noValidate`) in disposable tabs to fuzz forms with empty inputs, 5,000-character strings, SQL/Unicode edge cases, and a harmless reflected-XSS canary.
- Checks desktop (`1280×800`) and mobile (`390×844`) horizontal overflow, broken links/images, accessibility gaps (missing labels, alt text, button names), and leaked server stack traces.
- Protects remote environments automatically — non-local URLs run in **strict read-only mode** (zero clicks, zero form submissions) unless you explicitly opt in.

### Why Regression Tests Change Everything

Most scanners dump a wall of warnings and leave you to reproduce everything by hand. For **every single bug** `qa-anything` finds, it saves a full-page screenshot **and writes a ready-to-run Playwright test (`qa-anything.spec.ts`)**. Every generated test **fails right now** while the bug is live and **passes the moment you fix your code**. You — or your AI coding agent (Claude Code, Cursor, Antigravity, Copilot) — can fix bugs in a tight red-to-green loop without guessing, then commit those tests so the bug never comes back.

---

## Zero-Code Quickstart (For Prompt Engineers, Vibe Coders & Beginners)

You do not need to write test code or memorize CLI flags to use `qa-anything`. Pick any of these four zero-code workflows:

### 1. Copy-Paste 1 Prompt (Claude Code / Cursor / Windsurf / Antigravity)

Drop this single prompt into your AI coding assistant while building your app:

```text
Start my local dev server, run `npx -y qa-anything http://localhost:3000 -o qa-report`, read `qa-report/report.md`, fix every critical and high bug in my app code (do not edit the generated tests), and re-run `npx playwright test -c qa-report/tests` until 100% of the generated Playwright regression tests are green.
```

### 2. 1-Line Chat Plugin (Built-in Stdio MCP Server)

Connect `qa-anything` directly to your AI chat client via the Model Context Protocol (`qa_anything_audit_url` & `qa_anything_summarize_report` tools — zero extra packages required):

```bash
claude mcp add qa-anything -- npx -y qa-anything mcp
```

Or paste into your **Claude Desktop** (`claude_desktop_config.json`) or **Cursor** (`.cursor/mcp.json`) config:

```json
{
  "mcpServers": {
    "qa-anything": {
      "command": "npx",
      "args": ["-y", "qa-anything", "mcp"]
    }
  }
}
```

### 3. Interactive Guided Wizard

Just run `qa-anything` in your terminal (or `npx qa-anything wizard`) for a step-by-step menu covering full local adversarial fuzzing, safe staging `--no-fuzz` audits, 3-page quick smoke checks, and one-step GitHub SARIF 2.1.0 + JUnit XML exports:

```bash
npx qa-anything wizard
# Or simply run with no arguments in any interactive terminal:
npx qa-anything
```

### 4. 3-Line GitHub Action

Gate pull requests automatically with the official composite GitHub Action:

```yaml
- uses: kim40404/qa-anything@v0.1.2
  with:
    url: http://127.0.0.1:3000
```

---

## Table of Contents

- [In Plain English — What Problem Does This Solve?](#in-plain-english--what-problem-does-this-solve)
- [Zero-Code Quickstart (For Prompt Engineers, Vibe Coders & Beginners)](#zero-code-quickstart-for-prompt-engineers-vibe-coders--beginners)
- [Before vs. After](#before-vs-after)
- [System Architecture](#system-architecture)
- [7-Dimension Detection Matrix](#7-dimension-detection-matrix)
- [Safety & Origin-Guard Model](#safety--origin-guard-model)
- [Generated Test Architecture](#generated-test-architecture)
- [Programmatic TypeScript API](#programmatic-typescript-api)
- [Full CLI Reference](#full-cli-reference)
- [Coding Agent Workflow (`SKILL.md`)](#coding-agent-workflow-skillmd)
- [JUnit XML, SARIF 2.1.0 & Shell CI Gate](#junit-xml-sarif-210--shell-ci-gate)
- [GitHub Actions CI Quality-Gate Recipe](#github-actions-ci-quality-gate-recipe)
- [Development & Verification](#development--verification)
- [Roadmap](#roadmap)
- [License](#license)

---

## Before vs. After

Most teams ship web releases after clicking the happy path on a desktop monitor. Edge-case server crashes, reflected script injection, broken background `fetch` calls, unlabeled inputs, and 390px mobile viewport overflows slip straight to production — and even when spotted manually, rarely get turned into permanent regression specs.

| Dimension | Before: "Ship & Pray" / Manual Exploratory QA | After: Autonomous Adversarial QA with `qa-anything` |
|---|---|---|
| **Form & API Boundary Testing** | Happy-path inputs only; browser HTML5 validation masks missing server-side validation until a real client sends raw POST payloads. | Automatically sets `form.noValidate = true` in isolated page contexts and fuzzes every form with empty, 5,000-byte overflow, SQL/quote/Unicode (`' OR '1'='1 🚀 مرحبا`), and HTML payloads, catching HTTP 5xx crashes and leaked stack traces. |
| **Reflected XSS Verification** | Guesswork or noisy regex scanners that flag harmless escaped strings as false positives. | Injects an inert DOM canary (`"><img src=x onerror="window.__qaXss=1">`) and checks live execution (`window.__qaXss === 1`) in Chromium — **zero false positives** when user input is properly escaped. |
| **Responsive & Mobile Layout** | Checked visually at 1440px+ on a developer laptop; wide tables and fixed-width containers break 390px phones unnoticed. | Every crawled route is measured at both `1280×800` (desktop) and `390×844` (mobile) via `documentElement.scrollWidth`, capturing mobile-specific overflow screenshots. |
| **Interactive State & Console Telemetry** | Silent `TypeError` exceptions in click handlers and background `fetch` 500s go unnoticed unless DevTools happens to be open. | Attaches live `pageerror`, `console`, `response`, and `requestfailed` listeners across page loads and safe button clicks, attributing every exception or 5xx response to the exact trigger. |
| **Bug Triage & Reproducibility** | Vague issue tickets (*"Contact page crashed somehow"*) without exact payloads or visual state. | Generates dark/light-mode `index.html`, issue-ready `report.md`, CI-ready `report.json`, numbered reproduction steps, remediation hints, and full-page `evidence/*.png` screenshots. |
| **Regression Prevention** | Fixing a bug leaves no automated guard; regressions resurface weeks later. | Synthesizes a standalone `qa-anything.spec.ts` suite where **every finding becomes a failing Playwright test** proven to turn green once patched. |

---

## System Architecture

### 1. Autonomous Crawl, Fuzz & Synthesis Pipeline

`qa-anything` runs a deterministic breadth-first crawl bounded by origin, page count, and link depth, running static probes, viewport checks, safe button interactions, and isolated-tab form fuzzing before deduplicating findings and emitting reports + TypeScript Playwright specs.

```mermaid
flowchart TD
    CLI["CLI / Programmatic API (runQa)"] --> Guard["Origin & Mutation Guard (isLocalHost + flags)"]
    Guard --> Queue["BFS Same-Origin URL Queue (normalizeUrl, maxPages, maxDepth)"]

    Queue --> Nav["Playwright Chromium Page Load + Network/Console Watchers"]
    Nav --> Audit["In-Page Static Probe (DOM, WCAG A11y, SEO, Stack-Trace Leak)"]
    Audit --> Viewport["Dual-Viewport Overflow Probe (1280x800 Desktop & 390x844 Mobile)"]

    Viewport --> MutCheck{"Mutations Allowed?"}
    MutCheck -- "Yes (Local / --allow-mutations)" --> Clicker["Safe Action Clicker (Non-Form Buttons + Destructive Blocklist)"]
    Clicker --> Fuzzer["Isolated-Page noValidate Form Fuzzer (Empty, 5000-char, SQL/Unicode, XSS Canary)"]
    MutCheck -- "No (Public Read-Only)" --> LinkSweep["Unvisited & Optional External Link HTTP Verifier"]
    Fuzzer --> LinkSweep

    LinkSweep --> Dedupe["Finding Deduplicator & Health Scorer (100 - Weighted Severity Penalty)"]
    Dedupe --> Evidence["Evidence Bundle (index.html, report.md, report.json, evidence/*.png)"]
    Dedupe --> Synth["Playwright Code Synthesizer (tests/qa-anything.spec.ts + playwright.config.ts)"]
```

### 2. Closed-Loop Coding Agent Workflow

Because every bug produces a self-contained Playwright test that **fails while the bug is present and passes once fixed**, coding agents (Claude Code, Cursor, Antigravity, GitHub Copilot) can operate in a verified red-to-green loop without human babysitting:

```mermaid
sequenceDiagram
    autonumber
    participant Agent as Coding Agent
    participant App as App Dev Server (localhost)
    participant QA as qa-anything Engine
    participant PW as Playwright Test Runner

    Agent->>App: Start local dev server & await readiness
    Agent->>QA: npx qa-anything http://localhost:3000 -o qa-report
    QA->>App: BFS crawl + safe button clicks + noValidate form fuzzing
    App-->>QA: Responses, DOM state, console/page errors, XSS canary state
    QA-->>Agent: report.md + evidence/*.png + failing qa-anything.spec.ts

    loop For each finding (Critical → Low)
        Agent->>PW: npx playwright test -c qa-report/tests -g "bug-00N"
        PW->>App: Replay exact reproduction spec
        PW-->>Agent: FAIL (confirms bug is live & reproducible)
        Agent->>App: Patch application source code
        Agent->>PW: npx playwright test -c qa-report/tests -g "bug-00N"
        PW->>App: Re-verify patched behavior
        PW-->>Agent: PASS (proves fix without modifying the test)
    end

    Agent->>Agent: Commit qa-anything.spec.ts into permanent E2E suite
```

---

## 7-Dimension Detection Matrix

Every crawled route is evaluated across seven orthogonal quality dimensions. Findings are deduplicated by `(type, page, resource/action key)` so shared layout defects do not flood reports with duplicate entries.

| Dimension | Category IDs (`BugCategory`) | Severity | Detection Mechanism |
|---|---|---|---|
| **1. Security** | `xss`<br/>`error-leak` | `critical`<br/>`high` | Injects `"><img src=x onerror="window.__qaXss=1">` across form inputs (including email/URL-adapted variants) and checks live JS execution; scans visible body text on non-error HTTP pages and post-submit responses for SQL errors (`SQLSTATE`, `ORA-`, `pg_query`, `sqlite3`), stack traces, and framework debug dumps. |
| **2. Crashes & Exceptions** | `page-error`<br/>`click-error`<br/>`click-http-error`<br/>`form-crash`<br/>`form-js-error` | `critical` / `high` | Captures uncaught `pageerror` exceptions on initial load, after clicking non-destructive buttons, and during form submission; flags HTTP `5xx` responses triggered by button actions or `noValidate` boundary payloads (`empty`, `5,000-char`, `SQL/quote/Unicode`, `XSS`). |
| **3. Broken Resources & Network** | `page-unreachable`<br/>`broken-link`<br/>`broken-image`<br/>`http-error`<br/>`request-failed`<br/>`missing-favicon` | `critical` / `high` / `low` | Verifies navigation status codes, `HTMLImageElement.complete && naturalWidth === 0`, same-origin `fetch`/`xhr`/asset `4xx`/`5xx` responses, network-level request failures (ignoring benign navigation aborts), and unvisited queued links via headless HTTP `GET`. |
| **4. Console & Runtime** | `console-error`<br/>`click-console-error` | `high` | Captures `console.error(...)` emissions during initial hydration and within the post-click settlement window, filtering out duplicate browser resource-status noise already tracked by network response watchers. |
| **5. WCAG Accessibility** | `a11y-img-alt`<br/>`a11y-label`<br/>`a11y-button-name`<br/>`a11y-link-name`<br/>`a11y-lang`<br/>`duplicate-id` | `medium` / `low` | Inspects visible DOM elements for missing `alt` attributes, form controls lacking `<label>`, `aria-label`, `aria-labelledby`, or `title`, icon buttons/links with no accessible name, missing `<html lang>`, and duplicate `[id]` attributes. |
| **6. Responsive Layout** | `layout-overflow`<br/>`mobile-overflow` | `medium` | Checks `document.documentElement.scrollWidth > window.innerWidth + 1` at `1280×800` desktop resolution and — if clean on desktop — resizes to `390×844` to catch mobile-only horizontal overflow. |
| **7. SEO & Performance** | `seo-title`<br/>`seo-h1`<br/>`seo-description`<br/>`slow-page` | `medium` / `low` | Validates presence of non-empty `<title>`, `<meta name="description" content="...">`, singular `<h1>` heading structure, and flags pages whose load + network settlement exceeds `5,000 ms`. |

### Health Score Formula

Each crawl computes a deterministic **0–100 Health Score** weighted by severity:

$$\text{Score} = \max\Big(0,\; 100 - \big(15 \cdot N_{\text{critical}} + 7 \cdot N_{\text{high}} + 3 \cdot N_{\text{medium}} + 1 \cdot N_{\text{low}}\big)\Big)$$

---

## Safety & Origin-Guard Model

`qa-anything` is engineered to be aggressive against local development builds while remaining strictly non-destructive against remote targets:

1. **Origin-Aware Mutation Guard (`isLocalHost`)**:
   - **Local Targets** (`localhost`, `127.0.0.0/8`, `0.0.0.0`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, and `*.localhost`, `*.local`, `*.test`, `*.internal`): button clicking and form fuzzing are **enabled by default**.
   - **Public / Remote Targets**: defaults to **strict read-only mode** (zero button clicks, zero form submissions, zero `POST` requests). Mutations only run if `--allow-mutations` is explicitly supplied (recommended solely for isolated staging environments you own).
   - **Hard Override**: passing `--no-mutations` forces strict read-only mode even on `localhost`.
2. **Destructive Action Blocklist**:
   - Even when mutations are enabled, `qa-anything` skips buttons inside `<form>` elements during click probing and refuses to click controls matching high-risk action labels (`delete`, `remove`, `destroy`, `pay`, `buy now`, `checkout`, `place order`, `submit`, `send`, `logout`, `sign out`, `unsubscribe`, `cancel`, `transfer`, `confirm`, `reset`, `deactivate`, `archive`, plus localized equivalents such as `hapus`, `bayar`, `beli sekarang`, `pesan sekarang`, `kirim`, `keluar`, `konfirmasi`).
3. **Same-Origin Isolation & Session Protection**:
   - Never crawls off the starting origin, automatically dismisses blocking `alert`/`confirm`/`prompt` dialogs, skips `mailto:`, `tel:`, `javascript:`, `blob:`, binary file downloads, and logout routes (`/logout`, `/signout`, `/sign-out`), and rejects cross-origin form `action` targets.
4. **Inert Reflected-XSS Canary**:
   - The XSS payload only sets `window.__qaXss = 1` inside a disposable Playwright tab that is closed immediately after inspection — no external domains are contacted and no cookies or storage tokens are read.

---

## Generated Test Architecture

Every run writes a complete, self-contained artifact and test directory (`qa-report/` by default):

```text
qa-report/
├── index.html                 # Interactive dark/light HTML dashboard with embedded screenshots & fix hints
├── report.md                  # Markdown summary ready to paste into GitHub Issues or Pull Requests
├── report.json                # Typed QaReport JSON payload for CI dashboards & custom tooling
├── evidence/
│   ├── page-1.png             # Full-page screenshots captured on load or at the exact moment of failure
│   ├── click-1-0.png
│   └── form-3-0-special.png
└── tests/
    ├── qa-anything.spec.ts    # Auto-synthesized Playwright regression test suite (1 test per bug)
    └── playwright.config.ts   # Zero-config runner supporting QA_BASE_URL overrides
```

### Example Synthesized Regression Spec (`qa-anything.spec.ts`)

Each generated test encodes the exact route, locator, payload, or DOM invariant required to reproduce a single bug. Large repeated fuzz strings are automatically compacted (`"A".repeat(5000)`):

```ts
import { test, expect } from '@playwright/test';

// CRITICAL · xss · http://localhost:3000/search?q=hello
// Form GET http://localhost:3000/search renders input without escaping
test("bug-004: Reflected XSS: user input runs as HTML/JavaScript", async ({ page }) => {
  await page.goto("/search?q=hello");
  const form = page.locator('form').nth(0);
  await form.locator("[name=\"q\"]").first().fill("\"><img src=x onerror=\"window.__qaXss=1\">");
  await form.evaluate((f: HTMLFormElement) => { f.noValidate = true; f.requestSubmit(); });
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => (window as any).__qaXss)).toBeUndefined();
});

// CRITICAL · form-crash · http://localhost:3000/contact
// POST http://localhost:3000/contact → 500
test("bug-002: Form submit with 5,000-character input → HTTP 500", async ({ page }) => {
  const bad: string[] = [];
  page.on('response', (r) => { if (r.status() >= 500) bad.push(r.status() + ' ' + r.url()); });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto("/contact");
  const form = page.locator('form').nth(0);
  await form.locator("[name=\"name\"]").first().fill("A".repeat(5000));
  await form.evaluate((f: HTMLFormElement) => { f.noValidate = true; f.requestSubmit(); });
  await page.waitForLoadState('networkidle');
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});
```

Run the entire generated suite, target a single bug ID while iterating on a fix, or replay the suite against staging:

```bash
# Run all synthesized regression tests
npx playwright test -c qa-report/tests

# Re-run a single bug while working on a patch
npx playwright test -c qa-report/tests -g "bug-004"

# Replay the exact regression suite against a staging deployment
QA_BASE_URL=https://staging.example.com npx playwright test -c qa-report/tests
```

---

## Programmatic TypeScript API

`qa-anything` ships compiled ESM + strict TypeScript declarations (`dist/index.d.ts`) so you can embed autonomous QA crawls, single-page DOM audits, or test synthesis directly inside custom test harnesses and agent pipelines.

```ts
import {
  runQa,
  auditPage,
  writeQaReport,
  generatePlaywrightTests,
  type QaOptions,
  type QaReport,
  type BugFinding,
} from 'qa-anything';

const options: QaOptions = {
  maxPages: 30,
  maxDepth: 3,
  outDir: './qa-report',
  mobile: true,
  mutations: true, // null = auto (enabled on localhost, read-only on public hosts)
  log: (msg) => console.error(msg),
};

const report: QaReport = await runQa('http://localhost:3000', options);

writeQaReport('./qa-report', report);
const testsDir = generatePlaywrightTests('./qa-report', report);

const critical: BugFinding[] = report.bugs.filter((b) => b.severity === 'critical');
console.log(`Health score: ${report.score}/100 (${critical.length} critical) → specs in ${testsDir}`);
```

### Exported Symbols

| Symbol | Kind | Description |
|---|---|---|
| `runQa(startUrl, opts?)` | Function | Executes a full Chromium crawl, audit, interaction & form-fuzz pass and returns a `Promise<QaReport>`. |
| `auditPage(page)` | Function | Runs the self-contained DOM, WCAG accessibility, layout, and SEO audit against an existing Playwright `Page`. |
| `writeQaReport(outDir, report)` | Function | Writes `index.html`, `report.md`, and `report.json` into `outDir` (alias: `writeReports`). |
| `generatePlaywrightTests(outDir, report)` | Function | Synthesizes `tests/qa-anything.spec.ts` and `tests/playwright.config.ts` (alias: `writeTests`). |
| `renderMarkdown(report)` / `renderHtml(report)` | Function | Pure string renderers for Markdown and standalone HTML reports. |
| `renderSpec(report)` / `renderConfig(report)` | Function | Pure string renderers for Playwright `.spec.ts` and `playwright.config.ts`. |
| `isLocalHost(host)` / `normalizeUrl(href, base)` | Function | Origin safety classifier and canonical URL normalizer. |
| `runWizard(opts?)` / `exportSarifAndJunit(reportPath, outDir?)` | Function | Interactive guided terminal wizard (`node:readline/promises`) and zero-dependency SARIF 2.1.0 + JUnit XML exporter. |
| `startMcpServer(opts?)` / `summarizeQaReport(reportPath?)` | Function | Built-in JSON-RPC 2.0 newline-delimited stdio MCP server and 7-dimension structured report summarizer. |
| `QaOptions`, `QaReport`, `BugFinding`, `BugSeverity`, `BugCategory`, `ReproStep`, `PageAuditResult`, `BugTestSpec` | TypeScript Types | Complete strict type definitions for options, findings, audit payloads, and test specifications. |

---

## Full CLI Reference

```text
qa-anything <url> [options]
qa-anything wizard
qa-anything mcp
```

| Flag | Default | Description |
|---|---|---|
| `--max-pages <N>` | `25` | Maximum number of same-origin HTML pages to visit during the BFS crawl. |
| `--depth <N>` | `3` | Maximum link-hop depth from the starting URL. |
| `-o, --out <DIR>` | `qa-report` | Directory where reports, `evidence/*.png` screenshots, and `tests/` are written. |
| `--allow-mutations` | `false` (public) / `true` (local) | Enable button clicks and `noValidate` form fuzzing on non-local URLs (use only on staging targets you own). |
| `--no-mutations`, `--no-fuzz` | — | Force strict read-only crawling even on `localhost` (zero clicks, zero form submissions). |
| `--no-mobile` | — | Skip the `390×844` mobile viewport horizontal-overflow check. |
| `--check-external` | `false` | Verify HTTP status codes of outbound cross-origin links without crawling into external sites. |
| `--headed` | `false` | Launch Chromium in visible headed mode to watch interactions live. |
| `--fail-on <LEVEL>` | `high` | Exit with code `1` if any finding has severity at or above `critical`, `high`, `medium`, or `low`. |
| `--help` | — | Print CLI usage instructions. |

### Exit Codes

- `0` — Crawl succeeded with zero findings at or above the `--fail-on` severity threshold.
- `1` — Crawl succeeded and discovered one or more bugs meeting or exceeding `--fail-on`.
- `2` — Invalid CLI arguments, malformed URL, or missing Playwright browser installation.

---

## Coding Agent Workflow (`SKILL.md`)

`qa-anything` includes a ready-to-use agent skill at [`skills/qa-anything/SKILL.md`](./skills/qa-anything/SKILL.md). Install or symlink it into your coding agent's skills directory and ask:

> *"QA my app before I ship and fix everything critical or high."*

The agent follows a strict five-step protocol:
1. Starts or locates your local dev server.
2. Runs `npx qa-anything <url> -o qa-report`.
3. Summarizes the health score and findings from `qa-report/report.md`.
4. Fixes bugs one at a time (Critical → High) and proves each fix via `npx playwright test -c qa-report/tests -g "bug-00N"` without editing the generated test assertions.
5. Promotes `qa-report/tests/qa-anything.spec.ts` into your repository's permanent E2E test directory.

---

## JUnit XML, SARIF 2.1.0 & Shell CI Gate

Beyond `index.html`, `report.md`, and `report.json`, `qa-anything` ships zero-dependency **Python 3.9+** and **Bash** tooling so findings plug directly into enterprise CI test dashboards and **GitHub Security → Code Scanning alerts**.

### 1. Export JUnit XML & SARIF 2.1.0 (`python/qa_exporter.py`)

`python/qa_exporter.py` uses only the Python standard library to convert `qa-report/report.json` into:
- **`junit.xml`** — Standard JUnit XML `<testsuites>` report compatible with **GitLab CI**, **Jenkins**, **CircleCI**, **pytest/Allure dashboards**, and **GitHub test summaries** (failing `<testcase>` entries with reproduction steps for every bug + passing test cases for clean routes).
- **`qa-anything.sarif`** — **OASIS SARIF 2.1.0** report with `security-severity` scores, stable fingerprints, and line-level links into `qa-report/tests/qa-anything.spec.ts` so XSS, HTTP 500 form crashes, and accessibility findings appear natively in **GitHub Security → Code Scanning**.

```bash
# Generate qa-report/junit.xml and qa-report/qa-anything.sarif from qa-report/report.json
python3 python/qa_exporter.py qa-report/report.json

# Optional: enforce severity or minimum health-score gates during export
python3 python/qa_exporter.py qa-report/report.json --fail-on high --min-score 85

# Run the built-in zero-dependency exporter verification suite
python3 python/qa_exporter.py --self-test
```

### 2. Turnkey Server-Boot & Teardown CI Runner (`scripts/qa-ci-gate.sh`)

In CI pipelines, starting a background server, polling until the port responds, running `qa-anything`, exporting JUnit/SARIF even when bugs trigger a non-zero exit code, and reliably killing the server process on failure is error-prone boilerplate. `scripts/qa-ci-gate.sh` handles the entire lifecycle with a guaranteed `EXIT` trap:

```bash
bash scripts/qa-ci-gate.sh \
  --start "npm start" \
  --url "http://127.0.0.1:3000" \
  --out "qa-report" \
  --max-pages 30 \
  --fail-on high \
  --timeout 60
```

---

## GitHub Actions CI Quality-Gate Recipe

Drop this job into `.github/workflows/qa-gate.yml` to fuzz every pull request against your production build, publish **SARIF 2.1.0** findings to **GitHub Code Scanning**, fail the pipeline on `high` or `critical` bugs, and upload the visual evidence bundle + synthesized regression tests:

```yaml
name: Autonomous QA Gate

on:
  pull_request:
  push:
    branches: [main]

jobs:
  qa-anything:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      - run: npm ci
      - run: npx playwright install --with-deps chromium
      - run: npm run build

      - name: Boot application, run adversarial QA & export JUnit + SARIF
        run: |
          bash ./node_modules/qa-anything/scripts/qa-ci-gate.sh \
            --start "npm start" \
            --url "http://127.0.0.1:3000" \
            --max-pages 30 \
            --fail-on high \
            --out qa-report

      - name: Upload SARIF findings to GitHub Code Scanning
        uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: qa-report/qa-anything.sarif

      - name: Upload QA report, JUnit XML, screenshots & synthesized Playwright specs
        uses: actions/upload-artifact@v4
        if: always()
        with:
          name: qa-anything-report
          path: qa-report
          retention-days: 14
```

---

## Development & Verification

```bash
# Install dependencies & Chromium browser binary
npm install
npx playwright install chromium

# Strict TypeScript typecheck (tsc --noEmit)
npm run typecheck

# Compile TypeScript (src/*.ts → dist/*.js + dist/*.d.ts)
npm run build

# Run the end-to-end verification suite:
# 1. Unit tests for origin classification, URL normalization, CLI parser & public TypeScript exports
# 2. Crawls the planted-bug demo server and asserts all 12 bug categories (13 total bugs) are detected
#    with zero findings on /clean and Score 100/100 on the --fixed server
# 3. Executes all 13 synthesized Playwright tests against the buggy server (13/13 fail)
#    and against the fixed server (13/13 pass)
# 4. Verifies --no-mutations read-only mode sends 0 POST requests
# 5. Verifies CLI exit codes (0 on clean server, 2 on missing URL)
npm test
```

---

## Roadmap

- [ ] **Authenticated Session Crawling** — Pass Playwright `--storage-state auth.json` snapshots to fuzz gated dashboards and multi-tenant workflows.
- [ ] **Client-Side SPA Route Discovery** — Track History API (`pushState` / `replaceState`) transitions triggered by non-anchor UI controls.
- [ ] **Full WCAG 2.2 AA Engine** — Optional `@axe-core/playwright` integration for deep contrast, ARIA state, and focus-order rules.
- [ ] **Automated Bug Replay Video** — Render timestamped video walkthroughs of every critical bug reproduction trace.
- [ ] **Baseline Visual Regression Diffing** — Compare screenshots across commits to surface unintended layout shifts alongside functional bugs.

---

## License

Released under the [MIT License](./LICENSE). Copyright © Kimsang Silalahi.
