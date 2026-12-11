#!/usr/bin/env bash
# Performance budget of the web app (YAW-247): bundle size and Lighthouse CI on the production build, a step of the suite
# "e2e web" (e2e-web.sh calls it), so it adds no job. See docs/performance.md.
#  - Bundle size (scripts/check-bundle-size.mjs): gzip budgets by class of file, and the fonts of the first paint of "/".
#  - Lighthouse (scripts/lighthouse-audit.mjs): the home page of a visitor ("/") 3 times, median of performance,
#    accessibility, best-practices and seo >= 0.9, on a copy of the build whose Keycloak is a local stub (no Keycloak
#    needed), and a check that the page audited is the real landing and not a loading state. Four audits: mobile and
#    desktop against a stub that answers; mobile with Keycloak unreachable; mobile with a silent check that never answers.
#    The last two are what catch a page that waits for Keycloak: an instant stub hides that.
# It uses the Chromium of Playwright (CHROME_PATH). Both checks always run; the step fails if either failed.
# The reports are in web/lighthouse-results/{mobile,desktop,mobile-down,mobile-hang} (artifact of the job).
set -euo pipefail
# e2e-web.sh has already installed the browser (YAWAR_PLAYWRIGHT_READY=1); run alone, this script installs it itself.
if [ "${YAWAR_PLAYWRIGHT_READY:-}" != 1 ]; then npx playwright install --with-deps chromium; fi
npm run build --workspace @yawar/web
CHROME_PATH=$(cd web && node -p "require('@playwright/test').chromium.executablePath()")
export CHROME_PATH
status=0
npm run size --workspace @yawar/web || status=1
npm run lighthouse --workspace @yawar/web || status=1
exit "$status"
