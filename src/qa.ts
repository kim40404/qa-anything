import fs from 'node:fs';
import path from 'node:path';
import type { BrowserType, Frame, Page } from 'playwright';
import { pageAudit, ERROR_TEXT, type AuditedFormField, type PageAuditResult } from './audit.js';

export type BugSeverity = 'critical' | 'high' | 'medium' | 'low';

export type BugCategory =
  | 'xss'
  | 'form-crash'
  | 'form-js-error'
  | 'error-leak'
  | 'page-error'
  | 'click-error'
  | 'click-console-error'
  | 'click-http-error'
  | 'console-error'
  | 'page-unreachable'
  | 'broken-link'
  | 'broken-image'
  | 'http-error'
  | 'request-failed'
  | 'missing-favicon'
  | 'mobile-overflow'
  | 'layout-overflow'
  | 'a11y-img-alt'
  | 'a11y-label'
  | 'a11y-button-name'
  | 'a11y-link-name'
  | 'a11y-lang'
  | 'duplicate-id'
  | 'seo-title'
  | 'seo-h1'
  | 'seo-description'
  | 'slow-page';

export type ReproStep = string;

export type A11yCheckKind = 'img-alt' | 'labels' | 'button-name' | 'link-name' | 'duplicate-ids' | 'lang';
export type SeoCheckKind = 'title' | 'h1' | 'description';
export type FuzzPayloadId = 'empty' | 'long' | 'special' | 'xss';

export interface FuzzPayload {
  id: FuzzPayloadId;
  label: string;
  value: () => string;
}

export interface FilledFormField {
  name: string;
  value: string;
}

export type BugTestSpec =
  | { kind: 'loads'; url: string; maxMs?: number }
  | { kind: 'link-ok'; url: string; target: string }
  | { kind: 'status'; url: string }
  | { kind: 'no-errors'; url: string }
  | { kind: 'no-bad-responses'; url: string; target: string }
  | { kind: 'images-load'; url: string }
  | { kind: 'a11y'; url: string; check: A11yCheckKind }
  | { kind: 'seo'; url: string; check: SeoCheckKind }
  | { kind: 'no-error-text'; url: string }
  | { kind: 'no-overflow'; url: string; width: number }
  | { kind: 'click-no-errors'; url: string; button: string }
  | { kind: 'form-xss'; url: string; formIndex: number; fields: FilledFormField[]; payload: FuzzPayloadId }
  | { kind: 'form-no-crash'; url: string; formIndex: number; fields: FilledFormField[]; payload: FuzzPayloadId };

export interface BugFinding {
  id: string;
  severity: BugSeverity;
  type: BugCategory;
  title: string;
  page: string;
  detail: string;
  steps: ReproStep[];
  evidence?: string | null;
  test?: BugTestSpec;
}

export interface CrawledPage {
  url: string;
  depth: number;
  from: string | null;
  status: number | null;
  loadMs: number | null;
  bugs: number;
  redirectedOff?: string;
}

export interface QaOptions {
  maxPages?: number;
  maxDepth?: number;
  outDir?: string;
  headless?: boolean;
  timeoutMs?: number;
  mutations?: boolean | null;
  checkExternal?: boolean;
  mobile?: boolean;
  log?: (message: string) => void;
  chromium?: BrowserType;
}

export interface ResolvedQaOptions {
  maxPages: number;
  maxDepth: number;
  allowMutations: boolean;
  mobile: boolean;
  checkExternal: boolean;
}

export type SeverityCounts = Record<BugSeverity, number>;

export interface QaReport {
  startUrl: string;
  origin: string;
  startedAt: string;
  durationMs: number;
  options: ResolvedQaOptions;
  pages: CrawledPage[];
  bugs: BugFinding[];
  score: number;
  counts: SeverityCounts;
}

export const SEVERITY: Record<BugSeverity, number> = {
  critical: 15,
  high: 7,
  medium: 3,
  low: 1,
};

const DANGEROUS_BUTTON =
  /delete|remove|hapus|destroy|pay\b|bayar|buy now|beli sekarang|checkout|place order|pesan sekarang|submit|send|kirim|logout|log out|sign out|keluar|unsubscribe|cancel|transfer|confirm|konfirmasi|reset|deactivate|archive/i;
