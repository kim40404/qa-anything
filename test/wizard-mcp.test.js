import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createBuggySite } from '../fixtures/buggy-site.mjs';
import {
  MCP_TOOLS,
  parseArgs,
  runWizard,
  startMcpServer,
  summarizeQaReport,
  exportSarifAndJunit,
} from '../dist/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'qa-anything.js');

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  chromium = null;
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qa-anything-wm-'));
}

function spawnWithStdin(cmd, args, stdinText, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(stdinText);
  });
}

function createFixtureReport(dir) {
  const reportDir = path.join(dir, 'qa-report');
  fs.mkdirSync(path.join(reportDir, 'tests'), { recursive: true });
  fs.writeFileSync(
    path.join(reportDir, 'tests', 'qa-anything.spec.ts'),
    [
      'import { test, expect } from "@playwright/test";',
      '',
      'test("bug-001: Reflected XSS: user input runs as HTML/JavaScript", async ({ page }) => {});',
      'test("bug-002: Form submit with 5,000-character input -> HTTP 500", async ({ page }) => {});',
      '',
    ].join('\n'),
    'utf8',
  );

  const fixture = {
    startUrl: 'http://127.0.0.1:3000/',
    origin: 'http://127.0.0.1:3000',
    startedAt: '2026-03-01T00:00:00.000Z',
    durationMs: 3250,
    options: {
      maxPages: 15,
      maxDepth: 3,
      allowMutations: true,
      mobile: true,
      checkExternal: false,
    },
    pages: [
      { url: 'http://127.0.0.1:3000/', depth: 0, from: null, status: 200, loadMs: 90, bugs: 1 },
      { url: 'http://127.0.0.1:3000/search', depth: 1, from: 'http://127.0.0.1:3000/', status: 200, loadMs: 110, bugs: 1 },
      { url: 'http://127.0.0.1:3000/clean', depth: 1, from: 'http://127.0.0.1:3000/', status: 200, loadMs: 45, bugs: 0 },
    ],
    score: 56,
    counts: { critical: 2, high: 1, medium: 2, low: 1 },
    bugs: [
      {
        id: 'bug-001',
        severity: 'critical',
        type: 'xss',
        title: 'Reflected XSS: user input runs as HTML/JavaScript',
        page: 'http://127.0.0.1:3000/search',
        detail: 'Form GET /search renders input without escaping',
        steps: ['Open http://127.0.0.1:3000/search', 'Submit XSS canary'],
        evidence: 'evidence/form-1-0-xss.png',
      },
      {
        id: 'bug-002',
        severity: 'critical',
        type: 'form-crash',
        title: 'Form submit with 5,000-character input -> HTTP 500',
        page: 'http://127.0.0.1:3000/contact',
        detail: 'POST /contact -> 500',
        steps: ['Open http://127.0.0.1:3000/contact', 'Submit 5000 chars'],
      },
      {
        id: 'bug-003',
        severity: 'high',
        type: 'console-error',
        title: 'Console error on load',
        page: 'http://127.0.0.1:3000/about',
        detail: 'Hydration mismatch warning',
        steps: ['Open http://127.0.0.1:3000/about'],
      },
      {
        id: 'bug-004',
        severity: 'medium',
        type: 'a11y-label',
        title: '1 form field(s) without a label',
        page: 'http://127.0.0.1:3000/contact',
        detail: '<input name="email">',
        steps: ['Open http://127.0.0.1:3000/contact'],
      },
      {
        id: 'bug-005',
        severity: 'medium',
        type: 'mobile-overflow',
        title: 'Horizontal scroll on mobile (620px wide at 390px)',
        page: 'http://127.0.0.1:3000/pricing',
        detail: 'scrollWidth 620 > 390',
        steps: ['Open http://127.0.0.1:3000/pricing at 390x844'],
      },
      {
        id: 'bug-006',
        severity: 'low',
        type: 'seo-h1',
        title: '2 <h1> headings (expected 1)',
        page: 'http://127.0.0.1:3000/pricing',
        detail: '2 h1 elements',
        steps: ['Open http://127.0.0.1:3000/pricing'],
      },
    ],
  };

  const reportPath = path.join(reportDir, 'report.json');
  fs.writeFileSync(reportPath, JSON.stringify(fixture, null, 2) + '\n', 'utf8');
  return { reportDir, reportPath };
}

