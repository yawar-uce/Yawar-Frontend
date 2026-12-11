#!/usr/bin/env bash
# Suite "e2e web" (YAW-223): Playwright in Chromium against the Vite server, Keycloak and the API simulated by routes.
# Then the visual regression of the main screens (YAW-247), a step of this same job: see visual-web.sh.
set -euo pipefail
npx playwright install --with-deps chromium
PLAYWRIGHT_JUNIT_OUTPUT_FILE="$PWD/test-results/e2e-web.xml" npm run e2e:mock --workspace @yawar/web
YAWAR_PLAYWRIGHT_READY=1 bash .github/suites/visual-web.sh
