#!/usr/bin/env bash
# Suite "e2e web" (YAW-223): Playwright in Chromium against the Vite server, Keycloak and the API simulated by routes.
# Then, as steps of this same job (YAW-247): the visual regression of the main screens (visual-web.sh) and the performance
# budget, bundle size and Lighthouse (lighthouse-web.sh). The browser is installed once, here.
set -euo pipefail
npx playwright install --with-deps chromium
export YAWAR_PLAYWRIGHT_READY=1
PLAYWRIGHT_JUNIT_OUTPUT_FILE="$PWD/test-results/e2e-web.xml" npm run e2e:mock --workspace @yawar/web
bash .github/suites/visual-web.sh
bash .github/suites/lighthouse-web.sh
