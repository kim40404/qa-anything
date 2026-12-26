import fs from 'node:fs';
import path from 'node:path';
import type { BrowserType } from 'playwright';
import { runQa, type BugCategory, type BugFinding, type BugSeverity, type QaReport, type SeverityCounts } from './qa.js';
import { FIX_HINTS, writeReports } from './report.js';
import { writeTests } from './tests.js';

export type QualityDimension =
  | 'security'
  | 'crashes'
  | 'resources'
  | 'console'
  | 'accessibility'
  | 'layout'
  | 'seo_performance';

export interface SummarizedBug {
  id: string;
  severity: BugSeverity;
  type: BugCategory;
  dimension: QualityDimension;
  title: string;
  page: string;
  detail: string;
  steps: string[];
  fixHint: string | null;
  evidence: string | null;
  replayCommand: string;
}

export interface QaReportSummary {
  reportPath: string;
  specFilePath: string;
  origin: string;
  startUrl: string;
  score: number;
  pagesCrawled: number;
  durationMs: number;
  totalBugs: number;
  counts: SeverityCounts;
  bySeverity: Record<BugSeverity, SummarizedBug[]>;
  byDimension: Record<QualityDimension, SummarizedBug[]>;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServerOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  chromium?: BrowserType;
}

interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const SUPPORTED_PROTOCOLS = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);
const SEVERITY_ORDER: readonly BugSeverity[] = ['critical', 'high', 'medium', 'low'];

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'qa_anything_audit_url',
    description:
      'Crawl a web application URL with headless Playwright Chromium, optionally fuzz forms and click safe buttons, detect bugs across 7 quality dimensions, write evidence reports, and synthesize Playwright regression tests (.spec.ts).',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Target URL to audit (e.g. http://localhost:3000 or https://staging.example.com).',
        },
        outDir: {
          type: 'string',
          description: 'Output directory for report.json, index.html, screenshots, and Playwright tests (default: qa-report).',
        },
        maxPages: {
          type: 'number',
          description: 'Maximum number of same-origin pages to crawl (default: 15).',
        },
        fuzz: {
          type: 'boolean',
          description:
            'Enable interactive button clicking and noValidate form fuzzing. Omit for automatic origin guard (enabled on localhost, read-only on remote URLs).',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'qa_anything_summarize_report',
    description:
      'Read an existing qa-anything report.json and return a structured bug list grouped by severity and the 7 quality dimensions with reproduction steps, fix hints, and single-bug Playwright replay commands.',
    inputSchema: {
      type: 'object',
      properties: {
        reportPath: {
          type: 'string',
          description: 'Path to qa-anything report.json (default: qa-report/report.json).',
        },
      },
      additionalProperties: false,
    },
  },
];

/**
 * Map a `BugCategory` to one of the 7 orthogonal quality dimensions.
 */
export function categorizeDimension(type: BugCategory): QualityDimension {
  switch (type) {
    case 'xss':
    case 'error-leak':
      return 'security';
    case 'page-error':
    case 'click-error':
    case 'click-http-error':
    case 'form-crash':
    case 'form-js-error':
      return 'crashes';
    case 'page-unreachable':
    case 'broken-link':
    case 'broken-image':
    case 'http-error':
    case 'request-failed':
    case 'missing-favicon':
      return 'resources';
    case 'console-error':
    case 'click-console-error':
      return 'console';
    case 'a11y-img-alt':
    case 'a11y-label':
    case 'a11y-button-name':
    case 'a11y-link-name':
    case 'a11y-lang':
    case 'duplicate-id':
      return 'accessibility';
    case 'layout-overflow':
    case 'mobile-overflow':
      return 'layout';
    case 'seo-title':
    case 'seo-h1':
    case 'seo-description':
    case 'slow-page':
      return 'seo_performance';
    default:
      return 'resources';
  }
}

function toSummarizedBug(bug: BugFinding, testsDir: string): SummarizedBug {
  return {
    id: bug.id,
    severity: bug.severity,
    type: bug.type,
    dimension: categorizeDimension(bug.type),
    title: bug.title,
    page: bug.page,
    detail: bug.detail,
    steps: Array.isArray(bug.steps) ? bug.steps : [],
    fixHint: FIX_HINTS[bug.type] ?? null,
    evidence: bug.evidence ?? null,
    replayCommand: `npx playwright test -c ${testsDir} -g "${bug.id}"`,
  };
}

/**
 * Summarize a `QaReport` file grouped by severity and the 7 quality dimensions.
 */
export function summarizeQaReport(reportPath = 'qa-report/report.json'): QaReportSummary {
  const resolvedPath = path.resolve(reportPath);
  if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
    throw new Error(`Report not found at ${resolvedPath}`);
  }
  const report = JSON.parse(fs.readFileSync(resolvedPath, 'utf8')) as QaReport;
  const reportDir = path.dirname(resolvedPath);
  const testsDir = path.join(reportDir, 'tests');
  const specFilePath = path.join(testsDir, 'qa-anything.spec.ts');

  const bySeverity: Record<BugSeverity, SummarizedBug[]> = {
    critical: [],
    high: [],
    medium: [],
    low: [],
  };
  const byDimension: Record<QualityDimension, SummarizedBug[]> = {
    security: [],
    crashes: [],
    resources: [],
    console: [],
    accessibility: [],
    layout: [],
    seo_performance: [],
  };

  const bugs = Array.isArray(report.bugs) ? report.bugs : [];
  const sorted = bugs
    .slice()
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));

  for (const bug of sorted) {
    const item = toSummarizedBug(bug, testsDir);
    if (item.severity in bySeverity) {
      bySeverity[item.severity].push(item);
    }
    byDimension[item.dimension].push(item);
  }

  return {
    reportPath: resolvedPath,
    specFilePath,
    origin: report.origin,
    startUrl: report.startUrl,
    score: report.score,
    pagesCrawled: Array.isArray(report.pages) ? report.pages.length : 0,
    durationMs: report.durationMs ?? 0,
    totalBugs: bugs.length,
    counts: report.counts ?? {
      critical: bySeverity.critical.length,
      high: bySeverity.high.length,
      medium: bySeverity.medium.length,
      low: bySeverity.low.length,
    },
    bySeverity,
    byDimension,
  };
}

