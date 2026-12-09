#!/usr/bin/env bash
# Build check of a release part (YAW-223). The pull request of release/production-<n> carries only some files of qa, so
# it cannot be built on its own: the part is built from the commit of origin/qa whose ci is green. Nothing is published.
#
# Usage: part-build.sh qa-sha          prints the commit of origin/qa; fails unless the ci workflow of qa is green on it
#        part-build.sh filters <part>  the Turborepo filters of the part (1: shared and desktop, 2: web)
#        part-build.sh build <part>    turbo run build for those filters; run it in a checkout of that commit
# Env: GITHUB_REPOSITORY and gh for qa-sha. QA_REF defaults to origin/qa; TURBO overrides "npx turbo" (tests).
set -euo pipefail

qa=${QA_REF:-origin/qa}
fail() { echo "::error::$*" >&2; exit 1; }

filters() {
  case ${1:-} in
    1) printf '%s\n' --filter=@yawar/shared --filter=@yawar/desktop ;;
    2) printf '%s\n' --filter=@yawar/web ;;
    *) fail "part '${1:-}' has no build defined: only parts 1 and 2 are prepared as release/production-<n>." ;;
  esac
}

case ${1:-} in
  qa-sha)
    sha=$(git rev-parse -q --verify "$qa^{commit}") || fail "Cannot find $qa: fetch the full history."
    state=$(gh api "repos/${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}/actions/workflows/ci.yml/runs?branch=qa&event=push&head_sha=$sha&per_page=1" \
      --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"')
    [ "$state" = "completed success" ] || fail "The ci workflow of qa ($sha) is not green (status and conclusion: ${state:-no run})."
    echo "$sha"
    ;;
  filters) filters "${2:-}" ;;
  build)
    mapfile -t selected < <(filters "${2:-}")
    [ "${#selected[@]}" -gt 0 ] || exit 1
    read -ra turbo <<<"${TURBO:-npx turbo}"
    "${turbo[@]}" run build "${selected[@]}"
    ;;
  *) echo "usage: $0 qa-sha | filters <part> | build <part>" >&2; exit 2 ;;
esac