test('public exports & --no-fuzz CLI parsing', () => {
  assert.equal(typeof runWizard, 'function');
  assert.equal(typeof exportSarifAndJunit, 'function');
  assert.equal(typeof startMcpServer, 'function');
  assert.equal(typeof summarizeQaReport, 'function');
  assert.equal(MCP_TOOLS.length, 2);
  assert.deepEqual(
    parseArgs(['https://staging.example.com', '--no-fuzz', '--max-pages', '3']),
    { _: ['https://staging.example.com'], fuzz: false, maxPages: '3' },
  );
});

test('qa-anything mcp stdio JSON-RPC 2.0 server (initialize, notifications/initialized, ping, tools/list, tools/call)', async () => {
  const tempDir = makeTempDir();
  try {
    const { reportPath } = createFixtureReport(tempDir);
    const messages = [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'unit-test-client', version: '1.0.0' },
        },
      },
      {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'ping',
      },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/list',
      },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'qa_anything_summarize_report',
          arguments: { reportPath },
        },
      },
    ];

    const stdinPayload = messages.map((m) => JSON.stringify(m)).join('\n') + '\n';
    const { status, stdout, stderr } = await spawnWithStdin(process.execPath, [BIN, 'mcp'], stdinPayload);
    assert.equal(status, 0, stderr);

    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    // notifications/initialized must NOT emit a response, so exactly 4 responses for ids 1..4
    assert.equal(lines.length, 4, `Unexpected stdout lines: ${stdout}`);
    const responses = lines.map((line) => JSON.parse(line));
    for (const r of responses) {
      assert.equal(r.jsonrpc, '2.0');
    }

    // 1. initialize
    assert.equal(responses[0].id, 1);
    assert.equal(responses[0].result.protocolVersion, '2024-11-05');
    assert.equal(responses[0].result.serverInfo.name, 'qa-anything');
    assert.equal(responses[0].result.serverInfo.version, '0.1.2');
    assert.ok(responses[0].result.capabilities.tools);

    // 2. ping
    assert.equal(responses[1].id, 2);
    assert.deepEqual(responses[1].result, {});

    // 3. tools/list
    assert.equal(responses[2].id, 3);
    const toolNames = responses[2].result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, ['qa_anything_audit_url', 'qa_anything_summarize_report']);

    // 4. tools/call -> qa_anything_summarize_report
    assert.equal(responses[3].id, 4);
    assert.equal(responses[3].result.isError, false);
    const summary = JSON.parse(responses[3].result.content[0].text);
    assert.equal(summary.score, 56);
    assert.equal(summary.totalBugs, 6);
    assert.equal(summary.bySeverity.critical.length, 2);
    assert.equal(summary.bySeverity.high.length, 1);
    assert.equal(summary.bySeverity.medium.length, 2);
    assert.equal(summary.bySeverity.low.length, 1);
    assert.equal(summary.byDimension.security.length, 1);
    assert.equal(summary.byDimension.crashes.length, 1);
    assert.equal(summary.byDimension.console.length, 1);
    assert.equal(summary.byDimension.accessibility.length, 1);
    assert.equal(summary.byDimension.layout.length, 1);
    assert.equal(summary.byDimension.seo_performance.length, 1);
    assert.match(summary.byDimension.security[0].fixHint, /Escape user input/i);
    assert.match(summary.byDimension.security[0].replayCommand, /bug-001/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('startMcpServer negotiates 2025-06-18 and handles unknown methods/tools cleanly', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let rawOut = '';
  output.setEncoding('utf8');
  output.on('data', (chunk) => {
    rawOut += chunk;
  });

  const serverPromise = startMcpServer({ input, output });
  input.write(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 'init-2025',
      method: 'initialize',
      params: { protocolVersion: '2025-06-18' },
    }) + '\n',
  );
  input.write(JSON.stringify({ jsonrpc: '2.0', id: 'bad-method', method: 'resources/list' }) + '\n');
  input.write(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 'bad-tool',
      method: 'tools/call',
      params: { name: 'nonexistent_tool', arguments: {} },
    }) + '\n',
  );
  input.end();
  await serverPromise;

  const parsed = rawOut
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].result.protocolVersion, '2025-06-18');
  assert.equal(parsed[1].error.code, -32601);
  assert.equal(parsed[2].error.code, -32602);
});

