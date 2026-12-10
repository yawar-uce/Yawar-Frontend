#!/usr/bin/env bash
# Suite "load (k6)" (YAW-223): the web image built from web/Dockerfile, started like in production, 50 users for 30 seconds
# with k6. The thresholds and the checks are written as JUnit cases (test-results/load.xml) and as a table (load-results).
set -euo pipefail

docker build -f web/Dockerfile -t yawar/web:load .
docker run -d --name web -p 8080:8080 -e API_URL=http://localhost:8000 -e KEYCLOAK_URL=http://localhost:8081 \
  -e REALM=yawar-dev -e CLIENT_ID=yawar-web yawar/web:load
trap 'docker rm -f web >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 30); do
  curl -fs http://localhost:8080/ >/dev/null && break
  sleep 1
done
curl -fs http://localhost:8080/ >/dev/null || { docker logs web; exit 1; }

mkdir -m 777 -p load-results test-results
status=0
docker run --rm --network host -e BASE_URL=http://localhost:8080 \
  -v "$PWD/load-tests:/scripts:ro" -v "$PWD/load-results:/results" grafana/k6:1.0.0 run /scripts/web.js || status=$?
cp load-results/load.xml test-results/load.xml 2>/dev/null || true
[ -f load-results/summary.md ] && [ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat load-results/summary.md >> "$GITHUB_STEP_SUMMARY"
exit "$status"
