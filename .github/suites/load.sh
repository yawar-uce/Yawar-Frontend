#!/usr/bin/env bash
# Suite "load (k6)" (YAW-223, YAW-247): the web image built from web/Dockerfile, started like in production (the CPU and
# memory it gets are limited), checked for what it must send (scripts/check-web-image.sh: compression, cache, security
# headers) and then hit with k6: load (50 users, 30 s), stress (up to 300 users) and spike (a jump to 400), about 2.5 minutes
# in all. The thresholds and the checks are written as JUnit cases (test-results/load.xml) and as a table (load-results).
# The names, the port and the limits can be changed with the variables below, to run it next to other containers.
set -euo pipefail

image=${WEB_IMAGE:-yawar/web:load}
name=${WEB_NAME:-web}
port=${WEB_PORT:-8080}
# Without a limit the image would use the whole runner and a regression in the CPU it needs would not show.
limits=${WEB_LIMITS:---cpus 0.5 --memory 128m}
k6_image=${K6_IMAGE:-grafana/k6:1.0.0}

docker build -f web/Dockerfile -t "$image" .
# shellcheck disable=SC2086 # $limits is a list of options
docker run -d --name "$name" $limits -p "$port:8080" -e API_URL=http://localhost:8000 -e KEYCLOAK_URL=http://localhost:8081 \
  -e REALM=yawar-dev -e CLIENT_ID=yawar-web "$image"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 30); do
  curl -fs "http://localhost:$port/" >/dev/null && break
  sleep 1
done
curl -fs "http://localhost:$port/" >/dev/null || { docker logs "$name"; exit 1; }

mkdir -m 777 -p load-results test-results
status=0
bash scripts/check-web-image.sh "http://localhost:$port" || status=$?
docker run --rm --network host -e "BASE_URL=http://localhost:$port" -e "SCENARIO=${SCENARIO:-all}" \
  -v "$PWD/load-tests:/scripts:ro" -v "$PWD/load-results:/results" "$k6_image" run /scripts/web.js || status=$?
cp load-results/load.xml test-results/load.xml 2>/dev/null || true
[ -f load-results/summary.md ] && [ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat load-results/summary.md >> "$GITHUB_STEP_SUMMARY"
exit "$status"
