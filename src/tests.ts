import fs from 'node:fs';
import path from 'node:path';
import type { A11yCheckKind, BugFinding, BugTestSpec, FilledFormField, QaReport, SeoCheckKind } from './qa.js';

const q = (s: string): string => JSON.stringify(s);
const ERR_RE =
  '/SQLSTATE\\[|SQL syntax|ORA-\\d{5}|Traceback \\(most recent call last\\)|Unhandled Runtime Error|Fatal error:|Exception in thread|NullPointerException|Internal Server Error/i';

function rel(url: string, origin: string): string {
  return url.startsWith(origin) ? url.slice(origin.length) || '/' : url;
}

const A11Y: Record<A11yCheckKind, string> = {
  'img-alt': '[...document.images].filter(i => !i.hasAttribute("alt")).map(i => i.outerHTML.slice(0, 120))',
  labels:
    '[...document.querySelectorAll("input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea")].filter(f => !((f as HTMLInputElement).labels && (f as HTMLInputElement).labels!.length) && !f.getAttribute("aria-label") && !f.getAttribute("aria-labelledby") && !f.getAttribute("title")).map(f => f.outerHTML.slice(0, 120))',
  'button-name':
    '[...document.querySelectorAll("button, [role=button]")].filter(b => !(b.getAttribute("aria-label") || (b.textContent || "").trim() || b.getAttribute("title"))).map(b => b.outerHTML.slice(0, 120))',
  'link-name':
    '[...document.querySelectorAll("a[href]")].filter(a => !(a.getAttribute("aria-label") || (a.textContent || "").trim() || a.getAttribute("title") || a.querySelector("img[alt]"))).map(a => a.outerHTML.slice(0, 120))',
  'duplicate-ids':
    '(() => { const c: Record<string, number> = {}; for (const e of document.querySelectorAll("[id]")) c[e.id] = (c[e.id] || 0) + 1; return Object.keys(c).filter(k => c[k] > 1); })()',
  lang: '(document.documentElement.getAttribute("lang") ? [] : ["<html> without lang"])',
};

const SEO: Record<SeoCheckKind, string> = {
  title: '(document.title.trim() ? [] : ["missing <title>"])',
  h1: '(document.querySelectorAll("h1").length === 1 ? [] : [document.querySelectorAll("h1").length + " h1 elements"])',
  description:
    '(document.querySelector(\'meta[name="description"][content]\') ? [] : ["missing meta description"])',
};

function renderFormFill(urlExpr: string, formIndex: number, fields: FilledFormField[]): string {
  return [
    `  await page.goto(${urlExpr});`,
    `  const form = page.locator('form').nth(${formIndex});`,
    ...fields.map(
      (f) =>
        `  await form.locator(${q(`[name="${f.name}"]`)}).first().fill(${
          f.value.length > 200 && /^(.)\1+$/.test(f.value)
            ? `${q(f.value[0])}.repeat(${f.value.length})`
            : q(f.value)
        });`,
    ),
    `  await form.evaluate((f: HTMLFormElement) => { f.noValidate = true; f.requestSubmit(); });`,
    `  await page.waitForLoadState('networkidle');`,
  ].join('\n');
}

