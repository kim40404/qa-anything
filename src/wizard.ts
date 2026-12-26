import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { BugCategory, BugFinding, BugSeverity, QaReport } from './qa.js';
import { FIX_HINTS } from './report.js';

export interface ExportedArtifacts {
  report: QaReport;
  junitPath: string;
  sarifPath: string;
}

export interface WizardOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  runCli?: (argv: string[]) => Promise<number>;
}

const SARIF_LEVEL: Record<BugSeverity, 'error' | 'warning' | 'note'> = {
  critical: 'error',
  high: 'error',
  medium: 'warning',
  low: 'note',
};

const SECURITY_SEVERITY: Record<BugSeverity, string> = {
  critical: '9.5',
  high: '7.5',
  medium: '5.0',
  low: '2.5',
};

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function locateSpecLine(reportDir: string | null, bugId: string): { uri: string; startLine: number } {
  const baseName = reportDir ? path.basename(reportDir) || 'qa-report' : 'qa-report';
  const uri = `${baseName}/tests/qa-anything.spec.ts`;
  if (reportDir) {
    const specFile = path.join(reportDir, 'tests', 'qa-anything.spec.ts');
    if (fs.existsSync(specFile)) {
      const needle = `test("${bugId}:`;
      const lines = fs.readFileSync(specFile, 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(needle)) {
          return { uri, startLine: i + 1 };
        }
      }
    }
  }
  return { uri, startLine: 1 };
}

/**
 * Build a standard JUnit XML `<testsuites>` document from a `QaReport`.
 */
