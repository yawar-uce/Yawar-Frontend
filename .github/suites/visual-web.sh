#!/usr/bin/env bash
# Visual regression of the web app (YAW-247): Playwright in Chromium compares the main screens with the baselines of
# web/e2e-mock/__screenshots__ (Linux + Chromium, the runner of CI). Keycloak and the API are simulated by routes.
# It is a step of the suite "e2e web" (e2e-web.sh calls it), so it adds no job; a difference fails that job and the report
# of the differences (expected, actual, diff) is in the artifact web/playwright-report/visual.
set -euo pipefail
# e2e-web.sh has already installed the browser (YAWAR_PLAYWRIGHT_READY=1); run alone, this script installs it itself.
if [ "${YAWAR_PLAYWRIGHT_READY:-}" != 1 ]; then npx playwright install --with-deps chromium; fi
mkdir -p test-results
VISUAL=1 PLAYWRIGHT_JUNIT_OUTPUT_FILE="$PWD/test-results/visual-web.xml" npm run e2e:mock --workspace @yawar/web
# A visual suite that ran nothing, or skipped everything, is not a pass.
bash .github/scripts/require-tests.sh test-results/visual-web.xml "visual web"