function body(t: BugTestSpec, origin: string): string {
  const P = q(rel(t.url, origin));
  const listen = `  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });`;
  const badListen = `  const bad: string[] = [];
  page.on('response', (r) => { if (r.status() >= 500) bad.push(r.status() + ' ' + r.url()); });`;

  switch (t.kind) {
    case 'loads':
      return `  const t0 = Date.now();\n  const res = await page.goto(${P});\n  expect(res?.status() ?? 0).toBeLessThan(400);${t.maxMs ? `\n  expect(Date.now() - t0).toBeLessThan(${t.maxMs});` : ''}`;
    case 'link-ok':
      return `  // Passes when the link is removed from the page or its target works again.\n  await page.goto(${P});\n  const target = new URL(${q(rel(t.target, origin))}, page.url()).href;\n  const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href.split('#')[0]));\n  if (hrefs.some((h) => h === target || h === target + '/')) {\n    const res = await page.request.get(target);\n    expect(res.status()).toBeLessThan(400);\n  }`;
    case 'status':
      return `  const res = await request.get(${q(rel(t.url, origin))});\n  expect(res.status()).toBeLessThan(400);`;
    case 'no-errors':
      return `${listen}\n  await page.goto(${P});\n  await page.waitForLoadState('networkidle');\n  expect(errors).toEqual([]);`;
    case 'no-bad-responses':
      return `  const bad: string[] = [];\n  page.on('response', (r) => { if (r.status() >= 400 && r.url().endsWith(${q(rel(t.target, origin))})) bad.push(r.status() + ' ' + r.url()); });\n  page.on('requestfailed', (r) => { if (r.url().endsWith(${q(rel(t.target, origin))})) bad.push('failed ' + r.url()); });\n  await page.goto(${P});\n  await page.waitForLoadState('networkidle');\n  expect(bad).toEqual([]);`;
    case 'images-load':
      return `  await page.goto(${P});\n  await page.waitForLoadState('networkidle');\n  const broken = await page.evaluate(() => [...document.images].filter((i) => i.getAttribute('src') && i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src));\n  expect(broken).toEqual([]);`;
    case 'a11y':
      return `  await page.goto(${P});\n  expect(await page.evaluate(() => ${A11Y[t.check]})).toEqual([]);`;
    case 'seo':
      return `  await page.goto(${P});\n  expect(await page.evaluate(() => ${SEO[t.check]})).toEqual([]);`;
    case 'no-error-text':
      return `  await page.goto(${P});\n  await expect(page.locator('body')).not.toContainText(${ERR_RE});`;
    case 'no-overflow':
      return `  await page.setViewportSize({ width: ${t.width}, height: 844 });\n  await page.goto(${P});\n  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);\n  expect(overflow).toBeLessThanOrEqual(1);`;
    case 'click-no-errors':
      return `${listen}\n${badListen}\n  await page.goto(${P});\n  await page.getByRole('button', { name: ${q(t.button)}, exact: true }).first().click();\n  await page.waitForTimeout(600);\n  expect(errors).toEqual([]);\n  expect(bad).toEqual([]);`;
    case 'form-xss':
      return `${renderFormFill(P, t.formIndex, t.fields)}\n  expect(await page.evaluate(() => (window as any).__qaXss)).toBeUndefined();`;
    case 'form-no-crash':
      return `${badListen}\n  const errors: string[] = [];\n  page.on('pageerror', (e) => errors.push(e.message));\n${renderFormFill(P, t.formIndex, t.fields)}\n  expect(bad).toEqual([]);\n  expect(errors).toEqual([]);\n  await expect(page.locator('body')).not.toContainText(${ERR_RE});`;
    default:
      return `  test.skip(true, 'no automatic test for ${(t as { kind: string }).kind}');`;
  }
}

/** One regression test per bug. Each test FAILS while the bug exists and passes once it is fixed. */
export function renderSpec(result: QaReport): string {
  const tests = result.bugs
    .filter((b): b is BugFinding & { test: BugTestSpec } => Boolean(b.test))
    .map((b) => {
      const needsRequest = b.test.kind === 'status';
      return `// ${b.severity.toUpperCase()} · ${b.type} · ${b.page}\n// ${b.detail.replace(/\n/g, ' ').slice(0, 200)}\ntest(${q(`${b.id}: ${b.title}`)}, async ({ ${needsRequest ? 'request' : 'page'} }) => {\n${body(b.test, result.origin)}\n});`;
    });
  return `// Generated by qa-anything on ${result.startedAt} for ${result.origin}
// Every test reproduces one bug: it fails now and passes when the bug is fixed. Keep them as regression tests.
// Run: npx playwright test   (override the site with QA_BASE_URL=https://staging.example.com)
import { test, expect } from '@playwright/test';

${tests.join('\n\n')}
`;
}

export function renderConfig(result: QaReport): string {
  return `import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 30_000,
  use: { baseURL: process.env.QA_BASE_URL || ${q(result.origin)}, ignoreHTTPSErrors: true },
  reporter: [['list']],
});
`;
}

export function writeTests(outDir: string, result: QaReport): string {
  const dir = path.join(outDir, 'tests');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'qa-anything.spec.ts'), renderSpec(result));
  fs.writeFileSync(path.join(dir, 'playwright.config.ts'), renderConfig(result));
  return dir;
}

export const generatePlaywrightTests = writeTests;
