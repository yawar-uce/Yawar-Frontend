#!/usr/bin/env bash
# Suite "e2e mobile" (YAW-223): the web bundle of the Android app (the one Capacitor copies into the APK) in Chromium with the
# profile of a phone, Keycloak and the API simulated by routes. No emulator: the scenarios on a real emulator are in mobile/e2e.
set -euo pipefail
npx playwright install --with-deps chromium
npm run build --workspace @yawar/mobile
PLAYWRIGHT_JUNIT_OUTPUT_FILE="$PWD/test-results/e2e-mobile.xml" npm run e2e:mock --workspace @yawar/mobile
