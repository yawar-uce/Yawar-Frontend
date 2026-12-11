#!/usr/bin/env bash
# Guard of a partial promotion (YAW-223): a release/production-<n> branch may reach production only when
#   1. every file that differs from production is identical (content and mode, or absent) to origin/qa, and
#   2. the ci workflow of the current origin/qa is green.
# There is no way around it: any other file, or a qa that is red, running or never built, fails.
#
# Usage: check-release-part.sh <head-sha>      (full history; gh and GITHUB_REPOSITORY for the ci check)
# QA_REF and PRODUCTION_REF default to origin/qa and origin/production.
set -euo pipefail

head=${1:?usage: $0 <head-sha>}
qa=${QA_REF:-origin/qa}
production=${PRODUCTION_REF:-origin/production}

fail() { echo "::error::$*"; exit 1; }

for ref in "$qa" "$production" "$head"; do
  git rev-parse -q --verify "$ref^{commit}" >/dev/null || fail "Cannot find $ref: fetch the full history."
done

count=0
bad=0
while IFS= read -r -d '' file; do
  count=$((count + 1))
  mine=$(git ls-tree "$head" -- "$file" | cut -f1)
  theirs=$(git ls-tree "$qa" -- "$file" | cut -f1)
  if [ "$mine" != "$theirs" ]; then
    echo "::error file=$file::$file is not identical to $qa"
    bad=$((bad + 1))
  fi
done < <(git diff --name-only -z --no-renames "$production" "$head")

[ "$count" -gt 0 ] || fail "This branch does not change anything compared with $production."
[ "$bad" -eq 0 ] || fail "$bad of $count changed files differ from $qa. A partial promotion may only carry files identical to qa."
echo "All $count changed files are identical to $qa."

qa_sha=$(git rev-parse "$qa^{commit}")
for workflow in ci.yml qa.yml; do
  state=$(gh api "repos/${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}/actions/workflows/$workflow/runs?branch=qa&event=push&head_sha=$qa_sha&per_page=1" \
    --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"')
  [ "$state" = "completed success" ] || fail "The $workflow workflow of qa ($qa_sha) is not green (status and conclusion: ${state:-no run})."
done
echo "ci and qa are green on $qa ($qa_sha). Partial promotion OK."
