#!/usr/bin/env bash
# Build "build desktop" (YAW-220, YAW-226): the portable Windows app and the check that it is a complete program.
set -euo pipefail
npm run dist:win:portable --workspace @yawar/desktop
.github/scripts/verify-app.sh desktop/dist/release/*.exe
