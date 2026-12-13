#!/usr/bin/env bash
# Suite "load (k6)" (YAW-223, YAW-247): the web image built from web/Dockerfile, started like in production (the CPU and
# memory it gets are limited), checked for what it must send (scripts/check-web-image.sh: compression, cache, security
# headers) and then hit with k6: load (50 users, 30 s), stress (up to 300 users) and spike (a jump to 400), about 2.5 minutes
# in all. The thresholds and the checks of k6 and the expectations of the header check are written as JUnit cases, both in
# test-results/load.xml (the check "Results / load (k6)"), and the k6 results also as a table (load-results).
# The names, the port and the limits can be changed with the variables below, to run it next to other containers.
set -euo pipefail

image=${WEB_IMAGE:-yawar/web:load}
name=${WEB_NAME:-web}
port=${WEB_PORT:-8080}
# Without a limit the image would use the whole runner and a regression in the CPU it needs would not show.
limits=${WEB_LIMITS:---cpus 0.5 --memory 128m}
# Pinned by digest (the index of the multi-architecture image), like the base images of web/Dockerfile.
k6_image=${K6_IMAGE:-grafana/k6:1.0.0@sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279}

docker build -f web/Dockerfile -t "$image" .
# shellcheck disable=SC2086 # $limits is a list of options
docker run -d --name "$name" $limits -p "$port:8080" -e API_URL=http://localhost:8000 -e KEYCLOAK_URL=http://localhost:8081 \
  -e REALM=yawar-dev -e CLIENT_ID=yawar-web "$image"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 30); do
  curl -fs --connect-timeout 3 --max-time 10 "http://localhost:$port/" >/dev/null && break
  sleep 1
done
curl -fs --connect-timeout 3 --max-time 10 "http://localhost:$port/" >/dev/null || { docker logs "$name"; exit 1; }

mkdir -m 777 -p load-results test-results
rm -f load-results/load.xml load-results/web-image.xml
status=0
WEB_CONTAINER=$name JUNIT_FILE=load-results/web-image.xml bash scripts/check-web-image.sh "http://localhost:$port" || status=$?
docker run --rm --network host -e "BASE_URL=http://localhost:$port" -e "SCENARIO=${SCENARIO:-all}" \
  -v "$PWD/load-tests:/scripts:ro" -v "$PWD/load-results:/results" "$k6_image" run /scripts/web.js || status=$?
# One report with both suites: the expectations of the header check and the thresholds and checks of k6.
if [ -f load-results/web-image.xml ] || [ -f load-results/load.xml ]; then
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    echo '<testsuites>'
    for report in load-results/web-image.xml load-results/load.xml; do
      [ -f "$report" ] && sed -e '/^<?xml/d' -e '/^<\/\?testsuites>$/d' "$report"
    done
    echo '</testsuites>'
  } >test-results/load.xml
fi
[ -f load-results/summary.md ] && [ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat load-results/summary.md >> "$GITHUB_STEP_SUMMARY"
exit "$status"
