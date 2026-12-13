# Branching, versioning and Jira integration

## Flow

```
feature/YAW-xx-name ──PR──▶ dev ──PR──▶ qa ──PR──▶ production
   (from dev)            (In DEV)    (QA)        (Done)
```

| Branch | Who merges | Requirements | Jira status after deploy |
|---|---|---|---|
| `dev` | team | PR, `ci` + `branch-guard` green, Jira key and commit/PR format (see below) | In DEV |
| `qa` | team | PR only from `dev`, `ci` + `branch-guard` green | QA |
| `production` | approver | PR only from `qa` (or, for the first release, `release/production-<n>` parts, one per app: see "Promoting production in parts"), one approving review on the latest commit (branch ruleset, not a CI check), QA report | Done |

Direct pushes, force pushes and deletion are blocked on the three branches.

## Promoting production in parts (first release, v1.0.0)

`production` is far behind `qa`, so the first promotion goes up as **3 pull requests, one per app**, one at a time,
with a single tag (`v1.0.0`) at the end. Each part brings a whole app, so its pull request shows all the tests of that
app; a part has no limit of files. The files that differ between `origin/production` and `origin/qa` go up like this:

| Part | PR | What it brings | Tests it shows | CI on production |
|---|---|---|---|---|
| web | `release/production-<n>` → `production` | `web/` with what every app needs: CI and root configuration (root files, `.github/`, `scripts/`, `docs/`), `shared/` and any other path (`contracts/`, `load-tests/`) | unit, functional, e2e web, load (k6) | verifies only |
| mobile | `release/production-<n>` → `production` | `mobile/` | unit, functional, e2e mobile, load (k6), build android | verifies only |
| desktop (last) | `qa` → `production` (the normal PR) | `desktop/` and whatever is left | unit, functional, e2e desktop, load (k6), build desktop | normal flow: apps, tag, Release |

Every part shows the four kinds of tests (unit, functional, end-to-end and load): desktop and mobile are shells around
the web screens, so their parts also run the functional tests of those screens and the load test of the web they load.
The parts are numbered after the ones already merged (`--list`), and the two that are branches are prepared and opened
at the same time: they share no file. An app with nothing left has no part, and a file of an app that already went up
(a late fix) makes a part of that app again.

- **Prepare a part** (local branch only; you push and open the PR): `scripts/release-part.sh` creates
  `release/production-<n>` from `origin/production` (the first part left, or `scripts/release-part.sh <n>`), runs
  `git checkout origin/qa -- <paths of the part>`, commits and checks that every file equals `origin/qa`.
  `scripts/release-part.sh --list` prints the parts that are left with their file count and theme. The last part is not
  prepared: it is the normal `qa` → `production` PR, and the script says so.
- **Guard** (`branch-guard`): besides `qa`, `production` accepts the head `release/production-<n>` (same repository), but
  only if every file that differs from `production` is identical to the one in `origin/qa` (content and mode, deletions
  included) and the `ci` and `qa` workflows of the current `origin/qa` are green. Otherwise the check fails. There is no way to skip it.
- **Every part but the last** is only verified: no apps are uploaded, no web image, no publishing, no tag and no
  Release. Every job of `ci` except gitleaks and Trivy works on the commit of `origin/qa` whose `ci` and `qa` workflows
  are green (the files are identical, the guard checks it): `.github/scripts/ci-plan.sh` finds it.
- **A part runs only the tests of the code it brings**, on the commit of `qa` (`.github/scripts/test-suites.sh` reads the
  paths of the PR; `ci-plan.sh` passes the answer to the `tests` job). A kind of test that does not apply has no job: it is
  not created, so there is no empty green check. The suites are the scripts of `.github/suites`:

  | Suite (check) | Runs when the part brings | What it executes |
  |---|---|---|
  | `unit` | `shared/`, `desktop/`, `mobile/`, `web/`, or `scripts/`, `.github/` and root files | the Vitest projects of those packages |
  | `functional` | `web/` and/or `shared/` | web screens with Testing Library; the `shared` client against a real HTTP server (ETag/If-Match, 412, 401, problem+json, downloads) |
  | `e2e web` | `web/` | Playwright in Chromium, Keycloak and the API simulated |
  | `e2e desktop` | `desktop/` | the Electron app on a virtual display (xvfb), Keycloak and the API simulated |
  | `e2e mobile` | `mobile/` | the web bundle of the Android app in a phone profile of Chromium, Keycloak and the API simulated (no emulator; the emulator scenarios against the real stack are `mobile/e2e`) |
  | `load (k6)` | `web/Dockerfile` with `web/nginx.conf`, or any file of `web/docker/`, `scripts/precompress.mjs`, `scripts/check-web-image.sh` or `load-tests/` | the web image: its headers (`scripts/check-web-image.sh`), then k6 load (50 users, 30 s), stress (up to 300) and spike (up to 400); each header expectation, k6 threshold and k6 check is a JUnit case |

  Every change to `dev` and `qa` runs all the suites with the 70 % coverage gate. A test job can never be green without
  having run tests: `.github/scripts/require-tests.sh` fails it when the JUnit report is missing, has no test, has failures
  or has every test skipped. Each job prints its totals in its Summary and publishes `Results / <suite>` as a check.
- **"Test evidence" in the description of a part**: a table with unit / functional / e2e / load, each either executed with
  its number of tests or "not applicable" with the reason. `.github/scripts/test-evidence.sh <paths-file> <check-runs.json>`
  writes it from the paths of the PR and its `Results / ...` checks.
