import fs from 'node:fs';
import path from 'node:path';
import type { BugCategory, BugSeverity, QaReport } from './qa.js';

const h = (s: unknown): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const COLORS: Record<BugSeverity, string> = {
  critical: '#dc2626',
  high: '#ea580c',
  medium: '#ca8a04',
  low: '#64748b',
};

const ORDER: readonly BugSeverity[] = ['critical', 'high', 'medium', 'low'];

export const FIX_HINTS: Partial<Record<BugCategory, string>> = {
  xss: "Escape user input before writing it into HTML (use your framework's templating, never innerHTML / dangerouslySetInnerHTML with raw input). Add a Content-Security-Policy.",
  'form-crash':
    'Validate and limit input on the server, use parameterized queries, and return a 4xx with a friendly message instead of crashing.',
  'error-leak':
    'Never show stack traces or SQL errors to users. Log them server-side and show a generic error page.',
  'page-error': 'Fix the exception shown in the details; check for undefined values before using them.',
  'click-error': 'The click handler throws. Guard against missing objects and test the interaction.',
  'console-error': 'Fix the error or remove the noisy log; real errors hide behind noise.',
  'broken-link': 'Fix or remove the link, or add a redirect.',
  'broken-image': 'Fix the image path or remove the image.',
  'http-error': 'The page depends on a request that fails. Fix the endpoint or handle the failure in the UI.',
  'mobile-overflow':
    'Something is wider than the screen: find fixed widths, wide tables or images without max-width: 100%.',
  'layout-overflow': 'An element is wider than the window. Use max-width / overflow-x: auto on wide content.',
  'a11y-img-alt': 'Add alt="" to decorative images and a short description to meaningful ones.',
  'a11y-label': 'Add a <label for> or aria-label to every input. Placeholders are not labels.',
  'a11y-button-name': 'Give icon buttons an aria-label.',
  'a11y-link-name': 'Give icon links an aria-label or visible text.',
  'a11y-lang': 'Add lang="…" to <html>.',
  'seo-title': 'Add a unique, descriptive <title>.',
  'seo-h1': 'Use exactly one <h1> per page for the main heading.',
  'seo-description': 'Add <meta name="description" content="…">.',
};

export function renderMarkdown(r: QaReport): string {
  const lines: string[] = [
    `# qa-anything report: ${r.origin}`,
    '',
    `**Score ${r.score}/100** · ${r.bugs.length} bugs on ${r.pages.length} pages · ${(r.durationMs / 1000).toFixed(1)}s · ${r.startedAt}`,
    '',
  ];
  lines.push(
    '| Critical | High | Medium | Low |',
    '|---|---|---|---|',
    `| ${r.counts.critical} | ${r.counts.high} | ${r.counts.medium} | ${r.counts.low} |`,
    '',
  );
  for (const sev of ORDER) {
    const list = r.bugs.filter((b) => b.severity === sev);
    if (!list.length) continue;
    lines.push(`## ${sev[0].toUpperCase() + sev.slice(1)} (${list.length})`, '');
    for (const b of list) {
      lines.push(
        `### ${b.id}: ${b.title}`,
        `- **Page:** ${b.page}`,
        `- **Details:** \`${b.detail.replace(/`/g, "'").replace(/\n/g, ' ').slice(0, 300)}\``,
        '- **Steps:**',
        ...b.steps.map((s, i) => `  ${i + 1}. ${s}`),
      );
      const fix = FIX_HINTS[b.type];
      if (fix) lines.push(`- **Fix:** ${fix}`);
      if (b.evidence) lines.push(`- **Evidence:** ${b.evidence}`);
      lines.push('');
    }
  }
  if (!r.options.allowMutations) {
    lines.push(
      '> Forms and buttons were not exercised because the site is not local. Re-run with `--allow-mutations` on a staging site to fuzz forms.',
      '',
    );
  }
  return lines.join('\n');
}

