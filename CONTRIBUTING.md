# Contributing to `qa-anything`

Thank you for helping make autonomous web QA and Playwright regression test synthesis sharper, safer, and zero-noise!

---

## Prerequisites

- **Node.js** `>= 18.17`
- **Playwright Chromium** (`npx playwright install chromium`)
- **Python** `>= 3.9` *(optional, stdlib-only — used to verify `python/qa_exporter.py` JUnit XML & SARIF 2.1.0 exports)*

---

## Local Setup & Verification

```bash
# 1. Install dependencies & headless Chromium
npm install
npx playwright install chromium

# 2. Run strict TypeScript typechecking
npm run typecheck

# 3. Build dist/ and run the end-to-end test suite
npm test

# 4. Run the zero-dependency Python JUnit/SARIF exporter self-test
python python/qa_exporter.py --self-test

# 5. (Optional) Watch a live crawl against the planted-bug benchmark site
npm run demo
```

---

## Repository Architecture

| Path | Responsibility |
|---|---|
| `src/qa.ts` | Breadth-first same-origin crawler, origin mutation guard (`isLocalHost`), safe button clicker, `noValidate` form fuzzer, finding deduplicator, and 0–100 health scorer. |
| `src/audit.ts` | Self-contained in-page DOM probe evaluating broken images, WCAG accessibility rules, duplicate IDs, SEO tags, and leaked stack/SQL error signatures. |
| `src/report.ts` | Pure renderers and writers for `index.html`, `report.md`, and `report.json` (`FIX_HINTS` remediation guidance lives here). |
| `src/tests.ts` | Deterministic Playwright `.spec.ts` and `playwright.config.ts` synthesizer turning every `BugFinding` into an isolated regression test. |
| `src/cli.ts` | CLI flag parser, terminal progress reporter, and `--fail-on` severity exit-code handler. |
| `python/qa_exporter.py` | Zero-dependency Python 3.9+ converter turning `report.json` into **JUnit XML** (`junit.xml`) and **SARIF 2.1.0** (`qa-anything.sarif`) for CI dashboards and GitHub Code Scanning. |
| `scripts/qa-ci-gate.sh` | Turnkey Bash CI wrapper that boots an app server, polls readiness, runs `qa-anything`, exports JUnit + SARIF artifacts, and tears down the server via `EXIT` trap. |
| `fixtures/buggy-site.mjs` | Deterministic local HTTP server with planted bugs across all detection dimensions plus a `{ fixed: true }` clean mode. |
| `test/qa.test.js` | End-to-end verification proving every planted bug is caught, every synthesized Playwright test **fails before** and **passes after** patching, read-only mode sends zero `POST` requests, and JUnit/SARIF exports validate cleanly. |

---

## Adding a New Bug Detector

Every detector in `qa-anything` follows a strict **zero-false-positive, red-to-green** contract:

1. **Define the Category & Weight**: Add the new `BugCategory` literal and `SEVERITY` weight in `src/qa.ts`.
2. **Implement Detection**: Add the DOM check in `src/audit.ts` (static checks) or interaction watcher in `src/qa.ts` (runtime/network/fuzz checks). Deduplicate appropriately so site-wide chrome issues do not spam reports.
3. **Add Remediation Guidance**: Add a concise, actionable fix hint in `FIX_HINTS` (`src/report.ts`) and `RULE_HELP` (`python/qa_exporter.py`) if applicable.
4. **Synthesize a Playwright Regression Test**: Map the finding's `BugTestSpec` in `src/tests.ts` so `qa-anything.spec.ts` reproduces the defect cleanly without external dependencies.
5. **Prove Red-to-Green in `fixtures/buggy-site.mjs`**: Plant a realistic buggy route in `fixtures/buggy-site.mjs` (and its clean counterpart when `fixed: true`), add the category to `EXPECTED` in `test/qa.test.js`, and run `npm test` to confirm:
   - The bug is detected on the buggy server.
   - Zero findings fire on the fixed server (`Score 100/100`).
   - The synthesized Playwright test fails against the buggy server and passes against the fixed server.

---

## Safety & Design Invariants

- **Never weaken the remote read-only guard**: Non-local origins must never receive button clicks, form submissions, or `POST` requests unless `--allow-mutations` is explicitly passed by the user.
- **Keep fuzz payloads inert**: XSS detection must use a harmless in-tab DOM property (`window.__qaXss = 1`) and never call external hosts or exfiltrate storage/cookies.
- **Zero extra runtime dependencies**: Keep the Node core package dependent only on `playwright`, and keep `python/qa_exporter.py` strictly on the Python standard library.

---

## Pull Request Checklist

- [ ] `npm run typecheck` passes with zero errors (`strict: true`).
- [ ] `npm test` passes completely (including generated Playwright spec red-to-green verification).
- [ ] `python python/qa_exporter.py --self-test` passes.
- [ ] Generated temporary folders (`qa-report/`, `test-results/`) are not committed.
