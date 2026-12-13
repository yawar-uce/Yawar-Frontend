#!/bin/sh
# Writes /config.js (served by nginx) from the environment at every container start (YAW-17). Run by the entrypoint of
# the nginx image; a missing or unsafe value stops the container.
set -eu

for name in API_URL KEYCLOAK_URL REALM CLIENT_ID; do
  eval "value=\${$name:-}"
  # shellcheck disable=SC2154 # assigned by the eval above
  case $value in
    '')
      echo "yawar: the environment variable $name is required" >&2
      exit 1
      ;;
    # Only what URLs, realm and client names need, so a value can never leave its JavaScript string.
    *[!A-Za-z0-9:/._-]*)
      echo "yawar: the environment variable $name has characters that are not allowed" >&2
      exit 1
      ;;
  esac
done

# Optional: `off` hides the Google sign-in where the realm has no Google identity provider. On by default.
GOOGLE_SIGN_IN=${GOOGLE_SIGN_IN:-on}
case $GOOGLE_SIGN_IN in
  on | off) ;;
  *)
    echo "yawar: the environment variable GOOGLE_SIGN_IN must be on or off" >&2
    exit 1
    ;;
esac

mkdir -p /tmp/yawar
cat >/tmp/yawar/config.js <<CONFIG
window.__YAWAR_CONFIG__ = {
  "apiUrl": "$API_URL",
  "keycloakUrl": "$KEYCLOAK_URL",
  "realm": "$REALM",
  "clientId": "$CLIENT_ID",
  "googleSignIn": "$GOOGLE_SIGN_IN"
};
CONFIG
