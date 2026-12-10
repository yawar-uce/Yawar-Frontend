#!/usr/bin/env bash
# Suite "unit" (YAW-223): the Vitest projects the plan chose (FLAGS), with the 70 % gate only when COVERAGE=true (every project).
set -euo pipefail
cov=()
if [ "${COVERAGE:-false}" = true ]; then
  cov=(--coverage '--coverage.include=desktop/src/**/*.js' --coverage.include=shared/src/roles.ts --coverage.include=scripts/target.mjs
    '--coverage.include=web/src/{config,auth/keycloakAuth,auth/returnTo,pages/deleteConfirm,pages/profileForm,pages/saveFile}.ts')
fi
# shellcheck disable=SC2086
npx vitest run ${FLAGS:?FLAGS is required} "${cov[@]}" --reporter=default --reporter=junit --outputFile.junit=test-results/unit.xml
