#!/bin/sh
# Writes /config.js (served by nginx) and the Content-Security-Policy from the environment at every container start
# (YAW-17, YAW-331). Run by the entrypoint of the nginx image; a missing or unsafe value stops the container.
# API_URL is the execute-api address while the edge of the environment is on, and its public host while it is off.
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

# origin <name> <url>: the scheme and the host, which is what connect-src takes.
origin() {
  found=$(printf '%s\n' "$2" | sed -nE 's#^(https?://[A-Za-z0-9._-]+(:[0-9]+)?)(/.*)?$#\1#p')
  if [ -z "$found" ]; then
    echo "yawar: the environment variable $1 must be an http(s) address" >&2
    exit 1
  fi
  printf '%s' "$found"
}
api_origin=$(origin API_URL "$API_URL")
keycloak_origin=$(origin KEYCLOAK_URL "$KEYCLOAK_URL")

# Optional: the host of the WebSocket (/ws, the messages in real time) where it is not the one of the API. An API behind Amazon API
# Gateway cannot carry it, so it stays on the load balancer (ADR-051 of the backend). The app adds /ws by itself.
WS_URL=${WS_URL:-}
case $WS_URL in
  *[!A-Za-z0-9:/._-]*) socket_origin= ;;
  '') socket_origin=ws${api_origin#http} ;;
  *) socket_origin=$(printf '%s\n' "$WS_URL" | sed -nE '/^wss?:\/\/[A-Za-z0-9._-]+(:[0-9]+)?$/p') ;;
esac
if [ -z "$socket_origin" ]; then
  echo "yawar: the environment variable WS_URL must be ws(s)://<host>[:port], without a path" >&2
  exit 1
fi
# The WebSocket may go to that host and to no other.
connect="'self' $api_origin $socket_origin"
[ "$keycloak_origin" = "$api_origin" ] || connect="$connect $keycloak_origin"

# Optional: `off` hides the Google sign-in where the realm has no Google identity provider. On by default.
GOOGLE_SIGN_IN=${GOOGLE_SIGN_IN:-on}
case $GOOGLE_SIGN_IN in
  on | off) ;;
  *)
    echo "yawar: the environment variable GOOGLE_SIGN_IN must be on or off" >&2
    exit 1
    ;;
esac

# Optional: seconds before its expiry at which the app renews the access token.
TOKEN_REFRESH_MARGIN_SECONDS=${TOKEN_REFRESH_MARGIN_SECONDS:-60}
case $TOKEN_REFRESH_MARGIN_SECONDS in
  *[!0-9]* | 0*)
    echo "yawar: the environment variable TOKEN_REFRESH_MARGIN_SECONDS must be a positive number" >&2
    exit 1
    ;;
esac

mkdir -p /tmp/yawar
cat >/tmp/yawar/config.js <<CONFIG
window.__YAWAR_CONFIG__ = {
  "apiUrl": "$API_URL",
  "wsUrl": "$WS_URL",
  "keycloakUrl": "$KEYCLOAK_URL",
  "realm": "$REALM",
  "clientId": "$CLIENT_ID",
  "googleSignIn": "$GOOGLE_SIGN_IN",
  "refreshMarginSeconds": "$TOKEN_REFRESH_MARGIN_SECONDS"
};
CONFIG
echo "add_header Content-Security-Policy \"connect-src $connect\" always;" >/tmp/yawar/content-security-policy.inc
