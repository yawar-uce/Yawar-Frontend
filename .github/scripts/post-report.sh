#!/usr/bin/env bash
# Posts the test report (YAW-223) as the one fixed comment of a pull request: the comment that has the marker is updated,
# otherwise it is created. A new run never adds a second comment.
#
# Usage: post-report.sh <pull-request-number> <markdown-file>      Env: GH_TOKEN, GITHUB_REPOSITORY
set -euo pipefail

pr=${1:?usage: $0 <pull-request-number> <markdown-file>}
file=${2:?markdown file}
repo=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}
marker='<!-- yawar-test-report -->'

grep -qF "$marker" "$file" || { echo "::error::$file does not start with $marker" >&2; exit 1; }
id=$(gh api "repos/$repo/issues/$pr/comments?per_page=100" --paginate \
  --jq ".[] | select(.body | contains(\"$marker\")) | .id" | head -1)
if [ -n "$id" ]; then
  gh api -X PATCH "repos/$repo/issues/comments/$id" -F "body=@$file" >/dev/null
  echo "Updated the test report comment $id."
else
  gh api -X POST "repos/$repo/issues/$pr/comments" -F "body=@$file" >/dev/null
  echo "Created the test report comment."
fi