test(
  'MCP qa_anything_audit_url runs live audit and generates spec file',
  { skip: !chromium && 'playwright not installed', timeout: 120000 },
  async () => {
    const server = createBuggySite({ fixed: true });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const tempDir = makeTempDir();
    try {
      const outDir = path.join(tempDir, 'mcp-out');
      const input = new PassThrough();
      const output = new PassThrough();
      let rawOut = '';
      output.setEncoding('utf8');
      output.on('data', (c) => {
        rawOut += c;
      });

      const serverPromise = startMcpServer({ input, output, chromium });
      input.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 99,
          method: 'tools/call',
          params: {
            name: 'qa_anything_audit_url',
            arguments: { url, outDir, maxPages: 3, fuzz: false },
          },
        }) + '\n',
      );
      await serverPromise;

      const resp = JSON.parse(rawOut.trim());
      assert.equal(resp.id, 99);
      assert.equal(resp.result.isError, false);
      const data = JSON.parse(resp.result.content[0].text);
      assert.equal(data.score, 100);
      assert.equal(data.totalBugs, 0);
      assert.ok(fs.existsSync(data.specFilePath));
      assert.ok(fs.existsSync(data.reportJsonPath));
    } finally {
      server.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  },
);

test('qa-anything wizard exports SARIF 2.1.0 & JUnit XML via piped stdin (option 4)', async () => {
  const tempDir = makeTempDir();
  try {
    const { reportDir, reportPath } = createFixtureReport(tempDir);
    const { status, stdout, stderr } = await spawnWithStdin(
      process.execPath,
      [BIN, 'wizard'],
      `4\n${reportPath}\n`,
    );
    assert.equal(status, 0, stderr || stdout);
    assert.match(stdout, /1\) Full adversarial QA crawl \+ form fuzzing/);
    assert.match(stdout, /2\) Safe read-only QA audit on a staging\/public URL \(--no-fuzz\)/);
    assert.match(stdout, /3\) Quick smoke check \(top 3 pages, fast feedback\)/);
    assert.match(stdout, /4\) Export existing qa-report\/report\.json to GitHub SARIF 2\.1\.0 & JUnit XML/);
    assert.match(stdout, /Exported QA report/);

    const sarifPath = path.join(reportDir, 'qa-anything.sarif');
    const junitPath = path.join(reportDir, 'junit.xml');
    assert.ok(fs.existsSync(sarifPath), 'qa-anything.sarif must be created');
    assert.ok(fs.existsSync(junitPath), 'junit.xml must be created');

    const sarif = JSON.parse(fs.readFileSync(sarifPath, 'utf8'));
    assert.equal(sarif.version, '2.1.0');
    assert.equal(sarif.runs[0].tool.driver.name, 'qa-anything');
    assert.equal(sarif.runs[0].results.length, 6);
    assert.equal(sarif.runs[0].results[0].ruleId, 'xss');
    assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 3);

    const junit = fs.readFileSync(junitPath, 'utf8');
    assert.match(junit, /<testsuites name="qa-anything" tests="7" failures="6"/);
    assert.match(junit, /clean-route: http:\/\/127\.0\.0\.1:3000\/clean/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('runWizard routes options 1, 2, 3 and rejects invalid selections', async () => {
  async function invokeWizard(lines) {
    const input = new PassThrough();
    const output = new PassThrough();
    let capturedArgs = null;
    let text = '';
    output.setEncoding('utf8');
    output.on('data', (c) => {
      text += c;
    });
    input.end(lines.join('\n') + '\n');
    const code = await runWizard({
      input,
      output,
      runCli: async (argv) => {
        capturedArgs = argv;
        return 0;
      },
    });
    return { code, capturedArgs, text };
  }

  // Option 1 with default prompts
  const opt1 = await invokeWizard(['', '', '']);
  assert.equal(opt1.code, 0);
  assert.deepEqual(opt1.capturedArgs, ['http://localhost:3000', '-o', 'qa-report']);

  // Option 2 (--no-fuzz)
  const opt2 = await invokeWizard(['2', 'https://staging.example.com', 'custom-out']);
  assert.equal(opt2.code, 0);
  assert.deepEqual(opt2.capturedArgs, ['https://staging.example.com', '-o', 'custom-out', '--no-fuzz']);

  // Option 3 (quick smoke check: top 3 pages)
  const opt3 = await invokeWizard(['3', 'http://localhost:5173', 'smoke-report']);
  assert.equal(opt3.code, 0);
  assert.deepEqual(opt3.capturedArgs, ['http://localhost:5173', '-o', 'smoke-report', '--max-pages', '3', '--depth', '1']);

  // Invalid option
  const bad = await invokeWizard(['9']);
  assert.equal(bad.code, 2);
  assert.equal(bad.capturedArgs, null);
});