const SKIP_LINK = /^(?:mailto|tel|javascript|data|blob|sms):|\/(?:logout|log-out|signout|sign-out|keluar)(?:\/|$|\?)/i;
const FILE_EXT =
  /\.(?:pdf|zip|rar|7z|gz|dmg|exe|msi|apk|png|jpe?g|gif|webp|svg|mp4|mp3|wav|docx?|xlsx?|pptx?|csv)(?:$|\?)/i;
const XSS = '"><img src=x onerror="window.__qaXss=1">';

export const PAYLOADS: readonly FuzzPayload[] = [
  { id: 'empty', label: 'all fields empty', value: () => '' },
  { id: 'long', label: '5,000-character input', value: () => 'A'.repeat(5000) },
  {
    id: 'special',
    label: "quotes, SQL and Unicode (' OR '1'='1 🚀 مرحبا)",
    value: () => "Ünïcødé 🚀 مرحبا ' OR '1'='1 -- \"; DROP TABLE x;",
  },
  { id: 'xss', label: 'HTML/script injection', value: () => XSS },
];

export function isLocalHost(host: string): boolean {
  const h = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return (
    /^(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|::1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
      h,
    ) || /\.(?:localhost|local|test|internal)$/.test(h)
  );
}

export function normalizeUrl(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    u.hash = '';
    if (u.pathname !== '/') u.pathname = u.pathname.replace(/\/+$/, '') || '/';
    return u.href;
  } catch {
    return null;
  }
}

function valueFor(field: AuditedFormField, payload: FuzzPayload): string | null {
  if (payload.id === 'empty') return '';
  if (field.type === 'email') {
    return payload.id === 'xss'
      ? `qa${XSS}@example.com`
      : payload.id === 'long'
        ? `${'a'.repeat(4990)}@example.com`
        : "o'brien+🚀@example.com";
  }
  if (field.type === 'number' || field.type === 'range') {
    return payload.id === 'long' ? '9'.repeat(400) : '-1e309';
  }
  if (field.type === 'url') return `https://example.com/${encodeURIComponent(payload.value())}`;
  if (
    [
      'checkbox',
      'radio',
      'select-one',
      'select-multiple',
      'color',
      'date',
      'datetime-local',
      'month',
      'time',
      'week',
    ].includes(field.type)
  ) {
    return null;
  }
  return payload.value();
}

type NewBugInput = Omit<BugFinding, 'id'> & { key?: string };

class BugList {
  readonly items: BugFinding[] = [];
  private readonly keys = new Set<string>();

  add(bug: NewBugInput): BugFinding | null {
    const dedupeKey = `${bug.type}|${bug.page}|${bug.key ?? bug.detail}`;
    if (this.keys.has(dedupeKey)) return null;
    this.keys.add(dedupeKey);
    const { key: _ignoredKey, ...rest } = bug;
    const b: BugFinding = {
      id: `bug-${String(this.items.length + 1).padStart(3, '0')}`,
      ...rest,
    };
    this.items.push(b);
    return b;
  }
}

interface BadResponseEvent {
  url: string;
  status: number;
  method: string;
  type: string;
  sameOrigin: boolean;
}

interface FailedRequestEvent {
  url: string;
  error: string;
  sameOrigin: boolean;
}

interface PageEventLog {
  console: string[];
  pageErrors: string[];
  badResponses: BadResponseEvent[];
  failed: FailedRequestEvent[];
}

interface EventMark {
  c: number;
  p: number;
  r: number;
  f: number;
}

function watch(page: Page, origin: string) {
  const ev: PageEventLog = { console: [], pageErrors: [], badResponses: [], failed: [] };
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/^Failed to load resource: the server responded with a status of/.test(t)) return; // covered by badResponses with the URL
    ev.console.push(t.slice(0, 500));
  });
  page.on('pageerror', (e) => ev.pageErrors.push(String(e.message || e).slice(0, 500)));
  page.on('response', (r) => {
    const s = r.status();
    if (s >= 400) {
      ev.badResponses.push({
        url: r.url(),
        status: s,
        method: r.request().method(),
        type: r.request().resourceType(),
        sameOrigin: r.url().startsWith(origin),
      });
    }
  });
  page.on('requestfailed', (r) => {
    const f = r.failure()?.errorText || 'failed';
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(f)) return;
    ev.failed.push({ url: r.url(), error: f, sameOrigin: r.url().startsWith(origin) });
  });
  page.on('dialog', (d) => {
    d.dismiss().catch(() => {});
  });
  return {
    ev,
    mark(): EventMark {
      return { c: ev.console.length, p: ev.pageErrors.length, r: ev.badResponses.length, f: ev.failed.length };
    },
    since(m: EventMark): PageEventLog {
      return {
        console: ev.console.slice(m.c),
        pageErrors: ev.pageErrors.slice(m.p),
        badResponses: ev.badResponses.slice(m.r),
        failed: ev.failed.slice(m.f),
      };
    },
  };
}

