# Yawar — Frontend

Monorepo of the Yawar web apps. React + Vite, served by nginx in Kubernetes.

## Layout
npm workspaces; install once from the repo root.
```
web/         React + Vite app (login + donor portal)
shared/      code reused by every client (roles, API client)
desktop/     Electron wrapper around the web build
mobile/      Capacitor Android wrapper around the web build
docs/        branching, QA reports
.github/     workflows, PR template, CODEOWNERS
```

## Run it
Node.js 22.12 or newer.
```bash
npm ci
npm run dev      # web app on http://localhost:5173
npm run lint
npm test         # Vitest with coverage (threshold 70 %)
npm run build    # Turborepo: type check + production build of every workspace (npx turbo run build --affected: only the changed ones)
```

## Sign-in (web)
Authorization Code + PKCE against the Keycloak realm of Yawar-Backend (client `yawar-web`). Start that
stack first (`make up` in Yawar-Backend); the app must run on http://localhost:5173, the registered
redirect URI. Defaults target the local stack; override them with the variables in `web/.env.example`.
Tokens stay in memory: a reload restores the session with a silent check against Keycloak. Any host that
serves the build must answer unknown paths (such as `/callback`) with `index.html`.
The session check is bounded (`web/src/auth/initTimeout.ts`), so a slow or unreachable Keycloak cannot hold the app for
ever. Two different things bound it: keycloak-js `messageReceiveTimeout` (4 s) only covers the third-party-cookie check
that `init()` runs first; the silent check-sso frame that follows has no timeout in keycloak-js, so its only bound is the
5 s timer of the app (`AuthProvider`). After that the visitor is anonymous, a status notice (fixed to the viewport, so it
moves nothing; it closes with its button or Escape) says the sign-in service did not answer, and the buttons still work
because they only redirect. An answer that arrives later is adopted. The return from the sign-in form (`/callback`) is
different: it skips the silent check, so keycloak-js reads the response at once, and the app waits up to 20 s for the
code exchange before it says so, with "Reintentar" and "Ingresar de nuevo".
The public pages (`/`, `/design-system`, not found) render at once, whatever the state of Keycloak; the session check is
started before React renders (`main.tsx`) and, if it has already settled, `AuthProvider` starts from its answer. Only
`/donor/*`, `/staff`, `/signup` (a signed-in user is sent away from it) and `/callback` wait for the session. On `/` the
hero is the same for everybody and the buttons are same-size hidden boxes until the session is known, so a signed-in user
sees no flash and no shift; the footer starts below the first screen (`main` has a minimum height), so a page that
loads after the first paint grows above it without moving it.
Password recovery is Keycloak's page, linked from its login page (single-use link, expires in 30 minutes); the home says so.

