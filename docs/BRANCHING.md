# Branching, versioning and Jira integration

## Flow

```
feature/YAW-xx-name ──PR──▶ dev ──PR──▶ qa ──PR──▶ production
   (from dev)            (In DEV)    (QA)        (Done, approved by professor)
```

| Branch | Who merges | Requirements | Jira status after deploy |
|---|---|---|---|
| `dev` | team | PR, `ci` + `branch-guard` green, Jira key and commit/PR format (see below) | In DEV |
| `qa` | team | PR only from `dev`, `ci` + `branch-guard` green | QA |
| `production` | **@JuanGuevara90** approves | PR only from `qa` (or, for the first release, `release/production-<n>` parts of 40 to 50 files: see "Promoting production in parts"), one approving review on the latest commit (branch ruleset, not a CI check), QA report | Done |

Direct pushes, force pushes and deletion are blocked on the three branches.

## Promoting production in parts (first release, v1.0.0)

`production` is far behind `qa`, so the first promotion goes up as **N pull requests of 40 to 50 files** (never more
than 50), one at a time, with a single tag (`v1.0.0`) at the end. The files that differ between `origin/production` and
`origin/qa` are put in this order and cut in slices:

1. CI and root configuration: root files, `.github/`, `scripts/` and `docs/`, together with `shared/`;
2. `desktop/`;
3. `web/` (as many parts as it needs);
4. any other path, and last `mobile/`.

| Part | PR | Size | CI on production |
|---|---|---|---|
| 1 to N-1 | `release/production-<n>` → `production` | 40 to 50 files, as even as possible (the first slices of the order above) | verifies only |
| N (last) | `qa` → `production` (the normal PR) | what is left: at most 50 files, with the end of `mobile/` | normal flow: apps, tag, Release |

With the files of today (159) that is 4 parts: 40, 40, 40 and 39. The cut is made again with what is left, so after a
part is merged the next one is the next slice of the same order.

- **Prepare a part** (local branch only; you push and open the PR): `scripts/release-part.sh` creates
  `release/production-<n>` from `origin/production` (`<n>` is the merged parts + 1), runs
  `git checkout origin/qa -- <paths of the part>`, commits and checks that every file equals `origin/qa`.
  `scripts/release-part.sh --list` prints the parts that are left with their file count and theme. The last part is not
  prepared: it is the normal `qa` → `production` PR, and the script says so.
- **Guard** (`branch-guard`): besides `qa`, `production` accepts the head `release/production-<n>` (same repository), but
  only if every file that differs from `production` is identical to the one in `origin/qa` (content and mode, deletions
  included) and the `ci` and `qa` workflows of the current `origin/qa` are green. Otherwise the check fails. There is no way to skip it.
- **Every part but the last** is only verified: no apps are uploaded, no web image, no publishing, no tag and no
  Release. Every job of `ci` except gitleaks and Trivy works on the commit of `origin/qa` whose `ci` and `qa` workflows
  are green (the files are identical, the guard checks it): `.github/scripts/ci-plan.sh` finds it.
- **Tests chosen by the packages a part touches** (`ci-plan.sh` reads the paths of the PR, the last part included):
  `shared/` runs the shared unit tests; `desktop/` the desktop unit tests and the desktop build; root files, `.github/`
  and `scripts/` the tests of the scripts; `web/` the web logic (unit), the web screens (functional), e2e and load
  (k6); `mobile/` the Android build. The coverage gate (70 %) is measured by `dev` and `qa`, not by the parts. A kind of
  test the part does not need still runs as a job and says so in its Summary: none is skipped.
- **Checks of a pull request** (`ci`): one job per kind of test, so the list shows what ran and nothing as "skipped".
  `plan` decides what the others work on; `lint and security` (ESLint, gitleaks, Trivy and the Turborepo build);
  `unit` (Vitest of the logic: shared, desktop, scripts and the web `.ts` files); `functional` (Vitest of the web
  screens with Testing Library); `e2e` (Playwright of web in Chromium, with Keycloak and the API simulated by
  `page.route`, no backend; the HTML report is an artifact; `Results / e2e` check; the scenarios against the real stack
  and against qa are not run in CI); `load (k6)` (builds the web image, starts it and applies k6 with 50 users for
  30 s: p95 under 500 ms and 0 % failed requests; the result is in the job Summary); `build desktop` and `build android` (when the change touches them; otherwise they say so
  in their Summary); and `ci`, the gate the rulesets require, which needs all of them. `unit`, `functional` and `e2e`
  also publish their results as a check (`Results / unit`, `Results / functional`, `Results / e2e`, with
  `dorny/test-reporter` and a JUnit report) that lists the failed and skipped tests by name.
- **`qa.yml`** runs only on a push to qa: the web image to ECR (`publish`), `app-target` and the apps that point at qa.
  Every part needs `ci` **and** `qa` green on the commit of `origin/qa`.
- **The last part** follows the normal flow: `release` creates `v1.0.0` and its Release with the `.exe`, the `.apk`
  and `SHA256SUMS`; the notes cover all the parts. The repository variable `PRODUCTION_PUBLIC_URL` must exist before it.
- Merge the parts in order with the professor's approval each time. If `qa` moves on, the parts that are left (the last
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
`terraform`, `ci`, `docs`, `deps`, `qa`. Frontend: `web`, `auth`, `ui`, `api-client`, `ci`, `docs`,
`deps`, `qa`.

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

## Professor approval (production only)
It is not a CI check: the `production` ruleset (`.github/rulesets/production.json`) requires one approving review and
dismisses it when new commits are pushed (the last push must be approved by someone else). @JuanGuevara90 is the one
who approves; no workflow requests his review or reports a check for it.
