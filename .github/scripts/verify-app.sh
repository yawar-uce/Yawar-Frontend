#!/usr/bin/env bash
# Checks that the app packages are complete and not corrupt, then writes their SHA-256 (YAW-226):
#   .exe  a Windows PE file (MZ header and PE signature where the header points), not a truncated download;
#   .apk  the ZIP test of every entry, AndroidManifest.xml, classes.dex and resources.arsc inside, and the signature
#         (apksigner, when the Android build tools are installed).
# SHA256SUMS is written next to the files (one per folder) and checked again.
#
# Usage: .github/scripts/verify-app.sh <file> [file ...]      Runs in Git Bash on Windows too.
set -euo pipefail

[ $# -gt 0 ] || { echo "usage: $0 <file.exe|file.apk> ..." >&2; exit 2; }
fail() { echo "::error::$1"; exit 1; }
summary() { echo "$1" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"; }
summary "### App integrity (YAW-226)"
summary ""
summary "| File | Size | SHA-256 |"
summary "|---|---|---|"

apksigner=""
if [ -n "${ANDROID_HOME:-}" ]; then
  apksigner=$(find "$ANDROID_HOME/build-tools" -name apksigner -type f 2>/dev/null | sort -V | tail -1 || true)
fi

for file in "$@"; do
  [ -f "$file" ] || fail "$file does not exist"
  size=$(wc -c <"$file" | tr -d ' ')
  [ "$size" -gt 1000000 ] || fail "$file is only $size bytes: incomplete build"
  case $file in
    *.exe)
      [ "$(head -c 2 "$file")" = MZ ] || fail "$file has no MZ header: not a Windows program"
      offset=$(od -An -tu4 -j 60 -N 4 "$file" | tr -d ' ')
      signature=$(od -An -tx1 -j "$offset" -N 4 "$file" | tr -d ' \n')
      [ "$signature" = 50450000 ] || fail "$file has no PE signature at offset $offset: corrupt executable"
      ;;
    *.apk)
      unzip -tq "$file" >/dev/null 2>&1 || fail "$file fails the ZIP test: truncated or corrupt APK"
      for entry in AndroidManifest.xml classes.dex resources.arsc; do
        unzip -l "$file" "$entry" >/dev/null 2>&1 || fail "$file has no $entry"
      done
      if [ -n "$apksigner" ]; then
        "$apksigner" verify "$file" || fail "$file: the APK signature does not verify"
      else
        echo "apksigner not found (ANDROID_HOME unset): signature not checked"
      fi
      ;;
    *) fail "$file: only .exe and .apk are checked" ;;
  esac
  sum=$(sha256sum "$file" | cut -d' ' -f1)
  echo "ok   $file ($size bytes) sha256 $sum"
  summary "| \`$(basename "$file")\` | $((size / 1048576)) MiB | \`$sum\` |"
done

# One SHA256SUMS per folder, with the names only, so it can be checked after a download.
while IFS= read -r dir; do
  (
    cd "$dir"
    : >SHA256SUMS
    for f in "$@"; do
      if [ "$(dirname "$f")" = "$dir" ]; then sha256sum "$(basename "$f")" >>SHA256SUMS; fi
    done
    sha256sum -c --quiet SHA256SUMS
  )
done < <(for f in "$@"; do dirname "$f"; done | sort -u)
