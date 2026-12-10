#!/usr/bin/env bash
# Version to release for a commit on production (YAW-223): nothing for a partial promotion (every part but the last of the
# first release), else the next version (next-version.sh). An empty answer means: no tag and no Release.
#
# Usage: release-version.sh <commit>      (needs gh, GITHUB_REPOSITORY, the full history and the tags)
set -euo pipefail

commit=${1:?usage: $0 <commit>}
here=$(dirname "$0")

kind=$("$here/promotion-kind.sh" commit "$commit")
if [ "$kind" = partial ]; then
  echo "Commit $commit is a partial promotion to production: verified, but not released." >&2
  exit 0
fi
"$here/next-version.sh" "$commit"
