#!/usr/bin/env bash
# Prepare one part of the first promotion to production (YAW-223). The repo has no Makefile, so this is the
# equivalent of `make release-part PART=<n>`.
#
#   scripts/release-part.sh <1|2>   create the local branch release/production-<n> from origin/production, bring
#                                   the files of that part from origin/qa (git checkout origin/qa -- <paths>) and
#                                   commit them. Nothing is pushed: push and open the PR yourself.
#   scripts/release-part.sh --list  how many files each part has with the current origin/qa
#
# Part 3 is the normal qa -> production PR (everything left, mobile included): it is not prepared here.
# The parts are documented in docs/BRANCHING.md ("Promoting production in parts").
set -euo pipefail

MAX_FILES=65
QA=origin/qa
PRODUCTION=origin/production

die() { echo "error: $*" >&2; exit 1; }

# Pathspecs of a part, one per line. ':(glob)*' is the files of the repository root.
part_specs() {
  case $1 in
    1) printf '%s\n' ':(glob)*' .github scripts shared docs desktop ;;
    2) printf '%s\n' web ;;
    3) printf '%s\n' . ':(exclude,glob)*' ':(exclude).github' ':(exclude)scripts' ':(exclude)shared' \
         ':(exclude)docs' ':(exclude)desktop' ':(exclude)web' ;;
  esac
}
part_label() {
  case $1 in
    1) echo "base and desktop" ;;
    2) echo "web" ;;
    3) echo "everything else, mobile included" ;;
  esac
}

# Files of a part that differ between production and qa: "<status><TAB><path>" (A, M or D).
part_changes() {
  local specs
  mapfile -t specs < <(part_specs "$1")
  git diff --name-status --no-renames "$PRODUCTION" "$QA" -- "${specs[@]}" | sed -E 's/^([A-Z])[0-9]*\t/\1\t/'
}

git fetch -q origin

case "${1:-}" in
  --list)
    for n in 1 2 3; do
      printf 'part %s (%s): %s files\n' "$n" "$(part_label "$n")" "$(part_changes "$n" | wc -l)"
    done
    exit 0
    ;;
  1 | 2) n=$1 ;;
  3) die "part 3 is the normal qa -> production pull request; nothing to prepare." ;;
  *) die "usage: $0 <1|2> | --list" ;;
esac

branch=release/production-$n
[ -z "$(git status --porcelain)" ] || die "the working tree has changes: commit or stash them first."
if git show-ref --verify --quiet "refs/heads/$branch"; then die "branch $branch already exists."; fi

changes=$(part_changes "$n")
[ -n "$changes" ] || die "part $n has no files that differ between $PRODUCTION and $QA."
total=$(wc -l <<<"$changes")
[ "$total" -le "$MAX_FILES" ] || die "part $n has $total files (the limit is $MAX_FILES): move paths to another part in $0 and docs/BRANCHING.md."

mapfile -t present < <(awk -F'\t' '$1 != "D" { print $2 }' <<<"$changes")
mapfile -t removed < <(awk -F'\t' '$1 == "D" { print $2 }' <<<"$changes")
qa_sha=$(git rev-parse --short "$QA")

git switch -q --no-track -c "$branch" "$PRODUCTION"
if [ "${#present[@]}" -gt 0 ]; then git checkout "$QA" -- "${present[@]}"; fi
if [ "${#removed[@]}" -gt 0 ]; then git rm -q -- "${removed[@]}"; fi

git commit -q -m "🚀 release(production): promote part $n of 3, $(part_label "$n") (YAW-223)" \
  -m "$total files taken from $QA at $qa_sha; none of them differs from qa. Parts 1 and 2 are verified but not released: the v1.0.0 tag comes with part 3."

# Every file of the part must now equal qa (the guard of the pull request checks the same).
mapfile -t all < <(awk -F'\t' '{ print $2 }' <<<"$changes")
git diff --quiet "$QA" HEAD -- "${all[@]}" || die "a file of part $n differs from $QA after the commit."

echo "Branch $branch ready with $total files from $QA ($qa_sha). Push it and open the PR to production yourself:"
echo "  git push -u origin $branch"
