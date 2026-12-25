export {
  runQa,
  isLocalHost,
  normalizeUrl,
  SEVERITY,
  PAYLOADS,
  type BugSeverity,
  type BugCategory,
  type ReproStep,
  type A11yCheckKind,
  type SeoCheckKind,
  type FuzzPayloadId,
  type FuzzPayload,
  type FilledFormField,
  type BugTestSpec,
  type BugFinding,
  type CrawledPage,
  type QaOptions,
  type ResolvedQaOptions,
  type SeverityCounts,
  type QaReport,
} from './qa.js';

export {
  auditPage,
  pageAudit,
  ERROR_TEXT,
  type AuditedLink,
  type AuditedFormField,
  type AuditedForm,
  type AuditedButton,
  type PageAuditResult,
} from './audit.js';

export { writeQaReport, writeReports, renderMarkdown, renderHtml, FIX_HINTS } from './report.js';

export { generatePlaywrightTests, writeTests, renderSpec, renderConfig } from './tests.js';

export { main, parseArgs, type ParsedCliArgs } from './cli.js';