export function buildJunitXml(report: QaReport): string {
  const bugs = Array.isArray(report.bugs) ? report.bugs : [];
  const pages = Array.isArray(report.pages) ? report.pages : [];
  const cleanPages = pages.filter((p) => (p.bugs ?? 0) === 0);
  const totalTests = bugs.length + cleanPages.length;
  const duration = ((report.durationMs ?? 0) / 1000).toFixed(3);
  const origin = report.origin || report.startUrl || 'unknown';
  const counts = report.counts ?? { critical: 0, high: 0, medium: 0, low: 0 };

  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<testsuites name="qa-anything" tests="${totalTests}" failures="${bugs.length}" errors="0" time="${duration}">`,
    `  <testsuite name="${escapeXml(`qa-anything (${origin})`)}" tests="${totalTests}" failures="${bugs.length}" errors="0" skipped="0" time="${duration}" timestamp="${escapeXml(report.startedAt ?? '')}">`,
    '    <properties>',
    `      <property name="origin" value="${escapeXml(origin)}" />`,
    `      <property name="score" value="${escapeXml(report.score ?? 0)}" />`,
    `      <property name="pages_crawled" value="${escapeXml(pages.length)}" />`,
    `      <property name="critical" value="${escapeXml(counts.critical ?? 0)}" />`,
    `      <property name="high" value="${escapeXml(counts.high ?? 0)}" />`,
    `      <property name="medium" value="${escapeXml(counts.medium ?? 0)}" />`,
    `      <property name="low" value="${escapeXml(counts.low ?? 0)}" />`,
    '    </properties>',
  ];

  for (const bug of bugs) {
    const bugId = bug.id || 'bug';
    const bugType = bug.type || 'unknown';
    const severity = bug.severity || 'medium';
    const title = bug.title || 'QA Finding';
    const pageUrl = bug.page || origin;
    const detailLines = [
      `Severity: ${severity.toUpperCase()}`,
      `Category: ${bugType}`,
      `Page:     ${pageUrl}`,
      `Detail:   ${bug.detail ?? ''}`,
    ];
    if (Array.isArray(bug.steps) && bug.steps.length > 0) {
      detailLines.push('Steps:\n' + bug.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n'));
    }
    if (bug.evidence) {
      detailLines.push(`Evidence: ${bug.evidence}`);
    }
    lines.push(
      `    <testcase name="${escapeXml(`${bugId}: ${title}`)}" classname="${escapeXml(`qa-anything.${bugType}`)}" time="0.000">`,
      `      <failure type="${escapeXml(`${severity}:${bugType}`)}" message="${escapeXml(`[${severity.toUpperCase()}] ${title} (${pageUrl})`)}">${escapeXml(detailLines.join('\n'))}</failure>`,
      '    </testcase>',
    );
  }

  for (const page of cleanPages) {
    const loadSec = ((page.loadMs ?? 0) / 1000).toFixed(3);
    lines.push(
      `    <testcase name="${escapeXml(`clean-route: ${page.url || origin}`)}" classname="qa-anything.page" time="${loadSec}" />`,
    );
  }

  lines.push('  </testsuite>', '</testsuites>', '');
  return lines.join('\n');
}

/**
 * Build an OASIS SARIF 2.1.0 JSON object from a `QaReport`.
 */
export function buildSarif(report: QaReport, reportDir: string | null = null): Record<string, unknown> {
  const rulesById = new Map<string, Record<string, unknown>>();
  const results: Array<Record<string, unknown>> = [];
  const bugs: BugFinding[] = Array.isArray(report.bugs) ? report.bugs : [];

  for (const bug of bugs) {
    const ruleId = String(bug.type || 'qa-finding');
    const severity: BugSeverity = bug.severity in SARIF_LEVEL ? bug.severity : 'medium';
    const level = SARIF_LEVEL[severity];
    const title = String(bug.title || ruleId);
    const detail = String(bug.detail || '');
    const pageUrl = String(bug.page || report.origin || '');
    const bugId = String(bug.id || 'bug');

    if (!rulesById.has(ruleId)) {
      const helpText =
        FIX_HINTS[ruleId as BugCategory] ??
        `Remediate ${ruleId} finding and verify with the generated Playwright spec.`;
      const domain = ruleId.startsWith('a11y-')
        ? 'accessibility'
        : ['xss', 'error-leak', 'form-crash'].includes(ruleId)
          ? 'security'
          : 'reliability';
      rulesById.set(ruleId, {
        id: ruleId,
        name: ruleId
          .split('-')
          .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : ''))
          .join(''),
        shortDescription: { text: title },
        help: { text: helpText, markdown: `**Remediation:** ${helpText}` },
        defaultConfiguration: { level },
        properties: {
          tags: ['qa-anything', domain, severity],
          'security-severity': SECURITY_SEVERITY[severity],
        },
      });
    }

    const { uri, startLine } = locateSpecLine(reportDir, bugId);
    const digest = crypto.createHash('sha256').update(`${ruleId}|${pageUrl}|${title}`).digest('hex').slice(0, 32);
    const stepsMd = Array.isArray(bug.steps) ? bug.steps.map((s, i) => `${i + 1}. ${s}`).join('\n') : '';

    results.push({
      ruleId,
      level,
      message: {
        text: `${title} on ${pageUrl} — ${detail}`,
        markdown: `**${title}** on \`${pageUrl}\`\n\n\`${detail}\`\n\n${stepsMd}`.trim(),
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri },
            region: { startLine },
          },
          logicalLocations: [{ name: pageUrl, kind: 'route', fullyQualifiedName: pageUrl }],
        },
      ],
      partialFingerprints: { primaryLocationLineHash: digest },
      properties: {
        bugId,
        severity,
        pageUrl,
        evidence: bug.evidence ?? null,
      },
    });
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'qa-anything',
            version: '0.1.2',
            informationUri: 'https://github.com/kim40404/qa-anything',
            rules: [...rulesById.values()],
          },
        },
        results,
      },
    ],
  };
}

/**
 * Convert an existing `report.json` file into `junit.xml` and `qa-anything.sarif`.
 */
export function exportSarifAndJunit(reportPath: string, outDir?: string): ExportedArtifacts {
  const resolvedInput = path.resolve(reportPath);
  if (!fs.existsSync(resolvedInput) || !fs.statSync(resolvedInput).isFile()) {
    throw new Error(`Report file not found: ${resolvedInput}`);
  }
  const report = JSON.parse(fs.readFileSync(resolvedInput, 'utf8')) as QaReport;
  const targetDir = path.resolve(outDir ?? path.dirname(resolvedInput));
  fs.mkdirSync(targetDir, { recursive: true });
  const junitPath = path.join(targetDir, 'junit.xml');
  const sarifPath = path.join(targetDir, 'qa-anything.sarif');
  fs.writeFileSync(junitPath, buildJunitXml(report), 'utf8');
  fs.writeFileSync(sarifPath, JSON.stringify(buildSarif(report, path.dirname(resolvedInput)), null, 2) + '\n', 'utf8');
  return { report, junitPath, sarifPath };
}

