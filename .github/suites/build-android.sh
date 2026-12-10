#!/usr/bin/env bash
# Build "build android" (YAW-221, YAW-226): the web app into the Android project, the debug APK and the check that it is a
# complete, signed package. The APK goes to RUNNER_TEMP, where the workflow uploads it.
set -euo pipefail
npm run build --workspace @yawar/mobile
(cd mobile/android && ./gradlew --console=plain --no-daemon assembleDebug)
cp mobile/android/app/build/outputs/apk/debug/app-debug.apk "${RUNNER_TEMP:?}/yawar-local-debug.apk"
.github/scripts/verify-app.sh "$RUNNER_TEMP"/yawar-*-debug.apk
