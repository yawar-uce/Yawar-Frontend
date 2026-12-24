#!/usr/bin/env bash
# What the web image (web/Dockerfile + web/nginx.conf) must send (YAW-247): compression, cache and security headers. It
# asks a running container with curl and fails when any expectation is not met; every one is printed, so a failure shows
# the whole picture. See docs/performance.md, section 4.
#
# Compression is proved by how the answer is made, not by how fast it is: a file served from its pre-compressed .gz
# (gzip_static) has a Content-Length and a strong ETag; the same file compressed on the fly is chunked and has a weak ETag
# (W/"..."). That holds on any machine, whatever its speed or load.
#
# Usage: scripts/check-web-image.sh [base-url]        (default http://localhost:8080)
#   GZIP_ENTRY_BUDGET  bytes the entry script may weigh on the wire (default 130000, the "Entry JS" budget of
#                      scripts/check-bundle-size.mjs)
#   WEB_CONTAINER      name of the container, to check inside it that the .gz files are next to the entry files (skipped
#                      when not set)
#   JUNIT_FILE         where to write the results as JUnit (one testcase per expectation); .github/suites/load.sh merges it
#                      into test-results/load.xml, the report "Results / load (k6)"
set -uo pipefail

base=${1:-http://localhost:8080}
budget=${GZIP_ENTRY_BUDGET:-130000}
container=${WEB_CONTAINER:-}
junit_file=${JUNIT_FILE:-}
failed=0
cases=()

# Every request has a bound: a container that hangs must fail the check, not the job.
curl_() { curl --connect-timeout 3 --max-time 20 "$@"; }

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' <<<"$1"; }
pass() { echo "ok    $1"; cases+=("    <testcase classname=\"web image\" name=\"$(xml "$1")\"/>"); }
fail() { echo "FAIL  $1"; failed=$((failed + 1)); cases+=("    <testcase classname=\"web image\" name=\"$(xml "$1")\"><failure message=\"$(xml "$1")\"/></testcase>"); }
skip() { echo "skip  $1"; cases+=("    <testcase classname=\"web image\" name=\"$(xml "$1")\"><skipped/></testcase>"); }

write_junit() {
  [ -n "$junit_file" ] || return 0
  mkdir -p "$(dirname "$junit_file")"
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    echo '<testsuites>'
    echo "  <testsuite name=\"web image (headers)\" tests=\"${#cases[@]}\" failures=\"$failed\" errors=\"0\" skipped=\"$(printf '%s\n' "${cases[@]}" | grep -c '<skipped/>')\">"
    printf '%s\n' "${cases[@]}"
    echo '  </testsuite>'
    echo '</testsuites>'
  } >"$junit_file"
}

# headers <path> [curl args]: the status line and the headers of a GET, one per line, names in lower case, no CR.
headers() { local path=$1; shift; curl_ -s -o /dev/null -D - "$@" "$base$path" | tr -d '\r' | awk 'NR == 1 { print; next } { i = index($0, ":"); if (i) print tolower(substr($0, 1, i - 1)) ":" substr($0, i + 1) }'; }
# header <headers> <name>: the value of a header (trimmed), empty when it is not there.
header() { grep -i "^$2:" <<<"$1" | head -1 | sed -E 's/^[^:]*:[[:space:]]*//'; }
status() { head -1 <<<"$1" | awk '{ print $2 }'; }

# expect <what> <actual> <wanted>
expect() { if [ "$2" = "$3" ]; then pass "$1: $2"; else fail "$1: got '$2', wanted '$3'"; fi; }

index=$(curl_ -s "$base/")
entry=$(grep -oE '/assets/index-[^"]+\.js' <<<"$index" | head -1)
css=$(grep -oE '/assets/index-[^"]+\.css' <<<"$index" | head -1)
font=$(grep -oE '/assets/[^"]+\.woff2' <<<"$index" | head -1)
if [ -z "$entry" ] || [ -z "$css" ] || [ -z "$font" ]; then
  fail "index.html does not name the entry script, the stylesheet and a font (is $base the web image?)"
  write_junit
  exit 1
fi
echo "entry $entry, stylesheet $css, font $font"