function createPrompter(input: NodeJS.ReadableStream, output: NodeJS.WritableStream) {
  const isTTY = Boolean((input as { isTTY?: boolean }).isTTY && (output as { isTTY?: boolean }).isTTY);
  if (isTTY) {
    const rl = createInterface({ input, output, terminal: true });
    return {
      async ask(prompt: string): Promise<string> {
        return (await rl.question(prompt)).trim();
      },
      close(): void {
        rl.close();
      },
    };
  }

  // Piped stdin mode: buffer lines immediately via node:readline/promises so multi-line piped input never drops lines on early EOF.
  const rl = createInterface({ input, output, terminal: false });
  const buffered: string[] = [];
  const waiters: Array<(line: string) => void> = [];
  let closed = false;

  rl.on('line', (line) => {
    const next = waiters.shift();
    if (next) next(line);
    else buffered.push(line);
  });
  rl.on('close', () => {
    closed = true;
    while (waiters.length > 0) {
      const next = waiters.shift();
      if (next) next('');
    }
  });

  return {
    async ask(prompt: string): Promise<string> {
      output.write(prompt);
      if (buffered.length > 0) {
        return (buffered.shift() ?? '').trim();
      }
      if (closed) return '';
      const line = await new Promise<string>((resolve) => {
        waiters.push(resolve);
      });
      return line.trim();
    },
    close(): void {
      rl.close();
    },
  };
}

const WIZARD_BANNER = `
qa-anything — Interactive Guided Wizard (for Vibe Coders & Prompt Engineers)

  1) Full adversarial QA crawl + form fuzzing on local app (e.g. http://localhost:3000)
  2) Safe read-only QA audit on a staging/public URL (--no-fuzz)
  3) Quick smoke check (top 3 pages, fast feedback)
  4) Export existing qa-report/report.json to GitHub SARIF 2.1.0 & JUnit XML

`;

/**
 * Run the interactive guided CLI wizard using `node:readline/promises`.
 */
export async function runWizard(opts: WizardOptions = {}): Promise<number> {
  const input = opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;
  const prompter = createPrompter(input, output);

  try {
    output.write(WIZARD_BANNER);
    const choice = (await prompter.ask('Select an option [1-4] (default: 1): ')) || '1';

    if (choice === '4') {
      const reportPath =
        (await prompter.ask('Path to existing report.json (default: qa-report/report.json): ')) ||
        'qa-report/report.json';
      try {
        const { report, junitPath, sarifPath } = exportSarifAndJunit(reportPath);
        output.write(
          `\n✔ Exported QA report (${report.score}/100 · ${report.bugs.length} bugs):\n  SARIF 2.1.0: ${sarifPath}\n  JUnit XML:   ${junitPath}\n`,
        );
        return 0;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        output.write(`✖ ${msg}\n`);
        return 2;
      }
    }

    if (choice !== '1' && choice !== '2' && choice !== '3') {
      output.write(`✖ Invalid selection: ${choice}. Please choose 1, 2, 3, or 4.\n`);
      return 2;
    }

    const defaultUrl = choice === '2' ? 'https://example.com' : 'http://localhost:3000';
    const targetUrl = (await prompter.ask(`Target URL (default: ${defaultUrl}): `)) || defaultUrl;
    const outDir = (await prompter.ask('Output folder (default: qa-report): ')) || 'qa-report';

    let cliArgs: string[];
    if (choice === '1') {
      cliArgs = [targetUrl, '-o', outDir];
    } else if (choice === '2') {
      cliArgs = [targetUrl, '-o', outDir, '--no-fuzz'];
    } else {
      cliArgs = [targetUrl, '-o', outDir, '--max-pages', '3', '--depth', '1'];
    }

    prompter.close();

    if (opts.runCli) {
      return await opts.runCli(cliArgs);
    }
    const { main } = await import('./cli.js');
    return await main(cliArgs);
  } finally {
    prompter.close();
  }
}
