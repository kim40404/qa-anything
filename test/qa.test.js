import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

// The test servers live in this process, so child processes must be async (spawnSync would deadlock them).
function spawnAsync(cmd, args, opts) {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    c.stdout.on('data', (d) => { stdout += d; });
    c.stderr.on('data', (d) => { stderr += d; });
    c.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}
import { fileURLToPath } from 'node:url';
import { createBuggySite } from '../fixtures/buggy-site.mjs';
import { runQa, isLocalHost, normalizeUrl } from '../dist/qa.js';
import { writeReports } from '../dist/report.js';
import { writeTests } from '../dist/tests.js';
import { parseArgs } from '../dist/cli.js';
import * as publicApi from '../dist/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qa-anything-'));
let chromium;
try { ({ chromium } = await import('playwright')); } catch { chromium = null; }

async function serve(opts) {
  const s = createBuggySite(opts);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { s, url: `http://127.0.0.1:${s.address().port}/` };
}

test('helpers', () => {
  for (const h of ['localhost:3000', '127.0.0.1', '192.168.1.5:8080', '10.0.0.2', 'myapp.test', 'site.local', '[::1]:3000', 'app.localhost']) assert.ok(isLocalHost(h), h);
  for (const h of ['example.com', 'staging.example.com', '8.8.8.8', 'localhost.evil.com']) assert.ok(!isLocalHost(h), h);
  assert.equal(normalizeUrl('/a/b/#top', 'http://x.test/'), 'http://x.test/a/b');
  assert.equal(normalizeUrl('?q=1', 'http://x.test/s'), 'http://x.test/s?q=1');
  assert.deepEqual(parseArgs(['http://x', '--max-pages', '5', '--no-mobile', '-o', 'out', '--allow-mutations']), { _: ['http://x'], maxPages: '5', mobile: false, out: 'out', allowMutations: true });
  for (const fn of ['runQa', 'auditPage', 'generatePlaywrightTests', 'writeQaReport']) assert.equal(typeof publicApi[fn], 'function', fn);
});

const EXPECTED = ['click-error', 'form-crash', 'xss', 'http-error', 'console-error', 'broken-image', 'broken-link', 'a11y-label', 'a11y-img-alt', 'seo-title', 'layout-overflow', 'seo-h1'];

test('finds every planted bug, and nothing on the fixed site; generated tests fail before and pass after the fix', { skip: !chromium && 'playwright not installed', timeout: 240000 }, async () => {
  const buggy = await serve();
  const fixed = await serve({ fixed: true });
  try {
    const out = tmp();
    const r = await runQa(buggy.url, { chromium, outDir: out, maxPages: 20 });
    const types = new Set(r.bugs.map((b) => b.type));
    for (const t of EXPECTED) assert.ok(types.has(t), `missing ${t}; found ${[...types]}`);
    assert.ok(!r.bugs.some((b) => b.page.endsWith('/clean')), 'the clean page must have no findings');
    const xss = r.bugs.find((b) => b.type === 'xss');
    assert.match(xss.page, /\/search/);
    assert.equal(r.bugs.filter((b) => b.type === 'form-crash').length, 2, 'long input and quotes both crash /contact');
    assert.equal(r.counts.critical, 5);
    assert.ok(r.bugs.every((b) => b.steps.length && b.test), 'every bug has steps and a test');
    assert.ok(r.bugs.filter((b) => b.evidence).every((b) => fs.existsSync(path.join(out, b.evidence))));

    writeReports(out, r);
    writeTests(out, r);
    for (const f of ['index.html', 'report.md', 'report.json', 'tests/qa-anything.spec.ts', 'tests/playwright.config.ts']) assert.ok(fs.existsSync(path.join(out, f)), f);
    assert.match(fs.readFileSync(path.join(out, 'report.md'), 'utf8'), /Reflected XSS/);

    const clean = await runQa(fixed.url, { chromium, outDir: tmp(), maxPages: 20 });
    assert.deepEqual(clean.bugs.map((b) => `${b.type} ${b.page} ${b.detail}`), [], 'no false positives on the fixed site');
    assert.equal(clean.score, 100);

    const pwBin = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'playwright.cmd' : 'playwright');
    if (fs.existsSync(path.join(ROOT, 'node_modules', '@playwright', 'test'))) {
      fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(out, 'node_modules'), 'junction');
      const run = (base) => spawnAsync(pwBin, ['test', '-c', 'tests', '--reporter=json', '--workers=2'], { cwd: out, env: { ...process.env, QA_BASE_URL: base }, shell: process.platform === 'win32' });
      const before = JSON.parse((await run(buggy.url.replace(/\/$/, ''))).stdout).stats;
      assert.equal(before.expected, 0, 'every generated test fails while the bugs exist');
      assert.equal(before.unexpected, r.bugs.length);
      const after = JSON.parse((await run(fixed.url.replace(/\/$/, ''))).stdout).stats;
      assert.equal(after.unexpected, 0, 'every generated test passes once the bugs are fixed');
      assert.equal(after.expected, r.bugs.length);
    }
  } finally {
    buggy.s.close();
    fixed.s.close();
  }
});

test('read-only mode never clicks or submits', { skip: !chromium && 'playwright not installed', timeout: 120000 }, async () => {
  const buggy = await serve();
  let posts = 0;
  buggy.s.on('request', (req) => { if (req.method === 'POST') posts++; });
  try {
    const r = await runQa(buggy.url, { chromium, outDir: tmp(), maxPages: 20, mutations: false });
    assert.equal(posts, 0);
    assert.ok(!r.bugs.some((b) => ['xss', 'form-crash', 'click-error'].includes(b.type)));
    assert.ok(r.bugs.some((b) => b.type === 'broken-link'));
    assert.equal(r.options.allowMutations, false);
  } finally {
    buggy.s.close();
  }
});

test('CLI exit codes', { skip: !chromium && 'playwright not installed', timeout: 120000 }, async () => {
  const fixed = await serve({ fixed: true });
  try {
    const bin = path.join(ROOT, 'bin', 'qa-anything.js');
    const ok = await spawnAsync(process.execPath, [bin, fixed.url, '-o', tmp(), '--max-pages', '3'], {});
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Score 100\/100/);
    assert.equal(spawnSync(process.execPath, [bin], { encoding: 'utf8' }).status, 2);
  } finally {
    fixed.s.close();
  }
});

function findPython() {
  for (const cmd of ['python', 'python3']) {
    const res = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
    if (!res.error && res.status === 0 && /Python 3\./.test(`${res.stdout ?? ''}${res.stderr ?? ''}`)) {
      return cmd;
    }
  }
  return null;
}

const PYTHON = findPython();

test('Python JUnit XML & SARIF 2.1.0 exporter (--self-test)', { skip: !PYTHON && 'python3 not installed' }, () => {
  const exporter = path.join(ROOT, 'python', 'qa_exporter.py');
  const res = spawnSync(PYTHON, [exporter, '--self-test'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /qa_exporter self-test passed/);
});