# Compression: only when the client asks for it, and the entry script fits the gzip budget on the wire.
for file in "$entry" "$css"; do
  gzipped=$(headers "$file" -H 'Accept-Encoding: gzip')
  expect "$file with gzip is compressed" "$(header "$gzipped" content-encoding)" gzip
  expect "$file without gzip is not compressed" "$(header "$(headers "$file" -H 'Accept-Encoding: identity')" content-encoding)" ''
  expect "$file says Vary: Accept-Encoding" "$(header "$gzipped" vary)" Accept-Encoding
  # Pre-compressed (gzip_static): the length is known before sending and the ETag is strong. On the fly it is chunked and the
  # ETag weak, so these two fail when the .gz files are missing or gzip_static is off, however fast the machine is.
  length=$(header "$gzipped" content-length)
  if [[ "$length" =~ ^[0-9]+$ ]] && [ -z "$(header "$gzipped" transfer-encoding)" ]; then
    pass "$file with gzip has a Content-Length ($length), so it is not chunked"
  else
    fail "$file with gzip has no Content-Length or is chunked (compressed on the fly instead of served from the .gz)"
  fi
  etag=$(header "$gzipped" etag)
  if [[ "$etag" == \"* ]]; then
    pass "$file with gzip has a strong ETag ($etag)"
  else
    fail "$file with gzip has no strong ETag (got '$etag'; a W/ prefix means compressed on the fly)"
  fi
done
wire=$(curl_ -s -o /dev/null -H 'Accept-Encoding: gzip' -w '%{size_download}' "$base$entry")
if [ "$wire" -le "$budget" ] && [ "$wire" -gt 0 ]; then pass "entry script on the wire: $wire bytes (budget $budget)"; else fail "entry script on the wire: $wire bytes (budget $budget)"; fi
expect "$font (woff2) is not recompressed" "$(header "$(headers "$font" -H 'Accept-Encoding: gzip')" content-encoding)" ''

# The .gz files are in the image next to the files they compress (the build ran scripts/precompress.mjs).
if [ -n "$container" ] && command -v docker >/dev/null 2>&1; then
  for file in "$entry" "$css"; do
    if docker exec "$container" ls "/usr/share/nginx/html$file.gz" >/dev/null 2>&1; then
      pass "$file.gz exists next to $file in the container"
    else
      fail "$file.gz does not exist next to $file in the container"
    fi
  done
else
  skip "the .gz files next to the entry files (no WEB_CONTAINER, or no docker)"
fi
# They are an implementation detail: a request for one is a 404, and gzip_static still reads them for the real file.
gz=$(headers "$entry.gz")
expect "$entry.gz asked for directly: status" "$(status "$gz")" 404
expect "$entry.gz asked for directly: X-Content-Type-Options" "$(header "$gz" x-content-type-options)" nosniff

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
expect "/donor/profile is index.html" "$(curl_ -s "$base/donor/profile" | cmp -s - <(curl_ -s "$base/index.html") && echo yes || echo no)" yes
# A file that does not exist under /assets/ is a real 404 and carries no cache header.
missing=$(headers /assets/does-not-exist.js)
expect "/assets/does-not-exist.js status" "$(status "$missing")" 404
expect "/assets/does-not-exist.js cache" "$(header "$missing" cache-control)" ''
expect "/config.js status" "$(status "$(headers /config.js)")" 200
expect "/config.js has the runtime configuration" "$(curl_ -s "$base/config.js" | grep -c '__YAWAR_CONFIG__')" 1

# A redirect keeps the visitor on the address he used: nginx listens on 8080 inside the container, and an absolute Location
# would carry that port behind a load balancer or a port mapping.
redirect=$(headers /assets)
expect "/assets (no slash) redirects" "$(status "$redirect")" 301
expect "/assets (no slash) Location is relative, without the container port" "$(header "$redirect" location)" /assets/

# The page may call itself, the API, the WebSocket (wsUrl, else on the host of the API; YAW-378) and Keycloak of its environment (YAW-331): the addresses of /config.js, origins only.
config=$(curl_ -s "$base/config.js")
address() { sed -nE "s#^ *\"$1\": \"((https?|wss?)://[^/\"]+).*#\1#p" <<<"$config"; }
socket=$(address wsUrl)
policy="connect-src 'self' $(address apiUrl) ${socket:-$(address apiUrl | sed 's/^http/ws/')}"
[ "$(address keycloakUrl)" = "$(address apiUrl)" ] || policy+=" $(address keycloakUrl)"

# Security headers on html, assets, the runtime file and an error.
for path in / /donor/profile "$entry" "$css" "$font" /config.js /assets/does-not-exist.js; do
  response=$(headers "$path")
  expect "$path X-Content-Type-Options" "$(header "$response" x-content-type-options)" nosniff
  expect "$path Referrer-Policy" "$(header "$response" referrer-policy)" strict-origin-when-cross-origin
  expect "$path X-Frame-Options" "$(header "$response" x-frame-options)" SAMEORIGIN
  expect "$path Content-Security-Policy" "$(header "$response" content-security-policy)" "$policy"
done
# ... and on the errors that nginx makes before any location is chosen: a path that climbs above the root (400) and a request
# line longer than the buffers (414).
long=$(head -c 9000 /dev/zero | tr '\0' a)
for probe in "400 /../../etc/passwd --path-as-is" "414 /$long"; do
  read -r code path option <<<"$probe"
  # shellcheck disable=SC2086 # $option is empty or one curl option
  response=$(headers "$path" $option)
  expect "an error $code from nginx: status" "$(status "$response")" "$code"
  expect "an error $code from nginx: X-Content-Type-Options" "$(header "$response" x-content-type-options)" nosniff
  expect "an error $code from nginx: Referrer-Policy" "$(header "$response" referrer-policy)" strict-origin-when-cross-origin
  expect "an error $code from nginx: X-Frame-Options" "$(header "$response" x-frame-options)" SAMEORIGIN
done
# The server does not say which version it is.
if grep -qi '^server: nginx/' <<<"$(headers /)"; then fail "the Server header shows the version"; else pass "the Server header has no version"; fi

write_junit
if [ "$failed" -gt 0 ]; then echo "$failed expectation(s) of the web image failed."; exit 1; fi
echo "The web image sends what it must."
