#!/usr/bin/env bash
# Plan of a ci run (YAW-223, YAW-224): what the jobs of ci work on and which apps they build. Prints name=value lines for
# $GITHUB_OUTPUT:
#   partial        true for release/production-<n> (the first promotion to production goes up in parts)
#   part           its number, empty otherwise
#   ref            for a partial promotion the commit of qa whose ci and qa workflows are green: every job of ci checks it
#                  out and works on it, because the files of the part alone are not a whole repository. Empty otherwise
#                  (the jobs check out the commit of the event)
#   unit_flags, functional_flags   the Vitest projects of the unit job and of the functional job (a part has its own: part 1
#                  shared, desktop and scripts; part 2 the web logic and the web screens). Empty: nothing to run
#   e2e            true when the Playwright scenarios of web run (part 1 has no web)
#   turbo_args     what the build of the workspaces gets: --affected, or the filters of a part, or nothing (everything)
#   desktop, mobile   the workspaces the change touches (Turborepo); a part has fixed ones: part 1 desktop, part 2 web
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

partial=false part='' ref='' scm_base='' turbo_args='' e2e=true
unit_flags='--project shared --project desktop --project scripts --project web-logic' functional_flags='--project web-screens'
if [ -n "$head_ref" ] && [ "$("$here/promotion-kind.sh" pr "$head_ref")" = partial ]; then
  partial=true
  part=${head_ref#release/production-}
  case $part in
    1)
      desktop=true mobile=false
      unit_flags='--project shared --project desktop --project scripts' functional_flags='' e2e=false
      turbo_args='--filter=@yawar/shared --filter=@yawar/desktop' ;;
    2)
      desktop=false mobile=false
      unit_flags='--project web-logic' functional_flags='--project web-screens' e2e=true
      turbo_args='--filter=@yawar/web' ;;
    *) fail "part '$part' has no plan: only parts 1 and 2 are prepared as release/production-<n>." ;;
  esac
  ref=$(qa_sha)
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
    else
      echo "Workspaces touched (Turborepo): desktop=$desktop mobile=$mobile"
    fi
  } >> "$GITHUB_STEP_SUMMARY"
fi

printf '%s\n' "partial=$partial" "part=$part" "ref=$ref" "desktop=$desktop" "mobile=$mobile" \
  "build_desktop=$build_desktop" "build_android=$build_android" "scm_base=$scm_base" "turbo_args=$turbo_args" \
  "unit_flags=$unit_flags" "functional_flags=$functional_flags" "e2e=$e2e"
