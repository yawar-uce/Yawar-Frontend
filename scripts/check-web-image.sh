#!/usr/bin/env bash
# What the web image (web/Dockerfile + web/nginx.conf) must send (YAW-247): compression, cache and security headers. It
# asks a running container with curl and fails when any expectation is not met; every one is printed, so a failure shows
# the whole picture. See docs/performance.md, section 4.
#
# Usage: scripts/check-web-image.sh [base-url]        (default http://localhost:8080)
#   GZIP_ENTRY_BUDGET  bytes the entry script may weigh on the wire (default 130000, the "Entry JS" budget of
#                      scripts/check-bundle-size.mjs)
set -uo pipefail

base=${1:-http://localhost:8080}
budget=${GZIP_ENTRY_BUDGET:-130000}
failed=0

pass() { echo "ok    $1"; }
fail() { echo "FAIL  $1"; failed=$((failed + 1)); }

# headers <path> [curl args]: the status line and the headers of a GET, one per line, names in lower case, no CR.
headers() { local path=$1; shift; curl -s -o /dev/null -D - "$@" "$base$path" | tr -d '\r' | awk 'NR == 1 { print; next } { i = index($0, ":"); if (i) print tolower(substr($0, 1, i - 1)) ":" substr($0, i + 1) }'; }
# header <headers> <name>: the value of a header (trimmed), empty when it is not there.
header() { grep -i "^$2:" <<<"$1" | head -1 | sed -E 's/^[^:]*:[[:space:]]*//'; }
status() { head -1 <<<"$1" | awk '{ print $2 }'; }

# expect <what> <actual> <wanted>
expect() { if [ "$2" = "$3" ]; then pass "$1: $2"; else fail "$1: got '$2', wanted '$3'"; fi; }

index=$(curl -s "$base/")
entry=$(grep -oE '/assets/index-[^"]+\.js' <<<"$index" | head -1)
css=$(grep -oE '/assets/index-[^"]+\.css' <<<"$index" | head -1)
font=$(grep -oE '/assets/[^"]+\.woff2' <<<"$index" | head -1)
if [ -z "$entry" ] || [ -z "$css" ] || [ -z "$font" ]; then
  echo "FAIL  index.html does not name the entry script, the stylesheet and a font (is $base the web image?)"
  exit 1
fi
echo "entry $entry, stylesheet $css, font $font"

# Compression: only when the client asks for it, and the entry script fits the gzip budget on the wire.
for file in "$entry" "$css"; do
  expect "$file with gzip is compressed" "$(header "$(headers "$file" -H 'Accept-Encoding: gzip')" content-encoding)" gzip
  expect "$file without gzip is not compressed" "$(header "$(headers "$file" -H 'Accept-Encoding: identity')" content-encoding)" ''
  expect "$file says Vary: Accept-Encoding" "$(header "$(headers "$file" -H 'Accept-Encoding: gzip')" vary)" Accept-Encoding
done
wire=$(curl -s -o /dev/null -H 'Accept-Encoding: gzip' -w '%{size_download}' "$base$entry")
if [ "$wire" -le "$budget" ] && [ "$wire" -gt 0 ]; then pass "entry script on the wire: $wire bytes (budget $budget)"; else fail "entry script on the wire: $wire bytes (budget $budget)"; fi
expect "$font (woff2) is not recompressed" "$(header "$(headers "$font" -H 'Accept-Encoding: gzip')" content-encoding)" ''

# Cache-Control by class of path.
immutable='public, max-age=31536000, immutable'
expect "$entry cache" "$(header "$(headers "$entry")" cache-control)" "$immutable"
expect "$css cache" "$(header "$(headers "$css")" cache-control)" "$immutable"
expect "$font cache" "$(header "$(headers "$font")" cache-control)" "$immutable"
for path in / /index.html /silent-check-sso.html /robots.txt /favicon.svg /icon-maskable.svg; do
  expect "$path cache" "$(header "$(headers "$path")" cache-control)" no-cache
done
expect "/config.js cache" "$(header "$(headers /config.js)" cache-control)" no-store

# The single-page app: a deep link is index.html (200, revalidated, never the immutable header).
deep=$(headers /donor/profile)
expect "/donor/profile status" "$(status "$deep")" 200
expect "/donor/profile cache" "$(header "$deep" cache-control)" no-cache
expect "/donor/profile is index.html" "$(curl -s "$base/donor/profile" | cmp -s - <(curl -s "$base/index.html") && echo yes || echo no)" yes
# A file that does not exist under /assets/ is a real 404 and carries no cache header.
missing=$(headers /assets/does-not-exist.js)
expect "/assets/does-not-exist.js status" "$(status "$missing")" 404
expect "/assets/does-not-exist.js cache" "$(header "$missing" cache-control)" ''
expect "/config.js status" "$(status "$(headers /config.js)")" 200
expect "/config.js has the runtime configuration" "$(curl -s "$base/config.js" | grep -c '__YAWAR_CONFIG__')" 1

# Security headers on html, assets, the runtime file and an error.
for path in / /donor/profile "$entry" "$css" "$font" /config.js /assets/does-not-exist.js; do
  response=$(headers "$path")
  expect "$path X-Content-Type-Options" "$(header "$response" x-content-type-options)" nosniff
  expect "$path Referrer-Policy" "$(header "$response" referrer-policy)" strict-origin-when-cross-origin
  expect "$path X-Frame-Options" "$(header "$response" x-frame-options)" SAMEORIGIN
done
# The server does not say which version it is.
if grep -qi '^server: nginx/' <<<"$(headers /)"; then fail "the Server header shows the version"; else pass "the Server header has no version"; fi

if [ "$failed" -gt 0 ]; then echo "$failed expectation(s) of the web image failed."; exit 1; fi
echo "The web image sends what it must."
