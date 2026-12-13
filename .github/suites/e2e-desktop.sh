#!/usr/bin/env bash
# Suite "e2e desktop" (YAW-223): the Electron app, from its sources, on a virtual display (xvfb), with Keycloak and the API
# simulated by routes. The web build it serves is made here, from the same commit.
set -euo pipefail
sudo apt-get update -qq
sudo apt-get install -y -qq xvfb libgbm1 libnss3 libasound2t64 libgtk-3-0t64 >/dev/null
# The specs start Electron themselves, but Playwright also starts its own Chromium for the fixtures a test asks for.
npx playwright install --with-deps chromium
npm run build --workspace @yawar/desktop
PLAYWRIGHT_JUNIT_OUTPUT_FILE="$PWD/test-results/e2e-desktop.xml" xvfb-run -a npm run e2e:mock --workspace @yawar/desktop