export function renderHtml(r: QaReport): string {
  const cards = ORDER.map(
    (s) => `<div class="stat" style="--c:${COLORS[s]}"><b>${r.counts[s]}</b><span>${s}</span></div>`,
  ).join('');
  const scoreColor = r.score >= 90 ? '#16a34a' : r.score >= 60 ? '#ca8a04' : '#dc2626';
  const bugHtml = r.bugs
    .slice()
    .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity))
    .map((b) => {
      const fix = FIX_HINTS[b.type];
      return `
    <article class="bug" id="${b.id}">
      <header><span class="sev" style="background:${COLORS[b.severity]}">${b.severity}</span><code>${b.id}</code><h3>${h(b.title)}</h3></header>
      <p class="page"><a href="${h(b.page)}">${h(b.page)}</a> · <code>${h(b.type)}</code></p>
      <pre>${h(b.detail)}</pre>
      <ol>${b.steps.map((s) => `<li>${h(s)}</li>`).join('')}</ol>
      ${fix ? `<p class="fix"><b>Fix:</b> ${h(fix)}</p>` : ''}
      ${b.evidence ? `<a href="${h(b.evidence)}"><img loading="lazy" src="${h(b.evidence)}" alt="Screenshot for ${b.id}"></a>` : ''}
      ${b.test ? `<p class="muted">Regression test: <code>tests/qa-anything.spec.ts › ${b.id}</code></p>` : ''}
    </article>`;
    })
    .join('');
  const pageRows = r.pages
    .map(
      (p) =>
        `<tr><td><a href="${h(p.url)}">${h(p.url)}</a></td><td>${p.status ?? '—'}</td><td>${p.loadMs != null ? (p.loadMs / 1000).toFixed(2) + 's' : '—'}</td><td>${p.bugs}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>qa-anything · ${h(r.origin)}</title>
<style>
:root{--bg:#0b0d10;--fg:#e8eaed;--muted:#9aa0a6;--line:#23272e;--card:#12151a}
@media (prefers-color-scheme: light){:root{--bg:#f7f7f8;--fg:#111;--muted:#5f6368;--line:#e3e3e3;--card:#fff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1000px;margin:0 auto;padding:32px 20px 80px}h1{margin:0;font-size:26px}a{color:inherit}
.top{display:flex;gap:24px;align-items:center;flex-wrap:wrap;margin:20px 0 28px}.score{font-size:56px;font-weight:800;color:${scoreColor};line-height:1}
.score small{font-size:18px;color:var(--muted);font-weight:500}.stats{display:flex;gap:10px}
.stat{background:var(--card);border:1px solid var(--line);border-top:4px solid var(--c);border-radius:10px;padding:10px 16px;text-align:center;min-width:86px}
.stat b{display:block;font-size:24px}.stat span{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
.bug{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin:14px 0}
.bug header{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.bug h3{margin:0;font-size:17px}
.sev{color:#fff;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;padding:3px 8px;border-radius:999px}
.page{margin:6px 0;color:var(--muted);font-size:13px;word-break:break-all}pre{white-space:pre-wrap;word-break:break-all;background:var(--bg);padding:10px;border-radius:8px;font-size:12.5px;max-height:160px;overflow:auto}
.fix{background:rgba(22,163,74,.1);border-radius:8px;padding:8px 10px;font-size:14px}.bug img{max-width:100%;max-height:320px;border:1px solid var(--line);border-radius:8px;margin-top:6px}
.muted{color:var(--muted);font-size:13px}table{width:100%;border-collapse:collapse;background:var(--card);border-radius:10px;overflow:hidden}
td,th{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;font-size:13px;word-break:break-all}code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px}
</style></head><body><main>
<h1>qa-anything report</h1><div class="muted">${h(r.origin)} · ${r.pages.length} pages · ${(r.durationMs / 1000).toFixed(1)}s · ${h(r.startedAt)}${r.options.allowMutations ? ' · forms & buttons exercised' : ' · read-only crawl'}</div>
<div class="top"><div class="score">${r.score}<small>/100</small></div><div class="stats">${cards}</div></div>
${r.bugs.length ? bugHtml : '<p>No bugs found. 🎉</p>'}
<h2>Pages</h2><table><thead><tr><th>URL</th><th>Status</th><th>Load</th><th>Bugs</th></tr></thead><tbody>${pageRows}</tbody></table>
<p class="muted">Generated by qa-anything. Re-check fixes with <code>npx playwright test -c tests</code>.</p>
</main></body></html>`;
}

export function writeReports(outDir: string, r: QaReport): void {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(r, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'report.md'), renderMarkdown(r));
  fs.writeFileSync(path.join(outDir, 'index.html'), renderHtml(r));
}

export const writeQaReport = writeReports;
