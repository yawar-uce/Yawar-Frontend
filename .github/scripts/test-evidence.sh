#!/usr/bin/env bash
# The table "Test evidence" of the description of a part (YAW-223): for unit, functional, e2e and load, either the number of
# tests that were executed (read from the "Results / <report>" checks of the pull request) or "not applicable" with the reason.
# What applies is decided by test-suites.sh from the paths of the part, the same way ci does it.
#
# Usage: test-evidence.sh <paths-file> <check-runs.json>
#   paths-file       the files of the pull request, one path per line (gh pr diff <n> --name-only)
#   check-runs.json  gh api repos/<repo>/commits/<head-sha>/check-runs --paginate (one or more pages)
set -euo pipefail

paths=${1:?usage: $0 <paths-file> <check-runs.json>}
runs=${2:?usage: $0 <paths-file> <check-runs.json>}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

plan=$("$here/test-suites.sh" <"$paths")
results=$(jq -s '[.[].check_runs[]? | select(.name | startswith("Results / ")) | {report: (.name | sub("^Results / "; "")), title: (.output.title // "")}]' "$runs")

# "159 passed, 0 failed and 0 skipped" -> "159 tests (0 failed, 0 skipped)"; the number of tests is the sum.
executed() { # <report>
  local title
  title=$(jq -r --arg report "$1" '[.[] | select(.report == $report)][0].title // ""' <<<"$results")
  if [ -z "$title" ]; then echo "pending (no result yet)"; return; fi
  sed -E 's/^([0-9]+) passed, ([0-9]+) failed and ([0-9]+) skipped.*/\1 \2 \3/' <<<"$title" | awk '{ if (NF == 3 && $1 ~ /^[0-9]+$/) printf "executed, %d tests (%d failed, %d skipped)\n", $1 + $2 + $3, $2, $3; else print "executed (" $0 ")" }'
}

row() { # <kind> <label> <suite name>...
  local kind=$1 label=$2 parts=() name report
  shift 2
  for name in "$@"; do
    if jq -e --arg suite "$name" '.suites[] | select(.suite == $suite)' <<<"$plan" >/dev/null; then
      report=$(jq -r --arg suite "$name" '.suites[] | select(.suite == $suite) | .report' <<<"$plan")
      parts+=("$(if [ "$kind" = e2e ]; then printf '%s: ' "${report#e2e }"; fi)$(executed "$report")")
    fi
  done
  if [ "${#parts[@]}" -eq 0 ]; then
    printf '| %s | not applicable: %s |\n' "$label" "$(jq -r --arg kind "$kind" '.not_applicable[$kind]' <<<"$plan")"
  else
    local joined
    joined=$(IFS='|'; echo "${parts[*]}")
    printf '| %s | %s |\n' "$label" "${joined//|/; }"
  fi
}

echo '| Test | Evidence |'
echo '|---|---|'
row unit unit unit
row functional functional functional
row e2e e2e e2e-web e2e-desktop e2e-mobile
row load 'load (k6)' load
