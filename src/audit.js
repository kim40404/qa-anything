/**
 * Runs inside the page (page.evaluate). Must be self-contained: no imports, no closures.
 * Returns static findings for the current DOM.
 */
export function pageAudit() {
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const labelOf = (el) => {
    const by = el.getAttribute('aria-labelledby');
    const byText = by ? by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(text).join(' ') : '';
    const img = el.querySelector && el.querySelector('img[alt]');
    return (el.getAttribute('aria-label') || byText || text(el) || el.getAttribute('title') || (img && img.getAttribute('alt')) || el.getAttribute('value') || '').trim();
  };
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const n = el.getAttribute('name'); if (n) s += `[name="${n}"]`;
    const t = el.getAttribute('type'); if (t && el.tagName === 'INPUT') s += `[type="${t}"]`;
    const src = el.getAttribute('src'); if (src) s += `[src="${src.slice(0, 80)}"]`;
    return s;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };

  const imgs = [...document.images];
  const brokenImages = imgs.filter((i) => i.getAttribute('src') && i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src);
  const imagesWithoutAlt = imgs.filter((i) => !i.hasAttribute('alt') && visible(i)).map(describe);
  const unnamedButtons = [...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]')]
    .filter((b) => visible(b) && !labelOf(b)).map(describe);
  const unnamedLinks = [...document.querySelectorAll('a[href]')].filter((a) => visible(a) && !labelOf(a)).map(describe);
  const fields = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea')];
  const unlabeledFields = fields.filter((f) => visible(f) && !(f.labels && f.labels.length) && !f.getAttribute('aria-label') && !f.getAttribute('aria-labelledby') && !f.getAttribute('title')).map(describe);
  const ids = {};
  for (const el of document.querySelectorAll('[id]')) ids[el.id] = (ids[el.id] || 0) + 1;
  const duplicateIds = Object.entries(ids).filter(([, n]) => n > 1).map(([id]) => id);

  const links = [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: labelOf(a).slice(0, 80) }));
  const forms = [...document.forms].map((f, i) => ({
    index: i,
    action: f.action,
    method: (f.getAttribute('method') || 'get').toLowerCase(),
    fields: [...f.elements].filter((e) => e.name && !['submit', 'button', 'reset', 'image', 'hidden', 'file'].includes(e.type)).map((e) => ({ name: e.name, type: e.type || e.tagName.toLowerCase(), tag: e.tagName.toLowerCase() })),
    submitLabel: (() => { const b = f.querySelector('button:not([type=button]):not([type=reset]), input[type=submit]'); return b ? labelOf(b) : null; })(),
  }));
  const buttons = [...document.querySelectorAll('button, [role="button"]')]
    .filter((b) => visible(b) && !b.disabled && !b.closest('form') && (b.tagName !== 'BUTTON' || (b.getAttribute('type') || 'button') === 'button' || !b.closest('form')))
    .map((b, i) => ({ index: i, name: labelOf(b).slice(0, 80), selector: describe(b) }));

  return {
    title: document.title.trim(),
    lang: document.documentElement.getAttribute('lang') || '',
    h1: document.querySelectorAll('h1').length,
    metaDescription: Boolean(document.querySelector('meta[name="description"][content]')?.getAttribute('content')?.trim()),
    viewportMeta: Boolean(document.querySelector('meta[name="viewport"]')),
    brokenImages, imagesWithoutAlt, unnamedButtons, unnamedLinks, unlabeledFields, duplicateIds,
    links, forms, buttons,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    scrollWidth: document.documentElement.scrollWidth,
    bodyText: (document.body ? document.body.innerText : '').slice(0, 20000),
  };
}

export const ERROR_TEXT = /SQLSTATE\[|SQL syntax|ORA-\d{5}|pg_query\(|mysql_fetch|sqlite3?\.(?:Operational|Programming)Error|Traceback \(most recent call last\)|at [\w.$<>]+ \([^)]*:\d+:\d+\)|Unhandled Runtime Error|Application error: a (?:client|server)-side exception|Fatal error:|Warning: .* on line \d+|Whoops, looks like something went wrong|Exception in thread|NullPointerException|undefined method .* for nil|ECONNREFUSED|Internal Server Error/i;
