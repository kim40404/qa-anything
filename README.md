<div align="center">

# qa-anything

**Point it at your app. It tries to break it, then hands you the proof and the tests.**

Crawls every page, clicks every safe button, fuzzes every form, and reports crashes, XSS, broken links,
console errors, failing API calls, accessibility and mobile-layout bugs, each with a screenshot, exact
repro steps and a **Playwright regression test that fails until the bug is fixed**.

[![CI](https://github.com/kim40404/qa-anything/actions/workflows/ci.yml/badge.svg)](https://github.com/kim40404/qa-anything/actions)
![license](https://img.shields.io/badge/license-MIT-blue)

```bash
npx qa-anything http://localhost:3000
```

</div>

```
qa-anything → http://localhost:3000/  (reads, clicks and fuzzes forms)

Score 0/100 · 13 bugs (5 critical, 3 high, 4 medium, 1 low) on 8 pages in 20.0s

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

Try it on the included demo site with planted bugs: `npm run demo`.

## What it checks

| Area | Finds |
|---|---|
| **Security** | Reflected XSS (injects a harmless marker and checks whether it executes) · stack traces, SQL errors and debug pages shown to users |
| **Crashes** | Uncaught exceptions on load · exceptions when clicking buttons · forms that return 5xx on empty, 5,000-char, quote/SQL/Unicode or HTML input (server-side validation is tested: browser validation is switched off) |
| **Broken things** | Links to 4xx/5xx pages · images that do not load · API calls and resources failing with 4xx/5xx · network failures |
| **Console** | `console.error` on load and after interactions |
| **Accessibility** | Images without `alt` · form fields without labels · buttons and links with no accessible name · missing `<html lang>` · duplicate ids |
| **Layout** | Horizontal overflow on desktop and on a 390px phone |
| **SEO / basics** | Missing `<title>`, missing meta description, zero or several `<h1>` · slow pages (> 5 s) |

## What you get

```
qa-report/
├── index.html                 the report: score, every bug with screenshot, steps and a fix hint
├── report.md                  paste into a GitHub issue or a PR
├── report.json                machine-readable, for CI dashboards
├── evidence/*.png             full-page screenshots at the moment of the bug
└── tests/
    ├── qa-anything.spec.ts    one Playwright test per bug
    └── playwright.config.ts   QA_BASE_URL overrides the site (run them against staging)
```

**The tests are the point.** Each one reproduces a single bug and fails while it exists. Fix the bug and
its test turns green; keep the file and the bug can never come back silently. This is tested end to end:
on the demo site all 13 generated tests fail, and against the same site with the bugs fixed all 13 pass.

```bash
npx playwright test -c qa-report/tests                 # all
npx playwright test -c qa-report/tests -g "bug-004"    # one
QA_BASE_URL=https://staging.example.com npx playwright test -c qa-report/tests
```

## Safe by default

- On **local** targets (`localhost`, `127.*`, private IPs, `*.local`, `*.test`, `*.localhost`) it clicks buttons and submits forms.
- On **public** targets it only reads pages and checks links, unless you pass `--allow-mutations` (use that on a staging site you own).
- It never clicks buttons that look destructive or costly (delete, pay, checkout, send, logout, unsubscribe, confirm…), never follows logout links, and does not leave the start origin.
- The XSS probe only sets a flag in the page (`window.__qaXss`); nothing is sent anywhere.

## Options

```
qa-anything <url>
  --max-pages N        pages to crawl (default 25)
  --depth N            link depth from the start page (default 3)
  -o, --out DIR        output folder (default qa-report)
  --allow-mutations    click and fuzz even on non-local sites (staging only)
  --no-mutations       never click or submit anything
  --no-mobile          skip the 390px layout check
  --check-external     also check links to other sites
  --headed             watch the browser work
  --fail-on LEVEL      exit 1 if any bug at LEVEL or worse (critical|high|medium|low, default high)
```

### In CI

```yaml
- run: npm run build && (npm start &) && npx wait-on http://localhost:3000
- run: npx playwright install --with-deps chromium
- run: npx qa-anything http://localhost:3000 --fail-on critical
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: qa-report, path: qa-report }
```

## With your coding agent

Install [`skills/qa-anything/SKILL.md`](skills/qa-anything/SKILL.md) and say *"QA my app before I ship"*.
The agent runs it, reads `report.md`, fixes bugs one by one and uses each regression test to prove the fix.

## Development

```bash
npm install && npx playwright install chromium
npm test   # crawls the planted-bug demo site and asserts every bug type is found, the clean page and
           # the fixed site produce zero findings, generated tests fail before / pass after the fix,
           # read-only mode sends zero POST requests, CLI exit codes
```

## Roadmap

- [ ] Logged-in crawls (reuse a Playwright storage state)
- [ ] Recap video of every bug (Remotion)
- [ ] axe-core rules for full WCAG coverage
- [ ] Visual regressions between two runs

## License

MIT
