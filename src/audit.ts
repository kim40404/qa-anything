import type { Page } from 'playwright';

export interface AuditedLink {
  href: string;
  text: string;
}

export interface AuditedFormField {
  name: string;
  type: string;
  tag: string;
}

export interface AuditedForm {
  index: number;
  action: string;
  method: string;
  fields: AuditedFormField[];
  submitLabel: string | null;
}

export interface AuditedButton {
  index: number;
  name: string;
  selector: string;
}

export interface PageAuditResult {
  title: string;
  lang: string;
  h1: number;
  metaDescription: boolean;
  viewportMeta: boolean;
  brokenImages: string[];
  imagesWithoutAlt: string[];
  unnamedButtons: string[];
  unnamedLinks: string[];
  unlabeledFields: string[];
  duplicateIds: string[];
  links: AuditedLink[];
  forms: AuditedForm[];
  buttons: AuditedButton[];
  overflow: boolean;
  scrollWidth: number;
  bodyText: string;
}

/**
 * Runs inside the browser page context (`page.evaluate(pageAudit)`).
 * Must remain completely self-contained: no runtime imports, no outer closures.
 * Returns static DOM, accessibility, layout, SEO, and interactive element findings.
 */
export function pageAudit(): PageAuditResult {
  const text = (el: Element): string =>
    ((el as HTMLElement).innerText || el.textContent || '').replace(/\s+/g, ' ').trim();

  const labelOf = (el: Element): string => {
    const by = el.getAttribute('aria-labelledby');
    const byText = by
      ? by
          .split(/\s+/)
          .map((id) => document.getElementById(id))
          .filter((node): node is HTMLElement => Boolean(node))
          .map(text)
          .join(' ')
      : '';
    const img = el.querySelector ? el.querySelector('img[alt]') : null;
    return (
      el.getAttribute('aria-label') ||
      byText ||
      text(el) ||
      el.getAttribute('title') ||
      (img && img.getAttribute('alt')) ||
      el.getAttribute('value') ||
      ''
    ).trim();
  };

  const describe = (el: Element): string => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const n = el.getAttribute('name');
    if (n) s += `[name="${n}"]`;
    const t = el.getAttribute('type');
    if (t && el.tagName === 'INPUT') s += `[type="${t}"]`;
    const src = el.getAttribute('src');
    if (src) s += `[src="${src.slice(0, 80)}"]`;
    return s;
  };

  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };

  const imgs = [...document.images];
  const brokenImages = imgs
    .filter((i) => i.getAttribute('src') && i.complete && i.naturalWidth === 0)
    .map((i) => i.currentSrc || i.src);
  const imagesWithoutAlt = imgs.filter((i) => !i.hasAttribute('alt') && visible(i)).map(describe);

  const unnamedButtons = [
    ...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]'),
  ]
    .filter((b) => visible(b) && !labelOf(b))
    .map(describe);

  const unnamedLinks = [...document.querySelectorAll('a[href]')]
    .filter((a) => visible(a) && !labelOf(a))
    .map(describe);

  const fields = [
    ...document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea',
    ),
  ];
  const unlabeledFields = fields
    .filter(
      (f) =>
        visible(f) &&
        !(f.labels && f.labels.length) &&
        !f.getAttribute('aria-label') &&
        !f.getAttribute('aria-labelledby') &&
        !f.getAttribute('title'),
    )
    .map(describe);

  const ids: Record<string, number> = {};
  for (const el of document.querySelectorAll('[id]')) ids[el.id] = (ids[el.id] || 0) + 1;
  const duplicateIds = Object.entries(ids)
    .filter(([, n]) => n > 1)
    .map(([id]) => id);

  const links: AuditedLink[] = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].map((a) => ({
    href: a.href,
    text: labelOf(a).slice(0, 80),
  }));

  const forms: AuditedForm[] = [...document.forms].map((f, i) => ({
    index: i,
    action: f.action,
    method: (f.getAttribute('method') || 'get').toLowerCase(),
    fields: [...f.elements]
      .filter((e): e is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement => {
        const fc = e as HTMLInputElement;
        return Boolean(fc.name) && !['submit', 'button', 'reset', 'image', 'hidden', 'file'].includes(fc.type);
      })
      .map((e) => ({
        name: e.name,
        type: e.type || e.tagName.toLowerCase(),
        tag: e.tagName.toLowerCase(),
      })),
    submitLabel: (() => {
      const b = f.querySelector('button:not([type=button]):not([type=reset]), input[type=submit]');
      return b ? labelOf(b) : null;
    })(),
  }));

  const buttons: AuditedButton[] = [...document.querySelectorAll<HTMLElement>('button, [role="button"]')]
    .filter(
      (b) =>
        visible(b) &&
        !(b as HTMLButtonElement).disabled &&
        !b.closest('form') &&
        (b.tagName !== 'BUTTON' || (b.getAttribute('type') || 'button') === 'button' || !b.closest('form')),
    )
    .map((b, i) => ({ index: i, name: labelOf(b).slice(0, 80), selector: describe(b) }));

  return {
    title: document.title.trim(),
    lang: document.documentElement.getAttribute('lang') || '',
    h1: document.querySelectorAll('h1').length,
    metaDescription: Boolean(
      document.querySelector('meta[name="description"][content]')?.getAttribute('content')?.trim(),
    ),
    viewportMeta: Boolean(document.querySelector('meta[name="viewport"]')),
    brokenImages,
    imagesWithoutAlt,
    unnamedButtons,
    unnamedLinks,
    unlabeledFields,
    duplicateIds,
    links,
    forms,
    buttons,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    scrollWidth: document.documentElement.scrollWidth,
    bodyText: (document.body ? document.body.innerText : '').slice(0, 20000),
  };
}

/**
 * Evaluate the static DOM, accessibility, layout, and SEO audit on a live Playwright Page.
 */
export async function auditPage(page: Page): Promise<PageAuditResult> {
  return page.evaluate(pageAudit);
}

export const ERROR_TEXT =
  /SQLSTATE\[|SQL syntax|ORA-\d{5}|pg_query\(|mysql_fetch|sqlite3?\.(?:Operational|Programming)Error|Traceback \(most recent call last\)|at [\w.$<>]+ \([^)]*:\d+:\d+\)|Unhandled Runtime Error|Application error: a (?:client|server)-side exception|Fatal error:|Warning: .* on line \d+|Whoops, looks like something went wrong|Exception in thread|NullPointerException|undefined method .* for nil|ECONNREFUSED|Internal Server Error/i;
