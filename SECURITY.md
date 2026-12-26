# Security Policy

## Supported Versions

Security fixes and vulnerability patches are actively provided for the latest `0.1.x` release line:

| Version | Supported |
|---|---|
| `0.1.x` | :white_check_mark: Supported |
| `< 0.1.0` | :x: Unsupported |

## Reporting a Vulnerability

**Please do not report undisclosed security vulnerabilities through public GitHub issues or pull requests.**

Instead, report vulnerabilities privately through GitHub Security Advisories:

- **Private Advisory Submission:** https://github.com/kim40404/qa-anything/security/advisories/new

### What to Include

1. Affected component (`src/qa.ts` origin mutation guard, `src/mcp-server.ts` stdio MCP server, HTML/SARIF report rendering, CLI/wizard, or GitHub Action).
2. Minimal reproduction steps, proof-of-concept payload, or target configuration.
3. Expected vs. observed security impact.

### Response & Disclosure SLA

- **Initial Acknowledgment:** Within **48 hours** of submission.
- **Triage & Assessment:** Within **5 business days**, including severity classification and remediation plan.
- **Patch & Coordinated Disclosure:** Fixes are released in a patch version as quickly as possible, with credit to the reporter in the advisory and release notes (unless anonymity is requested).

## Security Design Invariants

- **Remote Read-Only Guard (`isLocalHost`)**: Non-local targets default to strict read-only crawling (zero button clicks, zero form submissions, zero `POST` payloads) unless `--allow-mutations` is explicitly passed.
- **Inert Canary Fuzzing**: Reflected-XSS verification only sets an in-tab DOM property (`window.__qaXss = 1`) in an isolated, immediately-closed Playwright page and never contacts external hosts or exfiltrates cookies/tokens.
- **Strict Stdio MCP Framing**: `qa-anything mcp` writes strictly newline-delimited JSON-RPC 2.0 messages to `stdout` and enforces same-origin crawl boundaries.
