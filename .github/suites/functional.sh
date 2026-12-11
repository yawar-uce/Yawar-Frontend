#!/usr/bin/env bash
# Suite "functional" (YAW-223): the screens of web (Testing Library) and the client of shared against an HTTP server.
set -euo pipefail
cov=()
if [ "${COVERAGE:-false}" = true ]; then cov=(--coverage '--coverage.include=web/src/**/*.tsx'); fi
# shellcheck disable=SC2086
npx vitest run ${FLAGS:?FLAGS is required} "${cov[@]}" --reporter=default --reporter=junit --outputFile.junit=test-results/functional.xml
