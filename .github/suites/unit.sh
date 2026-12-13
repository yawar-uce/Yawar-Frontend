#!/usr/bin/env bash
# Suite "unit" (YAW-223): the Vitest projects the plan chose (FLAGS), with the 70 % gate only when COVERAGE=true (every project).
set -euo pipefail
cov=()
if [ "${COVERAGE:-false}" = true ]; then
  cov=(--coverage '--coverage.include=desktop/src/**/*.js' --coverage.include=desktop/shell/offlineState.js "--coverage.include=shared/src/{roles,problem,guayaquilTime,points,pointDraft}.ts" --coverage.include=scripts/target.mjs
    --coverage.include=scripts/check-bundle-size.mjs --coverage.include=scripts/check-contracts.mjs --coverage.include=scripts/lighthouse-audit.mjs
    '--coverage.include=web/src/{config,theme,contrastRatio,auth/keycloakAuth,auth/returnTo,pages/deleteConfirm,pages/profileForm,pages/saveFile,pages/dashboard/dashboardConfig,pages/pointsView,pages/pointsAdminView,pages/pointForm,ui/iconsInUse}.ts')
fi
# The mobile project (shell of the Android app) joins the 70 % gate when the plan runs it.
if [ "${COVERAGE:-false}" = true ] && [[ "${FLAGS:-}" == *'--project mobile'* ]]; then
  cov+=('--coverage.include=mobile/shell/{appTheme,backButton,offlineState,offlineView,offlineOverlay}.js' '--coverage.include=mobile/scripts/{shellAssets,androidVersion}.mjs')
fi
# shellcheck disable=SC2086
npx vitest run ${FLAGS:?FLAGS is required} "${cov[@]}" --reporter=default --reporter=junit --outputFile.junit=test-results/unit.xml