async function handleAuditUrl(
  args: Record<string, unknown>,
  providedChromium?: BrowserType,
): Promise<Record<string, unknown>> {
  const rawUrl = typeof args.url === 'string' ? args.url.trim() : '';
  if (!rawUrl) {
    throw new Error('Missing required "url" string parameter.');
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(/^https?:\/\//.test(rawUrl) ? rawUrl : `http://${rawUrl}`);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  const outDir = path.resolve(typeof args.outDir === 'string' && args.outDir.trim() ? args.outDir.trim() : 'qa-report');
  const maxPages =
    typeof args.maxPages === 'number' && Number.isFinite(args.maxPages) && args.maxPages > 0
      ? Math.floor(args.maxPages)
      : 15;
  const mutations = typeof args.fuzz === 'boolean' ? args.fuzz : null;

  const report = await runQa(parsedUrl.href, {
    chromium: providedChromium,
    outDir,
    maxPages,
    mutations,
    log: (m) => process.stderr.write(`[qa-anything mcp] ${m}\n`),
  });
  writeReports(outDir, report);
  const testsDir = writeTests(outDir, report);
  const specFilePath = path.join(testsDir, 'qa-anything.spec.ts');

  const topFindings = report.bugs
    .slice()
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
    .slice(0, 25)
    .map((b) => toSummarizedBug(b, testsDir));

  return {
    origin: report.origin,
    startUrl: report.startUrl,
    score: report.score,
    pagesCrawled: report.pages.length,
    durationMs: report.durationMs,
    totalBugs: report.bugs.length,
    counts: report.counts,
    topFindings,
    reportJsonPath: path.join(outDir, 'report.json'),
    markdownReportPath: path.join(outDir, 'report.md'),
    htmlReportPath: path.join(outDir, 'index.html'),
    specFilePath,
    playwrightCommand: `npx playwright test -c ${testsDir}`,
  };
}

/**
 * Start the zero-dependency JSON-RPC 2.0 newline-delimited stdio MCP server.
 */
export async function startMcpServer(opts: McpServerOptions = {}): Promise<void> {
  const input = opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;

  const send = (payload: Record<string, unknown>): void => {
    output.write(JSON.stringify(payload) + '\n');
  };

  const handleLine = async (line: string): Promise<void> => {
    let msg: JsonRpcRequest;
    try {
      msg = JSON.parse(line) as JsonRpcRequest;
    } catch {
      send({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      });
      return;
    }

    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      send({
        jsonrpc: '2.0',
        id: msg && typeof msg === 'object' && 'id' in msg ? (msg.id ?? null) : null,
        error: { code: -32600, message: 'Invalid Request' },
      });
      return;
    }

    const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
    const id = msg.id ?? null;
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};

    // Notifications (e.g. notifications/initialized) must never emit a JSON-RPC response.
    if (!hasId) {
      return;
    }

    switch (msg.method) {
      case 'initialize': {
        const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        const protocolVersion = SUPPORTED_PROTOCOLS.has(requested) ? requested : '2025-06-18';
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: {
              tools: {
                listChanged: false,
              },
            },
            serverInfo: {
              name: 'qa-anything',
              version: '0.1.2',
            },
          },
        });
        return;
      }

      case 'ping': {
        send({ jsonrpc: '2.0', id, result: {} });
        return;
      }

      case 'tools/list': {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            tools: MCP_TOOLS,
          },
        });
        return;
      }

      case 'tools/call': {
        const toolName = typeof params.name === 'string' ? params.name : '';
        const toolArgs =
          params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {};

        if (toolName !== 'qa_anything_audit_url' && toolName !== 'qa_anything_summarize_report') {
          send({
            jsonrpc: '2.0',
            id,
            error: {
              code: -32602,
              message: `Unknown tool: ${toolName}`,
            },
          });
          return;
        }

        try {
          const payload =
            toolName === 'qa_anything_audit_url'
              ? await handleAuditUrl(toolArgs, opts.chromium)
              : summarizeQaReport(typeof toolArgs.reportPath === 'string' ? toolArgs.reportPath : undefined);
          send({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(payload, null, 2),
                },
              ],
              isError: false,
            },
          });
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          send({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({ error: errMsg }, null, 2),
                },
              ],
              isError: true,
            },
          });
        }
        return;
      }

      default: {
        send({
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: `Method not found: ${msg.method}`,
          },
        });
        return;
      }
    }
  };

  let buffer = '';
  let chain: Promise<void> = Promise.resolve();
  input.setEncoding('utf8');

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const rem = buffer.trim();
      buffer = '';
      if (rem) {
        chain = chain.then(() => handleLine(rem));
      }
      chain.then(resolve, resolve);
    };

    input.on('data', (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const raw = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!raw) continue;
        chain = chain.then(() => handleLine(raw));
      }
    });
    input.on('end', finish);
    input.on('close', finish);
    input.on('error', finish);
  });
}
