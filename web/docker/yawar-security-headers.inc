# Headers of every response of the web image (included by each location of nginx.conf).
add_header X-Content-Type-Options nosniff always;
add_header Referrer-Policy strict-origin-when-cross-origin always;
# The app frames its own /silent-check-sso.html (Keycloak check-sso), so the page may be framed by its own origin only.
add_header X-Frame-Options SAMEORIGIN always;
# Content-Security-Policy: the addresses of the API and Keycloak are runtime values, so 40-yawar-config.sh writes it.
include /tmp/yawar/content-security-policy.inc;
