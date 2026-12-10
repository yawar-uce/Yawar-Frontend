#!/usr/bin/env bash
# Plan of a ci run (YAW-223, YAW-224): what the jobs of ci work on and which apps they build. Prints name=value lines for
# $GITHUB_OUTPUT:
#   partial        true for release/production-<n> (the first promotion to production goes up in parts)
#   part           its number, empty otherwise
#   ref            for a partial promotion the commit of qa whose ci and qa workflows are green: every job of ci checks it
#                  out and works on it, because the files of the part alone are not a whole repository. Empty otherwise
#                  (the jobs check out the commit of the event)
#   suites         JSON array of the jobs to create, tests (test-suites.sh) and builds: a promotion to production runs ONLY the
#                  tests of the code its files hold, on the commit of qa for a part, and builds only the apps it brings; the
#                  other changes run every suite. A kind of check that does not apply is not in the list, so it has no job
#   not_applicable JSON object with the reason of each kind of test (unit, functional, e2e, load) that has no job
#   turbo_args     what the build of the workspaces gets: --affected, or the filters of the packages touched, or nothing
#   desktop, mobile   the workspaces the change touches (Turborepo; for production, the paths of the files)
#   build_desktop, build_android   what ci builds: not on a push to qa (qa.yml builds the apps there, pointing at qa)
#                  and not on a push to production (it is not built, its environment asks for an approval)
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

partial=false part='' ref='' scm_base='' turbo_args='' tests=''

# The builds and the tests a list of files asks for (stdin: one path per line): one build per package touched, and the
# suites of the code the files hold.
select_by_files() {
  local files filters=()
  files=$(cat)
  tests=$("$here/test-suites.sh" <<<"$files")
  has() { grep -qE "$1" <<<"$files"; }
  desktop=false mobile=false
  if has '^shared/'; then filters+=(--filter=@yawar/shared); fi
  if has '^desktop/'; then filters+=(--filter=@yawar/desktop); desktop=true; fi
  if has '^web/'; then filters+=(--filter=@yawar/web); fi
  if has '^mobile/'; then filters+=(--filter=@yawar/mobile); mobile=true; fi
  # Only docs, CI or root files: the smallest workspace still proves the toolchain.
  turbo_args=${filters[*]:---filter=@yawar/shared}
}

# The commit to compare with for a production change: the base of the pull request, or what production had before the push.
changed_files() {
  local base=${BASE:-}
  if [ -z "$base" ] || [[ $base =~ ^0+$ ]] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then base=${PRODUCTION_REF:-origin/production}; fi
  # Without a base every file counts as changed (the empty tree).
  git cat-file -e "$base^{commit}" 2>/dev/null || base=$(git hash-object -t tree /dev/null)
  git diff --name-only --no-renames "$base" HEAD
}

if [ -n "$head_ref" ] && [ "$("$here/promotion-kind.sh" pr "$head_ref")" = partial ]; then
  partial=true
  part=${head_ref#release/production-}
  select_by_files < <(changed_files)
  ref=$(qa_sha)
elif { [ "$event" = pull_request ] && [ "${BASE_REF:-}" = production ]; } || [ -n "$head_ref" ] || { [ "$event" = push ] && [ "${GITHUB_REF:-}" = refs/heads/production ]; }; then
  # The last part (qa -> production): what is left, chosen the same way.
  select_by_files < <(changed_files)
else
  tests=$("$here/test-suites.sh" --all)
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
      echo "Only the tests of the code the part brings, on that commit: $(jq -r '[.suites[].name] | join(", ") | if . == "" then "none" else . end' <<<"$tests"). Builds: desktop=$desktop, mobile=$mobile."
      jq -r '.not_applicable | to_entries[] | "- not applicable, \(.key): \(.value)"' <<<"$tests"
    else
      echo "Workspaces touched (Turborepo): desktop=$desktop mobile=$mobile"
    fi
  } >> "$GITHUB_STEP_SUMMARY"
fi

# The builds are jobs of the same list, so the pull request shows a build only when the change brings that app.
suites=$(jq -c .suites <<<"$tests")
if [ "$build_desktop" = true ]; then
  suites=$(jq -c '. + [{suite: "build-desktop", name: "build desktop", report: "", flags: "", coverage: false, kind: "build", os: "windows-latest"}]' <<<"$suites")
fi
if [ "$build_android" = true ]; then
  suites=$(jq -c '. + [{suite: "build-android", name: "build android", report: "", flags: "", coverage: false, kind: "build", os: "ubuntu-latest"}]' <<<"$suites")
fi

printf '%s\n' "partial=$partial" "part=$part" "ref=$ref" "desktop=$desktop" "mobile=$mobile" \
  "build_desktop=$build_desktop" "build_android=$build_android" "scm_base=$scm_base" "turbo_args=$turbo_args" \
  "suites=$suites" "not_applicable=$(jq -c .not_applicable <<<"$tests")"
