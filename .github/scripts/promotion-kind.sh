#!/usr/bin/env bash
# Is a promotion to production a partial one (YAW-223)? The first production release goes up in N parts of 40 to 50 files:
# N-1 release/production-<n> branches that carry only files identical to qa, then the normal qa -> production PR. Only
# the last one is a release.
#
# Usage: promotion-kind.sh pr <head-branch>      the head branch of a pull request to production
#        promotion-kind.sh commit <sha>           a commit on production: the pull request that brought it
#        promotion-kind.sh branch <sha>           the same, but prints the head branch of that pull request
# Prints "partial" or "full". The commit form needs gh and GITHUB_REPOSITORY, and fails when it cannot tell.
set -euo pipefail

mode=${1:?usage: $0 pr <head-branch> | commit <sha> | branch <sha>}
arg=${2:?usage: $0 pr <head-branch> | commit <sha> | branch <sha>}

case "$mode" in
  pr) ref=$arg ;;
  commit | branch)
    ref=$(gh api "repos/${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}/commits/$arg/pulls" \
      --jq '[.[] | select(.base.ref == "production")] | .[0].head.ref // empty')
    if [ -z "$ref" ]; then
      echo "::error::No pull request to production found for $arg: cannot tell whether it is a partial promotion." >&2
      exit 1
    fi
    if [ "$mode" = branch ]; then echo "$ref"; exit 0; fi
    ;;
  *) echo "usage: $0 pr <head-branch> | commit <sha> | branch <sha>" >&2; exit 2 ;;
esac

if [[ $ref =~ ^release/production-[0-9]+$ ]]; then echo partial; else echo full; fi
