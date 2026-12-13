#!/usr/bin/env bash
# The test suites a change asks for (YAW-223). A part of the production release runs ONLY the tests of the code it brings, so
# this reads the paths of the change and prints, as JSON:
#   suites          what ci runs, one entry per job to create: suite (script of .github/suites), name (the check), report (the
#                   "Results / <report>" check), flags (Vitest projects) and coverage (the 70 % gate needs every project)
#   not_applicable  the reason of each kind of test (unit, functional, e2e, load) that has no suite, for the table "Test evidence"
# A kind of test that does not apply has no job: it is not created, instead of running empty.
#
# Usage: test-suites.sh --all          every suite, with coverage (changes to dev and qa, which run the whole regression)
#        test-suites.sh < paths        one path per line: the suites of the code those paths hold (promotions to production)
set -euo pipefail

if [ "${1:-}" = --all ]; then all=true files=''; else all=false files=$(cat); fi
has() { [ "$all" = true ] || grep -qE "$1" <<<"$files"; }

unit=() functional=() suites=() na='{}'
# Unit: the logic of each package (shared, desktop, mobile, the scripts and CI, web). contracts/ holds the OpenAPI snapshots that
# the contract test of shared reads, so a change to a snapshot runs it.
if has '^(shared|contracts)/'; then unit+=(--project shared); fi
if has '^desktop/'; then unit+=(--project desktop); fi
if has '^mobile/'; then unit+=(--project mobile); fi
if has '^(scripts|\.github)/|^[^/]+$'; then unit+=(--project scripts); fi
if has '^web/'; then unit+=(--project web-logic); fi
# Functional: the screens of web, and the client of shared against an HTTP server. Desktop and mobile are shells around
# those screens, so their parts run them too: every part of the release shows the four kinds of tests of the course
# (unit, functional, e2e, load).
if has '^(web|desktop|mobile)/'; then functional+=(--project web-screens); fi
if has '^shared/'; then functional+=(--project shared-functional); fi

coverage=$all
add() { # <suite> <name> <report> <flags>
  suites+=("$(jq -cn --arg suite "$1" --arg name "$2" --arg report "$3" --arg flags "$4" --argjson coverage "$coverage" \
    '{suite: $suite, name: $name, report: $report, flags: $flags, coverage: $coverage, kind: "test", os: "ubuntu-latest"}')")
}
reason() { na=$(jq -c --arg kind "$1" --arg why "$2" '. + {($kind): $why}' <<<"$na"); }

if [ "${#unit[@]}" -gt 0 ]; then add unit unit unit "${unit[*]}"; else reason unit "the part brings no code of shared, desktop, mobile, web, scripts or CI"; fi
if [ "${#functional[@]}" -gt 0 ]; then add functional functional functional "${functional[*]}"; else reason functional "the part brings no web screens, no app that shows them and no shared client"; fi

e2e=0
if has '^web/'; then add e2e-web "e2e web" "e2e web" ''; e2e=$((e2e + 1)); fi
if has '^desktop/'; then add e2e-desktop "e2e desktop" "e2e desktop" ''; e2e=$((e2e + 1)); fi
if has '^mobile/'; then add e2e-mobile "e2e mobile" "e2e mobile" ''; e2e=$((e2e + 1)); fi
if [ "$e2e" -eq 0 ]; then reason e2e "the part brings no web, desktop or mobile app"; fi

# Load: against the web image, so where the files that make the image or test it are (the Dockerfile together with
# nginx.conf, or any file of web/docker/, the precompression, the header check or the k6 scripts) and where an app that
# loads that web is (desktop, mobile).
if [ "$all" = true ] || has '^(desktop|mobile)/' || { grep -qxF 'web/Dockerfile' <<<"$files" && grep -qxF 'web/nginx.conf' <<<"$files"; } ||
  has '^(web/docker/|load-tests/|scripts/precompress\.mjs$|scripts/check-web-image\.sh$)'; then
  add load "load (k6)" "load (k6)" ''
else
  reason load "the part does not bring web/Dockerfile with web/nginx.conf, nor web/docker/, scripts/precompress.mjs, scripts/check-web-image.sh or load-tests/, the files of the web image and its tests"
fi

jq -cn --argjson suites "$(printf '%s\n' "${suites[@]:-}" | grep -v '^$' | jq -cs '.')" --argjson na "$na" \
  '{suites: $suites, not_applicable: $na}'
