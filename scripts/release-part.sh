#!/usr/bin/env bash
# Prepare one part of the first promotion to production (YAW-223). The repo has no Makefile, so this is the
# equivalent of `make release-part`.
#
# The files that differ between origin/production and origin/qa are put in a fixed order and cut into N parts of 40 to
# 50 files (never more than 50). The last part is the normal qa -> production pull request and carries what is left, the
# end of mobile included, so it is never prepared here. Order: CI and root config (root files, .github, scripts, docs),
# shared, desktop, web, any other path, mobile.
#
#   scripts/release-part.sh            prepare the next part (the number is the merged parts + 1)
#   scripts/release-part.sh <n>        prepare part <n> (use it only when the merged parts cannot be counted)
#   scripts/release-part.sh --list     the parts that are left, with their file count
#
# Preparing a part creates the local branch release/production-<n> from origin/production, brings the files from
# origin/qa (git checkout origin/qa -- <paths>) and commits them. Nothing is pushed: push and open the PR yourself.
# The cut is made again with what is left, so after a part is merged the next one is the next slice of the same order.
#
# Env (tests): QA_REF, PRODUCTION_REF (default origin/qa, origin/production), NO_FETCH=1, MERGED_PARTS=<n>.
set -euo pipefail

MIN_FILES=40
MAX_FILES=50
QA=${QA_REF:-origin/qa}
PRODUCTION=${PRODUCTION_REF:-origin/production}

die() { echo "error: $*" >&2; exit 1; }

# Name of the group of a path, by rank (awk and the label below use the same numbers).
rank_label() {
  case $1 in
    0) echo "CI and config" ;;
    1) echo "shared" ;;
    2) echo "desktop" ;;
    3) echo "web" ;;
    4) echo "other files" ;;
    5) echo "mobile" ;;
  esac
}

# Every file that differs, in promotion order: "<rank><TAB><status><TAB><path>" (status A, M or D).
ordered_changes() {
  git -c core.quotepath=off diff --name-status --no-renames "$PRODUCTION" "$QA" |
    sed -E 's/^([A-Z])[0-9]*\t/\1\t/' |
    awk -F'\t' '
      function rank(p) {
        if (p ~ /^shared\//) return 1
        if (p ~ /^desktop\//) return 2
        if (p ~ /^web\//) return 3
        if (p ~ /^mobile\//) return 5
        if (p ~ /^(\.github|scripts|docs)\// || p !~ /\//) return 0
        return 4
      }
      { print rank($2) "\t" $1 "\t" $2 }' |
    LC_ALL=C sort -t$'\t' -k1,1n -k3,3
}

# Sizes of the parts for <n> files, one per line, the last one is the qa -> production pull request. Each part but the
# last has MIN to MAX files: as even as possible, never above MAX.
part_sizes() {
  local left=$1 k size
  while [ "$left" -gt "$MAX_FILES" ]; do
    k=$(((left + MAX_FILES - 1) / MAX_FILES))
    size=$(((left + k - 1) / k))
    [ "$size" -ge "$MIN_FILES" ] || size=$MIN_FILES
    echo "$size"
    left=$((left - size))
  done
  [ "$left" -le 0 ] || echo "$left"
}

# "CI and config, shared and desktop" for the ranks that appear in the lines given on stdin.
theme() {
  local ranks r names=()
  mapfile -t ranks < <(cut -f1 | sort -un)
  for r in "${ranks[@]}"; do names+=("$(rank_label "$r")"); done
  case ${#names[@]} in
    0) echo "nothing" ;;
    1) echo "${names[0]}" ;;
    *) local last=${names[${#names[@]} - 1]} head
       head=$(printf '%s, ' "${names[@]:0:${#names[@]}-1}")
       echo "${head%, } and $last" ;;
  esac
}

merged_parts() {
  if [ -n "${MERGED_PARTS:-}" ]; then echo "$MERGED_PARTS"; return; fi
  gh pr list --base production --state merged --limit 100 --json headRefName --jq '[.[] | select(.headRefName | test("^release/production-[0-9]+$"))] | length'
}

[ "${NO_FETCH:-}" = 1 ] || git fetch -q origin

changes=$(ordered_changes)
total=$(grep -c . <<<"$changes" || true)
mapfile -t sizes < <(part_sizes "$total")
[ "${#sizes[@]}" -gt 0 ] || die "nothing differs between $PRODUCTION and $QA."

arg=${1:-next}
case $arg in
  --list | next | [0-9]*) ;;
  *) die "usage: $0 [--list | <n>]" ;;
esac
merged=$(merged_parts)
all=$((merged + ${#sizes[@]}))

if [ "$arg" = --list ]; then
  start=1
  for i in "${!sizes[@]}"; do
    slice=$(sed -n "${start},$((start + sizes[i] - 1))p" <<<"$changes")
    kind=""
    [ "$i" -lt $((${#sizes[@]} - 1)) ] || kind=" (the qa -> production pull request)"
    printf 'part %s of %s: %s files, %s%s\n' "$((merged + i + 1))" "$all" "${sizes[i]}" "$(theme <<<"$slice")" "$kind"
    start=$((start + sizes[i]))
  done
  exit 0
fi

n=$((merged + 1))
[ "$arg" = next ] || n=$arg
[ "$n" -eq $((merged + 1)) ] || die "part $n is not next: $merged parts are merged."
[ "${#sizes[@]}" -gt 1 ] || die "part $n of $all is the last one: it is the normal qa -> production pull request ($total files); nothing to prepare."

count=${sizes[0]}
slice=$(head -n "$count" <<<"$changes")
label=$(theme <<<"$slice")
branch=release/production-$n

[ -z "$(git status --porcelain)" ] || die "the working tree has changes: commit or stash them first."
if git show-ref --verify --quiet "refs/heads/$branch"; then die "branch $branch already exists."; fi

mapfile -t present < <(awk -F'\t' '$2 != "D" { print $3 }' <<<"$slice")
mapfile -t removed < <(awk -F'\t' '$2 == "D" { print $3 }' <<<"$slice")
qa_sha=$(git rev-parse --short "$QA")

git switch -q --no-track -c "$branch" "$PRODUCTION"
if [ "${#present[@]}" -gt 0 ]; then git checkout "$QA" -- "${present[@]}"; fi
if [ "${#removed[@]}" -gt 0 ]; then git rm -q -- "${removed[@]}"; fi

subject="🚀 release(production): part $n of $all — $label"
chars=$(printf '%s' "$subject" | LC_ALL=C.UTF-8 wc -m)
[ "$chars" -le 72 ] || subject="🚀 release(production): part $n of $all"
git commit -q -m "$subject" \
  -m "$count files taken from $QA at $qa_sha; none of them differs from qa. The parts before the last are verified but not released: the v1.0.0 tag comes with the last part."

# Every file of the part must now equal qa (the guard of the pull request checks the same).
mapfile -t every < <(awk -F'\t' '{ print $3 }' <<<"$slice")
git diff --quiet "$QA" HEAD -- "${every[@]}" || die "a file of part $n differs from $QA after the commit."

echo "Branch $branch ready: part $n of $all, $count files ($label), identical to $QA ($qa_sha)."
echo "Push it and open the PR to production yourself:"
echo "  git push -u origin $branch"
