#!/usr/bin/env bash
# A test job must not finish green without having run tests (YAW-223). Reads the JUnit report of a suite, prints its
# totals (and appends them to the Summary of the job) and fails when the report is missing or has no test, or any test
# failed or errored.
#
# Usage: require-tests.sh <junit.xml> <name>
set -euo pipefail

report=${1:?usage: $0 <junit.xml> <name>}
name=${2:?usage: $0 <junit.xml> <name>}

fail() { echo "::error::$name: $*"; exit 1; }

[ -s "$report" ] || fail "no test report ($report): the suite did not run."

# Sum the counters of every <testsuite> element (the root <testsuites> of some reporters repeats them, so skip it).
read -r tests failures errors skipped < <(
  grep -oE '<testsuite [^>]*>' "$report" |
    awk '{
      t = f = e = s = 0
      if (match($0, / tests="[0-9]+"/)) t = substr($0, RSTART + 8, RLENGTH - 9)
      if (match($0, / failures="[0-9]+"/)) f = substr($0, RSTART + 11, RLENGTH - 12)
      if (match($0, / errors="[0-9]+"/)) e = substr($0, RSTART + 9, RLENGTH - 10)
      if (match($0, / skipped="[0-9]+"/)) s = substr($0, RSTART + 10, RLENGTH - 11)
      T += t; F += f; E += e; S += s
    } END { print T + 0, F + 0, E + 0, S + 0 }'
)

line="$name: $tests tests, $failures failed, $errors errors, $skipped skipped"
echo "$line"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then printf '### %s\n\n%s\n' "$name" "$line" >> "$GITHUB_STEP_SUMMARY"; fi

[ "$tests" -gt 0 ] || fail "the report has no test: a suite that runs nothing is not a pass."
[ "$((failures + errors))" -eq 0 ] || fail "$((failures + errors)) tests failed."
[ "$skipped" -lt "$tests" ] || fail "every test was skipped."
