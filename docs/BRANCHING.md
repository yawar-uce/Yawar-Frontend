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
| `production` | **@JuanGuevara90** approves | PR only from `qa` (or, for the first release, `release/production-<n>`: see "Promoting production in parts"), `professor-approval` check (his approval on the latest commit), QA report | Done |

Direct pushes, force pushes and deletion are blocked on the three branches.

## Promoting production in parts (first release, v1.0.0)

`production` is far behind `qa`, so the first promotion goes up in three PRs of at most ~65 files, with a single tag
(`v1.0.0`) at the end. The paths of each part:

| Part | PR | Paths (differences between `origin/production` and `origin/qa`) | CI on production |
|---|---|---|---|
| 1. Base and desktop | `release/production-1` → `production` | root files (`package.json`, `package-lock.json`, `turbo.json`, `eslint.config.js`, `vitest.config.ts`, `tsconfig.base.json`, `README.md`, `.gitignore`, `.dockerignore`), `.github/`, `scripts/`, `shared/`, `docs/`, `desktop/` | verifies only |
| 2. Web | `release/production-2` → `production` | `web/` | verifies only |
| 3. Everything else | `qa` → `production` (the normal PR) | whatever is left: `mobile/` and anything new in `qa` | normal flow: apps, tag, Release |

- **Prepare a part** (local branch only; you push and open the PR): `scripts/release-part.sh 1` (then `2` after part 1
  is merged). It creates `release/production-<n>` from `origin/production`, runs
  `git checkout origin/qa -- <paths of the part>` and commits. `scripts/release-part.sh --list` prints the file count of
  each part; the script refuses a part above 65 files.
- **Guard** (`branch-guard`): besides `qa`, `production` accepts the head `release/production-<n>` (same repository), but
  only if every file that differs from `production` is identical to the one in `origin/qa` (content and mode, deletions
  included) and the `ci` and `qa` workflows of the current `origin/qa` are green. Otherwise the check fails. There is no way to skip it.
- **Parts 1 and 2** are only verified: no apps are uploaded, no web image, no publishing, no tag and no Release. Every
  job of `ci` except gitleaks and Trivy works on the commit of `origin/qa` whose `ci` and `qa` workflows are green
  (the files are identical, the guard checks it): `.github/scripts/ci-plan.sh` finds it and decides what each part
  runs (part 1: `shared`, `desktop` and the scripts, with the desktop app; part 2: the web logic and screens).
- **Checks of a pull request** (`ci`): one job per kind of test, so the list shows what ran and nothing as "skipped".
  `plan` decides what the others work on; `lint and security` (ESLint, gitleaks, Trivy and the Turborepo build);
  `unit` (Vitest of the logic: shared, desktop, scripts and the web `.ts` files); `functional` (Vitest of the web
  screens with Testing Library); `e2e` (Playwright of web in Chromium, with Keycloak and the API simulated by
  `page.route`, no backend; the HTML report is an artifact; `Results / e2e` check; the scenarios against the real stack
  and against qa are not run in CI); `load (k6)` (builds the web image, starts it and applies k6 with 50 users for
  30 s: p95 under 500 ms and 0 % failed requests; the result is in the job Summary); `build desktop` and `build android` (when the change touches them; otherwise they say so
  in their Summary); and `ci`, the gate the rulesets require, which needs all of them. `unit` and `functional` also
  publish their results as a check (`Results / unit`, `Results / functional`, with `dorny/test-reporter` and a JUnit
  report) that lists the failed and skipped tests by name.
- **`qa.yml`** runs only on a push to qa: the web image to ECR (`publish`), `app-target` and the apps that point at qa.
  Parts 1 and 2 need `ci` **and** `qa` green on the commit of `origin/qa`.
- **Part 3** follows the normal flow: `release` creates `v1.0.0` and its Release with the `.exe`, the `.apk`
  and `SHA256SUMS`; the notes cover the three parts.
- Merge the parts in order (1, 2, 3) with the professor's approval each time. If `qa` moves on, part 3 carries the
  difference.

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

## Professor approval (qa → production only)
The `production-approval` workflow runs only on PRs targeting `production`:
it requests @JuanGuevara90's review and the required check `professor-approval`
passes only when he has approved the latest commit. PRs to `dev` and `qa` never notify him.
