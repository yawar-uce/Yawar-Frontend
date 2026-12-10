#!/usr/bin/env bash
# Plan of a ci run (YAW-223, YAW-224): what the jobs of ci work on and which apps they build. Prints name=value lines for
# $GITHUB_OUTPUT:
#   partial        true for release/production-<n> (the first promotion to production goes up in parts)
#   part           its number, empty otherwise
#   ref            for a partial promotion the commit of qa whose ci and qa workflows are green: every job of ci checks it
#                  out and works on it, because the files of the part alone are not a whole repository. Empty otherwise
#                  (the jobs check out the commit of the event)
#   unit_flags, functional_flags   the Vitest projects of the unit job and of the functional job. A pull request to
#                  production (a part, or the last one) runs only the tests of the packages its files touch: shared,
#                  desktop, the scripts (root files, .github, scripts), the web logic and the web screens. Empty: nothing to run
#   e2e            true when the Playwright scenarios and the load test of web run (the files touch web)
#   coverage       false when only some of the projects run: the 70 % gate is measured by the runs of dev and qa
#   turbo_args     what the build of the workspaces gets: --affected, or the filters of the packages touched, or nothing
#   desktop, mobile   the workspaces the change touches (Turborepo; for production, the paths of the files)
#   build_desktop, build_android   what ci builds: not on a push to qa (qa.yml builds the apps there, pointing at qa)
#                  and not on a push to production (it is not built, its environment needs the approval of the professor)
#   scm_base       the base Turborepo compared with, empty when everything counts as changed
#
# Env: EVENT, BASE_REF, HEAD_REF, BASE (the commit to compare with), GITHUB_REF, GITHUB_SHA, GITHUB_REPOSITORY and gh
#      (GH_TOKEN) for the pull request of a commit and the runs of qa. QA_REF defaults to origin/qa; TURBO overrides
#      "npx turbo" (tests).
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
qa=${QA_REF:-origin/qa}
event=${EVENT:?EVENT is required}
fail() { echo "::error::$*" >&2; exit 1; }

# The commit of qa that the jobs work on for a part. qa is green when both of its workflows are: ci (lint, tests, builds)
# and qa (the web image in ECR, the apps and the end-to-end tests against qa).
qa_sha() {
  local sha state workflow
  sha=$(git rev-parse -q --verify "$qa^{commit}") || fail "Cannot find $qa: fetch the full history."
  for workflow in ci.yml qa.yml; do
    state=$(gh api "repos/${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}/actions/workflows/$workflow/runs?branch=qa&event=push&head_sha=$sha&per_page=1" \
      --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"')
    [ "$state" = "completed success" ] || fail "The $workflow workflow of qa ($sha) is not green (status and conclusion: ${state:-no run})."
  done
  echo "$sha"
}

head_ref=''
if [ "$event" = pull_request ] && [ "${BASE_REF:-}" = production ]; then
  head_ref=${HEAD_REF:-}
elif [ "$event" = push ] && [ "${GITHUB_REF:-}" = refs/heads/production ]; then
  head_ref=$("$here/promotion-kind.sh" branch "${GITHUB_SHA:?GITHUB_SHA is required}")
fi

partial=false part='' ref='' scm_base='' turbo_args='' e2e=true coverage=true
unit_flags='--project shared --project desktop --project scripts --project web-logic' functional_flags='--project web-screens'

# The tests and builds a list of files asks for (stdin: one path per line): one kind of test per package touched.
select_by_files() {
  local files filters=() flags=()
  files=$(cat)
  has() { grep -qE "$1" <<<"$files"; }
  desktop=false mobile=false e2e=false functional_flags='' coverage=false
  if has '^shared/'; then flags+=(--project shared); filters+=(--filter=@yawar/shared); fi
  if has '^desktop/'; then flags+=(--project desktop); filters+=(--filter=@yawar/desktop); desktop=true; fi
  if has '^(scripts|\.github)/|^[^/]+$'; then flags+=(--project scripts); fi
  if has '^web/'; then
    flags+=(--project web-logic); filters+=(--filter=@yawar/web); functional_flags='--project web-screens'; e2e=true
  fi
  if has '^mobile/'; then filters+=(--filter=@yawar/mobile); mobile=true; fi
  unit_flags=${flags[*]:-}
  # Only docs, CI or root files: the smallest workspace still proves the toolchain.
  turbo_args=${filters[*]:---filter=@yawar/shared}
}

# The commit to compare with for a production change: the base of the pull request, or what production had before the push.
changed_files() {
  local base=${BASE:-}
  if [ -z "$base" ] || [[ $base =~ ^0+$ ]] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then base=origin/production; fi
  git diff --name-only --no-renames "$base" HEAD
}

if [ -n "$head_ref" ] && [ "$("$here/promotion-kind.sh" pr "$head_ref")" = partial ]; then
  partial=true
  part=${head_ref#release/production-}
  select_by_files < <(changed_files)
  ref=$(qa_sha)
elif [ "$event" = pull_request ] && [ "${BASE_REF:-}" = production ]; then
  # The last part (qa -> production): what is left, chosen the same way.
  select_by_files < <(changed_files)
else
  read -ra turbo <<<"${TURBO:-npx turbo}"
  base=${BASE:-}
  if [ -n "$base" ] && ! [[ $base =~ ^0+$ ]] && git cat-file -e "$base^{commit}" 2>/dev/null; then
    export TURBO_SCM_BASE=$base
    names=$("${turbo[@]}" ls --affected --output=json | sed -n '/^{/,$p' | jq -r '.packages.items[].name')
    scm_base=$base turbo_args=--affected
  else
    names=$("${turbo[@]}" ls --output=json | sed -n '/^{/,$p' | jq -r '.packages.items[].name')
  fi
  for workspace in desktop mobile; do
    if grep -qx "@yawar/$workspace" <<<"$names"; then printf -v "$workspace" true; else printf -v "$workspace" false; fi
  done
fi

build_desktop=$desktop build_android=$mobile
if [ "$event" = push ] && { [ "${GITHUB_REF:-}" = refs/heads/qa ] || [ "${GITHUB_REF:-}" = refs/heads/production ]; }; then
  build_desktop=false build_android=false
fi

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Plan"
    echo
    if [ "$partial" = true ]; then
      echo "Part $part of the promotion to production: every job works on the commit of qa \`$ref\` (the files of the part alone are not a whole repository)."
      echo
      echo "Tests chosen by the packages the part touches: unit=\`${unit_flags:-none}\`, functional=\`${functional_flags:-none}\`, e2e and load=$e2e, desktop=$desktop, mobile=$mobile."
    else
      echo "Workspaces touched (Turborepo): desktop=$desktop mobile=$mobile"
    fi
  } >> "$GITHUB_STEP_SUMMARY"
fi

printf '%s\n' "partial=$partial" "part=$part" "ref=$ref" "desktop=$desktop" "mobile=$mobile" \
  "build_desktop=$build_desktop" "build_android=$build_android" "scm_base=$scm_base" "turbo_args=$turbo_args" \
  "unit_flags=$unit_flags" "functional_flags=$functional_flags" "e2e=$e2e" "coverage=$coverage"
