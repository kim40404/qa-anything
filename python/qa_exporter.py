#!/usr/bin/env python3
"""Zero-dependency JUnit XML and SARIF 2.1.0 exporter for qa-anything reports."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Mapping, Sequence

SEVERITY_RANK: dict[str, int] = {"critical": 4, "high": 3, "medium": 2, "low": 1}
SARIF_LEVEL: dict[str, str] = {"critical": "error", "high": "error", "medium": "warning", "low": "note"}
SECURITY_SEVERITY: dict[str, str] = {"critical": "9.5", "high": "7.5", "medium": "5.0", "low": "2.5"}
RULE_HELP: dict[str, str] = {
    "xss": "Escape untrusted input before rendering HTML and enforce a strict Content-Security-Policy.",
    "form-crash": "Validate input length/types server-side, parameterize queries, and return 4xx instead of 5xx.",
    "error-leak": "Suppress raw stack traces and SQL diagnostics in HTTP responses; log them server-side.",
    "click-error": "Guard interactive click handlers against null/undefined state and unhandled rejections.",
    "http-error": "Ensure background API calls succeed or degrade gracefully with user-visible handling.",
    "broken-link": "Repair or remove dead anchor targets returning HTTP 4xx/5xx responses.",
    "broken-image": "Ensure image assets resolve with HTTP 200 and decode to non-zero natural dimensions.",
    "a11y-label": "Associate every form input with a <label for>, wrapping <label>, or aria-label attribute.",
    "a11y-img-alt": 'Provide descriptive alt text for informative images or alt="" for decorative visuals.',
}


def _locate_spec_line(report_dir: Path | None, bug_id: str) -> tuple[str, int]:
    rel_dir = report_dir.name if report_dir and report_dir.name else "qa-report"
    uri = f"{rel_dir}/tests/qa-anything.spec.ts"
    if report_dir is not None and (report_dir / "tests" / "qa-anything.spec.ts").is_file():
        needle = f'test("{bug_id}:'
        lines = (report_dir / "tests" / "qa-anything.spec.ts").read_text(encoding="utf-8").splitlines()
        for idx, line in enumerate(lines, start=1):
            if needle in line:
                return uri, idx
    return uri, 1


def build_junit_xml(report: Mapping[str, Any]) -> str:
    bugs: list[Mapping[str, Any]] = list(report.get("bugs", []))
    pages: list[Mapping[str, Any]] = list(report.get("pages", []))
    clean_pages = [p for p in pages if int(p.get("bugs", 0)) == 0]
    total_tests = len(bugs) + len(clean_pages)
    duration = f"{float(report.get('durationMs', 0)) / 1000.0:.3f}"
    origin = str(report.get("origin", report.get("startUrl", "unknown")))

    suites = ET.Element(
        "testsuites", name="qa-anything", tests=str(total_tests), failures=str(len(bugs)), errors="0", time=duration
    )
    suite = ET.SubElement(
        suites, "testsuite", name=f"qa-anything ({origin})", tests=str(total_tests),
        failures=str(len(bugs)), errors="0", skipped="0", time=duration, timestamp=str(report.get("startedAt", "")),
    )
    props = ET.SubElement(suite, "properties")
    counts: Mapping[str, Any] = report.get("counts", {})
    for key, val in (
        ("origin", origin), ("score", report.get("score", 0)), ("pages_crawled", len(pages)),
        ("critical", counts.get("critical", 0)), ("high", counts.get("high", 0)),
        ("medium", counts.get("medium", 0)), ("low", counts.get("low", 0)),
    ):
        ET.SubElement(props, "property", name=key, value=str(val))

    for bug in bugs:
        bug_id, bug_type = str(bug.get("id", "bug")), str(bug.get("type", "unknown"))
        severity, title = str(bug.get("severity", "medium")), str(bug.get("title", "QA Finding"))
        page_url = str(bug.get("page", origin))
        case = ET.SubElement(
            suite, "testcase", name=f"{bug_id}: {title}", classname=f"qa-anything.{bug_type}", time="0.000"
        )
        failure = ET.SubElement(
            case, "failure", type=f"{severity}:{bug_type}", message=f"[{severity.upper()}] {title} ({page_url})"
        )
        steps = "\n".join(f"  {i}. {s}" for i, s in enumerate(bug.get("steps", []), start=1))
        lines = [f"Severity: {severity.upper()}", f"Category: {bug_type}", f"Page:     {page_url}", f"Detail:   {bug.get('detail', '')}"]
        if steps:
            lines.append(f"Steps:\n{steps}")
        if bug.get("evidence"):
            lines.append(f"Evidence: {bug['evidence']}")
        failure.text = "\n".join(lines)

    for page in clean_pages:
        load_sec = f"{float(page.get('loadMs') or 0) / 1000.0:.3f}"
        ET.SubElement(suite, "testcase", name=f"clean-route: {page.get('url', origin)}", classname="qa-anything.page", time=load_sec)

    ET.indent(suites, space="  ")
    return '<?xml version="1.0" encoding="utf-8"?>\n' + ET.tostring(suites, encoding="unicode") + "\n"


def build_sarif(report: Mapping[str, Any], report_dir: Path | None = None) -> dict[str, Any]:
    rules_by_id: dict[str, dict[str, Any]] = {}
    results: list[dict[str, Any]] = []

    for bug in report.get("bugs", []):
        rule_id = str(bug.get("type", "qa-finding"))
        severity = str(bug.get("severity", "medium")).lower()
        level = SARIF_LEVEL.get(severity, "warning")
        title, detail = str(bug.get("title", rule_id)), str(bug.get("detail", ""))
        page_url, bug_id = str(bug.get("page", report.get("origin", ""))), str(bug.get("id", "bug"))

        if rule_id not in rules_by_id:
            help_text = RULE_HELP.get(rule_id, f"Remediate {rule_id} finding and verify with the generated Playwright spec.")
            domain = "accessibility" if rule_id.startswith("a11y-") else ("security" if rule_id in {"xss", "error-leak", "form-crash"} else "reliability")
            rules_by_id[rule_id] = {
                "id": rule_id,
                "name": "".join(part.capitalize() for part in rule_id.split("-")),
                "shortDescription": {"text": title},
                "help": {"text": help_text, "markdown": f"**Remediation:** {help_text}"},
                "defaultConfiguration": {"level": level},
                "properties": {"tags": ["qa-anything", domain, severity], "security-severity": SECURITY_SEVERITY.get(severity, "5.0")},
            }

        uri, start_line = _locate_spec_line(report_dir, bug_id)
        digest = hashlib.sha256(f"{rule_id}|{page_url}|{title}".encode("utf-8")).hexdigest()[:32]
        steps_md = "\n".join(f"{i}. {s}" for i, s in enumerate(bug.get("steps", []), start=1))
        results.append({
            "ruleId": rule_id,
            "level": level,
            "message": {"text": f"{title} on {page_url} — {detail}", "markdown": f"**{title}** on `{page_url}`\n\n`{detail}`\n\n{steps_md}".strip()},
            "locations": [{
                "physicalLocation": {"artifactLocation": {"uri": uri}, "region": {"startLine": start_line}},
                "logicalLocations": [{"name": page_url, "kind": "route", "fullyQualifiedName": page_url}],
            }],
            "partialFingerprints": {"primaryLocationLineHash": digest},
            "properties": {"bugId": bug_id, "severity": severity, "pageUrl": page_url, "evidence": bug.get("evidence")},
        })

    return {
        "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "version": "2.1.0",
        "runs": [{
            "tool": {"driver": {"name": "qa-anything", "version": "0.1.0", "informationUri": "https://github.com/kim40404/qa-anything", "rules": list(rules_by_id.values())}},
            "results": results,
        }],
    }


def evaluate_gate(report: Mapping[str, Any], fail_on: str = "none", min_score: int = 0) -> int:
    if int(report.get("score", 100)) < min_score:
        return 1
    if fail_on == "none":
        return 0
    threshold = SEVERITY_RANK[fail_on]
    return 1 if any(SEVERITY_RANK.get(str(b.get("severity", "")), 0) >= threshold for b in report.get("bugs", [])) else 0


def export_reports(input_path: Path, junit_path: Path | None, sarif_path: Path | None) -> Mapping[str, Any]:
    report: dict[str, Any] = json.loads(input_path.read_text(encoding="utf-8"))
    if junit_path is not None:
        junit_path.parent.mkdir(parents=True, exist_ok=True)
        junit_path.write_text(build_junit_xml(report), encoding="utf-8")
    if sarif_path is not None:
        sarif_path.parent.mkdir(parents=True, exist_ok=True)
        sarif_path.write_text(json.dumps(build_sarif(report, input_path.parent), indent=2) + "\n", encoding="utf-8")
    return report


def run_self_test() -> int:
    sample: dict[str, Any] = {
        "origin": "http://127.0.0.1:3000", "startedAt": "2026-01-01T00:00:00.000Z", "durationMs": 4200, "score": 67,
        "counts": {"critical": 2, "high": 0, "medium": 1, "low": 0},
        "pages": [
            {"url": "http://127.0.0.1:3000/search", "status": 200, "loadMs": 120, "bugs": 1},
            {"url": "http://127.0.0.1:3000/clean", "status": 200, "loadMs": 85, "bugs": 0},
        ],
        "bugs": [
            {"id": "bug-001", "severity": "critical", "type": "xss", "title": "Reflected XSS", "page": "http://127.0.0.1:3000/search", "detail": "Unescaped input", "steps": ["Open /search", "Submit canary"], "evidence": "evidence/xss.png"},
            {"id": "bug-002", "severity": "critical", "type": "form-crash", "title": "Form HTTP 500", "page": "http://127.0.0.1:3000/contact", "detail": "POST /contact -> 500", "steps": ["Submit 5,000 chars"]},
            {"id": "bug-003", "severity": "medium", "type": "a11y-label", "title": "Missing label", "page": "http://127.0.0.1:3000/contact", "detail": "<input> missing label", "steps": ["Inspect /contact"]},
        ],
    }
    with tempfile.TemporaryDirectory(prefix="qa-exporter-") as tmp:
        root = Path(tmp) / "qa-report"
        (root / "tests").mkdir(parents=True)
        (root / "tests" / "qa-anything.spec.ts").write_text('import { test } from "@playwright/test";\n\ntest("bug-001: xss", async () => {});\n', encoding="utf-8")
        report_file = root / "report.json"
        report_file.write_text(json.dumps(sample), encoding="utf-8")
        assert main([str(report_file)]) == 0
        xml_root = ET.fromstring((root / "junit.xml").read_text(encoding="utf-8"))
        assert xml_root.tag == "testsuites" and xml_root.attrib["tests"] == "4" and xml_root.attrib["failures"] == "3"
        sarif_doc = json.loads((root / "qa-anything.sarif").read_text(encoding="utf-8"))
        assert sarif_doc["version"] == "2.1.0" and len(sarif_doc["runs"][0]["results"]) == 3
        first = sarif_doc["runs"][0]["results"][0]
        assert first["ruleId"] == "xss" and first["level"] == "error" and first["locations"][0]["physicalLocation"]["region"]["startLine"] == 3
        assert main([str(report_file), "--fail-on", "critical"]) == 1
        assert main([str(report_file), "--min-score", "80"]) == 1
        assert evaluate_gate({"score": 100, "bugs": []}, "low", 95) == 0
    print("qa_exporter self-test passed: JUnit XML, SARIF 2.1.0, and threshold gates verified.")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Export qa-anything report.json to JUnit XML and SARIF 2.1.0.")
    parser.add_argument("input", nargs="?", default="qa-report/report.json", help="Path to qa-anything report.json")
    parser.add_argument("--out-dir", type=Path, default=None, help="Output directory for junit.xml & qa-anything.sarif")
    parser.add_argument("--junit", type=Path, default=None, help="Explicit output path for JUnit XML")
    parser.add_argument("--sarif", type=Path, default=None, help="Explicit output path for SARIF 2.1.0 JSON")
    parser.add_argument("--fail-on", choices=("critical", "high", "medium", "low", "none"), default="none")
    parser.add_argument("--min-score", type=int, default=0, help="Exit with code 1 if health score < N")
    parser.add_argument("--self-test", action="store_true", help="Run built-in exporter verification suite")
    args = parser.parse_args(argv)

    if args.self_test:
        return run_self_test()
    input_path = Path(args.input)
    if not input_path.is_file():
        print(f"qa_exporter error: report not found at {input_path}", file=sys.stderr)
        return 2
    base_dir = args.out_dir or input_path.parent
    write_both = args.junit is None and args.sarif is None
    junit_out = args.junit or (base_dir / "junit.xml" if write_both else None)
    sarif_out = args.sarif or (base_dir / "qa-anything.sarif" if write_both else None)
    report = export_reports(input_path, junit_out, sarif_out)
    return evaluate_gate(report, fail_on=args.fail_on, min_score=args.min_score)


if __name__ == "__main__":
    raise SystemExit(main())
