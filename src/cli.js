import path from 'node:path';
import { runQa, isLocalHost } from './qa.js';
import { writeReports } from './report.js';
import { writeTests } from './tests.js';

const HELP = `qa-anything — an agent that tries to break your web app, then hands you the proof and the tests

  qa-anything <url> [options]

  --max-pages N        pages to crawl (default 25)
  --depth N            link depth from the start page (default 3)
  -o, --out DIR        output folder (default qa-report)
  --allow-mutations    click buttons and fuzz forms even on non-local sites (use on staging only)
  --no-mutations       never click or submit anything
  --no-mobile          skip the 390px mobile layout check
  --check-external     also check links to other sites
  --headed             watch the browser
  --fail-on LEVEL      exit 1 if any bug at LEVEL or worse: critical|high|medium|low (default high)

On localhost / *.local / *.test / private IPs, forms and buttons are exercised by default.
On public sites qa-anything only reads pages unless you pass --allow-mutations.`;

export function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '-o') { a.out = argv[++i]; continue; }
    if (x.startsWith('--no-')) { a[x.slice(5)] = false; continue; }
    if (x.startsWith('--')) {
      const k = x.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('-')) a[k] = true; else a[k] = argv[++i];
      continue;
    }
    a._.push(x);
  }
  return a;
}

async function loadChromium() {
  try { return (await import('playwright')).chromium; } catch (e) {
    throw new Error(`Playwright is not installed: npm i -D playwright && npx playwright install chromium\n(${e.message.split('\n')[0]})`);
  }
}

export async function main(argv = process.argv.slice(2)) {
  const a = parseArgs(argv);
  const url = a._[0];
  if (!url || a.help) { console.log(HELP); return url ? 0 : 2; }
  let u;
  try { u = new URL(/^https?:\/\//.test(url) ? url : `http://${url}`); } catch { console.error(`✖ not a URL: ${url}`); return 2; }
  const out = path.resolve(a.out || 'qa-report');
  const mutations = a.mutations === false ? false : a.allowMutations ? true : null;
  const allow = mutations ?? isLocalHost(u.host);
  console.error(`qa-anything → ${u.href}  (${allow ? 'reads, clicks and fuzzes forms' : 'read-only crawl'})`);
  try {
    const chromium = await loadChromium();
    const r = await runQa(u.href, {
      chromium, outDir: out, maxPages: Number(a.maxPages) || 25, maxDepth: a.depth !== undefined ? Number(a.depth) : 3,
      headless: !a.headed, mutations, mobile: a.mobile !== false, checkExternal: Boolean(a.checkExternal),
      log: (m) => console.error(`  ${m}`),
    });
    writeReports(out, r);
    writeTests(out, r);
    const order = ['critical', 'high', 'medium', 'low'];
    console.log(`\nScore ${r.score}/100 · ${r.bugs.length} bugs (${order.map((s) => `${r.counts[s]} ${s}`).join(', ')}) on ${r.pages.length} pages in ${(r.durationMs / 1000).toFixed(1)}s\n`);
    for (const b of r.bugs.slice().sort((x, y) => order.indexOf(x.severity) - order.indexOf(y.severity))) console.log(`  ${b.severity.toUpperCase().padEnd(8)} ${b.title}  ${b.page.replace(r.origin, '') || '/'}`);
    console.log(`\nReport: ${path.join(out, 'index.html')}\nTests:  ${path.join(out, 'tests', 'qa-anything.spec.ts')}  (npx playwright test -c ${path.relative(process.cwd(), path.join(out, 'tests')) || '.'})`);
    const failOn = order.indexOf(typeof a.failOn === 'string' ? a.failOn : 'high');
    return r.bugs.some((b) => order.indexOf(b.severity) <= failOn) ? 1 : 0;
  } catch (e) {
    console.error(`✖ ${e.message}`);
    return 2;
  }
}
