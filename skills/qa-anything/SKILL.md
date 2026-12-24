---
name: qa-anything
description: Hunt for real bugs in a web app with the qa-anything CLI (crashes, XSS, broken links, console errors, form failures, accessibility, mobile layout) and turn each into a failing Playwright regression test. Use when the user asks to QA, test, find bugs in, or check a site or local dev server before shipping.
---

# qa-anything

## Steps

1. **Pick the target.** Prefer the local dev server or a staging URL. Start the dev server if needed and wait until it responds.
2. **Run:** `npx qa-anything <url> -o qa-report`.
   - Local URLs: buttons are clicked and forms are fuzzed automatically.
   - Public URLs: read-only crawl. Only add `--allow-mutations` for a staging site the user owns, after asking: it submits forms.
3. **Report back** from `qa-report/report.md`: score, then critical and high bugs with page, steps and the fix hint. Mention `qa-report/index.html` for screenshots.
4. **Fix** (if the user wants): one bug at a time, starting with critical. After each fix, run only its regression test:
   `npx playwright test -c qa-report/tests -g "bug-00N"`.
5. **Keep the tests.** Offer to move `qa-report/tests/qa-anything.spec.ts` into the project's test folder so the bugs never come back.

## Rules

- Never run qa-anything with `--allow-mutations` against production or a site the user does not own.
- Each generated test fails while its bug exists. A passing test means the bug is fixed; do not edit a test to make it pass.
