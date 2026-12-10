#!/usr/bin/env bash
# The load job must not finish green without a k6 result with requests (YAW-223). Reads the Markdown summary that
# load-tests/web.js writes, appends it to the Summary of the job and fails when it is missing, has no request or no
# check, or says the thresholds failed.
#
# Usage: require-load.sh <summary.md>
set -euo pipefail

summary=${1:?usage: $0 <summary.md>}
fail() { echo "::error::load (k6): $*"; exit 1; }

[ -s "$summary" ] || fail "no k6 summary ($summary): the test did not run."
cat "$summary"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat "$summary" >> "$GITHUB_STEP_SUMMARY"; fi

requests=$(sed -nE 's/.*: ([0-9]+) requests,.*/\1/p' "$summary" | head -n1)
checks=$(sed -nE 's/.*\| checks run \| ([0-9]+) .*/\1/p' "$summary" | head -n1)
[ "${requests:-0}" -gt 0 ] || fail "the summary has no request."
[ "${checks:-0}" -gt 0 ] || fail "the summary has no check."
grep -q 'load (k6): passed' "$summary" || fail "the thresholds failed."