- **Checks of a pull request** (`ci`): `plan` decides the commit, the builds and the suites; `lint and security` (ESLint,
  gitleaks, Trivy and the Turborepo build); one job per suite of the table above (`unit`, `functional`, `e2e web`,
  `e2e desktop`, `e2e mobile`, `load (k6)`) with its `Results / ...` check; `build desktop` and `build android` (when the
  change touches them; otherwise they say so in their Summary); and `ci`, the gate the rulesets require, which needs all
  of them (the tests job may be absent when the change has no code to test). The HTML reports of Playwright are artifacts.
- **`qa.yml`** runs only on a push to qa: the web image to ECR (`publish`), `app-target` and the apps that point at qa.
  Every part needs `ci` **and** `qa` green on the commit of `origin/qa`.
- **The last part** follows the normal flow: `release` creates `v1.0.0` and its Release with the `.exe`, the `.apk`
  and `SHA256SUMS`; the notes cover all the parts. The repository variable `PRODUCTION_PUBLIC_URL` must exist before it.
- Merge the parts in order with an approval each time. If `qa` moves on, the parts that are left (the last
  one included) carry the difference.

## Commit and PR format

Gitmoji + Conventional Commits, with the Jira key at the end (it links the commit to Jira).
PRs are merged with **Rebase and merge**, so every commit lands in `dev` as written.

```
<emoji> <type>(<scope>): <subject> (YAW-<n>)

[optional body: what and why, wrapped at 72 chars]

[optional footer: Refs: YAW-<n> | BREAKING CHANGE: <description>]
```

- English, imperative mood, lowercase subject, no final period, header ≤ 72 characters.
- One logical change per commit; subtasks may be separate commits, each with its own key.
- No `Co-Authored-By`, "Generated with…" lines or tool attribution.

| Emoji | Type | Use for |
|---|---|---|
| ✨ | `feat` | new feature or endpoint |
| 🐛 | `fix` | bug fix |
| 🔒️ | `fix` | security fix (scope stays the component) |
| 📝 | `docs` | documentation, README, ADR, CHANGELOG |
| 🎨 | `style` | formatting only, no logic change |
| ♻️ | `refactor` | code change without behaviour change |
| ⚡️ | `perf` | performance |
| ✅ | `test` | add or fix tests |
| 🏗️ | `build` | build system, Maven/npm, Dockerfile |
| 👷 | `ci` | GitHub Actions, CI scripts |
| 🔧 | `chore` | config files, Makefile, tooling |
| 🗃️ | `feat` / `fix` | database migrations (Flyway) |
| 🧱 | `build` | infrastructure as code (Terraform, Helm, kind, compose) |
| ⬆️ | `build` | dependency upgrade |
| ⏪️ | `revert` | revert a previous commit |
| 🚀 | `release` | promotion PRs and version tags only |

Scopes — Backend: `ms-donors`, `platform`, `gateway`, `keycloak`, `ad`, `compose`, `kind`, `helm`,
`terraform`, `ci`, `docs`, `deps`, `qa`. Frontend: `web`, `auth`, `ui`, `api-client`, `desktop`, `mobile`,
`ci`, `docs`, `deps`, `qa`. (`desktop` is the Electron app and `mobile` the Android app; the branch guard only
requires a lowercase word, so the list is the convention, not a check.)

Examples:
```
✨ feat(ms-donors): add GET /donors/me with lazy profile creation (YAW-157)
🧱 build(compose): add postgres, rabbitmq, keycloak and mailpit (YAW-11)
👷 ci(ci): add jacoco coverage gate at 70% (YAW-79)
🔒️ fix(gateway): reject tokens without audience claim (YAW-33)
📝 docs(docs): document local environment startup (YAW-65)
```

**Branches:** `<type>/YAW-<n>-<short-kebab-slug>`, type ∈ `feature | fix | chore | docs | ci | build | test`
(e.g. `feature/YAW-36-ms-donors-skeleton`, `chore/YAW-11-local-environment`).

**Pull requests:** one Jira task per PR, base `dev`. The title uses the commit header format for the
whole task (e.g. `🧱 build(compose): local environment with docker compose (YAW-11)`) and the body
follows `.github/pull_request_template.md`. Promotion PRs: `🚀 release(qa): promote dev to qa — <YYYY-MM-DD>`
and `🚀 release(production): promote qa to production — <version tag>`.

**Enforcement:** on PRs to `dev`, `branch-guard` checks the PR title and every commit header
(`git log --no-merges --format=%s origin/dev..HEAD`) against:
```
^(✨|🐛|🔒️|📝|🎨|♻️|⚡️|✅|🏗️|👷|🔧|🗃️|🧱|⬆️|⏪️|🚀) (feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert|release)(\([a-z0-9-]+\))?!?: .+ \(YAW-[0-9]+(, YAW-[0-9]+)*\)$
```
Several emojis carry an invisible variation selector (U+FE0F): copy them from the table above.
Promotion PRs to `qa`/`production` skip this check. To fix a failing commit, reword it on the feature
branch and push with `--force-with-lease`.

## Versions and tags (SemVer, per microservice)
- qa release candidate: `ms-donors-v0.1.0-rc.1`
- production release: `ms-donors-v0.1.0`
- Docker images in ECR are tagged with the commit SHA (immutable); the release tag points to that SHA.

## Jira automation
| Event in GitHub | Jira transition |
|---|---|
| Branch created with key | → In Progress |
| PR to `dev` opened | → In Review |
| Deployment to `dev` succeeded | → In DEV |
| Deployment to `qa` succeeded | → QA |
| Deployment to `production` succeeded | → Done |
| Build failed | → Build Broken (+ comment) |
| Build fixed | → In Review |

Requires the **GitHub for Jira** app and GitHub environments named `dev`, `qa`, `production`.