async function settle(page: Page, ms = 2500): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: ms }).catch(() => {});
}

interface QueueEntry {
  url: string;
  depth: number;
  from: string | null;
}

/**
 * Crawl a web application, exercise safe interactive elements and forms, and return a structured QA report.
 */
export async function runQa(startUrl: string, opts: QaOptions = {}): Promise<QaReport> {
  const {
    maxPages = 25,
    maxDepth = 3,
    outDir = 'qa-report',
    headless = true,
    timeoutMs = 20000,
    mutations = null,
    checkExternal = false,
    mobile = true,
    log = () => {},
    chromium: providedChromium,
  } = opts;

  const start = new URL(startUrl);
  const origin = start.origin;
  const allowMutations = mutations ?? isLocalHost(start.host);
  fs.mkdirSync(path.join(outDir, 'evidence'), { recursive: true });

  const chromium = providedChromium ?? (await import('playwright')).chromium;
  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    ignoreHTTPSErrors: true,
    userAgent: undefined,
  });

  const bugs = new BugList();
  const pages: CrawledPage[] = [];
  const seen = new Set<string>();
  const queue: QueueEntry[] = [{ url: normalizeUrl(startUrl, startUrl) ?? start.href, depth: 0, from: null }];
  const linkRefs = new Map<string, string>(); // url -> first page that linked to it
  const t0 = Date.now();

  const shoot = async (page: Page, name: string): Promise<string | null> => {
    const file = path.join('evidence', `${name}.png`);
    await page.screenshot({ path: path.join(outDir, file), fullPage: true, timeout: 10000 }).catch(() => {});
    return fs.existsSync(path.join(outDir, file)) ? file : null;
  };

  try {
    while (queue.length && pages.length < maxPages) {
      const next = queue.shift();
      if (!next) break;
      const { url, depth, from } = next;
      if (seen.has(url)) continue;
      seen.add(url);
      log(`→ ${url}`);
      const page = await context.newPage();
      const w = watch(page, origin);
      const visit: CrawledPage = { url, depth, from, status: null, loadMs: null, bugs: 0 };
      pages.push(visit);
      const before = bugs.items.length;
      let resp;
      const tl = Date.now();
      try {
        resp = await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
        await settle(page);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        bugs.add({
          severity: 'high',
          type: 'page-unreachable',
          title: 'Page does not load',
          page: url,
          detail: message.split('\n')[0],
          steps: [`Open ${url}`],
          test: { kind: 'loads', url },
        });
        await page.close();
        continue;
      }
      visit.loadMs = Date.now() - tl;
      visit.status = resp ? resp.status() : null;
      const finalUrl = page.url();
      if (!finalUrl.startsWith(origin)) {
        visit.redirectedOff = finalUrl;
        await page.close();
        continue;
      }

      if (visit.status !== null && visit.status >= 400) {
        bugs.add({
          severity: visit.status >= 500 ? 'critical' : 'high',
          type: 'broken-link',
          title: `Link leads to HTTP ${visit.status}`,
          page: from || url,
          detail: url,
          key: url,
          steps: from ? [`Open ${from}`, `Follow the link to ${url}`] : [`Open ${url}`],
          test: from ? { kind: 'link-ok', url: from, target: url } : { kind: 'status', url },
        });
      }
      const loadEv = w.since({ c: 0, p: 0, r: 0, f: 0 });
      const evidence = await shoot(page, `page-${pages.length}`);
      for (const msg of loadEv.pageErrors) {
        bugs.add({
          severity: 'critical',
          type: 'page-error',
          title: 'Uncaught JavaScript exception on load',
          page: url,
          detail: msg,
          steps: [`Open ${url}`, 'Open the browser console'],
          evidence,
          test: { kind: 'no-errors', url },
        });
      }
      for (const msg of loadEv.console) {
        bugs.add({
          severity: 'high',
          type: 'console-error',
          title: 'Console error on load',
          page: url,
          detail: msg,
          steps: [`Open ${url}`, 'Open the browser console'],
          evidence,
          test: { kind: 'no-errors', url },
        });
      }
      // Images are reported by the DOM audit below (with the element), other failing resources here.
      for (const r of loadEv.badResponses.filter((x) => x.url !== url && x.type !== 'image')) {
        if (/\/favicon\.ico$/.test(r.url)) {
          bugs.add({
            severity: 'low',
            type: 'missing-favicon',
            title: 'favicon.ico missing',
            page: url,
            detail: r.url,
            key: 'favicon',
            steps: [`Open ${url}`],
            test: { kind: 'status', url: r.url },
          });
          continue;
        }
        if (!r.sameOrigin) continue;
        bugs.add({
          severity: r.status >= 500 ? 'critical' : 'high',
          type: 'http-error',
          title: `${r.type === 'fetch' || r.type === 'xhr' ? 'API call' : 'Resource'} fails with HTTP ${r.status}`,
          page: url,
          detail: `${r.method} ${r.url} → ${r.status}`,
          key: r.url,
          steps: [`Open ${url}`, `Watch the network tab: ${r.method} ${r.url}`],
          evidence,
          test: { kind: 'no-bad-responses', url, target: r.url },
        });
      }
      for (const r of loadEv.failed.filter((x) => x.sameOrigin)) {
        bugs.add({
          severity: 'high',
          type: 'request-failed',
          title: 'Request fails at network level',
          page: url,
          detail: `${r.url}: ${r.error}`,
          key: r.url,
          steps: [`Open ${url}`],
          evidence,
          test: { kind: 'no-bad-responses', url, target: r.url },
        });
      }

      const a: PageAuditResult | null = await page.evaluate(pageAudit).catch(() => null);
      if (a) {
        for (const r of loadEv.badResponses.filter(
          (x) => x.type === 'image' && x.sameOrigin && !a.brokenImages.includes(x.url),
        )) {
          bugs.add({
            severity: 'high',
            type: 'http-error',
            title: `Image fails with HTTP ${r.status}`,
            page: url,
            detail: `${r.method} ${r.url} → ${r.status}`,
            key: r.url,
            steps: [`Open ${url}`],
            evidence,
            test: { kind: 'no-bad-responses', url, target: r.url },
          });
        }
        for (const src of a.brokenImages) {
          bugs.add({
            severity: 'high',
            type: 'broken-image',
            title: 'Image does not load',
            page: url,
            detail: src,
            key: src,
            steps: [`Open ${url}`],
            evidence,
            test: { kind: 'images-load', url },
          });
        }
        if (a.imagesWithoutAlt.length) {
          bugs.add({
            severity: 'medium',
            type: 'a11y-img-alt',
            title: `${a.imagesWithoutAlt.length} image(s) without alt text`,
            page: url,
            detail: a.imagesWithoutAlt.join(', '),
            steps: [`Open ${url}`],
            test: { kind: 'a11y', url, check: 'img-alt' },
          });
        }
        if (a.unlabeledFields.length) {
          bugs.add({
            severity: 'medium',
            type: 'a11y-label',
            title: `${a.unlabeledFields.length} form field(s) without a label`,
            page: url,
            detail: a.unlabeledFields.join(', '),
            steps: [`Open ${url}`],
            test: { kind: 'a11y', url, check: 'labels' },
          });
        }
        if (a.unnamedButtons.length) {
          bugs.add({
            severity: 'medium',
            type: 'a11y-button-name',
            title: `${a.unnamedButtons.length} button(s) with no accessible name`,
            page: url,
            detail: a.unnamedButtons.join(', '),
            steps: [`Open ${url}`],
            test: { kind: 'a11y', url, check: 'button-name' },
          });
        }
        if (a.unnamedLinks.length) {
          bugs.add({
            severity: 'medium',
            type: 'a11y-link-name',
            title: `${a.unnamedLinks.length} link(s) with no accessible name`,
            page: url,
            detail: a.unnamedLinks.join(', '),
            steps: [`Open ${url}`],
            test: { kind: 'a11y', url, check: 'link-name' },
          });
        }
        if (a.duplicateIds.length) {
          bugs.add({
            severity: 'low',
            type: 'duplicate-id',
            title: 'Duplicate element ids',
            page: url,
            detail: a.duplicateIds.join(', '),
            steps: [`Open ${url}`],
            test: { kind: 'a11y', url, check: 'duplicate-ids' },
          });
        }
        if (!a.lang) {
          bugs.add({
            severity: 'medium',
            type: 'a11y-lang',
            title: '<html> has no lang attribute',
            page: url,
            detail: 'Screen readers cannot pick the right language',
            key: 'lang',
            steps: [`Open ${url}`],
            test: { kind: 'a11y', url, check: 'lang' },
          });
        }
        if (!a.title) {
          bugs.add({
            severity: 'medium',
            type: 'seo-title',
            title: 'Page has no <title>',
            page: url,
            detail: 'Empty title in tabs, bookmarks and search results',
            steps: [`Open ${url}`],
            test: { kind: 'seo', url, check: 'title' },
          });
        }
        if (a.h1 !== 1) {
          bugs.add({
            severity: 'low',
            type: 'seo-h1',
            title: a.h1 ? `${a.h1} <h1> headings (expected 1)` : 'No <h1> heading',
            page: url,
            detail: `${a.h1} h1 elements`,
            steps: [`Open ${url}`],
            test: { kind: 'seo', url, check: 'h1' },
          });
        }
        if (!a.metaDescription) {
          bugs.add({
            severity: 'low',
            type: 'seo-description',
            title: 'No meta description',
            page: url,
            detail: 'Search engines will invent a snippet',
            steps: [`Open ${url}`],
            test: { kind: 'seo', url, check: 'description' },
          });
        }
        const errorMatch = a.bodyText.match(ERROR_TEXT);
        if (errorMatch && (visit.status === null || visit.status < 400)) {
          bugs.add({
            severity: 'high',
            type: 'error-leak',
            title: 'Error message or stack trace shown to users',
            page: url,
            detail: errorMatch[0],
            steps: [`Open ${url}`],
            evidence,
            test: { kind: 'no-error-text', url },
          });
        }
        if (a.overflow) {
          bugs.add({
            severity: 'medium',
            type: 'layout-overflow',
            title: `Page is wider than the desktop window (${a.scrollWidth}px)`,
            page: url,
            detail: `scrollWidth ${a.scrollWidth} > 1280`,
            steps: [`Open ${url} at 1280px wide`],
            evidence,
            test: { kind: 'no-overflow', url, width: 1280 },
          });
        }
      }
      if (visit.loadMs !== null && visit.loadMs > 5000) {
        bugs.add({
          severity: 'low',
          type: 'slow-page',
          title: `Slow page: loaded in ${(visit.loadMs / 1000).toFixed(1)}s`,
          page: url,
          detail: `${visit.loadMs} ms`,
          steps: [`Open ${url}`],
          test: { kind: 'loads', url, maxMs: 5000 },
        });
      }

      if (mobile && a && !a.overflow) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(150);
        const m = await page
          .evaluate(() => ({
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            w: document.documentElement.scrollWidth,
          }))
          .catch(() => null);
        if (m?.overflow) {
          const ev2 = await shoot(page, `mobile-${pages.length}`);
          bugs.add({
            severity: 'medium',
            type: 'mobile-overflow',
            title: `Horizontal scroll on mobile (${m.w}px wide at 390px)`,
            page: url,
            detail: `scrollWidth ${m.w} > 390`,
            steps: [`Open ${url} on a phone (390×844)`, 'Swipe left: the page scrolls sideways'],
            evidence: ev2,
            test: { kind: 'no-overflow', url, width: 390 },
          });
        }
        await page.setViewportSize({ width: 1280, height: 800 });
      }

      // Interactions: click buttons that are not inside forms and do not look destructive.
      if (a && allowMutations) {
        for (const b of a.buttons.slice(0, 15)) {
          if (DANGEROUS_BUTTON.test(b.name) || !b.name) continue;
          const mk = w.mark();
          const loc = page.getByRole('button', { name: b.name, exact: true }).first();
          const ok = await loc
            .click({ timeout: 3000, trial: false })
            .then(() => true)
            .catch(() => false);
          if (!ok) continue;
          await page.waitForTimeout(600);
          const d = w.since(mk);
          const evc =
            d.pageErrors.length || d.console.length || d.badResponses.some((r) => r.sameOrigin && r.status >= 500)
              ? await shoot(page, `click-${pages.length}-${b.index}`)
              : null;
          for (const msg of d.pageErrors) {
            bugs.add({
              severity: 'critical',
              type: 'click-error',
              title: `Clicking "${b.name}" throws an exception`,
              page: url,
              detail: msg,
              key: `${b.name}|${msg}`,
              steps: [`Open ${url}`, `Click the "${b.name}" button`],
              evidence: evc,
              test: { kind: 'click-no-errors', url, button: b.name },
            });
          }
          for (const msg of d.console) {
            bugs.add({
              severity: 'high',
              type: 'click-console-error',
              title: `Clicking "${b.name}" logs an error`,
              page: url,
              detail: msg,
              key: `${b.name}|${msg}`,
              steps: [`Open ${url}`, `Click the "${b.name}" button`],
              evidence: evc,
              test: { kind: 'click-no-errors', url, button: b.name },
            });
          }
          for (const r of d.badResponses.filter((x) => x.sameOrigin && x.status >= 500)) {
            bugs.add({
              severity: 'critical',
              type: 'click-http-error',
              title: `Clicking "${b.name}" triggers HTTP ${r.status}`,
              page: url,
              detail: `${r.method} ${r.url}`,
              key: `${b.name}|${r.url}`,
              steps: [`Open ${url}`, `Click the "${b.name}" button`],
              evidence: evc,
              test: { kind: 'click-no-errors', url, button: b.name },
            });
          }
          if (!page.url().startsWith(url)) {
            await page.goto(url, { waitUntil: 'load', timeout: timeoutMs }).catch(() => {});
            await settle(page, 1500);
          }
        }
      }
      await page.close();

      // Forms: fuzz each one with fresh pages (server-side validation is tested: browser validation is turned off).
      if (a && allowMutations) {
        for (const form of a.forms.slice(0, 5)) {
          if (!form.fields.length) continue;
          if (form.action && !form.action.startsWith(origin)) continue;
          for (const payload of PAYLOADS) {
            const fp = await context.newPage();
            const fw = watch(fp, origin);
            try {
              await fp.goto(url, { waitUntil: 'load', timeout: timeoutMs });
              await settle(fp, 1500);
              const mk = fw.mark();
              const filled: FilledFormField[] = [];
              const formLoc = fp.locator('form').nth(form.index);
              for (const f of form.fields) {
                const v = valueFor(f, payload);
                if (v === null) continue;
                const el = formLoc.locator(`[name="${f.name.replace(/"/g, '\\"')}"]`).first();
                await el
                  .fill(v, { timeout: 2000 })
                  .then(() => filled.push({ name: f.name, value: v }))
                  .catch(() => {});
              }
              await formLoc.evaluate((f) => {
                (f as HTMLFormElement).noValidate = true;
              });
              // A submit either navigates (classic form) or fires requests (JS form). Wait for whichever happens.
              const loaded = fp
                .waitForEvent('load', { timeout: 8000 })
                .then(() => true)
                .catch(() => false);
              let navigated = false;
              const onNav = (fr: Frame) => {
                if (fr === fp.mainFrame()) navigated = true;
              };
              fp.on('framenavigated', onNav);
              await formLoc
                .evaluate((f) => {
                  const formEl = f as HTMLFormElement;
                  if (formEl.requestSubmit) formEl.requestSubmit();
                  else formEl.submit();
                })
                .catch(() => {});
              await fp.waitForTimeout(400);
              if (navigated) await loaded;
              fp.off('framenavigated', onNav);
              await settle(fp, 2500);
              await fp.waitForTimeout(300); // let onerror / late handlers fire
              const d = fw.since(mk);
              const xss = await fp
                .evaluate(() => (window as unknown as { __qaXss?: number }).__qaXss === 1)
                .catch(() => false);
              const bodyText = await fp
                .evaluate(() => (document.body ? document.body.innerText.slice(0, 20000) : ''))
                .catch(() => '');
              const steps: ReproStep[] = [
                `Open ${url}`,
                ...filled.map(
                  (x) =>
                    `Fill "${x.name}" with ${x.value.length > 60 ? `${x.value.length} characters` : JSON.stringify(x.value)}`,
                ),
                `Submit the form${form.submitLabel ? ` ("${form.submitLabel}")` : ''}`,
              ];
              const testSpec = { url, formIndex: form.index, fields: filled, payload: payload.id };
              const crashes = d.badResponses.filter((r) => r.sameOrigin && r.status >= 500);
              let ev3: string | null = null;
              const shot = async () => (ev3 ??= await shoot(fp, `form-${pages.length}-${form.index}-${payload.id}`));
              if (xss) {
                bugs.add({
                  severity: 'critical',
                  type: 'xss',
                  title: 'Reflected XSS: user input runs as HTML/JavaScript',
                  page: url,
                  detail: `Form ${form.method.toUpperCase()} ${form.action} renders input without escaping`,
                  key: form.action,
                  steps,
                  evidence: await shot(),
                  test: { kind: 'form-xss', ...testSpec },
                });
              }
              const leak = bodyText.match(ERROR_TEXT)?.[0];
              for (const r of crashes) {
                bugs.add({
                  severity: 'critical',
                  type: 'form-crash',
                  title: `Form submit with ${payload.label} → HTTP ${r.status}`,
                  page: url,
                  detail: `${r.method} ${r.url} → ${r.status}${leak ? `\nThe page also shows an internal error: ${leak}` : ''}`,
                  key: `${form.action}|${payload.id}`,
                  steps,
                  evidence: await shot(),
                  test: { kind: 'form-no-crash', ...testSpec },
                });
              }
              if (leak && !crashes.length) {
                bugs.add({
                  severity: 'high',
                  type: 'error-leak',
                  title: `Form submit with ${payload.label} shows an internal error`,
                  page: url,
                  detail: leak,
                  key: `${form.action}|${payload.id}`,
                  steps,
                  evidence: await shot(),
                  test: { kind: 'form-no-crash', ...testSpec },
                });
              }
              for (const msg of d.pageErrors) {
                bugs.add({
                  severity: 'high',
                  type: 'form-js-error',
                  title: `Form submit with ${payload.label} throws`,
                  page: url,
                  detail: msg,
                  key: `${form.action}|${msg}`,
                  steps,
                  evidence: await shot(),
                  test: { kind: 'form-no-crash', ...testSpec },
                });
              }
            } catch (e) {
              const message = e instanceof Error ? e.message : String(e);
              log(`  ! form ${form.index} (${payload.id}): ${message.split('\n')[0]}`);
            } finally {
              await fp.close();
            }
          }
        }
      }

      visit.bugs = bugs.items.length - before;
      if (a && depth < maxDepth) {
        for (const l of a.links) {
          const n = normalizeUrl(l.href, url);
          if (!n || SKIP_LINK.test(l.href)) continue;
          if (n.startsWith(origin)) {
            if (FILE_EXT.test(new URL(n).pathname)) continue;
            if (!linkRefs.has(n)) linkRefs.set(n, url);
            if (!seen.has(n) && !queue.some((q) => q.url === n)) {
              queue.push({ url: n, depth: depth + 1, from: url });
            }
          } else if (checkExternal && !linkRefs.has(n)) {
            linkRefs.set(n, url);
          }
        }
      }
    }

    // Links we did not visit (page limit, external): check their status without rendering.
    const unchecked = [...linkRefs.entries()].filter(([u]) => !seen.has(u)).slice(0, 100);
    for (const [u, ref] of unchecked) {
      const r = await context.request
        .get(u, { timeout: 10000, maxRedirects: 5, failOnStatusCode: false })
        .catch(() => null);
      const s = r ? r.status() : 0;
      if (s >= 400 || s === 0) {
        bugs.add({
          severity: u.startsWith(origin) ? 'high' : 'medium',
          type: 'broken-link',
          title: s ? `Link leads to HTTP ${s}` : 'Link does not resolve',
          page: ref,
          detail: u,
          key: u,
          steps: [`Open ${ref}`, `Follow the link to ${u}`],
          test: { kind: 'link-ok', url: ref, target: u },
        });
      }
    }
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  const list = bugs.items;
  const penalty = list.reduce((s, b) => s + SEVERITY[b.severity], 0);
  const counts: SeverityCounts = {
    critical: list.filter((b) => b.severity === 'critical').length,
    high: list.filter((b) => b.severity === 'high').length,
    medium: list.filter((b) => b.severity === 'medium').length,
    low: list.filter((b) => b.severity === 'low').length,
  };

  return {
    startUrl,
    origin,
    startedAt: new Date(t0).toISOString(),
    durationMs: Date.now() - t0,
    options: { maxPages, maxDepth, allowMutations, mobile, checkExternal },
    pages,
    bugs: list,
    score: Math.max(0, 100 - penalty),
    counts,
  };
}