## Sign-up and donor home
`/signup` offers "Continuar con Google" or email plus consent; Keycloak creates the account, the password
and the recorded consent. `/donor` reads `GET /api/v1/donors/me` through the API Gateway
(`VITE_API_URL`, default http://localhost:8000). `/donor/profile` shows the donor's own data and `/donor/profile/edit` edits it (`PUT` with `If-Match`). `/donor/consents` grants or revokes the communications consent. `/donor/export` downloads the donor's data as a file (`GET /donors/me/export`), saved under the name the API gives and kept nowhere in the browser. `/donor/delete-account` deletes the account (`DELETE /donors/me`) after a strong confirmation (typed email, irreversible warning); on success the app clears its cache, ends the session and returns to the start page.

## End-to-end tests (web)
They run against the local stack, so CI does not run them. From an up-to-date `dev` of Yawar-Backend:
`make up PROFILE=platform` and `make keycloak-import`. Then, here:
```bash
npx playwright install chromium   # once
npm run e2e                       # report in web/playwright-report
```
Each run creates a fictional `e2e.*@example.test` account. Set `E2E_KEYCLOAK_ADMIN_PASSWORD` (and
`E2E_KEYCLOAK_ADMIN_USER` if it is not `admin`) to remove it from Keycloak afterwards; its donor row
stays in the local `donors_db`.

### The whole chain against the real services
`npm run e2e:real -w @yawar/web` walks from the booking of a donor to the delivery in the hospital (YAW-342), the sign-in of
every role, the real 403, 409, 412 and 429, and the renewal of the token (over 5 minutes; leave it out with
`-- --grep-invert "token is renewed"`). It needs the five services, Keycloak with the Active Directory of `deploy/ad` and
Mailpit running, reads the staff passwords from `deploy/ad/.secrets/passwords.env` of a Yawar-Backend checkout beside this
one, and refuses to run in CI or against anything but `localhost`.

| Variable | Use |
|---|---|
| `E2E_REAL_SHOTS` | folder for the screenshots |
| `E2E_REAL_COLD_CHAIN=off` | the stack runs without the profile `coldchain`: the panel of the refrigerators and the errors of ms-cold-chain are left out |
| `E2E_REAL_VEIN_TO_VEIN=1` | adds the project `veinToVein` (`-- --project=veinToVein`): the walk from the booking to the ledger with the messages, then with a service stopped. It stops containers and alters and restores one row of the ledger of the local database, so it runs alone; the stack needs `NOTIFICATIONS_REMINDER_LEAD=2m` |
| `E2E_REAL_TELEGRAM_STAND_IN` | the address of a stand-in of `api.telegram.org` that ms-notifications of the stack talks to; with it `veinToVein` links a chat and looks for the phone, the Telegram user and the chat of a donor in logs, queues and the ledger. Without it that test is skipped |
| `E2E_REAL_COMPOSE_PROJECT` | the compose project of the stack, when the machine has containers of another one |
| `E2E_REAL_FRONT_DOOR=gateway` | the Spring gateway answers on the port of the API, not the edge proxy: its 401 and 403 carry a problem document, and the walk of the 429 is left out (its limit refills every second) |
| `E2E_REAL_RECORD=1` | video and trace of the chain; **a trace holds the typed passwords and the tokens**: redact it before sharing |
| `E2E_REAL_SLOWMO` | milliseconds between actions, for a video people can follow |
| `E2E_REAL_OUTPUT` | folder of the results (`web/test-results/real`) |

Every full run leaves data in the local databases: two fictional donors, two open points, two appointments, a donation with its
unit (delivered) and a delivered request; the first one also registers a demonstration fridge. The thresholds end as they were.
Do not edit the sources or a `tsconfig` while it runs: Vite reloads the page.

The file of the errors runs alone, after the others (`-- --project errors --no-deps` runs only that one). If Redis is late the
services let the requests pass, by design, so there is no 429: the test looks for it in the log of the `ms-inventory` container
and reports «omitido por fail open de Redis». It fails only when Redis was healthy and there was no 429.

## Desktop
`desktop/` wraps the web build in Electron, with its own PKCE client (`yawar-desktop`) and a portable Windows
`.exe` built by CI. See [desktop/README.md](desktop/README.md).

## Mobile
`mobile/` wraps the web build in Capacitor for Android, with its own PKCE client (`yawar-mobile`). It builds a
debug APK; see [mobile/README.md](mobile/README.md) for the build, the `adb reverse` ports and its limits.

## Apps from CI (Windows `.exe` and Android APK)

Before the upload, `.github/scripts/verify-app.sh` checks that the `.exe` is a complete Windows program (MZ header and
PE signature) and that the APK passes the ZIP test, holds its manifest, code and resources and verifies with
`apksigner`; a `SHA256SUMS` file travels with each artifact (`sha256sum -c SHA256SUMS` after downloading) (YAW-226).

Every `ci` run builds both apps; download them from the run page (Actions → ci → Artifacts, kept 30 days).

| Run | Artifacts | The apps talk to |
|---|---|---|
| push to `qa` | `yawar-windows-qa`, `yawar-android-qa` | the addresses in the variables `PUBLIC_URL` and, while the edge is on, `EDGE_API_URL` and `WS_URL` of the environment `qa` |
| pull request, push to `dev` | `yawar-windows-local`, `yawar-android-local` | the local stack (`localhost`) |

Set the variable once, and again if the qa address changes (then re-run the workflow):
```bash
gh variable set PUBLIC_URL --env qa --body https://<host>   # no path, no trailing slash
```
The address is built into the apps. To build them for an environment on your machine, set `PUBLIC_URL` and
`YAWAR_ENV` (`qa` or `production`), and `EDGE_API_URL` and `WS_URL` while its edge is on, before the build command of each app. There is no production job: using that
environment asks for an approval.

In qa, creating an account sends the verification email to the Mailpit of the cluster, not to a real inbox.

### The API address and the edge (YAW-292)
The API of an environment is at one of two addresses (ADR-051 of Yawar-Backend). Keycloak is always at `https://<host>/auth`.

| Edge | API | Web container | Windows and Android build |
|---|---|---|---|
| on | `https://<id>.execute-api.<region>.amazonaws.com` (Terraform output `edge_api_url`) | `API_URL=<edge_api_url>` and `WS_URL=wss://<host>` | `PUBLIC_URL`, `EDGE_API_URL=<edge_api_url>` and `WS_URL=wss://<host>` |
| off | the public host, same origin as the site | `API_URL=https://<host>` | `PUBLIC_URL` only |
| local | `http://localhost:8000` | `API_URL=http://localhost:8000` | nothing |

`qa.yml` reads `EDGE_API_URL` from the environment `qa` and `release.yml` the repository variable `PRODUCTION_EDGE_API_URL`; `WS_URL` and `PRODUCTION_WS_URL` go with them.
Set it when the edge is created, delete it when the edge is destroyed, and run the workflow again: the address changes with
every new edge, and an app built for the old one cannot reach the API.
```bash
gh variable set EDGE_API_URL --env qa --body "<edge_api_url>"   # edge on
gh variable set WS_URL --env qa --body "wss://<host>"            # edge on: the host of the load balancer
gh variable delete EDGE_API_URL --env qa                         # edge off
gh variable delete WS_URL --env qa                               # edge off
```
- **Messages in real time (YAW-378).** An HTTP API of Amazon API Gateway cannot carry a WebSocket, so `/ws` stays on the load balancer.
  `WS_URL` is optional and says that host: `wss://<host>`, or `ws://` in local, without a path (the app adds `/ws`). Without it `/ws` is
  on the host of the API. With the edge on and no `WS_URL` the app works, but the bell only changes when the page is opened or gets the focus.
  In local development and in a build for another environment it is `VITE_WS_URL`.
- **Content-Security-Policy.** `connect-src` allows the app itself, the API, the WebSocket (the host of `WS_URL`, else the one of the API with `ws`/`wss`) and Keycloak of the environment. The web container
  writes it from `API_URL`, `WS_URL` and `KEYCLOAK_URL`; the Windows and Android builds carry it in the page (`scripts/connectPolicy.mjs`).
- **Origins the backend allows:** the site, `http://localhost:5180` (Windows), `http://localhost` (Android) and `https://localhost`.
- **Errors.** The edge answers 401, 403 and 429 with `{"message"}`, the services with `application/problem+json`. The client
  decides by the status. Through the edge an expired token gets 403, so the access token is renewed 60 seconds before it expires
  (`TOKEN_REFRESH_MARGIN_SECONDS` in the container, `VITE_TOKEN_REFRESH_MARGIN_SECONDS` in a build). A 403 of the edge with a
  token that was expiring renews it and repeats the request once, or asks to sign in again; any other 403 is about the role.

## Screens and the services they use
| Screens | Backend it uses | Jira | Works in |
|---|---|---|---|
| Sign-in and sign-up | Identity / API Gateway | EP-07 | qa and production |
| Donor profile, consents and data export | `ms-donors` | EP-01 | qa and production |
| Donation points, appointments and intake | `ms-appointments` | EP-02 | qa and production |
| Cold-chain dashboard | `ms-cold-chain` | EP-03 | qa and production (simulated sensors only in qa) |
| Blood availability, inventory, units and stock thresholds | `ms-inventory` | YAW-275 | nowhere yet: the service is not on the backend's `dev` branch |
| Blood requests: ask, follow, cancel, dispatch and deliver | `ms-distribution` | YAW-299 | nowhere yet: the service is not on the backend's `dev` branch |

**Accounts with several roles (assumption).** In the blood requests, an account with the role `hospital` is treated as a hospital
whatever other roles it has: it sees and creates only the requests of its own hospital, and the form never asks for which one.
The rule is `ownRequestsOnly` in `shared/src/distributionAccess.ts`.

## qa and production

The same code runs in both; only the configuration changes.

| | qa | production |
|---|---|---|
| Web image | published to ECR on every push to `qa` | the image verified in qa, never rebuilt |
| Address and realm | `/config.js` of the Helm chart, realm `yawar-qa` | `/config.js` of the Helm chart, realm `yawar-production` |
| Windows `.exe` and Android APK | built by `qa.yml` against the variables `PUBLIC_URL`, `EDGE_API_URL` and `WS_URL` of the environment `qa` | built by `release.yml` against the repository variables `PRODUCTION_PUBLIC_URL`, `PRODUCTION_EDGE_API_URL` and `PRODUCTION_WS_URL` |
| Where to download the apps | artifacts of the run | the GitHub Release |

No production build talks to qa. Each lab session needs `make aws-secrets ENV=qa` (or `ENV=production`) in
Yawar-Backend. The first promotion to `production` goes in three pull requests, one per app (web, with CI and
`shared`; mobile; and desktop as `qa → production`), described in [docs/BRANCHING.md](docs/BRANCHING.md).

## Workflow
See [docs/BRANCHING.md](docs/BRANCHING.md): `feature/YAW-xx` → `dev` → `qa` → `production`.
Promotion to `production` requires an approving review (branch ruleset).

## Monorepo builds (Turborepo, YAW-224)
`turbo.json` describes the build of every workspace (`shared` → `web` → `desktop`, `mobile`). CI asks Turborepo which
workspaces the change touches (`turbo ls --affected`, against the PR base or the previous push) and builds only those
and the ones that depend on them: a change in `mobile/` builds only the APK, one in `web/` the web image, the `.exe`
and the APK, and one in `shared/`, `scripts/` or the root config everything. Lint and unit tests stay global. On a
merge to `qa` an unchanged web image is not rebuilt: the newest one gets the new commit tag (same digest).

## Versions and releases (YAW-223)
Every push to `production` that passes `ci` gets one global SemVer tag (`vX.Y.Z`; `feat` → minor, `!`/BREAKING →
major, the rest → patch; the first is `v1.0.0`) and a GitHub Release with the production `.exe`, the APK and a
`SHA256SUMS` ([release.yml](.github/workflows/release.yml)). Needs the repository variable `PRODUCTION_PUBLIC_URL`.
Tags are only created from `production`.

## Web image (CD, YAW-17)
On every push to `qa`, once `ci` passes, the `publish` job runs `.github/scripts/push-web-image.sh`: it builds
`web/Dockerfile`, scans it with Trivy and pushes `yawar/web:<commit SHA>` to Amazon ECR. The credentials come from
`make aws-secrets ENV=qa` in Yawar-Backend (every lab session), which stores them in the environment `qa` of both
repositories; without them the job only warns.

### Runtime configuration
The image holds no environment values, so qa and production run the same one. At start, the container writes
`/config.js` (`window.__YAWAR_CONFIG__`) from these variables and fails if one is missing; in Kubernetes the Helm chart
of Yawar-Backend sets them per environment.

| Variable | Example (production) |
|---|---|
| `API_URL` | `https://<host>`, or the execute-api address [while the edge is on](#the-api-address-and-the-edge-yaw-292) |
| `WS_URL` (optional) | empty (default): `/ws` is on the host of `API_URL`; `wss://<host>` [while the edge is on](#the-api-address-and-the-edge-yaw-292) |
| `KEYCLOAK_URL` | `https://<host>/auth` |
| `REALM` | `yawar-production` |
| `CLIENT_ID` | `yawar-web` |
| `GOOGLE_SIGN_IN` (optional) | `on` (default); `off` hides «Continuar con Google» where the realm has no Google identity provider |
| `TOKEN_REFRESH_MARGIN_SECONDS` (optional) | `60` (default): seconds before its expiry at which the access token is renewed |

nginx serves the build with a `.gz` next to each text file (`gzip_static`), `Cache-Control: immutable` for `/assets/*`,
`no-cache` for `index.html` and the SPA routes and `no-store` for `/config.js`, plus `nosniff`, `Referrer-Policy`,
`X-Frame-Options: SAMEORIGIN` and the `connect-src` policy. [docs/performance.md](docs/performance.md) (sections 4 and 5) has the reasons, the k6
load, stress and spike tests and how to run them.

The app takes each value from `/config.js`, else from the `VITE_*` variable of the build (`web/.env.example`: local
development, desktop and mobile), else the local default.

```bash
docker build -f web/Dockerfile -t yawar/web:local .
docker run --rm -p 127.0.0.1:8090:8080 -e API_URL=http://localhost:8000 -e KEYCLOAK_URL=http://localhost:8080 \
  -e REALM=yawar-dev -e CLIENT_ID=yawar-web yawar/web:local
```
