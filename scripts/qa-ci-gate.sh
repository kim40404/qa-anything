#!/usr/bin/env bash
# Turnkey CI quality gate for qa-anything:
# Boots an optional web server command, polls readiness, runs adversarial QA,
# exports JUnit XML + SARIF 2.1.0, and guarantees server teardown on EXIT.

set -euo pipefail

TARGET_URL="${QA_TARGET_URL:-http://127.0.0.1:3000}"
START_CMD="${QA_START_CMD:-}"
OUT_DIR="${QA_OUT_DIR:-qa-report}"
FAIL_ON="${QA_FAIL_ON:-high}"
MAX_PAGES="${QA_MAX_PAGES:-25}"
WAIT_TIMEOUT="${QA_WAIT_TIMEOUT:-60}"
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    -u|--url) TARGET_URL="$2"; shift 2 ;;
    -s|--start) START_CMD="$2"; shift 2 ;;
    -o|--out) OUT_DIR="$2"; shift 2 ;;
    -f|--fail-on) FAIL_ON="$2"; shift 2 ;;
    -m|--max-pages) MAX_PAGES="$2"; shift 2 ;;
    -t|--timeout) WAIT_TIMEOUT="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: qa-ci-gate.sh [--start '<cmd>'] [--url <url>] [--out <dir>] [--fail-on <level>] [--max-pages <n>] [--timeout <sec>] [-- <extra-qa-args>]"
      exit 0
      ;;
    --) shift; EXTRA_ARGS+=("$@"); break ;;
    *) EXTRA_ARGS+=("$1"); shift ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SERVER_PID=""
SERVER_LOG=""

cleanup() {
  if [[ -n "${SERVER_PID}" ]] && kill -0 "${SERVER_PID}" 2>/dev/null; then
    kill "${SERVER_PID}" 2>/dev/null || true
    wait "${SERVER_PID}" 2>/dev/null || true
  fi
  if [[ -n "${SERVER_LOG}" && -f "${SERVER_LOG}" ]]; then
    rm -f "${SERVER_LOG}"
  fi
}
trap cleanup EXIT INT TERM

if [[ -n "${START_CMD}" ]]; then
  SERVER_LOG="$(mktemp "${TMPDIR:-/tmp}/qa-server-XXXXXX.log")"
  echo "[qa-ci-gate] Starting target server: ${START_CMD}"
  bash -c "${START_CMD}" >"${SERVER_LOG}" 2>&1 &
  SERVER_PID=$!
fi

echo "[qa-ci-gate] Waiting up to ${WAIT_TIMEOUT}s for ${TARGET_URL} ..."
READY=0
for ((elapsed = 0; elapsed < WAIT_TIMEOUT; elapsed++)); do
  if [[ -n "${SERVER_PID}" ]] && ! kill -0 "${SERVER_PID}" 2>/dev/null; then
    echo "[qa-ci-gate] Server exited prematurely during startup. Log output:" >&2
    cat "${SERVER_LOG}" >&2 || true
    exit 2
  fi
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -o /dev/null "${TARGET_URL}" 2>/dev/null && { READY=1; break; }
  else
    node -e "fetch(process.argv[1]).then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))" "${TARGET_URL}" && { READY=1; break; }
  fi
  sleep 1
done

if [[ "${READY}" -ne 1 ]]; then
  echo "[qa-ci-gate] Timed out after ${WAIT_TIMEOUT}s waiting for ${TARGET_URL}" >&2
  [[ -n "${SERVER_LOG}" && -f "${SERVER_LOG}" ]] && cat "${SERVER_LOG}" >&2
  exit 2
fi

QA_EXIT=0
if [[ -f "${REPO_ROOT}/bin/qa-anything.js" && -f "${REPO_ROOT}/dist/cli.js" ]]; then
  node "${REPO_ROOT}/bin/qa-anything.js" "${TARGET_URL}" -o "${OUT_DIR}" --max-pages "${MAX_PAGES}" --fail-on "${FAIL_ON}" "${EXTRA_ARGS[@]}" || QA_EXIT=$?
else
  npx qa-anything "${TARGET_URL}" -o "${OUT_DIR}" --max-pages "${MAX_PAGES}" --fail-on "${FAIL_ON}" "${EXTRA_ARGS[@]}" || QA_EXIT=$?
fi

if [[ -f "${OUT_DIR}/report.json" ]]; then
  for py in python3 python; do
    if command -v "${py}" >/dev/null 2>&1 && "${py}" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)" 2>/dev/null; then
      "${py}" "${REPO_ROOT}/python/qa_exporter.py" "${OUT_DIR}/report.json" --out-dir "${OUT_DIR}"
      echo "[qa-ci-gate] Exported ${OUT_DIR}/junit.xml and ${OUT_DIR}/qa-anything.sarif"
      break
    fi
  done
fi

exit "${QA_EXIT}"
