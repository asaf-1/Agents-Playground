# Agent Shared Memory

> Single source of truth for all agents (Claude, Codex, or any future agent) working in this workspace.
> Every agent MUST read this file at session start and update it when work completes.
> Plain Markdown — tracked by Git.

---

## READ THIS FIRST — never touch git without being told to

Nothing that touches the repository happens unless the user has just asked for
that specific thing: no `git add`, no commit, no amend, no branch, no stash, no
push, no pull request, no arming auto-merge, no deleting a branch.

**None of these is permission:** approving the work or the plan; "go ahead" or
"go all the way" about the task; a skill whose steps include pushing; a yes
given earlier in the session; or the work being finished and obviously ready.

Leave it uncommitted, say what a push would contain, and stop. If git refuses
something because of uncommitted changes, say so and ask — do not stash or
commit around it.

## And never put slow work on the every-PR path

Broken on 2026-10-17. The Neon database job was measured at 70 seconds on a
laptop, wired to run on every pull request, and took **10m43s** on a GitHub
runner — three times per PR, on open, on every push and on close. Measured
locally, switched on globally, which is the wrong order.

For any new job, check, gate or hook:

1. **No `pull_request` trigger until it has run in CI once and been timed
   there.** Local timings do not transfer — the runner is further away, slower
   and has fewer cores.
2. **Ship it on `workflow_dispatch` first**, promote it later. Promoting is one
   line; un-wiring it after it has wasted a day is not.
3. **Say the cost in minutes per PR before building it**, and let the user
   decide.
4. **Anything depending on an outside service stays advisory**, never required.
5. **Approval of a feature is not approval of its blast radius.** Ask about
   that separately.

The full detail is in `CLAUDE.md`, at the top, for the same reason.

## And a version check means our tools only

Set on 2026-11-19. When the user says "check version" or "what needs update",
check only the repo's pins (`npm run infra:report`) and the PC's work tools,
each by its own winget id (`winget list --id <id> --exact`):
`Hashicorp.Terraform`, `Kubernetes.kind`, `GrafanaLabs.k6`,
`Python.Python.3.12`, `GitHub.cli`, `Git.Git`, `OpenJS.NodeJS.LTS`,
`Derailed.k9s`. Never a
bare `winget upgrade` or `winget list`, and never games, launchers, other apps,
Windows, .NET runtimes, drivers or WSL. Detail in `CLAUDE.md`.

---

## Current State (2026-06-27)

- **Active slice:** GitHub-first CI automation + Obsidian **second-brain** consolidation.
- **Tests:** 289 Playwright (287 passed / 2 opt-in skipped) + 7 Vitest component/unit. It was 143 (141 / 2) before Playground Bank phase 1 added 9, phase 2a added 21 and phase 2b-1 added 38 (plus 3 Vitest), phase 2b-2 added 25, phase 2c added 19 and phase 2d added 34. Older counts in the stop-points below (`41/41`, `49`, `62`) are HISTORICAL.
- **CI:** GitHub-first; **Jenkins is OUT OF SCOPE**. App image runs on `node:26` and the host runners on Node 26 since 2026-11-06 (`npm run infra:update`), and PR validation too since later that day, moved by hand because `pr-validation.yml` is never edited by the updater; before that everything ran Node 24 (lifted from the earlier Node 20 pin on 2026-06-27 after the Playwright 1.61.1 upgrade resolved the 1.59 browser-install stall; app and CI runner Node versions remain independent).
- **Playwright 1.61.1 + Node-pin lift (2026-06-27):** upgraded `@playwright/test` and `playwright` to `1.61.1` (the standalone `playwright`, imported by `BugReportingAgent`, now lives in `devDependencies`). Host CI moved 20 → 24. The QA Docker runner image (`Dockerfile.e2e`) was bumped to `v1.61.1-noble` (digest `sha256:5b8f294a…`) so `main-validation`'s containerized full regression matches the toolchain and is green again. This is a runner-image version bump only — the `preMerge`/`postMerge` `dockerEnabled` flags remain `false`, so Docker stays disabled for pre-merge and the canary.
- **React /app surface (2026-06-27):** added a Vite 8 + React 19 + TypeScript SPA at `/app` (Orders, Users, Products + 48-item catalog/detail, Account) using React Router 7, TanStack Query 5, React Hook Form 7 + Zod 4, and Radix UI; built to `public/app` and served by `server.js` with a client-side routing fallback. Added an OpenAPI 3.1 spec (`openapi.json`) at `/api/openapi.json` + Swagger UI at `/api/docs`. Testing: Playwright `tests/e2e/app/` specs, axe a11y, ajv OpenAPI contract tests, and Vitest + Testing Library + MSW component tests (`web/src/**/*.test.tsx`). All frontend deps are `devDependencies`. Seven new flag-armed `/app` defects (off by default, per-`runKey`) are catalogued in `docs/react-surface-defects.md` (one HEAL, six REPORT). Suite scaled (134 → 143) to justify sharding + workers.
- **Sharded CI gates (2026-06-27):** `pr-validation` (pre-merge) and `main-validation` (post-merge) run the full Playwright suite as **4 shards × 4 workers**. pr-validation is host-sharded (`format` job + 4-shard matrix + a `Pre-Merge Gate` aggregation job that stays the single required check, plus a merged HTML report); main-validation is containerized-sharded (4 shard jobs in the GHCR `:main` runner + a `report` job). The manual `parallelism-experiment.yml` was removed.
- **Branch policy (2026-06-27):** work on feature branches, push through the local Playwright hook, open a PR, pass `PR Validation / Pre-Merge Gate`, attest current-head Codex/Claude review through `AI Review Gate`, then merge. Root `pipeline.config.json` currently disables Docker for both stages while retaining full host Playwright pre-merge and health/sanity/contract canary checks post-merge. Set the relevant `dockerEnabled` flag to `true` to restore Docker for that stage. Native private-repo branch protection is unavailable on the current GitHub plan.
- **AI infrastructure runbook (2026-06-27):** `docs/ai-infrastructure-runbook.md` is the executable catalog for hooks, workflows, policy flags, skills, agents, validation, failure recovery, and cross-tool AI operation.
- **Hook portability (2026-06-27):** the Node pre-push fallback selects `npm`/`docker` on non-Windows and `npm.cmd`/`docker.exe` on Windows; Linux/macOS agents no longer receive Windows-only command names.
- **Remote test runner (2026-08-28):** added an outsourced test runner so a suite can be started with no local Node, browsers, or checkout. `scripts/test-runner/discover-flows.js` asks Playwright for the test tree and writes `scripts/test-runner/flow-catalog.json` (committed); `.github/workflows/flow-catalog.yml` regenerates and commits it on every push to `main` that touches `tests/`, `web/src/`, the Playwright configs, or `scripts/test-runner/`, so a pushed spec becomes a runnable flow with no UI or workflow edit. Three flow tiers: curated **groups** (`group-sanity`, `group-regression`, from `flow-groups.json`), one per **spec file** (`spec-app-react-orders`), one per top-level **describe** (`suite-scenarios-rbac-rbac`, escaped `--grep`). `.github/workflows/remote-test-runner.yml` is the runner (plan → sharded matrix → merged report) and accepts `workflow_dispatch`, `repository_dispatch` (`remote-test-run`), and `workflow_call`. Surfaces: the page at `/app/test-runner` (backed by `/api/test-runner/*` in `scripts/test-runner/server-api.js`), `npm run test:remote`, the Actions UI, and any external caller. Detail in `docs/remote-test-runner.md`.
- **Test runner is TWO separate things (2026-08-28):** (1) the PIPELINE — `.github/workflows/remote-test-runner.yml` plus `scripts/test-runner/` — and (2) `test-runner/`, a STANDALONE web app with its own server, UI, login/sign-up, and Dockerfile. The standalone app is NOT a page in the demo website and shares no code, port, or process with `server.js`. `server.js` is the app UNDER TEST; `test-runner/` is what fires tests at it. An earlier attempt built the runner as `/app/test-runner` inside the demo app; that was wrong and was fully reverted — do not reintroduce it.
- **Test runner access model (2026-08-28):** colleagues sign up (invite code by default) or sign in on the standalone app and can then run any catalogued flow as often as they like. They get NO GitHub account, NO repo access, NO pipeline access: the token lives server-side in `test-runner/` and never reaches the browser. This is why runs are brokered by that app rather than by handing people the Actions UI or `repository_dispatch`, both of which require repo write. Sign-up modes via `TR_SIGNUP_MODE`: `invite` (default, needs `TR_INVITE_CODE`), `open`, `off`. First account created becomes admin. Passwords are salted scrypt hashes; sessions are in-memory httpOnly + SameSite=Strict cookies. `/api/flows` requires a login too, because flow entries name internal spec paths. Config is documented in `test-runner/.env.example` and `test-runner/README.md`.
- **Standalone runner has zero dependencies (2026-08-28):** no npm packages, no React, no build step — bare `node server.js`. It fetches the flow catalog through the GitHub API (`TR_CATALOG_PATH`, 60s cache) instead of reading a checkout, so it needs no copy of the repo and picks up newly pushed specs on its own. It must never import from `server.js`, `web/`, or `scripts/`.
- **CI cannot push workflow files (2026-08-28):** the default `GITHUB_TOKEN` is refused with "refusing to allow a GitHub App to create or update workflow ... without `workflows` permission", and that permission CANNOT be granted to it. So no workflow may regenerate and commit another workflow file. An earlier design had `flow-catalog.yml` regenerate a `flow` choice dropdown inside `remote-test-runner.yml`; it failed on the very first real run and was removed. `flow` is now a free-text input validated by the plan job, `sync-workflow-inputs.js` was deleted, and `flow-catalog.yml` commits ONLY `scripts/test-runner/flow-catalog.json`.
- **First real pipeline run (2026-08-28):** PR #14 merged as `d33306b`; run 33163908029 (`group-sanity`) succeeded — Plan → test → Report, 1m21s — and produced the `remote-test-results` artifact. Catalog is **63 flows / 142 E2E tests**; an earlier 67/157 figure was a STALE catalog committed before regenerating after specs were deleted. Always regenerate and re-run `flows:check` AFTER changing the test set. `run-name` now titles each run after the flow and the actor, because GitHub otherwise titles runs after the workflow or the commit message, which made the runner's history read like a commit log rather than a test history.
- **Test runner safety model (2026-08-28):** `resolve-flow.js` is the single trust boundary — it validates every caller-supplied value against the committed catalog and the `normalize*` rules in `catalog.js`, and `exec-flow.js` only replays the resolved plan. Runners are spawned with `shell:false` against the local CLI entrypoints (`node node_modules/@playwright/test/cli.js`), because Node refuses to spawn the `npx.cmd` shim without a shell and enabling one would reintroduce an injection surface. Workflow inputs and `client_payload` values travel through `env:` blocks, never interpolated into `run:` scripts. `remote-test-runner.yml` holds `contents: read`; only `flow-catalog.yml` holds `contents: write`, and only to commit one file. The GitHub token stays server-side and is never sent to the browser.
- **Test runner gotchas (2026-08-28):** Playwright rejects `--browser` once a config defines projects, so browser choice travels as `PLAYWRIGHT_BROWSER` and `playwright.config.ts` reads it into `use.browserName` (Chrome channel now applies only to chromium). `PLAYWRIGHT_EXTERNAL_TARGET=true` suppresses the config's `webServer` block so a run against a deployed `target_url` does not build and boot an unused local app. `flow-catalog.json` is in `.prettierignore` (Prettier collapses short arrays, the generator does not, so formatting it would put `format:check` and the discovery job in a loop) and deliberately carries no timestamp or commit SHA (a volatile field would diff on every push). File filters and `--grep` do **not** filter out dependency projects, so per-spec and per-describe flows keep the `setup` project's `storageState` mint.
- **Session status skills (2026-09-22):** `/docs` rewrites `obsidian-vault/STATUS.md`, the single "where we are now" file, and archives a dated copy in `Snapshots/`; `/recall` reads it, checks it against live git and GitHub, and reports where to resume. Mirrored in `.claude/skills/` and `.agents/skills/`. Obsidian holds where the work is; Claude's private auto-memory holds how the user wants it done, and `/docs` keeps the two consistent.
- **Session notes are private (2026-09-22):**
  - At the user's request, `STATUS.md`, the dated notes in `Snapshots/` and the handoff notes in `Inbox/Agents/` are gitignored and were removed from GitHub. Git history still has them. `Snapshots/README.md` and `Inbox/Agents/.gitkeep` stay tracked.
  - They exist only on the machine that wrote them, so a fresh clone starts without a saved status, and `/recall` then works from this file and git.
  - `/docs` and `/snapshot` no longer link snapshots from `00 Home.md`.
- **k8s canary is green on GitHub (2026-09-23):** its first manual dispatch (run 35764386609, 2026-09-22) failed at "Install kind". The step downloaded with `curl -o ./kind`, but the checkout already has a `kind/` folder (`kind/kind-config.yaml`), so curl exited with code 23. The step now downloads to `$RUNNER_TEMP`, and run 35847012917 passed every step (cluster, image load, rollout, health probe, sanity and contract suites) in about 2 minutes. Before that it had never really run: every earlier post-merge run passed only because `kubernetes.enabled: false` makes the job skip after about 7s. The flag is still `false`.
- **Terraform builds the local kind cluster (2026-09-23):**
  - `terraform/` (Terraform `~> 1.16`, local state) creates the kind cluster from `kind/kind-config.yaml` (read with `yamldecode`, so the YAML stays the only copy), loads the image with `kind load`, and applies `k8s/deployment.yaml` and `k8s/service.yaml` unchanged through `alekc/kubectl`. The only in-memory change is the image tag, as `k8s-canary.yml` does with sed.
  - `npm run k8s:tf:up` (`scripts/k8s-tf.js`) builds the image and tags it with the first 12 hex of its Docker image ID, so an unchanged tree plans "No changes" and any change to the build context rolls out a new revision. `npm run k8s:tf:down` destroys it all.
  - `npm run k8s:tf:full` runs up, the whole suite, then down, and tears down even when a test or `up` fails (steps throw instead of calling `process.exit`, which would skip the teardown). `npm run k8s:test:full` runs the whole suite against a running cluster: 141 passed / 2 skipped on 2026-09-23, the same as the host run. `npm run k8s:test` stays the two-suite canary check, because `k8s-canary.yml` runs it and the canary must stay small.
  - Cleanup: `up` deletes older `agents-playground` images and keeps only the one the cluster runs; `down` deletes that one and `terraform/agents-playground-config`. The cache stays on purpose: the `kindest/node:v1.37.0` image (1.34 GB; v1.35.0 until 2026-11-06, now the same image as the kind CLI path) and `terraform/.terraform/` (85 MB).
  - `down` never uses a plain `terraform destroy`: `tehcyx/kind` does not mark `client_key`, the certificates or `kubeconfig` sensitive, so a destroy plan prints the admin private key. It plans the destroy with output captured, shows the one-line summary, and applies the saved plan from the temp folder, deleting it after.
  - If `terraform` is not on the PATH (a VS Code window opened before the winget install keeps the old PATH), `scripts/k8s-tf.js` falls back to `%LOCALAPPDATA%\Microsoft\WinGet\Packages\Hashicorp.Terraform_*\terraform.exe`.
  - The cluster runs Kubernetes **v1.37.0** since 2026-11-06, the same as the CLI path: `tehcyx/kind` 0.13.0 embeds kind v0.33.0, and `kind_cluster.this` sets no `node_image`, so the node is kind's own default image (pinned by digest in kind's source). Before that, 0.11.0 embedded kind v0.31.0 and a hand-pinned v1.35.0 had to move in step with the provider, because a newer image fails in `kubeadm init`.
  - `lazy_load = true` on the kubectl provider is required, or the first plan fails with "no configuration has been provided" because the cluster credentials are unknown until apply.
  - `.dockerignore` excludes `terraform/`, or its provider cache bloats the build context and every `.tf` edit changes the image ID. Gitignored: `terraform/.terraform/`, state files, and `terraform/agents-playground-config`, the admin kubeconfig the provider writes.
  - The `npm run k8s:up`/`k8s:deploy` CLI path still exists and makes a cluster with the same name, so use one path at a time. CI still uses the CLI path until Phase 3.
- **`md/` is private (2026-09-23):** at the user's request the whole folder is gitignored, and its 11 formerly tracked notes were removed from GitHub. They stay only on the machine that has them, so a fresh clone has no `md/`. `README.md`, `docs/repo-guide.md` and the `next-phase` skill still name some of those files.
- **The k8s canary can use Terraform (2026-09-23):**
  - `.github/workflows/k8s-canary.yml` builds its cluster with `terraform/` or with the kind CLI. `kubernetes.provisioner` in `pipeline.config.json` is the switch (`terraform`), and every run uses exactly one of the two. A manual dispatch's `provisioner` dropdown (`default`, `terraform`, `kind`) overrides the switch for that run; `default` follows it.
  - The Terraform path installs Terraform 1.17.1 (1.16.2 until 2026-11-06) from releases.hashicorp.com with its SHA256SUMS checked (no extra marketplace action), applies with the SHA-tagged image, and tears down with a quietly planned destroy. Verified: 0 `PRIVATE KEY` lines in the logs.
  - The image build now runs before the cluster is created, so the health probe polls (`curl --retry 15 --retry-all-errors`). Without it, the kind path hit `curl: (56) Connection reset by peer` straight after a green rollout (run 35859220606): a Ready pod does not mean the NodePort answers yet.
  - Branch tests, both green: terraform run 35860318503, kind run 35860305789. `terraform-validate.yml` is an advisory check (fmt, `init -backend=false`, validate) on PRs touching `terraform/`; it is not required. `kubernetes.enabled` stays `false`.
- **Pre-Merge Gate fails on drafts (2026-09-23):** PR #38 merged without its tests running: its last commit was pushed while it was a draft, so `pr-validation.yml` skipped Format check, the shards and the gate, the `ready_for_review` run in the same second was cancelled, and GitHub counts a skipped required check as passed. The gate now runs on drafts too and fails there, so a draft result can never count as a pass. On a ready PR nothing changes. The user's rule: never open a draft PR; push everything in one go.
- **The k8s canary runs on every merge (2026-09-25):** `kubernetes.enabled` in `pipeline.config.json` is now `true`, so every PR merged into `main` runs `k8s-canary.yml`, with the cluster built by `kubernetes.provisioner` (`terraform`). The workflow reads the flag from the merge commit, so the merge of the PR that flips it is already a canary run. It runs after the merge and never blocks one; a red run means `main` does not deploy cleanly to Kubernetes. Set the flag back to `false` to stop the merge runs; a manual dispatch works either way.
- **Infra bots (2026-10-05):** three free, advisory helpers; none is a required check, so none blocks a merge.
  - **Dependabot** (`.github/dependabot.yml`): weekly, `terraform/` only, opens a `chore(deps)` PR when `tehcyx/kind` or `alekc/kubectl` has a release at least 7 days old (`cooldown`), at most 2 open. GitHub Actions updates are left out on purpose because they would edit `pr-validation.yml`. On 2026-10-05 both providers were on their newest stable release (kind 0.11.0, kubectl 2.4.1), so no PR was expected; kubectl 3.0.0 was in beta, which Dependabot skips.
  - **TFLint** v0.65.0 (v0.64.0 until 2026-11-06) is a step in `terraform-validate.yml` after validate, with the bundled Terraform ruleset (`recommended` preset) from `terraform/.tflint.hcl`, so no `tflint --init`. Clean on the current code; it exits 2 on a finding, which turns the advisory check red.
  - **Infra Scan** (`.github/workflows/infra-scan.yml`): Trivy 0.76.1 (0.74.0 until 2026-11-06) `config` scan of `terraform/`, `k8s/`, `Dockerfile` and `Dockerfile.e2e`, with `--skip-check-update` so the rules built into the pinned version are used and findings change only on a version bump. Report only: findings go to warnings and the job summary, and the job never fails on them. `kind/` is not scanned (no rules for a kind config). Baseline on 2026-10-05: terraform clean, `k8s/deployment.yaml` 8 (2 HIGH: read-only root filesystem, default security context), each Dockerfile 2 (HIGH: no non-root `USER`; LOW: no `HEALTHCHECK`). Fixing them is a separate decision.
  - Both tools are pinned by a SHA256 written in the workflow, not downloaded: the hashes come from release checksum files whose signatures were verified when pinned (TFLint with cosign against its `release.yml`, Trivy with `gh attestation verify`). Trivy v0.75.0 was skipped as 4 days old, the same cooldown idea as Dependabot's.
  - The same change closed a gap in `k8s-canary.yml`: kind was pinned by version only. It now checks `KIND_SHA256` too (bump it with `KIND_VERSION`). kind publishes no signature, so the value was taken when three sources agreed: kind's `.sha256sum` file, GitHub's upload digest, and the downloaded binary.
  - `CLAUDE.md` gained `terraform/`, `k8s/`, `kind/` in Repository Focus and a Terraform and Kubernetes Review section.
- **Security Scan of the website (2026-10-05):** `.github/workflows/security-scan.yml` builds `/app`, starts `server.js` on the runner and runs the OWASP ZAP **baseline** scan (spider + passive checks only, no attacks) against `http://127.0.0.1:4173`, on PRs touching `server.js`, `public/`, `web/` or `scripts/zap-summary.js`. ZAP 2.17.0 is pulled by digest (`ZAP_IMAGE`; no attestation exists). Report only: `scripts/zap-summary.js` writes the job summary and one warning, the HTML/JSON report is the `security-scan-<sha>` artifact, and only a scan that could not run fails. It never targets the test runner or Render. Local baseline on 2026-10-05: High 0, Medium 2, Low 5, Informational 1, all missing security headers; not fixed, a separate decision.
- **A release ships in the same PR (2026-10-05):** the `push` skill now stamps the version into `CHANGELOG.md` before the push (step 5c), committed with `SKIP_CHANGELOG=1` because the tag does not exist yet and the hook would otherwise list the stamped commits under Unreleased again. After the merge it only tags the squash commit and publishes (step 10, `gh release create --target <merge sha>`). v1.7.0 was the last two-PR release (#41, then #42 for the stamp). The README version badge is live from shields.io and needs no edit.
- **Writes only on the user's say (2026-10-05):** the `/docs` and `/recall` skills (both copies, `.claude/skills/` and `.agents/skills/`) now say that `STATUS.md`, `Snapshots/` and an agent's private memory are written only during a `/docs` run the user started, and that no other file is edited before the user says so. Every `/recall` report ends with a fixed **Rule** line saying this. `/recall` also carries the standing rule that every new feature gets its own private runbook and glossary terms, with an "Explain it out loud" section (in order → say it → example → if they ask) and "Step by step" sections (one command per step, each with a plain line, in order, ending with clean-up), always added next to existing text.
- **Playground Bank, phase 4: practice mode (2026-10-10):** the four-phase plan
  is complete. One switch in the top bar arms all 27 planted faults for the
  visitor who pressed it, and `/app/practice` lists them with where to look, a
  hint and a reveal.
  - `bank/practice.js` holds the catalogue; the switch and the page both read it, so
    they cannot drift. `docs/react-surface-defects.md` stays the written doc.
  - The visitor is told apart by a run key in a **session cookie**: it follows
    them around the site and ends with the browser. Deliberately not saved --
    "you go in, you practice on it, leave, start over" (Asaf, 2026-10-10).
  - **It must never write to the `global` flags.** That would turn the site
    buggy for everybody and fail the suite everywhere at once;
    `api-practice-mode.spec.ts` guards it.
  - **`"app"` now means "no explicit run key".** `useRunKey()` used to default
    to the literal string, so every request sent `?runKey=app`, which beats the
    cookie and silently disabled practice mode on the pages. `query()` in
    `web/src/api.ts` and `withRunKey()` in `web/src/bankApi.ts` leave it out,
    and `GET /api/test/flags` reads `getRunKey()`. Do not reintroduce it.
- **`/` opens Playground Bank (2026-10-10):** the bare URL used to serve the
  original demo site, so Render's dashboard link and any bookmark landed on the
  wrong one. `/` now redirects to `/app`; the old home is at `/classic` and the
  old site keeps every other page (`/login`, `/dashboard`, `/orders`,
  `/user-manager`). `framework/pom/HomePage.ts` and three tests were updated.
- **Playground Bank, phase 3: the crypto exchange (2026-10-10):** markets with
  live prices, buying and selling with bank money, a portfolio, wallets,
  sending and swapping. Shipped as 3a (market), 3b (trade) and 3c (wallet).
  - **Nothing on the site is a fixed number any more.** At the user's
    instruction, every number a visitor sees is worked out from who they are and
    what they have done: a price is a pure function of (customer, coin, instant)
    in `bank/market.js`; starting balances are drawn per customer in
    `bank/money.js`; the loan rate card (`TERMS` in `bank/loans.js` and
    `TERM_APR` in `LoansPage.tsx`) is **deleted** in favour of a rate from the
    customer's standing, with the reasons returned in the quote and shown on the
    page; and the trading fee is a tier that falls with volume. Do not
    reintroduce a rate table or a fixed starting balance.
  - **The pages feed each other:** buying crypto drains a real bank account,
    which the next loan offer reads, which writes a notification, and all of it
    lands in one `bank_transactions` history.
  - Units: money in cents, prices in **micro-dollars** (1e-6 USD, because a
    penny on a $0.39 coin is a 2.5% jump), coin in **atoms** (1e-8). GraphQL
    gained `Micros` and `Atoms` scalars for the same 32-bit reason as `Cents`.
  - Migrations 005 (market), 006 (trading), 007 (wallet); the live site should
    report `"migrations":7`.
  - `?at=` pins the clock for a caller that brought its own run key, which is
    how a live market stays testable; a real visitor can never pin it.
  - Twenty `bank*` planted bugs now, all armable by run key, ready for phase 4's
    practice-mode switch. `docs/react-surface-defects.md` is the catalogue.
  - Tests 289 → 369 (367 passed, 2 skipped), with an API spec and a browser spec
    for every screen.
- **App shell accessibility fixed (2026-10-10):** the practice-site banner was a
  bare div outside every landmark, so axe's `region` rule failed on every page.
  It is a labelled region now, and the a11y scans in
  `tests/e2e/app/react-a11y.spec.ts` were widened from `<main>` to the whole
  page. A sweep of ten pages is clean.
- **Playground Bank, phase 1 (2026-10-09):** the React SPA at `/app` is now Playground Bank, a crypto-styled QA practice site with fake money. The bank (phase 2, with a database), the crypto exchange (phase 3) and practice mode (phase 4) come next. The classic site at `/` is untouched.
  - **Look only, for the old pages:** a dark theme built on design tokens in `web/src/app.css`; self-hosted variable fonts (`@fontsource-variable/inter`, `space-grotesk`, `jetbrains-mono`; browsers download only the Latin files, about 110 KB); an app shell in `web/src/components/Layout.tsx` (grouped sidebar, a "practice site, fake money" banner, a static simulated price ticker from `web/src/market.ts`); and a home hub. Every test hook, tested text and route stayed as it was. Baseline: 141 passed / 2 skipped before, the same plus 9 new after, and the React specs passed `--repeat-each=3` (270/270).
  - **Traps for any later change:** the products test counts every `li` in the grid, so no lists inside a card; one `app-heading` per page; the create-user dialog stays opaque and unanimated, because axe measures contrast as it runs; its name input must not gain a placeholder or title, because that gives it an accessible name and hides `usersA11yBug`; `OrdersPage` makes no new API calls, because its Vitest MSW server errors on unknown requests.
  - **Data:** the 48 products got crypto-gear names (`PRODUCT_NAMES` in `server.js`; ids, categories, prices and stock unchanged) and one unique Lucide icon each (`web/src/components/ProductIcon.tsx`, keyed by SKU; `lucide-react` is a devDependency and tree-shaken). `server.js` serves `.woff2`/`.woff` with font content types.
  - **Account menu:** `web/src/components/UserMenu.tsx` reads `/api/session?runKey=shell`, so flags a test arms for its own run key never reach the shell. `/app/login` signs in with the existing demo accounts through `/api/login` (real Admin/Editor/Viewer roles, in memory; Carol is inactive, so 401 by design). Edit profile and Settings show "Soon" until phase 2 adds the database (Neon Postgres, decided 2026-10-09; see the next bullet). The About page credits Asaf Nuri, Quality Platform Engineer.
  - New spec `tests/e2e/app/react-bank-shell.spec.ts` (9 tests). The JS bundle is about 500 KB, so Vite prints its chunk-size warning; phase 2 splits it per page.
- **After-merge image timing, and the Neon project (2026-10-09):**
  - `main-validation.yml` runs the full suite inside `ghcr.io/asaf-1/genai-agenticai-demo-playwright:main`, which `publish-playwright-runner.yml` rebuilds on the same push. When a merge adds npm packages, validation can pull the old image first and fail on the missing package; v1.9.0 failed on `@fontsource-variable/inter` before any test ran. Wait for the publish run to finish, then `gh run rerun <id> --failed` (it then passed 4/4).
  - A Neon Postgres project, `playground-bank` (AWS eu-central-1, Frankfurt, free plan, Postgres only), exists for Playground Bank phase 2. Production reads the direct `DATABASE_URL` from a Render secret, while local runs, tests and CI use PGlite (Postgres inside Node), so CI needs no secret. The connection string is never stored in the repo.
  - **The app's Node base image came from `public.ecr.aws/docker/library/node:24-bookworm-slim` from 2026-10-09 to 2026-10-26** (now back on Docker Hub; see the Docker Hub log-in bullet below) (Amazon's public copy of Docker's official images, the same sha256 digest) since 2026-10-10. After the v1.10.0 merge, Docker Hub answered "429 Too Many Requests" to GitHub's shared runners three times (the k8s canary failed at "Build app image"). Render's failed deploys at the same time were explained by memory, not Docker Hub (see the PGlite bullet below). Don't switch it back to `node:…` on Docker Hub. `test-runner/Dockerfile` still uses Docker Hub (the runner is out of scope).
  - **Playwright 1.64.0 (2026-10-10):** `@playwright/test` and `playwright` bumped from 1.61.1, and `Dockerfile.e2e` moved to `mcr.microsoft.com/playwright:v1.64.0-noble` (digest `sha256:06a9939e…`). The 1.62–1.64 breaking changes (experimental component-testing packages, Ubuntu 20.04, device `screen` emulation, video encoding) touch nothing here; the suite stayed 171 passed / 2 skipped. `@axe-core/playwright` stays 4.12.1 on purpose: a newer axe can add rules and change the accessibility tests' results. 1.64.0 was 3 days old, inside the 7-day cooldown the bots use; the user asked for it.
  - **Playwright 1.65.0 (2026-11-06):** `@playwright/test` and `playwright` bumped from 1.64.0, and `Dockerfile.e2e` moved to `mcr.microsoft.com/playwright:v1.65.0-noble` (digest `sha256:6e3fb709…`); that image ships Node 26 instead of 24. The 1.65 breaking changes were checked and touch nothing here: `tsconfig.json` targets ES2022, so class fields now follow `useDefineForClassFields`, but no field initializer reads a constructor parameter property; nothing uses `inert`, proxy credentials, request `params`, cookie lookups or CSS imports in tests; each CI shard uploads its own blob report, so the blob reporter clearing its folder does not matter. The first local run had 1 failure that was not Playwright: `api-bank-scheduled.spec.ts` "cancel, validation, and who may do what" reused `addDays(today, 1)` after moving the clock to `created.runsOn`, which is a Monday when tomorrow is a weekend, so it failed every Friday and Saturday (Daily Regression failed 2026-10-30, 10-31 and 11-06 on it alone). A test bug written in PR #71, not a planted fault: the bank is right to move weekend payments to Monday and refuse a past date. Fixed the same day: after the clock moves, the test counts its later dates from the date `advanceClockTo` returns. Proven on a Friday: the spec 21/21 three times; the full suite 458 passed / 2 skipped on the host (Node 25) and inside a local build of the 1.65 image (Node 26.13.0); `test:runner` 53/53. `@axe-core/playwright` stays 4.12.1. 1.65.0 was 1 day old, inside the 7-day cooldown; the user asked for it.
- **Playground Bank phase 2a: accounts in Postgres (2026-10-09):**
  - **Back end `bank/`**, mounted by `server.js` at `/api/bank/*` (the only `server.js` changes: the mount, and opening the port only after `bank.start()`; if the database can't start the process exits, so a bad deploy fails its health check). `bank/db.js` picks `pg` when `DATABASE_URL` is set and PGlite (in memory) otherwise; `bank/migrate.js` runs numbered files in `bank/migrations/` once each (recorded in `bank_schema_migrations`); `bank/seed.js` adds read-only demo accounts (`is_demo`), password `demo1234`: `maya@` Customer, `sam@` Support, `alex@` Admin, `lee@` Customer and locked, all `@playgroundbank.test`. `pg` and `@electric-sql/pglite` are runtime `dependencies`.
  - **Security:** scrypt password hashes; random session tokens stored only as SHA-256 hashes, in an httpOnly `SameSite=Lax` `pb_session` cookie (Secure behind HTTPS via `X-Forwarded-Proto`); every change must be `application/json` (415 otherwise; part of the CSRF protection); parameterized queries only; the password is checked before the lock, and an unknown email runs a decoy hash, so neither timing nor answers reveal which emails exist; locking a user ends their sessions; Admins can't change themselves or demo accounts; 500s never leak error details.
  - **API:** register, login, logout, me, `PATCH me/profile`, `PUT me/settings`, `GET admin/users` (Support and Admin), `PATCH admin/users/{id}` (Admin), `status`, all in `openapi.json` with strict `Bank*` schemas (`additionalProperties: false`, so a leaked field fails the contract tests).
  - **Front end:** sign-up, log-in (now bank accounts; `?next=` limited to same-site paths), profile, edit profile, settings with a live format preview, and Bank users for staff; the account menu and sidebar follow the bank session. `/app/account` keeps its back-office session card (the planted `authRequired` bug and its test hooks) under a new bank card. Pages are lazy-loaded, so the first load is about 318 KB and Vite's chunk warning is gone.
  - **Tests:** `react-bank-accounts.spec.ts` (13), `api-bank.spec.ts` (8) and helpers in `framework/helpers/bank.ts` (in `tests/e2e/app/_bank.ts` until 2026-11-07); tests that change data sign up their own `@example.test` customer, and demo accounts are never changed. Two phase-1 tests moved to bank accounts.
  - **Local trap:** Playwright reuses whatever already listens on 4173 (`reuseExistingServer` off CI). A stale `npm start` from before a change makes new tests fail with "API route not found."; stop it, or run against another port with `PLAYWRIGHT_BASE_URL` and `PLAYWRIGHT_EXTERNAL_TARGET=true` (where `api-contract-governance` fails only on its `port: 4173` check).
- **Playground Bank phase 2b-1: money (2026-10-10):**
  - **Back end:** `bank/migrations/002_money.sql` (`bank_money_accounts`, `bank_transfers`, `bank_transactions`; amounts are bigint cents) and `bank/money.js`. Every customer starts with $100,000 (Checking $25,000, Savings $75,000); 2a sign-ups get the same at start-up (`ensureStarterAccounts`). Maya has two months of seeded history on fixed numbers `PB-1000-0001`/`-0002`; demo accounts can't send or receive money (`DEMO_READ_ONLY`, `DEMO_ACCOUNT`). Add funds and a new account's starting amount are capped at $1,000,000 each time (the user's choice); transfers are limited only by the balance; up to 10 accounts per customer.
  - **Correct paths:** the debit is one `UPDATE ... WHERE balance_cents >= $2`, so parallel transfers can't overdraw; an `Idempotency-Key` header (unique per user) makes a repeat return the first transfer (200, `replayed: true`); another customer's account answers 404; dates are UTC days, both ends included; the CSV defuses cells starting with `= + - @`.
  - **Front end:** `/app/bank` (overview, Add funds, Open account, recent activity), `/app/bank/accounts/:id` (history with date/type/amount filters, 20 per page, CSV), `/app/bank/transfer` (form, review, receipt). Demo customers see a note with a Sign up button (`/signup?next=/bank/transfer`; sign-up now honours a same-site `?next=`). Bank links keep `?runKey` (`bankPath` in `web/src/useMoney.ts`); balances are cached for a minute and refreshed after every money change. The Users ⋯ menu now works (View; Edit changes role and status only, because `PATCH /api/users/:id` can't change a name); Bank users rows have a ⋯ menu (View profile, Change role, Lock/Unlock; the `admin-toggle-*` hook is inside it).
  - **Planted bugs (off by default, per `runKey`):** `bankNegativeTransfer`, `bankDoubleSubmit`, `bankTransferRace`, `bankStaleBalance`, `bankDateFilterOffByOne`, `bankStatementTotal`, in `docs/react-surface-defects.md`. `server.js` only gained the flags and `createBank({ getFlags })`.
  - **Tests:** `api-bank-money.spec.ts` (15), `react-bank-money.spec.ts` (16), `bank-money-bugs.spec.ts` (7), `web/src/pages/UsersPage.test.tsx` (3 Vitest). The Users ⋯ tests use MSW on purpose: `/api/users` is shared state that original tests count (the classic User Manager's role filter expects exactly 1 Admin) and reset (`/api/test/reset-users`), so an E2E test must never create or edit real users there.
- **Playground Bank phase 2b-2: bill pay and loans (2026-10-10):**
  - **Back end:** `bank/migrations/003_bills_loans.sql` (`bank_payees` soft-deleted with `deleted_at`, `bank_bill_payments` with an idempotency key, `bank_loans`; the transaction kinds gain `bill_payment` and `loan_disbursement`), `bank/bills.js`, `bank/loans.js`. Up to 20 payees; a bill payment is one checked debit like a transfer. Loans: $1,000 to $1,000,000 over 12/24/36/60 months at 5.90/6.40/6.90/7.90% APR; the standard fixed payment, rounded to the cent, with the last month settling the rest so the balance ends at exactly 0. At most 3 waiting per customer. An Admin approves (paying the amount into the chosen account in the same transaction) or rejects with a reason; nobody decides their own loan (`CANNOT_DECIDE_OWN`); demo loans can't change. Maya is seeded with 3 payees and an approved $15,000 / 24-month loan decided by the demo Admin.
  - **Front end:** `/app/bank/bills` (payees, pay with review and receipt, recent payments), `/app/bank/loans` (live quote, schedule, your loans), `/app/admin/loans` (staff queue with a ⋯ menu; Support read-only). History can filter `type=bill` and `type=loan`.
  - **Planted bugs:** `bankLoanRounding` and `bankPayeeIdor` (the IDOR one was the user's yes after the trade-off was explained: on the shared live site, whoever arms it can delete other visitors' payees).
  - **Tests:** `api-bank-bills-loans.spec.ts` (13), `react-bank-bills-loans.spec.ts` (10), two more in `bank-money-bugs.spec.ts`. Payees list alphabetically: seeded rows can share a timestamp, so "by creation time" wasn't a stable order.
- **Playground Bank phase 2c: connected screens (2026-10-10):** the user asked for screens that affect each other, not separate pages.
  - **Back end:** `bank/migrations/004_connected.sql` (`bank_notifications`, `bank_money_requests`, `bank_support_tickets`, `bank_support_messages`), `bank/notify.js`, `bank/requests.js`, `bank/support.js`. Every notification is written in the same transaction as its action: money from someone else (`moveMoney` in `bank/money.js`, now reusable inside another transaction), loan decisions, role changes and unlocks, requests asked/paid/declined, support replies and solves. Paying a request claims it ("only while pending") and moves the money in one transaction. Demo accounts can't ask or be asked; demo staff (Sam, Alex) can answer real customers' tickets, like the demo Admin decides loans; demo tickets stay read-only. Maya is seeded with a welcome note and a solved ticket answered by Sam.
  - **Front end:** the bell (`web/src/components/NotificationBell.tsx`, refetching every 15 seconds) and `/app/notifications`; `/app/bank/requests`; `/app/support`, `/app/support/:id`, staff `/app/admin/support`; "Report a problem" in each history row's ⋯ menu.
  - **Planted bugs:** `bankNotificationCount`, `bankRequestDoublePay`, `bankSupportStatus` (eleven `bank*` flags in all).
  - **Tests:** `api-bank-connected.spec.ts` (9), `react-bank-connected.spec.ts` (7, two browser contexts per test; the other side reloads instead of waiting for the polling), three more in `bank-money-bugs.spec.ts`.
  - **GraphQL is phase 2d**, built 2026-10-10 (below).
- **Playground Bank phase 2d: GraphQL (2026-10-10):** one address over the same bank code as REST, so the two can never disagree.
  - **Back end:** `bank/graphql.js`, routed at `POST /api/bank/graphql` in `bank/routes.js`. 12 queries and 13 mutations over the existing modules, with the same session cookie, roles, demo read-only rule and "someone else's data is not found" behaviour. **No migration**: it reads the tables phases 2a-2c created, so Neon's schema is unchanged. One new runtime package, `graphql` 16.14.2 (MIT, no dependencies of its own); it was already in the lockfile as a dev dependency, so nothing new is downloaded.
  - **A custom `Cents` scalar**, because GraphQL's `Int` is 32-bit and stops at $21,474,836.47 in cents. Proved against a real Postgres 17 in Docker through the same `pg` driver Neon uses: that driver returns bigint as a **string**, GraphQL still answers with numbers, and a balance of $22,025,000 survived. A test guards it; if anyone turns `Cents` into `Int` it fails.
  - **Query depth is capped at 8**, with introspection exempt so the explorer's schema panel still works. A GraphQL answer is always HTTP 200: problems live in the `errors` array, so tests assert on that, never on the status code.
  - **Front end:** the explorer at `/app/graphql` (`web/src/pages/GraphqlPage.tsx`, `web/src/graphqlApi.ts`): seven ready-made examples, a query and variables box, the response, and a schema panel built from introspection. New **Developers** sidebar group with a link to the REST docs at `/api/docs`.
  - **Planted bugs:** `bankGraphqlOwnerLeak` (a nested `counterpartyDetails` field returns another customer's name and email), `bankGraphqlErrorDetail` (an unexpected error answers with the real message and stack), `bankGraphqlDepth` (the depth limit is dropped) — fourteen `bank*` flags in all. **Three existing bugs now fire through GraphQL too** (`bankNegativeTransfer`, `bankTransferRace`, `bankDateFilterOffByOne`), because practice mode (phase 4) turns every bug on at once and a surface that stayed correct would read as a GraphQL fault. Four stay REST- or UI-only: `bankDoubleSubmit` and `bankStaleBalance` are front-end, `bankStatementTotal` is the CSV, `bankPayeeIdor` needs a delete-payee mutation that doesn't exist.
  - **Tests:** `api-bank-graphql.spec.ts` (21), `react-bank-graphql.spec.ts` (7), six more in `bank-money-bugs.spec.ts`.
- **PGlite needs about 1 GB to start (2026-10-10):** starting the in-memory database peaks at about 1 GB (1003 MB measured on one CPU core) and then settles near 400 MB, so anything that runs the app without `DATABASE_URL` needs a memory limit above that peak.
  - **Render** (free plan, 512 MB) can't: after v1.10.0 the deploy failed until the Neon `DATABASE_URL` secret was added on 2026-10-10. `/api/bank/status` on the live site now says `postgres`. Render's log shows a `pg` SSL warning: today `sslmode=require` already means full certificate checks, but pg 9 will weaken it, so on that upgrade change the secret to `sslmode=verify-full`.
  - **The Kubernetes canary** has no secret on purpose, so `k8s/deployment.yaml` limits memory to 1536Mi. At 512Mi the pod was OOMKilled (exit 137) on every start and the canary failed at "Create cluster and deploy". If a smaller limit is ever needed, V8's `--liftoff-only` flag cut the peak to about 674 MB in a local test.
- **Intentional defects (do NOT "fix"):** RBAC editor-delete (`server.js:587-616`), broken product state (`server.js:448-473`), shared password `demo1234`, open `/api/test/*` hooks.
- **`tehcyx/kind` 0.13.0 and one place per version (2026-11-06, PR #84, v1.27.0):** replaces Dependabot's PR #82, which went red because `terraform/versions.tf` and `terraform/modules/cluster/main.tf` both pinned the provider and Dependabot edits only the root. Now only `versions.tf` and the lock file pin a provider; the modules say `>=` (kind `>= 0.13.0`, kubectl `>= 2.4`), and `kind_cluster.this` has no `node_image`, so the node follows the provider's kind (v1.37.0). `CLAUDE.md` tells reviewers to flag a `~>` in a module or a `node_image` added back. Proven: `npm run k8s:tf:check` (16 guard tests), TFLint v0.64.0 clean on both folders, and `npm run k8s:tf:full` on the real cluster: 457 passed, 3 skipped. The old v1.35.0 node image was deleted. #82 was closed by hand once #84 merged; the first CI canary on 0.13.0 passed.
- **The log-in hold test against a deployed copy (2026-11-06):** `api-bank-security.spec.ts` waited 20 s for the hold to release, which only works on the suite's own server (`BANK_LOGIN_HOLD_SECONDS=4` in `playwright.config.ts`); the cluster holds for 900 s (`k8s/10-configmap.yaml`), so `k8s:test:full` always failed it. A test bug, not a planted fault. It now reads `retryAfterSeconds` and leaves out only the release wait (annotated "not watched") when the hold is over 15 s.
- **Infra updates (2026-11-06, PR #84, v1.27.0; local only since PR #86):** `scripts/infra-versions.js` keeps the pinned tools current and in line, reading each from its own official source and taking only releases at least 7 days old: Playwright + `Dockerfile.e2e` (by digest) + the docs that name it; Node in every workflow and both Dockerfiles (LTS only, with `@types/node`); npm minor and patch; `TF_VERSION` (two copies); `KIND_VERSION`/`KIND_SHA256` following the provider's kind; TFLint, Trivy and ZAP with their checksum or digest. `npm run infra:check` / `infra:report` / `infra:update` (`--dry-run`); the `/update-infra` skill. **It runs only on the user's PC:** a run-by-hand GitHub workflow (`infra-updates.yml`, with an `INFRA_UPDATE_TOKEN` secret) was added in #84 and removed in #86 the same day at the user's word ("it need to be only on my local pc where i run things"); the secret and the token are deleted. Do not add a workflow for it without his yes. When Prettier moves, the script re-formats the repo with the new version in the same update (PR #85, the job's only update PR, failed the Format check on 9 files without it and was closed). Never changed, only reported: `pr-validation.yml`, `@axe-core/playwright`, npm majors, GitHub Actions versions, ingress-nginx, tools on this PC. npm packages that npm refuses for a peer conflict are held back with the reason. `tests/e2e/infra/infra-versions.spec.ts` (13 tests, offline) includes "this repository's own pins agree", so a PR that moves one copy fails. First real run, in a throwaway copy: Node 24 → 26, Terraform 1.17.1, TFLint v0.65.0, Trivy 0.76.1, 23 npm packages, `@hookform/resolvers` 5.9.2 held back (wants `ajv-formats` ^2); that copy passed 471, 2 skipped. `pr-validation.yml` is reported, not edited. The first local update (2026-11-06, pushed after #86): Node 24 → 26 everywhere but `pr-validation.yml`, Terraform 1.17.1, TFLint v0.65.0, Trivy 0.76.1, 23 npm packages, Prettier 3.9.10 with 9 files re-formatted; `@hookform/resolvers` held back. Suite 473 tests (471 passed, 2 skipped).
- **PR validation on Node 26, proven on GitHub first (2026-11-06):** before `pr-validation.yml` was touched, a run-by-hand Remote Test Runner run of `group-regression` on `main` (run 42279941926, host Node v26.13.0, the app built on the runner as the PR check does) passed 471, 2 skipped, in about 4 minutes. Then its two `node-version` lines moved 24 → 26 by hand, with the docs that named Node 24. Shards 3 and 8 were slow on the browser install because Ubuntu's Azure mirror crawled; the install script's retry on the main mirror finished in 17 and 19 seconds, not a Node problem. The same push adds `npm run knowledge:check` to `/push`'s local checks, so a push stops when the runner's known-problem notes are older than `practice.js`; it is still not on the PR gate.
- **The [RESULT] block and notes in the tests (2026-11-07, part 2.1, v1.27.3, PR #89):** every Playwright spec and setup file takes `test` and `expect` from `framework/fixtures/resultBlock.ts` (or `framework/fixtures/appTest.ts`, which adds the page objects with `mergeTests`), never from `@playwright/test`. After each test it prints one `[RESULT]` block: test, file:line, status, `expected()`, every call made through Playwright's request object (method, path, status), the `fact()` rows, the final page. Never headers, cookies, bodies or secrets; secret-looking query values print as `***`. The unit tests get the same block from `web/test/setup.ts` (`vitest.config.ts` needs `reporters: ["verbose"]`). The guard `tests/e2e/infra/result-block.spec.ts` (5 tests) fails a spec that skips it. `tests/` holds only test files: the shared helpers moved to `framework/helpers/` (`bank.ts`, `schedule.ts`, `flags.ts`, `runner.ts`). Notes were added above each block of test code, notes only. The test runner's line for each flow comes from the spec's first `//` comment block above its first test, so a spec with no description of its own writes its top-level notes as `/** */`. Suite: 478 tests (476 passed, 2 skipped), runner 53, unit 7. Generated files take no notes: `bank/schema.graphql`, `bank/schema.sql` and `docs/database.md` are compared word for word by `tests/e2e/app/api-schema-files.spec.ts`; SQL migrations take `--` notes between statements.
- **Notes in the code (2026-11-07, parts 2.2-2.6, v1.27.4 to v1.27.7, PRs #90-#92 and the 2.6 push):** a short plain note sits above each block of code in `framework/`, `server.js`, `bank/` (with its migrations), `web/src/`, `test-runner/` and `scripts/`, notes only: the rebuilt `public/app` was byte for byte the same, and the scripts' own checks (flow catalog, knowledge base, schema files, infra pins) gave the same answers. The comment form follows the file: `//` in code, `{/* */}` between JSX elements (never on the line right after `return (`, `&& (`, `? (`, `: (` or `={`), `/* */` in CSS, `<!-- -->` in HTML, `#` in a Dockerfile, shell, Python or PowerShell file (never inside a quoted string, a Python docstring, or between `\` line joins), `--` in SQL. JSON and generated files take none. **Every new feature, file or test is written with its notes and, for a test, its `[RESULT]` block (`expected()` first, `fact()` for the values used), in the same piece of work.** The result-block guard enforces the block; nothing yet checks notes.

### Canonical sources — link, don't re-duplicate detail here

| Topic                              | Canonical note                   |
| ---------------------------------- | -------------------------------- |
| Architecture / big picture         | [[07 Architecture Overview]]     |
| What breaks without the vault      | [[08 Vault Dependency Map]]      |
| Infrastructure / CI / merge policy | [[09 Infrastructure and CI Map]] |
| Agents / orchestrator              | [[10 Agent Roster]]              |
| Code layout                        | [[01 Project Map]]               |

- **Terraform guards fire before the merge (2026-10-17, v1.17.0):**
  `Terraform Validate` now also runs for `kind/**` and `k8s/**`, inits with
  `-lockfile=readonly`, runs `terraform test` and `terraform plan`, and
  re-locks both platforms and fails on a diff. The preconditions in
  `terraform/main.tf` are evaluated at plan time, so before this they could only
  be read after a merge. `terraform/tests/guards.tftest.hcl` hands each guard a
  deliberately broken fixture with mocked providers and requires a refusal.
  `npm run k8s:tf:check` runs the local half in seconds, and the push skill
  runs it when a push touches `terraform/`, `k8s/` or `kind/`. All advisory;
  `Pre-Merge Gate` remains the only required check.
- **`k8s/` is applied as a folder, and the app has its own namespace
  (2026-10-17, built on `feat/k8s-namespace`, not yet merged):**
  `terraform/main.tf` applies every `*.yaml` in `k8s/` with `for_each` over
  `fileset()`, the canary copies the folder to `$RUNNER_TEMP` and applies it,
  and `npm run k8s:deploy` is `kubectl apply -f k8s/` — so a new manifest needs
  no code change anywhere. `k8s/namespace.yaml` creates `agents-playground`;
  it is applied by its own resource that everything else `depends_on`, because
  manifests otherwise apply in parallel. Every `kubectl` call in the npm
  scripts, `scripts/k8s-test.js` and the canary passes the namespace. A bare
  `kubectl get pods` now shows nothing — that is correct.
- **Render stays out of Terraform (2026-10-17):** `render-oss/terraform-provider-render`
  PR #105 is still open and the newest release is v1.9.1 (2026-07-22). The
  provider sends `maintenance_mode` on every update and free-plan services
  reject it, so every apply fails. Not ours to fix; not paying around it.
  GitHub-settings-as-code is parked in `md/plans/github-as-code-plan.md` — note that
  branch protection IS in place (a public repo with an active `Repo-Main`
  ruleset requiring `Pre-Merge Gate`), contrary to the 2026-06-27 line above.
- **The repo is an interview demo (2026-10-17, stated by the user):** visible,
  recognisable practice is worth more here than pure practical need. It is why
  GitHub-settings-as-code moved from "skip" to "worth doing later".

- **The cluster looks like a real one now (2026-10-17, steps 2-5 built, not yet merged):** settings live in `k8s/10-configmap.yaml` and reach the container through `envFrom`, with a config-checksum annotation Terraform rewrites so a settings change actually restarts the pods; the container runs as uid 1000 on a read-only filesystem (`USER node` in the Dockerfile too), closing two Trivy HIGH findings; `k8s/40-networkpolicy.yaml` allows inbound 4173 and outbound DNS only; and ingress-nginx v1.15.1 - vendored unchanged in `ingress-nginx/` with its SHA256 in `VERSION.md` and excluded from Prettier - serves `bank.local` on host port 4280 while the NodePort on 4273 stays for the tests. Manifests are numbered `00`-`50` because `kubectl apply -f k8s/` goes alphabetically: the Deployment was being applied before its namespace, hidden because the canary uses the Terraform path. 14 guard tests enforce all of it.
- **kind enforces NetworkPolicy (2026-10-17, tested):** a deny-everything rule on a live cluster stopped a second pod reaching the app, where the identical request succeeded seconds before. No Calico or Cilium swap is needed, and the question does not need asking again.
- **An Ingress is not live the instant Terraform finishes (2026-10-17):** the controller needs a few seconds to reconcile it, and asking too early returns 404, which reads as a broken rule. Terraform also has to wait for the controller before applying an Ingress at all, because ingress-nginx's admission webhook rejects it until then.
- **Three test flakes fixed (2026-10-17):** `bankLoanRounding`, "two customers get different offers" and the negative non-functional check all assumed something usually true was always true. Found with `npx playwright test --repeat-each=3 --retries=0` (1 failure in 1159 runs), detail in `md/runbooks/practice-site-runbook.md` section 4a. Before asserting two drawn values differ, make the difference on purpose and size it from the real range.

- **Seven releases on 2026-10-17, v1.17.0 to v1.20.2.** Terraform's guards now fire before a merge (`Terraform Validate` triggers on `kind/**` and `k8s/**`, inits `-lockfile=readonly`, runs `terraform test` and `plan`, re-locks both platforms). The Kubernetes deployment went from the bare minimum to: every `*.yaml` in `k8s/` applied by all three paths, its own `agents-playground` namespace, settings in a ConfigMap with a checksum annotation so a change restarts the pods, a container that is non-root on a read-only filesystem under `seccompProfile: RuntimeDefault`, a NetworkPolicy allowing inbound 4173 and outbound DNS only, and ingress-nginx v1.15.1 vendored in `ingress-nginx/` serving `bank.local` on host port 4280 beside the NodePort on 4273. Manifests are numbered `00`-`50` because `kubectl apply -f` goes alphabetically. 15 guard tests hold all of it.
- **Neon branch-per-PR shipped and was pulled back the same day (v1.20.0, then v1.20.1).** `scripts/neon-branch.js` creates, lists and deletes Neon branches; the workflow is **`workflow_dispatch` only**. It ran on every pull request for one day, measured at 70 seconds locally and **10m43s on a GitHub runner**, firing three times per PR. Do not add a `pull_request` trigger back without a paths filter, more Playwright workers and an agreed timing.
- **Never print a connection string (2026-10-17).** `::add-mask::` is a GitHub Actions instruction and prints the value everywhere else; it leaked the live database password into a local log. `scripts/neon-branch.js` emits it only under `GITHUB_ACTIONS`, and `md/runbooks/neon-runbook.md` opens with the warning.
- **Branch hygiene (2026-10-17):** 44 local branches down to 3. Every PR here is squash-merged, so `git branch --merged` cannot see that work landed - ask GitHub for the PR state instead. The `push` skill gained step 11 to do this on every push.
- **GitHub settings as code (2026-10-26, PR #70, v1.21.0):** `terraform-github/` manages the repository itself on GitHub: the `Repo-Main` ruleset (pull request required, `Pre-Merge Gate` from GitHub Actions required, no delete or force-push, no bypass), the labels, the description, topics and merge buttons. Everything was adopted with import blocks (`12 to import, 0 to add, 0 to destroy`), never created. State in HCP Terraform (org `Asaf-Platform`, workspace `agents-playground-github`, **local execution mode**: Terraform runs on the laptop, HCP holds only the state). The token is a fine-grained PAT for this one repo, read from the user env var `TF_VAR_github_token` (`sensitive` + `ephemeral`, never in a file, plan or state; a classic token is refused). `prevent_destroy` on the repo and the ruleset. `npm run github:tf:check|plan|apply`. Terraform Validate runs the folder's checks (fmt, init without state, validate, 4 guard tests, TFLint, lock-platform check) on every PR that touches a Terraform folder, promoted in PR #71 after a dispatched run measured them at about 4 seconds. No plan or apply in CI for that folder, by design. The ruleset setting `require_extra_approval_for_unattributed_changes` is invisible to the provider; re-check with `gh api` after an apply.
- **The security pack (2026-10-26, PR #71, v1.22.0):** every response carries the security headers from `security-headers.js`: a CSP with a per-view nonce for `/app` (Vite `html.cspNonce`, `__webpack_nonce__` set in `web/src/main.tsx` for Radix) and startup hashes for the classic pages' inline scripts, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP/COEP/CORP, HSTS behind https; hashed assets cached a year. ZAP reads **High 0 · Medium 0 · Low 0 · Informational 4** (the informational items are caching notes and "modern web app"; the caching rule fires either way). A browser walk in `react-bank-devices.spec.ts` visits every `/app` route and fails on any CSP refusal; a new route belongs in its `ROUTES`. Five wrong passwords per email **and client** hold that pair: `429 TOO_MANY_ATTEMPTS` with `Retry-After`, lifted by itself after `BANK_LOGIN_HOLD_SECONDS` (900; `BANK_LOGIN_MAX_FAILURES` 5; both in `k8s/10-configmap.yaml`; the Playwright webServer runs with a 4-second hold). The Devices page (`/app/devices`) lists sessions by id with End and "log out everywhere else" (`/api/bank/sessions`). Migration 008. Planted fault 28 `bankEndOthersKeepsOne`.
- **Scheduled payments on a per-customer clock (2026-10-26, PR #71, v1.22.0):** `bank/schedule.js`, migration 009. Bills paid on a date, once, weekly or monthly, through `bills.payBill` (one history); a weekend date runs on the Monday after; a monthly repeat keeps its anchor day, clamped to a shorter month; not enough money → skipped and notified (kinds `scheduled_paid`/`scheduled_failed`, the CHECK constraint re-stated in 009). **No background job:** due payments run at the start of every signed-in non-demo request and when the clock moves, with an idempotency key per period and a compare-and-set, and a failure is logged, never thrown. Each customer has a clock (`bank_clocks`: an offset in whole days, forward only, reset to real) moved from the "Your clock" card on `/app/practice`; demo accounts stay on the real date. Dates are UTC `YYYY-MM-DD` text end to end (`date` columns read with `::text`); every date in the specs is derived from the server's clock. Routes under `/api/bank/scheduled-payments` and `/api/bank/clock`. Planted fault 29 `bankMonthlyRepeatOverflow`. The suite is **415** tests, faults **29**, migrations **9**.
- **Playground Bank: cards, limit orders and alerts, personal API keys (2026-10-26, PR #73, v1.23.0):** phases A3, A4 and A5 of the private `md/plans/project-improvement-plan.md`. `bank/cards.js` (migration 010; virtual cards with Luhn numbers starting with 9, a daily limit of 10% of the balance, freeze/unfreeze, charges checked in one transaction, an admin freeze that beats the customer's; `/app/cards`), `bank/exchange.js` (migration 011; limit orders that fill when the price crosses the limit, reusing the trading module's quote and fill, and price alerts that fire once, swept on each request with the market's own clock; on the coin and portfolio pages), `bank/keys.js` (migration 012; `pbk_` tokens shown once and stored hashed, `Authorization: Bearer` read in `currentUser`, scope `read`/`write` with GraphQL mutations told apart by parsing, 60 requests per key per clock minute counted in Postgres with `X-RateLimit-*` headers and a 429, keys cannot manage keys; `/app/developer`; the `bankApiKey` security scheme on 71 OpenAPI operations). Faults 30 `bankCardLimitPerCharge`, 31 `bankSellLimitInverted`, 32 `bankKeyScopeLeak`. Nine new specs under `tests/e2e/app/`. After the push: 445 tests, 32 faults, migrations at 12. B2 (two replicas) was skipped and kept optional: the classic site keeps sessions and flags in memory, so two pods would be two banks.
- **Terraform in modules (2026-10-26, PR #73, v1.23.0):** `terraform/main.tf` is a root that reads the repo's files and calls `terraform/modules/cluster`, `ingress` and `app`; `terraform/moved.tf` maps every pre-split address, so a plan on a cluster built before the split shows moves only (proven on a live cluster: 26 moved, 0 destroyed, then `No changes`). The guard tests (16 now) plan a module directly when they expect a failure, because `expect_failures` cannot name a child module's resource; the config-checksum placeholder guard has its first failing test. `image_tag` is the only variable left; the file paths are locals. `terraform fmt` is `-recursive` in `scripts/k8s-tf.js` and `terraform-validate.yml`, so the modules are formatted too. State addresses start with `module.`: never `terraform state show module.cluster.kind_cluster.this`, it prints the private key. Known and documented, not caused by the split: ingress-nginx's two admission Jobs carry `ttlSecondsAfterFinished: 0`, so Kubernetes deletes them after they run and every later plan wants them back (`2 to add`); the app is untouched.
- **The Kubernetes canary logs in to Docker Hub (2026-10-26, PR #74, v1.23.1):** anonymous image pulls from GitHub's shared runners hit `429 Too Many Requests`; moving the base image to Amazon's public copy on 2026-10-09 only delayed it (failures on 10-16, 10-17, 10-25 and 10-26, each before any of the PR's code ran). `k8s-canary.yml` gains a step "Log in to Docker Hub" before "Build app image", reading the repository secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` (a Docker Hub personal access token with Public Repo Read-only rights and no expiry, made by the user); without them, as on a fork, it prints a notice and pulls anonymously. The `Dockerfile` base image is `node:24-bookworm-slim` on Docker Hub again (same digest). The log-in also covers kind's node image. `post-merge-canary.yml` builds the image only when `postMerge.dockerEnabled` is true (it is not) and has no log-in step: add one before enabling it. Lesson, also a review rule in `CLAUDE.md`: a 429 on a pull is a quota problem, so the fix is to stop being anonymous, never a third mirror.
- **The test runner, reworked (2026-10-26, v1.24.0):** Part A of expansion plan 2. The standalone runner (`test-runner/`, deployed on Render as `agents-playground-test-runner`) picks at three levels (suites, pages, single checks) in plain words: suites carry a `label` in `flow-groups.json`, pages a `summary` read by `discover-flows.js` from the top comment of each spec, single checks their describe `title`. Run asks one question first (a `<dialog>`); a run page follows Plan, the tests and Report, and `GET /api/runs/:id/results` reads the `remote-test-results` artifact (zip, `node:zlib`) to name the failing tests; History has search and outcome filters. It wears Playground Bank's fonts (in `test-runner/public/fonts/`, `font-src 'self'`) and colours. `TR_GITHUB_STUB=1` swaps GitHub for `test-runner/src/github-stub.js` behind `outbound()` in `github.js`, for the runner's own 22 browser tests (`tests/runner/`, `playwright.runner.config.ts`, `npm run test:runner`, local only, not on the PR gate) and for `npm run media:record` (`scripts/media/record.js` with Playwright, `make-gifs.py` with Pillow), which makes the README's GIFs and slide PNGs in `docs/assets/`. Off unless set; Render never sets it; the header says "Stub" when on. The real chain was proven once by hand (run 40299520103).
- **The database and GraphQL (2026-10-26, v1.25.0):** Part B of expansion plan 2. `bank/schema.sql` and `docs/database.md` (a Mermaid diagram) are generated from the migrations by `scripts/db/schema.js` (`npm run db:schema`); `bank/schema.graphql` by `scripts/graphql/schema.js` (`npm run graphql:schema`, in `.prettierignore`); `tests/e2e/app/api-schema-files.spec.ts` fails when either is stale. `npm run db:audit` (`scripts/db/index-audit.js`) prints query plans on a seeded throwaway PGlite; it found three full scans, fixed by `bank/migrations/013_indexes.sql` (a partial index for the unread bell, charges and orders newest-first). GraphQL now covers cards, limit orders, price alerts and API keys with REST's rules (keys session-only), pages history, charges and orders with opaque keyset cursors (`first`/`after`, `BAD_CURSOR`), and refuses queries costing over 5,000 (`QUERY_TOO_COSTLY`); `bankGraphqlDepth` drops both limits. Three new planted faults, 35 in all: `bankMemoNoLimit`, `bankGraphqlKeyScope` (a read key may run `chargeCard`), `bankCursorSkip`. The README was cut to a front page: one combined GIF (`docs/assets/see-it.gif`) and a link per big section to `docs/features/playground-bank.md`, `test-runner.md` and `kubernetes.md`.
- **The browser install has a time limit (2026-10-26, v1.25.1):** `npx playwright install --with-deps` downloads about 20 MB of fonts from Ubuntu's Azure mirror (`azure.archive.ubuntu.com`), which crawls on some GitHub runners; on PR #76 and #77 one shard sat 4 and 10 minutes in that step. Five workflows (`pr-validation`, `post-merge-canary`, `k8s-canary`, `neon-branch-tests`, `remote-test-runner`) now run `scripts/ci/install-playwright-browser.sh`: 120 s per attempt (`PLAYWRIGHT_INSTALL_LIMIT`), then it stops the stalled apt, repairs dpkg, points apt at `archive.ubuntu.com` and retries, three attempts, with an 8-minute step cap. It is unrelated to the Docker Hub log-in, which fixed image-pull rate limits. The push skill (step 8a) now watches every run every 20 seconds for stopped, stuck, failed or passed jobs.
- **`/docs` sweeps for stale paths (2026-10-26):** the private `md/` folder was split into `plans/`, `runbooks/`, `guides/` and `miscellaneous/`, which left old paths behind. Step 6 of the docs skill (both `.claude/` and `.agents/`) now finds paths that a session moved, renamed or deleted, and points them at the new place in tracked files, `md/`, the glossary, the vault and the agent's memory. Dead pointers are removed, and `Snapshots/` is left as history. The `.agents/` copy of step 5 (save every piece of feedback) was brought into line with Claude's. Pointers here to six long-gone `md/` files were removed.
- **Test runner Reports and Triage, with RAG retrieval (2026-10-27):** two new tabs in `test-runner/`. Reports charts up to 20 runs from the last 14 days (the results artifact's retention) as hand-drawn SVG, with filters. Triage ranks most-failing, flaky and grouped failures, gives each a category by `FailureClassifier`'s names (`test-runner/src/triage.js`), and lists similar known problems: BM25 retrieval (`test-runner/src/knowledge.js`, no model) over `knowledge-base.json` (35 planted-bug notes from `practice.js`, `npm run knowledge:build` / `knowledge:check`) and 13 category notes; eval hit@1 25/25 in `tests/runner/runner-triage-logic.spec.ts`. `GET /api/reports` and `/api/reports/download?format=html|csv`, signed-in only. `knowledge:check` runs on the laptop only: in the local runner suite and, since 2026-11-06, in `/push`'s local checks; not on the PR gate.
- **A more real back end: the shop, its back office, bank rules (2026-11-12):** phases 2-4 of the private `md/plans/backend-real-data-plan.md`. The 48 products moved from `server.js`'s memory into Postgres (`bank/shop.js`, migration 014) with real stock; `/api/products` reads the same rows in its old shape. Cart and checkout (`/api/bank/shop/*`, GraphQL `cart`, `addToCart`, `checkout`): one transaction that locks the product rows (`SELECT … FOR UPDATE`), refuses a total that differs from `expectedTotalCents` (409 PRICE_CHANGED), takes the money and the stock only if they are there, and writes the order, its first step, a `shop_purchase` history row and a receipt; a loyalty discount of 2/5/10% from $1,000/$5,000/$20,000 spent. Staff back office (`/api/bank/admin/shop/*`, `/app/admin/shop-orders`): an Admin moves an order only to its next step (placed, packed, shipped, delivered) or refunds it before delivery with a `shop_refund` row and the stock back, never their own order (403 OWN_ORDER); Support only looks; an Admin restocks. Bank rules (`bank/idempotency.js`, `bank/audit.js`, migration 015): an `Idempotency-Key` (GraphQL `idempotencyKey`) on deposits, trades, coin sends and swaps, card charges, loan asks, checkout and refunds, stored with a request fingerprint, so a replay answers 200 with `Idempotent-Replayed: true` and a reused key with a different request is 422 IDEMPOTENCY_KEY_REUSED (transfers and bill pay refuse that too); `X-Request-Id` on every `/api/bank/*` answer; an audit log of every staff and money action through REST and GraphQL, written before the answer is sent and append-only by a database trigger (printed in `bank/schema.sql` since `scripts/db/schema.js` learned triggers); a books check (`/admin/books`) of every non-demo account's balance against its history rows (demo accounts carry a hand-written sample history). Admin pages `/app/admin/audit` and `/app/admin/books`. Nine new faults (44): `bankShopOversell`, `bankShopClientPrice`, `bankShopBackorderBuyable`, `bankShopRefundTwice`, `bankShopStatusSkip`, `bankShopSupportRefund`, `bankIdempotencyMismatch`, `bankAuditGraphqlGap`, `bankRefundNoEntry`. 16 new OpenAPI paths (only lines added), checked live by a contract test. Each shop test owns its own sku and sets its stock as the demo Admin first, so the parallel suite never shares stock. The same session: the sidebar puts Practice first and Developers last; six notification kinds that had no icon (card_declined, scheduled_paid, scheduled_failed, order_filled, order_failed, price_alert) blanked the bell and the Notifications page, fixed with icons, a typed `KIND_ICONS` and a fallback, guarded by `react-bank-notifications.spec.ts`; the home page's coins orbit the ring and the core flips (`HeroArt.tsx`, a frame loop, reduced motion stands still). Suite 538 (536 passed, 2 skipped), runner 53, unit 7.
- **Playground Bank on a phone (2026-11-13):** below 900 px the sidebar becomes a bar with a ☰ button on the left and the logo on the right; ☰ opens the same `<nav data-testid="app-nav">` as a panel from the left over a dark layer (a pick, Escape, the layer or ✕ closes it; `html.menu-open` stops the page scrolling). The sidebar blur is off below 900 px, because a `backdrop-filter` parent traps a `position: fixed` child inside it. Below 640 px every table in `main` becomes cards: `web/src/useTableLabels.ts`, a MutationObserver hook in `AppLayout`, copies each header into its cells' `data-label`, and CSS draws it with `td::before`, so no page file changed and later tables get it too. Card grids use `minmax(min(Npx, 100%), 1fr)` so they never force a page wider than a 320 px screen. `tests/e2e/app/react-bank-mobile.spec.ts` checks the menu, the ☰-left order, and that none of 34 pages is wider than 390 px. It uses a plain viewport on purpose: Playwright `isMobile` zooms a too-wide page out to fit and hid Shop orders at 578 px. Suite 545.
- **Tracing in the bank (2026-11-13):** phase 1 of the private `md/plans/tracing-and-borrowed-ideas-plan.md`. `bank/tracing.js` gives each `/api/bank` request a server span and each query inside it a client span (OpenTelemetry's 3.x line: `@opentelemetry/sdk-trace` 3.1.0 and partners, since `sdk-trace-node`/`-base` are deprecated), sent as OTLP JSON to Jaeger v2.23.0 on the PC (`docker-compose.yml`, profile `tracing`, pinned by digest, memory only, 10,000 traces, ports on 127.0.0.1; settings in `scripts/tracing/jaeger.yaml`). Off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set; only `npm run trace:start` sets it, so `npm start`, the suite, CI and Render never load the packages. A span keeps the route, status code, `bank.request_id` (the audit log's id) and the SQL text with `$1`, never the values, headers, bodies or an error's message (labelled by its code). Only a 5xx is an error (OpenTelemetry's server rule). Start-up queries get no span. Each span's start and end come from `performance.timeOrigin + performance.now()`, because the SDK's default start is `Date.now()` (whole ms) and drew queries after their own request. `npm run test:tracing` (8 tests, `tests/tracing/`, `playwright.tracing.config.ts`, a pretend viewer in `framework/helpers/otlpReceiver.ts`) is outside the normal suite and CI on purpose; the RESULT-block guard now covers `tests/tracing`. Jaeger's API is `/api/v3/...`. Proved live on `bankPayeeIdor`: the trace shows `WHERE id = $1` with no `AND user_id = $2`. Feature page `docs/features/tracing.md`, with `docs/assets/tracing.gif` from a new `tracing` story in `scripts/media/record.js` (needs Jaeger up; the site then starts with tracing on), which is also the last story in the README's `see-it.gif`. `/docs` gained a step (4): update the README and feature pages when the session changed what a visitor sees.
- **Tracing from the tests (2026-11-13):** phase 2. `npm run test:traced -- <spec or flags>` (`scripts/tracing/test-traced.js`; needs Jaeger up and port 4173 free) runs Playwright with tracing on. The `testTrace` fixture in `framework/fixtures/resultBlock.ts` (the file every spec takes `test` from) gives each test a trace id (`framework/helpers/testTrace.ts`; the test's span id is the id's first half), adds `traceparent` through an `extraHTTPHeaders` override, a "trace" annotation and a `trace :` line in the RESULT block. `framework/reporting/otelReporter.ts`, loaded by `playwright.config.ts` only with `OTEL_EXPORTER_OTLP_ENDPOINT` set, sends each test and its steps as OTLP JSON under service `playwright-tests`; the test's span covers every step (Playwright's `result.duration` can end early), fixture steps are left out, and step names are made safe (`safeTitle`: a data-like name hidden, `pbk_` keys and bearer tokens masked, 120 characters), because `expect` steps are named after their custom message and `framework/helpers/bank.ts` passes response bodies. A bank request hangs under the test's span beside its step, not inside it. Jaeger's Errors column counts failed steps inside passing tests (retries, healing). The tracing GIF's fifth frame is a test's own trace.
- **The bug hunt with no AI (2026-11-13):** phase 3. `npm run bug-hunt` (`playwright.bughunt.config.ts`, on demand only, never CI) runs three projects in order: `logic` (the rules in `tests/bug-hunt/hunt-logic.spec.ts`, and `hunt-probe.spec.ts`, which breaks a real page on purpose so a clean hunt means something), `walk` (five walkers side by side: a fresh customer with practice off, one with practice on for its own run key, the demo Admin and Support looking only, signed out; each starts at `/app` and every id-less route in `web/src/App.tsx` and follows links, two per pattern, at most 80 pages; customers press up to 10 buttons a page except `NEVER_PRESS`), `score` (reads `GET /api/practice` only then). Helpers in `framework/helpers/bugHunt/`: `honesty.json` (the one shared copy of the rules, for phase 4's skill too), `findings.ts`, `walk.ts`, `score.ts`. Signals: 5xx, uncaught error, console error (the browser's "Failed to load resource" dropped), crash, empty page, dead link (empty at an address not in the route table), no answer, slower than 2 s (time to first byte). Seen twice is high confidence; only `bug` counts; "new" = seen with practice off; "found" = practice-only at a fault's endpoint, page-only is "maybe". Output in `.artifacts/bug-hunt/<time>/`. First result: 0 of 44 found, 0 new, 37 of 40 routes reached: the planted faults are quiet logic bugs. Feature page `docs/features/bug-hunt.md`.
- **The bug hunt with Claude, and the new score (2026-11-14):** phase 4. The `/bug-hunt` skill (`.claude/skills/bug-hunt/`, on demand only) makes Claude the tester: blind until it scores (only its skill, `honesty.json` and what the site shows), a fresh session, the Chrome DevTools tools (never the Playwright test tools' set-up, which writes `tests/e2e/seed.spec.ts`), at most 25 page visits and 60 requests sent by hand (10 and 25 with `quick`). It writes `.artifacts/bug-hunt/claude-<time>/findings.json`; `npm run bug-hunt:score -- <folder>` (`scripts/bug-hunt/score.js`) refuses a file that breaks the honesty rules (`checkFinding`), then scores it. The scorer (`score.ts`) now finds one fault per finding at most: the same place (endpoint, page, or the same area: `/app/bank/transfer` and `/api/bank/transfers`) and the same story (words against the fault's title and hint, each worth 1 divided by how many faults use it), found at 1.5 points and half a point clear; the report says why each matched. The rule in `honesty.json` says the same. First Claude hunt, re-scored: 17 found, 3 maybe of 44 (about 37 are reachable: one fault is on the classic site, up to six need a staff action). It also found two real bugs, fixed: German amounts ("250,00") refused by the money forms (`parseAmount`, `parseAtoms`, `parsePriceMicros` now read the customer's locale) and dollars in the ticker, Markets, coin, portfolio and shop with euro settings; proof in `web/src/numberFormat.test.ts` and `tests/e2e/app/react-bank-locale.spec.ts`. Tests: 548 Playwright (546 passed, 2 skipped), 15 Vitest.
- **Website improvements (2026-11-16):** the private `md/plans/website-improvements-plan.md`, from an outside review. **Page not found** (`NotFoundPage.tsx`, the catch-all route) and an **error screen** (`ErrorBoundary.tsx` inside the frame; `main.tsx` sends what it catches to `reportError`, so a page error is still one page error to the bug hunt and to error trackers). The bug hunt's walker reads the Page not found screen as a dead link and skips `path="*"` in `appRoutes()`. **Home**: Start practicing, then Explore a demo / Your accounts / Back office by who is looking; the shop count read live. **Sidebar**: "Account" became "Sign-in status"; Money, Exchange, Shop, Back office, You and Developers fold under headings with their own icons (only the current page's group opens by itself; opened groups remembered in `localStorage` key `pb.nav.open`); About last on its own; the Practice link is "Practice guide". Tests reach a link in a shut group through `framework/helpers/nav.ts` (`navLink`). **Practice**: each fault has a level (`LEVELS` in `practice.js`, checked at start-up), `POST /api/practice` takes a `flags` pick and `GET` lists `armed` (`on` still means all 44), and a signed-up customer's "I found it" ticks are saved in `bank_practice_progress` (migration 016, `bank/progress.js`, `/api/bank/practice/progress`; demo accounts read none and are refused 403). **About** rewritten with business contacts (email, phone, main GitHub, never this repo). Specs name only the faults they check, because the test-cases page and the knowledge base credit a spec with every fault it names. Tests: 586 Playwright (584 passed, 2 skipped), 18 Vitest; migrations at 16; faults 44.
- **Version updates that carry themselves (2026-11-16):** `alekc/kubectl` 3.0.1 shipped in v1.34.1 (PR #100, proved with a local `npm run k8s:tf:full` on `main` + the new files: 583 passed / 3 skipped against the cluster, the 3 that always skip there). Then, at Asaf's word ("i dont want thinking about this every time new ver comes out"): `.github/workflows/dependabot-auto-merge.yml` ("Bot Auto-Merge", daily 07:00 UTC) carries Dependabot's Terraform-provider PRs and the weekly tools bot's PRs (owner's name, `bot/infra-updates-*`, label `infra-update`, only the updater's files, never `pr-validation.yml` or itself) after Pre-Merge Gate, the checks their files start, and the Kubernetes canary on the bot's branch when a change reaches the cluster; it merges with `--match-head-commit` and starts the post-merge runs by dispatch (a `GITHUB_TOKEN` merge starts none). `.github/workflows/infra-updates.yml` (Tuesday 06:00 UTC) runs `scripts/infra-versions.js update` on GitHub with Prettier held (`INFRA_HOLD`) and opens the PR with the `INFRA_UPDATE_TOKEN` secret (fine-grained, this repo only; a `GITHUB_TOKEN` PR starts no checks). `/recall` runs `scripts/local-sync.js` (`npm run sync:local`): a fast-forward pull of a clean `main` and only the installs the pull calls for, never a commit or push, never a program for the whole PC. Guard specs: `tests/e2e/infra/{dependabot-auto-merge,infra-updates,local-sync}.spec.ts`. Labels `dependencies`, `terraform`, `infra-update` in `terraform-github/main.tf`. Regular PRs and the auto-merge `/push` arms are untouched. Tests: 600 Playwright (598 passed, 2 skipped). Shipped as v1.34.2 (PR #103); both workflows' first dry runs on GitHub: Infra Updates 55 s, Bot Auto-Merge 3 min 19 s (3 min 02 s of it the cluster canary).
- **One cluster canary at a time, and the Pay dialog race (2026-11-16):** `dependabot-auto-merge.yml` waits for any running `k8s-canary.yml` run before starting its own, watches the exact run `gh workflow run` prints, and starts no post-merge runs when `main` moved past the bots' merge (a person's merge has its own); guarded in `tests/e2e/infra/dependabot-auto-merge.spec.ts`. A full run on Asaf's PC caught a real (not planted) race in `web/src/pages/RequestsPage.tsx`: the Pay dialog fixed its "pay from" account on its first render, so when the requests list arrived before the accounts list it sent `{"fromAccountId":""}` and the server's 400 kept the dialog open. The account is now worked out on every render and "Pay now" waits for one; `react-bank-connected.spec.ts` holds the accounts list back 2 s to prove it (it fails on the old code). The repository's description is in `terraform-github/main.tf` with the live counts (44 planted bugs, 602 tests). Tests: 602 Playwright (600 passed, 2 skipped), 18 Vitest, 53 runner, 12 tracing.
- **Fixes from an outside review (2026-11-17):** the private `md/plans/feedback-fixes-plan.md`, Parts 0–4. **0:** `playwright.config.ts` writes `.artifacts/results.json` on every run (CI unchanged: it passes `--reporter=blob`); `framework/helpers/apiCheck.ts` `expectStatus()` says what the server answered, in a boxed step so the failure points at the test's line. New tests from now on: a title that says what the test does, a message on every check, named steps; existing tests are not rewritten. **1:** `bank/idempotency.js` runs a money action and the saving of its answer in one transaction (before, a failed save let the key go and a retry paid twice; reproduced on PGlite); `bank/db.js` gives every transaction a nested `transaction()` (a savepoint), passed through `bank/tracing.js`; the 16 REST/GraphQL callers use the transaction they are handed. One exception, `togetherFor()`: a keyed checkout with the planted `bankShopOversell` race armed keeps two steps, because on PGlite an open transaction makes every other query wait. Transfers, bill pay and paying a request were already safe. **2:** `bank/auth.js` `clientAddress()` uses the socket address, and `X-Forwarded-For` only with `BANK_TRUST_PROXY=true`, its last entry (the runner's rule, copied); new `bank/limits.js`: sign-ups per address (`BANK_SIGNUP_BURST`, `BANK_SIGNUP_EVERY_SECONDS`, unset = none; 429 `TOO_MANY_SIGNUPS`) and a gate on password hashing (`BANK_HASH_CONCURRENCY` 4, `BANK_HASH_QUEUE` 100; 503 `SERVER_BUSY`); `/api/bank/status` states `limits.signup` and the Sign up page says it; `render.yaml` sets `BANK_TRUST_PROXY "true"`, burst 10, every 60 s; `k8s/10-configmap.yaml` writes out the cluster's defaults. `framework/helpers/bankServer.ts` starts a short-lived PGlite server with its own settings for a test. **3:** `web/src/useBankSession.ts` cancels and resets every `["bank", …]` answer when the signed-in person changes, so the next person never sees the last one's accounts. **4:** the Practice guide warns that the public demo staff can see and change an account a visitor signs up for (the staff design itself is unchanged). Also: `framework/helpers/freeLocalPort.ts` stops a node server left on 4173 before every local run (after a demo server with Render's limit made 277 tests fail); `server.js` loads only `swagger-ui-dist/absolute-path.js` (the package root ran the browser bundle and Node 25 warned about `localStorage`; the Vite `configLoader` warning is kept on purpose); the Home icon is green (`--up`); the infra update moved 12 npm packages, TFLint v0.66.0 and Trivy 0.76.2; the three schedules moved off the hour (Daily Regression 05:17, tools bot Tuesday 06:37, bot auto-merge 07:43 UTC) because GitHub started the 05:00 run 6–9 hours late every day and had not started the first Tuesday tools run by 08:05 UTC (it may still come late that day, with the same updates as the local run: close its PR if it beats the push). Tests: 619 Playwright (617 passed, 2 skipped), 18 Vitest, 53 runner, 12 tracing.
- **Shipped as v1.34.4, then leftovers and the PC's tools (2026-11-17, evening):** PR #105 merged; its first try failed one test on GitHub's Linux runner (Node 26 names its main thread `node-MainThread`, so `freeLocalPort.ts` took the server for another program); fixed to read `/proc/<pid>/exe` and `/proc/net/tcp` (no lsof needed in a container), proved in a `node:26-slim` container, every post-merge run green. **Leftovers:** a `tail -f | grep` watcher of mine from 2026-11-16 was still running and, with the user's VS Code Git Bash terminals, made the Git installer refuse to update. New `scripts/clear-leftovers.js` stops only what an AI session started: everything below that session's `claude.exe` except Claude Code's own helpers (MCP servers) and Windows' console hosts, plus orphans carrying Claude's temp folder; `--dry-run` lists every process below the session with keep/stop and why. `/docs` step 0 (both copies) runs it before writing anything; `tests/e2e/infra/clear-leftovers.spec.ts` checks the rules on a made-up process list (3 tests). **The PC:** `/update-infra` step 7 now brings the repo's work tools on this PC in line with winget (Terraform, kind, k6, Python 3.12, GitHub CLI by Claude; Git and Node by the user with VS Code closed; never Windows, games, other apps or WSL); now Terraform 1.17.1, k6 1.8.2 (2.x left to the coming k6 plan), Python 3.12.10, gh 2.104.0, Git 2.56.0.4, Node 26.13.1 (the LTS id: the plain `OpenJS.NodeJS` id lagged without the 26.13.1 security fix). No scheduled run started on 2026-11-17 at all (not even Daily Regression): my guess, the push that moved the crons dropped the runs still waiting under the old times; the new times start 2026-11-18. Tests: 622 Playwright (620 passed, 2 skipped).
- **Version checks, then a tidy root (2026-11-19):** v1.34.6 (PR #107) writes the rule that a version check covers only the repo's pins (`npm run infra:report`) and the seven PC work tools, each by its own winget id, never a bare `winget upgrade` (section near the top of this file). Then the root went from 31 files to 22: the four extra Playwright configs are in `config/` (`config/playwright.{bughunt,runner,tracing,visual}.config.ts`, paths built from the root, server `cwd` set), `vite.config.ts` and `vitest.config.ts` in `web/` (the scripts pass `--config`), `practice.js` and `openapi.json` in `bank/`, the `Jenkinsfile` in `jenkins/`. The main `playwright.config.ts` stays in the root and now builds its paths from its own folder, so the visual config can reuse it. A new file goes in the root only when a tool reads it only there. Tests: 622 Playwright (620 passed, 2 skipped), unit 18, runner 53, tracing 12.
- **A failed test keeps a screenshot and a recording (2026-11-19, shipped as v1.34.8, PR #109):** Part 1 of the private `md/plans/codex-review-fixes-plan.md`. `playwright.config.ts`: a failed test runs again (`retries` 2 on GitHub, 1 on the PC, was 0) and only that second run is recorded (`trace: "on-first-retry"`), with `screenshot: "only-on-failure"` and no video; `failOnFlakyTests` on the PC, so a test that passes only on its second run still fails the run. Recording every test was measured at 95-106 s instead of 44-46 s and made long tests time out, so it is never on for the whole suite. The canaries run each test once, so they pass `--trace=retain-on-failure` themselves (`post-merge-canary.yml`, `scripts/k8s-test.js`, not `k8s:test:full`); the visual config keeps `retries: 0`. The 7 AI-demo scenario specs no longer make their own `trace.zip`: `framework/reporting/scenarioArtifacts.ts` writes only `report.json` and `final.png`. Each run wipes `.artifacts/test-results`; open a recording with `npx playwright show-trace <trace.zip>`.
- **The bank checks itself, and the canaries test only the bank (2026-11-19, shipped as v1.35.0, PR #110; the post-merge canary's missing page build fixed in v1.35.1, PR #111):** Parts 2-5 of the same plan. **2:** the Practice guide and the top switch say "checking", "Couldn't load" or "Not up to date" instead of a false "off" when `/api/practice` fails, and the switch stays locked until it knows (before, a press while the state was unknown armed all 44); `tests/e2e/app/react-practice-errors.spec.ts`, helpers in `framework/helpers/practice.ts`. **3:** the Pay test in `react-bank-connected.spec.ts` is no longer skipped on the cluster (5 of 5 there, exact balances and history rows checked). **4:** new `bank/health.js`: `GET /api/bank/health/live` (answered in `bank/index.js` before the "starting" answer, never the database) and `GET /api/bank/health/ready` (in `bank/routes.js` before the session lookup: one query counts `bank_schema_migrations` against `migrationFiles()` in `bank/migrate.js`; 503 `DATABASE_UNAVAILABLE` or `MIGRATIONS_BEHIND`, the database's own error only in the log; `revision` from `RENDER_GIT_COMMIT`, else `APP_REVISION`, else "unknown"); both in `bank/openapi.json`. The `Dockerfile` takes `ARG APP_REVISION=unknown`; both canaries pass their commit. The cluster's startup and liveness probes ask `/live`, readiness asks `/ready`; `render.yaml`'s bank asks `/live` (the runner's line stays). A test hook `POST /api/bank/test/close-database` exists only with `BANK_TEST_HOOKS=true`, which only the short-lived server in `tests/e2e/app/api-bank-health.spec.ts` sets. **5:** `npm run test:canary` (`tests/e2e/canary/bank-canary.spec.ts`, 5 tests: home and Page not found, a sign-up through the form, one transfer with its receipt, the practice list, the bank's answers against `bank/openapi.json`; every browser step fails on a page error, console error or failed request via `framework/helpers/browserWatch.ts`, only a signed-out `GET /api/bank/me` 401 expected) replaces `test:sanity` + `test:contract` in `post-merge-canary.yml` and `scripts/k8s-test.js`; those two stay in the full suite until Part 8. Also: the order test "time as an input" checks "stays open" at the day's high instead of now (it filled early 1 run in 40). Tests: 636 Playwright, flows 208 / 635.
- **A lost answer never charges twice, k6 load tests, one suite per test type (2026-11-20, shipped as v1.36.0, PR #112):** Parts 6 and 7 of the same plan. **6:** when the bank's answer is lost (no answer, or a 5xx), Transfer, Bill pay, Pay request and Checkout keep the same idempotency key and say pressing again is safe (`answerLost` and `lostAnswerMessage` in `web/src/bankApi.ts`); paying a request again with the same key replays the first payment (`replayPayment` in `bank/requests.js`, REST and GraphQL; the key of another payment answers 422 `IDEMPOTENCY_KEY_REUSED`); `tests/e2e/app/react-bank-lost-answer.spec.ts`, helper `framework/helpers/lostAnswer.ts`. **7:** k6 2.4.0 in six stages (baseline, load, stress, spike, soak, breakpoint): `tests/k6/`, `framework/k6/bank.js`, `scripts/k6/run.js` (`npm run k6:<stage>`: a fresh PGlite bank on 127.0.0.1:4174, only `http://127.0.0.1:<port>` accepted, then the money, Books, stock and ready checks and a `[RESULT]` block; numbers in `.artifacts/k6/`). PC limits from three runs per stage; the breakpoint stops itself (an unexpected answer, 50 answers over a second, or p95 over 500 ms) and broke at about 420 visits a second with the money intact. The test runner runs each stage as a Performance (k6) suite on a GitHub machine (`remote-test-runner.yml` installs k6 by `K6_VERSION` + `K6_SHA256`; GitHub limits stay report-only until three GitHub runs per stage); the infra updater and `/recall`'s sync know k6. **Suites:** 18 in `scripts/test-runner/flow-groups.json`, one per test type, each with a `category`, shown as rows under Functional, Non-Functional, Performance (k6) and AI Agents; `group-app`, `group-contract`, `group-sanity-all` and `group-scenarios` are gone (`tests/e2e/infra/runner-suites.spec.ts` guards it). A Playwright suite on GitHub uses `--reporter=blob,list`, so the runner's console shows each test's `[RESULT]` block; the run question shows no Browser row for k6 and unit runs. The README's picture gained a `load-tests` story (a real `npm run k6:stress`) and new runner frames. The `/docs` skill (Claude and Codex) now says the README and every other doc change only during `/docs`, the README only for a major thing. The repository's GitHub description says 658 tests (`terraform-github/main.tf`, applied). Tests: 658 Playwright, 54 runner, 18 unit; flows 224 / 657.
- **The original demo site is gone; everything moved to the bank (2026-11-20, Part 8 of the same plan):** the 17 pages in `public/`, their routes, `/api/health`, `/api/create-user`, `/api/product/:id`, `/api/admin/audit`, the `reset-users`/`reset` hooks, the flags `loginSubmitLabel`/`adminGate`, and the `classic` policy in `security-headers.js` (it read `public/` at start-up, which a fresh checkout no longer has before the build) are removed; `/login` and the rest answer 404, `/` still redirects to `/app`. Kept, because `/app` uses them: `/api/orders`, `/api/users`, `/api/login`/`logout`/`session`, `/api/products`, `/api/test/set-session`. **Moved:** the back-office sign-in to `/app/account` (Alice Admin, Bob Editor, Carol inactive, `demo1234`); Delete in `/app/users`' row menu for an Admin only, and `DELETE /api/users/:id` Admin-only by default; the RBAC practice fault `rbacBug` now arms `"editor-delete"` (it armed `true`, which never fired) and points at `/app/users`; the AI agents' broken product state is the test flag `productRenderBroken` (not a practice bug) on `/app/products/:id`; every demo and old test has a bank version under its own file name; `ApiDiagnosisAgent` reads the root cause from an answer's schema (`typeMismatches` in `framework/helpers/openApiSchema.ts`, a schema mismatch classes as `api-contract-drift`); the bug reporter arms a catalogue entry's flags under a fresh run key per confirmation run and opens the installed Chrome on Windows. **Fixed on the way:** `/app/orders`' slow mode answered at once (a missing `delayMs` read as 0). Tests 664 (662 + 2 skipped by design); runner 54, unit 18, bug-hunt rules 19, tracing 12; the cluster run green.
- **Your progress, Your date, and no warning strip (2026-11-21, plan `md/plans/practice-progress-page-plan.md`, private):** the Practice guide (`/app/practice`) is a guide only; the faults moved to **Your progress** (`/app/practice/progress`, `PracticeProgressPage.tsx`, red trophy under the guide in the sidebar): a checklist, one thin line per fault (round tick = I found it, title with kind and verdict that opens the line to Where/Try/Reveal, an On/Off `role="switch"`), grouped by level (Easy/Medium/Hard, each folds and counts what is found; the 27 kind groups and the level filter are gone), a dot per fault (green found, amber on; a dot opens its line), tabs To find/Found/On now/All (only To find/Found need an account that keeps ticks), and the practice state box with its error/stale states. `LEVELS` lives in `web/src/practiceLevels.ts`. **Your date** (`YourDate.tsx`) replaced the clock card: in the top bar of every page for a signed-in customer, the time now in UTC (the bank's day is a UTC day), the customer's date, +1 day and a back arrow once ahead; demo accounts show "Demo: fixed". Up to 1460px it gets its own line under the top bar's buttons (measured: it doesn't fit beside them); the "Simulated market" badge hides below 1100px; up to 400px it drops its icons to fit 320px. Bill pay and Cards say "move it with +1 day in the top bar" only to an account that can. The **"Practice site" strip** above the top bar and `AlertIcon` are removed at Asaf's word. A time-of-day picker was asked about and left for later: the bank counts whole days only. Tests 671 (669 + 2 skipped by design); unit 18, runner 54, tracing 12, bug-hunt rules 13 (the `logic` project); the README picture re-recorded (41 frames).
- **k6 limits on GitHub (2026-11-21, v1.38.1–v1.38.3, PRs #117–#119):** the first k6 runs on GitHub (Remote Test Runner, `group-perf-<stage>`) found two races in the tests, not the bank. Two shopping users could share one customer's cart (a checkout then sent a total of 0), and with one customer per user a stress shopper passed the bank's 100-order list (`bank/shop.js listOrders`, no paging), so the money check could not count every order. Now `ownCustomer(customers, users)` in `framework/k6/bank.js` gives each user a block of its own customers in turns: stress signs up 4 per user (80), load 3, soak 8. A stage with too few customers stops with a clear error. A full order list fails as "could not count every order", never "does not add up" (`judgeRun` in `scripts/k6/run.js`, tested). `GITHUB_LIMITS` were then set from three passing GitHub runs per stage (worst of three, doubled, rounded up to 5 ms): baseline 15/75, load 20/100, stress 150/185, spike 15/25. Soak and breakpoint have none. A guard test keeps every PC-limited stage limited on GitHub. A k6 run on GitHub takes about 2–3 minutes. Tests 673 (671 + 2 skipped by design).
- **The test runner keeps your place (2026-11-26, hot fix, plan `md/plans/test-runner-addresses-plan.md`, private):** leaving a run's page used to lose it (refresh → Run tab, new tab → Dashboard, Back → out of the runner), because `test-runner/public/app.js` wrote no address. Now every screen and run has one after a `#` (`#/dashboard`, `#/run`, `#/history`, `#/reports`, `#/triage`, `#/users`, `#/runs/<id>`; digits only, the server still checks the run is its own): `setTab` and `openRunView` write it (pushState, or replaceState when it came from the address), popstate and hashchange open it, sign-in lands on it, Sign out clears it; only `#/…` counts, so the skip link's `#runner-main` moves nobody. A wrong run address says "Could not load this run" and stops after three tries (`viewFailures`, apart from the lists' `pollFailures`). A **Running now** line inside the sticky tab bar shows every live run on every screen but a run's own page (at most three rows, then "+N more in History"; Open is a link to the run's address); it reads History's and the Dashboard's own refresh, and Run, Reports, Triage and Users refresh `/api/runs` every 5 s only while a run is going, redrawing the Run tab's picker only when a run starts or ends. No server change. The bank (`/app`) was checked: React Router already gives every page an address. Tests: `tests/runner/runner-addresses.spec.ts` (10); runner 64, Playwright 673 (671 + 2 skipped by design), unit 18.
- **UI-only tests and the Python suite (2026-12-01/02, plan `md/plans/ui-only-tests-plan.md`, private):** 37 Playwright tests tagged `@ui-only` (15 `tests/e2e/app/react-bank-*` files) do everything through the page, on every screen and from both sides of every flow (sender/receiver, asker/payer, customer/staff in a second `browser.newContext`); helpers in `framework/helpers/bankUi.ts` (staff sign in with the bank's Log in form, not the back-office one); `tests/e2e/infra/ui-only-specs.spec.ts` fails a tagged file that reaches the API. `npm run test:ui-only` (hidden) / `test:ui-only:headed`. The five longest carry `test.slow()` for GitHub. They found a real bug, fixed: `SupportPage.tsx` never refreshed "Your tickets" after sending. **Python suite** (12 tests, `tests/python/test_*.py` only; fixtures as the `playground_fixtures` plugin and helpers in `framework/python/`; `config/pytest.ini`; `config/python-requirements.txt` pinned with Windows and Linux hashes, `pip --require-hashes`): its own bank on a free port, PGlite; the same `[RESULT]` block; `npm run py:setup` makes `.venv/` (141 MB) and writes a `.pth` (framework/python on the path, no bytecode); `npm run test:py` / `test:py:headed` (pytest `--headed`). In the **test runner**: runner `pytest` in `scripts/test-runner/catalog.js`; `group-python-api` (files ending `_api.py`) after API and `group-python-e2e` (the rest) after End-to-End, Python icon, found by name in `discover-flows.js` (`pythonTypeOf`), so a new file needs no edit. GitHub: `.github/actions/python-suite` (one set-up) used by `remote-test-runner.yml`, and by `python-tests.yml`, which runs by hand and daily from `daily-regression.yml` (`workflow_call`); never on a PR, because the Python tests repeat what Playwright checks. Tests: Playwright 718 (716 + 2 skipped by design), runner 65, Python 12, unit 18.
- **Two dropdowns on the runner's Run tab (2026-12-03, plan `md/plans/test-runner-filters-plan.md`, private):** next to the search (which stays), the first dropdown (`flow-pick`) picks a Type (`PICK_TYPES` in `test-runner/public/app.js`: by page name like `AREAS`, by suite id like `GROUP_ICONS`, by runner, or by tag) or, on Pages and Single checks only, a Part of the bank (`PICK_TOPICS`, by the page's name after its folder); the second (`flow-pick-section`; `flow-section` is each list heading's id) picks one heading and offers only those left after the first. Counts on every choice; a chosen option stays showing 0 rather than vanish; a Part of the bank resets on Suites, a heading resets between Suites and the other two; "Clear filters" in the empty line; sign out clears both; below 620 px both are full width. **UI-only comes from the tests' tags:** `discover-flows.js` now copies Playwright's tags into the catalog (a page when every test in its file carries one, a single check when every test in its block does; the `--offline` scan reads `test.describe(..., { tag })`), so 15 pages and 15 checks carry `ui-only`. Asaf saw three scratchpad previews first and turned down chip buttons for dropdowns. New `npm run test:runner:headed`. Tests: runner 70 (5 new in `runner-picker.spec.ts`), Playwright 718 (715 + 1 flaky + 2 skipped by design), unit 18, tracing 12, bug-hunt rules 13, Python 12.
- **k9s, the website's tests inside the cluster, and private files out of Docker (2026-12-03, plans `md/plans/k9s-plan.md` and `md/plans/k8s-test-jobs-plan.md`, private):** k9s 0.51.0 (`Derailed.k9s`, now the eighth PC work tool in every version-check list) and `npm run k8s:k9s` (`scripts/k8s-k9s.js`: Terraform's kubeconfig first, else the default `kind-agents-playground` context; waits when there is no cluster; opens on the namespace's pods; prints paths only). `npm run k8s:test:jobs` (`scripts/k8s-jobs.js`) runs the 649 website tests (Infra left out) inside the kind cluster as seven Jobs named after the runner's headings (`scripts/k8s-jobs/areas.js`, from the catalog), 3 at a time, 1 worker each; the image is `k8s/tests/Dockerfile` FROM the `Dockerfile.e2e` image (4.22 GB, kept as a cache), built from `git ls-files --cached --others --exclude-standard` streamed with `tar`, so nothing git ignores goes in; the Job (`k8s/tests/website-tests-job.yaml`, lines a copy changes marked "per part"/"per run") is non-root 1001, read-only root, every capability dropped, no service-account token, `app: website-tests`, `backoffLimit: 0`, gone 10 minutes after it ends; each pod (`scripts/k8s-jobs/run-area.js`) forwards `127.0.0.1:4273` to the Service, because Chrome doesn't trust `http://agents-playground:4173` (a COOP console error and no trusted-origin features), and copies the tracked Obsidian notes into a writable folder (the agent scenarios write there). Terraform (`fileset "*.yaml"`), `k8s:deploy` and the canary never apply `k8s/tests/`. A whole run: about 5m 25s, 648 passed + 2 skipped by design. A `k8s-jobs` story in the README picture (`scripts/media/record.js`, a real k9s window photographed by `scripts/media/terminal-window.ps1`, which types only when the window is in front and closes it with WM_CLOSE), after `load-tests` in `COMBINED_ORDER`; `npm run media:record` now also tries `py -3` (with the repo's `.venv` active, `python` and `py` had no Pillow). **Found and fixed:** the site's image built on the PC carried `test-runner/.env` (a real token), `md/`, `obsidian-vault/` and `.claude/`; `.dockerignore` now lists them, `test-runner/.dockerignore` is new, both guarded by `tests/e2e/infra/docker-private-files.spec.ts`; Docker's build cache (14 GB, with old copies) emptied. Guards: `k8s-k9s.spec.ts` (5), `k8s-test-jobs.spec.ts` (6), `docker-private-files.spec.ts` (2). Tests: Playwright 731 (729 + 2 skipped by design), runner 70, unit 18, tracing 12, bug-hunt rules 13, Python 12.
- **The runner in black and white, its TR logo, and the README's new logo (2026-12-04, plan `md/plans/test-runner-black-and-white-plan.md`, private):** the test runner dropped its violet: near-black page and white accent on dark, white page and black accent on light, no glow (`test-runner/public/styles.css` palettes; colour still only in tokens). Green/red/yellow/blue stay, for meaning; cyan stays only as the Triage ring's fourth colour. Asaf's own "TR" logo (traced to a vector, `#icon-logo` in `test-runner/public/index.html`'s sprite, token `--logo`: `#b181f0` dark, `#8a43e8` light) replaced the play triangle in the header, the sign-in card and the favicon. The README's logo is his new "Agents Playground" picture on the old logo's dark card (`docs/assets/agents-playground-logo.png`, 640 px; the old `.svg` is unused but kept). The runner's pictures in `docs/assets/` (`runner*.png/gif`, `test-runner-dashboard.png`, the runner part of `see-it.gif`) still show the violet look until re-recorded on his word. A repository rename to `Agents-Sandbox` was planned for after this push (Terraform's `repository` variable, Render's `TR_REPO`, the git remote; the local folder keeps its name).

| Test inventory | [[02 Test Map]] |
| Index / front door | [[00 Home]] |

**Summarization policy:** keep this file lean — periodically fold old stop-points into a `Snapshots/` note (see `Snapshots/README`) and let the canonical notes above hold the detail.

---

## Project Identity

- **Name:** Agents-Playground (formerly GenAI+AgenticAI Demo; `package.json` name `agents-playground`)
- **Type:** Self-healing Playwright QA framework + Node.js demo app
- **Repo:** https://github.com/asaf-1/Agents-Playground (public; renamed from `GenAI-AgenticAI-Demo`)
- **Local path:** `C:\Users\asafn\Desktop\Agents-Playground`
- **App URL (local):** `http://localhost:4173`
- **Stack:** Node.js, Playwright, TypeScript
- **Vault location:** the vault now lives at the **repo-root** `obsidian-vault/` (moved from `docs/obsidian-vault/`). Open the **repo root** as the Obsidian vault.

---

## Current Phase

**Phase:** Agents-Playground expansion — Auth (Phase 1) + RBAC (Phase 3) + 5-agent Playwright roster SHIPPED and verified (2026-05-30)
**Status:** The project is renamed to **Agents-Playground** and the vault moved to the repo-root `obsidian-vault/`. Three expansion tracks shipped and are verified at `62` tests total (`60` passed / `2` skipped):

- **5-agent roster** in `.claude/agents/`, addressable from a Claude Code / VS Code / OpenCode harness via the `playwright-test` MCP server in `.mcp.json`: `playwright-test-planner` (official, explores app → writes plan to `specs/`), `playwright-test-generator` (official, plan item → spec under `tests/e2e/generated/`), `playwright-test-healer` (official, runs tests → root-causes → rewrites the broken TEST), `playwright-test-diagnostician` (NEW, custom — read-only RCA: evidence + classify via the 14-category FailureClassifier taxonomy → verdict HEAL vs REPORT), `playwright-test-reporter` (NEW, custom — persists a local bug record + Obsidian incident/healing note). Pipeline: planner → generator → run → diagnostician → (heal | report). Agents fix TESTS, never the app; drift heals, by-design defects get reported.
- **Phase 1 (auth + session):** cookie-based sessions (opaque `sid`, HttpOnly); `/login` page (`public/login.html` + `login.js`); shared `public/auth-guard.js` on protected pages (`/profile`, `/settings`, `/user-manager`, `/admin`) redirecting to `/login` only when the `authRequired` flag is armed (default OFF, so existing tests stay green); real `storageState` via setup/authenticated/default Playwright `projects[]` split (`tests/e2e/auth.setup.ts` mints an Admin session → `.artifacts/auth/admin.json`); LoginPage POM + `loginPageProfile` + `loginPageContract` + `baseTest` `loginPage` fixture; `tests/e2e/scenarios/auth-session.spec.ts` (4 tests). New endpoints: `POST /api/login`, `POST /api/logout`, `GET /api/session`, `POST /api/test/set-session`. `seededUsers` gained `@demo.local` emails (password `demo1234`; Carol inactive).
- **Phase 3 (RBAC):** `ROLE_PERMISSIONS` (Admin/Editor/Viewer); gated `POST /api/users` + new `PATCH/DELETE /api/users/:id` (the DELETE carries an INTENTIONAL over-permission DEFECT, `rbacBug=editor-delete` → wrong `200`, as the reporter's target); `GET /api/admin/audit` (401/403/200); `GET /api/users` applies `editsByUserId` + `deletedManagedUserIds` overlays; `/admin` REWRITTEN from inline-static to fetch-driven (`public/admin.js` hitting `/api/admin/audit`, preserving testids + clearLog→0 + contract); `tests/e2e/scenarios/rbac.spec.ts` (5 tests incl. the defect, serial).
- **Drift control:** a per-`runKey` flag store (`GET/POST/DELETE /api/test/flags`; `FLAG_DEFAULTS` + `FLAG_CATALOG`: `ctaMode`/`ordersMode`/`productState`/`createUserPhoneType` plus new `authRequired`/`sessionExpired`/`loginSubmitLabel`/`rbacEnforce`/`adminGate`/`rbacBug`). Split reset hooks: `resetData()` (user data only, PARALLEL-SAFE, used by `POST /api/test/reset-users`) vs `resetAll()` (+ flaky markers + order counter + sessions + flags; `POST /api/test/reset`, seed/setup only).
- Both previously-dark FailureClassifier categories (`auth-or-session`, `permissions-or-rbac`) are now LIT.
  Default regression stays deterministic and offline; the live OpenAI self-healing smoke remains skipped unless `RUN_LIVE_OPENAI_AGENT_TEST=true` and `OPENAI_API_KEY` are set.
  **Next:** Phase 2 (a `/lab` control-panel GUI) and Phase 4 (richer flows: orders-explorer, create-order wizard) are DESIGNED but DEFERRED. Other remaining follow-ups are cross-browser coverage, deciding whether to add a future Jira adapter on top of the local tracker boundary, and optionally running the live OpenAI smoke with a real key. LM Studio remains deferred.

**Historical rollout note (2026-06-08; superseded by the current policy above):** The first GitHub-first design left Jenkins out of scope, kept Claude review advisory/free-first, and ran the post-merge canary through Docker. The implemented flow now requires exact-head AI review evidence and follows `pipeline.config.json` for host or Docker execution.

**CSS polish update (2026-06-08):** Completed `obsidian-vault/Tasks/010 CSS Polish.md` and moved `docs/css-polish-plan.md` from parked plan to implementation note. The change is CSS-only in `public/styles.css`: shared visual tokens, page-shell/card polish, focus rings, form and button states, table/status treatments, reduced-motion handling, and specificity bridges for legacy page-local style blocks. No DOM hooks, text, IDs, roles, or `data-testid` values changed; `.product-layout--broken` geometry remains test-compatible. Validation passed: focused UI coverage 19/19, full `npm.cmd run test:e2e` 60 passed / 2 skipped, screenshots captured under `.artifacts/css-polish/`.

**Formatting baseline (2026-06-27):** Prettier is installed as a root dev dependency with `npm run format:check` and `npm run format`. A repo-wide Prettier pass was applied after install. Validation passed: `npm.cmd run format:check` and full `npm.cmd run test:e2e` (`60` passed / `2` skipped).

**Senior leader agent (2026-06-27):** Added `.claude/agents/playwright-test-senior-leader.md` as the sixth Playwright/Claude agent, plus Codex/Claude skill support at `.agents/skills/senior-leader/SKILL.md` and `.claude/skills/senior-leader/SKILL.md`. It models the AI-native pod pattern: a senior orchestration lead flattens goals into creation/recovery/reporting/governance pods, writes handoff briefs for the specialist agents, and sets validation/closeout gates. It coordinates the existing planner/generator/healer/diagnostician/reporter agents; it does not replace them or edit app/test code directly.

**Dynamic Claude review handoff (2026-06-08):** Added `scripts/github/fetch-claude-review.js`, `npm run review:claude:pull -- --pr <number>`, and `docs/claude-review-handoff.md` so Claude PR comments/reviews can be pulled from GitHub into `obsidian-vault/Inbox/Agents/` instead of being pasted into chat. Also applied Claude review canary fixes: per-commit non-canceling canary concurrency, no `--rm` before diagnostics, loopback-only Docker port publishing, container inspect/log capture, explicit `docker rm -f` cleanup, canary test retries forced to 0, stale `test-results/` upload removed, server startup errors logged, and focus/button contrast tightened.

**Next-phase memory-agent note (2026-04-24):** The current real-agent proof is runtime self-healing only. It does not permanently edit source files or fix the intentional stale-selector demo bugs. If a later real patching agent is added that edits source, that phase must include a reset/revert strategy for intentional demo bugs so the self-healing scenarios remain repeatable.

**Next detail (2026-04-20):** The immediate planned follow-ups for `2026-04-21` are:

- a generic workspace-to-LM Studio local provider link with deterministic fallback preserved and Obsidian kept as the logging and memory boundary
- a first real LLM-backed agent creation pass that adds a true model-driven fallback or advisory layer without replacing deterministic execution as the default path

**Local planning note (2026-04-20):** Private planning guides for LM Studio and future real-LLM integration now live under local ignored `md/` files only, including `LM_STUDIO_DEV_TESTING_GUIDE.md`, `REAL_LLM_AGENT_WORKSPACE_GUIDE.md`, and `IMPLEMENTATION_HANDOFF.md`. They are intentionally not part of the tracked repo surface.

**Local demo note (2026-04-18):** A local Jenkins demo controller was validated against this private repo, but that setup lives outside the repo under `D:\Jenkins` and is machine-local only.

### Last session stop point (2026-05-30, Agents-Playground rename + auth/RBAC/agent-roster expansion)

- **Rename:** project renamed to **Agents-Playground** — `package.json` name `agents-playground`, README title, GitHub repo `asaf-1/Agents-Playground` (still PRIVATE). The vault MOVED from `docs/obsidian-vault/` to the repo-root `obsidian-vault/`; open the REPO ROOT as the Obsidian vault.
- **5-agent roster** added under `.claude/agents/`, addressable via the `playwright-test` MCP server in `.mcp.json` from a Claude Code / VS Code / OpenCode harness:
  - `playwright-test-planner` (official) — explores the app, writes a plan to `specs/`
  - `playwright-test-generator` (official) — turns a plan item into a spec under `tests/e2e/generated/`
  - `playwright-test-healer` (official) — runs tests, root-causes failures, rewrites the broken TEST
  - `playwright-test-diagnostician` (NEW, custom) — read-only RCA: evidence + classify (14-category FailureClassifier taxonomy) → verdict HEAL vs REPORT
  - `playwright-test-reporter` (NEW, custom) — persists a local bug record + Obsidian incident/healing note
  - Pipeline: planner → generator → run → diagnostician → (heal | report). Agents fix TESTS, never the app.
- **Phase 1 (auth + session), shipped:** cookie-based sessions (opaque `sid`, HttpOnly); new `/login` page (`public/login.html` + `login.js`); shared `public/auth-guard.js` on protected pages (`/profile`, `/settings`, `/user-manager`, `/admin`) that redirects to `/login` only when the `authRequired` flag is armed (default OFF, so existing tests stay green); real `storageState` via a setup/authenticated/default Playwright `projects[]` split (`tests/e2e/auth.setup.ts` mints an Admin session → `.artifacts/auth/admin.json`); LoginPage POM + `loginPageProfile` + `loginPageContract` + `baseTest` `loginPage` fixture; `tests/e2e/scenarios/auth-session.spec.ts` (4 tests). New endpoints: `POST /api/login`, `POST /api/logout`, `GET /api/session`, `POST /api/test/set-session`. `seededUsers` gained `@demo.local` emails (password `demo1234`; Carol inactive).
- **Phase 3 (RBAC), shipped:** `ROLE_PERMISSIONS` (Admin/Editor/Viewer); gated `POST /api/users` + new `PATCH/DELETE /api/users/:id`; the DELETE carries an INTENTIONAL over-permission DEFECT (`rbacBug=editor-delete` → wrong `200`) as the reporter's target; `GET /api/admin/audit` (401/403/200); `GET /api/users` applies `editsByUserId` + `deletedManagedUserIds` overlays; `/admin` REWRITTEN from inline-static to fetch-driven (`public/admin.js` hitting `/api/admin/audit`, preserving testids + clearLog→0 + contract); `tests/e2e/scenarios/rbac.spec.ts` (5 tests incl. the defect, serial).
- **Drift control:** per-`runKey` flag store (`GET/POST/DELETE /api/test/flags`; `FLAG_DEFAULTS` + `FLAG_CATALOG`: `ctaMode`/`ordersMode`/`productState`/`createUserPhoneType` already existed conceptually, plus new `authRequired`/`sessionExpired`/`loginSubmitLabel`/`rbacEnforce`/`adminGate`/`rbacBug`). Split reset hooks: `resetData()` (user data only, PARALLEL-SAFE, used by `POST /api/test/reset-users`) vs `resetAll()` (+ flaky markers + order counter + sessions + flags; `POST /api/test/reset`, seed/setup only).
- Both previously-dark FailureClassifier categories (`auth-or-session`, `permissions-or-rbac`) are now LIT.
- Phase 2 (a `/lab` control-panel GUI) and Phase 4 (richer flows: orders-explorer, create-order wizard) are DESIGNED but DEFERRED.
- **Validation:** all changes SHIPPED + verified — `62` tests total, `60` passed / `2` skipped.

### Last session stop point (2026-04-24, real Obsidian/self-healing agent proof)

- Added `obsidian-vault/Tasks/007 Real Agent Proof.md` as the active scoped task note.
- Added a bounded real self-healing LLM layer:
  - `framework/agents/llm/SelfHealingLlmAgent.ts`
  - `framework/agents/llm/OpenAiSelfHealingProvider.ts`
  - default mode remains disabled/offline unless configured
  - live OpenAI provider uses `POST https://api.openai.com/v1/responses`
  - unsafe provider output is rejected before any browser action
- Added `framework/agents/obsidian/ObsidianMemoryAgent.ts` for structured healing-run Markdown logs, workspace-state session logs, and task-note `Result` updates.
- Added `tests/e2e/scenarios/real-agent-proof.spec.ts`:
  - real browser recovery with a fake provider
  - real vault healing-log write
  - temp task-note `Result` update
  - unsafe output rejection
  - disabled mode no-call guard
  - workspace-state vault log writing for session handoff
  - opt-in `@live-openai` provider smoke, skipped by default
- Updated `README.md`, `obsidian-vault/02 Test Map.md`, and `package.json` with `npm run test:real-agent`.
- Reclassified the NarrativeEnricher `/v1/responses` test as an endpoint lock rather than a known issue.
- Added a future-phase memory note: any later source-editing patching agent must include reset/revert handling for intentional demo bugs; the current `SelfHealingLlmAgent` remains runtime self-healing only.
- Tightened live OpenAI setup handling after a placeholder-key run:
  - `@live-openai` now skips common placeholder key values such as `your-openai-api-key`
  - provider failures now include the OpenAI response status/body excerpt in the agent decision
- Broadened the Obsidian vault update after the real-agent proof:
  - updated `00 Home.md`, `01 Project Map.md`, `03 Agent and Obsidian Workflow.md`, `06 Agents Playground Guide.md`, and `Reports/README.md`
  - added local session summary `Reports/Healing/2026-04-24-real-agent-session-vault-update.md`
  - clarified that the agent must record the whole relevant session/workspace state, including README/memory/task-note status when features change, while avoiding blind rewrites of unrelated notes
- Extended `ObsidianMemoryAgent.writeWorkspaceStateLog()` so future runs can write `Reports/Workspace/` handoff notes with current state, changed files, documentation status, decisions, validation, and next actions.
- Added local workspace-state report `Reports/Workspace/2026-04-24-real-agent-workspace-state-update.md` for this session.
- Wired the opt-in `@live-openai` smoke so a manual live OpenAI run writes real vault evidence under both `Reports/Healing/` and `Reports/Workspace/`; running only `--grep "@live-openai"` proves OpenAI plus those Obsidian writes, while the broader `npm.cmd run test:real-agent` still covers the deterministic fake-provider and vault-write cases.
- Added `framework/agents/obsidian/ObsidianCloseoutAgent.ts` and `scripts/obsidian-closeout.js`:
  - inspects `git status --short --untracked-files=all`
  - classifies changed files
  - infers required README, `AGENT_MEMORY.md`, task-note, `02 Test Map.md`, and Obsidian workflow updates
  - writes `Reports/Workspace/` closeout evidence
  - blocks closeout when required documentation is missing
- Added `npm.cmd run obsidian:closeout -- --title <title> --summary <summary>` as the manual closeout guard command.
- Manual live OpenAI smoke was run by the user with a real key and passed: `npx.cmd playwright test tests/e2e/scenarios/real-agent-proof.spec.ts --grep "@live-openai"` → `1/1` passed.
- Validation completed:
  - `npx.cmd tsc --noEmit` passed
  - `npx.cmd playwright test tests/e2e/scenarios/real-agent-proof.spec.ts` passed with `8` passed and `1` skipped live OpenAI smoke
  - `npm.cmd run test:e2e` passed with `49` passed and `1` skipped live OpenAI smoke out of `50` specs
  - `npm.cmd run obsidian:closeout -- --title real-agent-closeout-agent --summary "Implemented Obsidian closeout guard for changed-file documentation gating." --validation-command "npm.cmd run test:e2e" --validation-outcome "49 passed, 1 skipped live OpenAI smoke out of 50 specs"` passed and wrote final report `Reports/Workspace/2026-04-24-real-agent-closeout-agent-1777019807654.md`
- Pre-push validation rerun completed on the current working tree before push:
  - `npm.cmd run test:e2e` passed with `49` passed and `1` skipped live OpenAI smoke out of `50` specs
  - `docker build -t ai-agentic-project-prepush .` passed
- Current real Obsidian/self-healing agent proof and closeout flow were pushed to `origin/main` at commit `e38f095` on 2026-04-24 after the pre-push gate passed.

### Slice 1 delivered

`IncidentRouter` + `AgentRegistry` + `UserManagerPage` end-to-end. `orchestrated-recovery.spec.ts` proves one stale-locator failure is classified, healed, and validated through the multi-agent chain.

### Push status

The first project push is complete on `main`:

- remote: `https://github.com/asaf-1/GenAI-AgenticAI-Demo.git`
- branch: `main`
- local validation before push:
  - `npm.cmd test` → `24/24` passed
  - `docker build -t ai-agentic-project-prepush .` → passed
- follow-up CI fix:
  - commit `1ab9fff` pushed to `origin/main`
  - GitHub Actions workflows now rely on Playwright `webServer` instead of manual background `node server.js` startup
  - `Main Branch Validation` also supports `workflow_dispatch` so latest `main` can be run manually without rerunning an older workflow revision

**Commit guidance for Codex:**

✅ Commit everything in:

- `framework/` (orchestrator, pom, agents, fixtures, reporting, data)
- `tests/e2e/` (all 15 specs)
- `public/` (dashboard.html/js, product.html/js, user-manager.html, modified index/app/styles)
- `server.js`, `package.json`, `package-lock.json`, `playwright.config.ts`, `Jenkinsfile`, `README.md`, `Dockerfile`, `Dockerfile.e2e`, `docker-compose.yml`
- `.github/workflows/` (pr-validation.yml, main-validation.yml, daily-regression.yml, publish-playwright-runner.yml)
- `.devcontainer/`, `scripts/docker/`
- `.claude/` (settings.json + skills)
- `obsidian-vault/` (AGENT_MEMORY.md, Inbox/Agents/, Tasks/003-005, 06 Guide, modified 00-04 + Templates)
- `md/` (DEV_TEAM_AGENT_SETUP_PLAYBOOK, NEXT_PHASE_MULTI_AGENT_ROADMAP, PAGE_LEVEL_SELF_HEALING_PATTERN, PLAN, PRODUCTION_SELF_HEALING_MULTI_AGENT_BLUEPRINT, SHARED_AGENT_SETUP_BLUEPRINT)
- Accept the 7 deletions (old `framework/page-objects/`, `framework/test-data/`, `tests/e2e/portfolio-demo*`, `md/Infestracture-Reasoning.md`, vault Tasks 001-002) — they were intentionally retired

🔴 DO NOT commit:

- `asaf-1/` — it's a separate Git repo (personal portfolio) nested inside this project. Already added to `.gitignore` on 2026-04-17.
- Anything already in `.gitignore`: `node_modules/`, `.artifacts/`, `test-results/`, `.env*`, `obsidian-vault/Reports/*` (except its README).

**Gate:** `npm.cmd test` / `npm.cmd run test:e2e` must keep the deterministic suite green; current expected default is `60` passed and `2` skipped out of `62` tests total (the live OpenAI smoke + 1 other).
**First push:** `git push -u origin main`. Subsequent: `git push`.
**Commit strategy:** one "Slice 1 + Slice 2 complete" commit is fine, OR split by area (framework / tests / docs / CI) — Codex's call.

### Last session stop point (2026-04-20, local bug reporting)

- Added rollback markers before implementation:
  - git tag `snapshot/pre-bug-reporting-2026-04-20-0114`
  - snapshot note `obsidian-vault/Snapshots/2026-04-20-0114-pre-bug-reporting.md`
- Added the additive local bug reporting workflow without editing existing tests or product/runtime behavior:
  - `framework/agents/reporting/BugReportingAgent.ts`
  - `framework/agents/reporting/LocalBugStoreAdapter.ts`
  - `framework/agents/reporting/catalog.ts`
  - `framework/agents/reporting/types.ts`
  - `scripts/bug-reporting/run-local-bug-report.js`
  - `scripts/bug-reporting/validate-local-bug-reporting.js`
  - `.claude/skills/bug-report/SKILL.md`
- The tracker is local-only in v1:
  - bug records go to `obsidian-vault/Reports/Bug Reports/`
  - evidence goes to `.artifacts/bug-reports/`
  - confirmation requires the initial detection plus `3` reruns before opening a local bug
  - self-healed scenarios can still become tracked local bugs if the underlying website defect still reproduces
- Validation completed:
  - `npx.cmd tsc --noEmit` passed
  - `node scripts/bug-reporting/validate-local-bug-reporting.js` passed
  - `npm.cmd run test:e2e` passed with `41/41`

### Last session stop point (2026-04-20, roadmap follow-up for local LM Studio link)

- Added a new immediate follow-up section to `md/NEXT_PHASE_MULTI_AGENT_ROADMAP.md` for `2026-04-21`:
  - implement a generic workspace-to-LM Studio provider link
  - keep deterministic mode available for ordinary regression
  - keep Obsidian as the logging and memory boundary
  - add connectivity verification and future Obsidian logging hooks behind a central provider config
- Kept the tracked repo change minimal:
  - updated `md/NEXT_PHASE_MULTI_AGENT_ROADMAP.md`
  - updated `obsidian-vault/AGENT_MEMORY.md`
  - left local-private generic LM Studio planning notes out of the tracked push
- Local pre-push validation rerun completed because the user requested a push:
  - `npm.cmd run test:e2e` passed with `41/41`
  - `docker build -t ai-agentic-project-prepush .` passed

### Last session stop point (2026-04-20, roadmap follow-up for real LLM agent creation)

- Added a second immediate follow-up section to `md/NEXT_PHASE_MULTI_AGENT_ROADMAP.md` for `2026-04-21`:
  - create one real LLM-backed agent layer instead of relying only on deterministic TypeScript "agents"
  - keep deterministic-first execution for normal regression and page actions
  - use the real LLM only as a bounded fallback or advisory layer for cases such as self-healing fallback, failure triage, and repair suggestion
  - add provider-backed execution, run labeling, and explicit guardrails
- Added one new local-private generic reference note and kept it out of the tracked push:
  - `md/guides/REAL_LLM_AGENT_WORKSPACE_GUIDE.md`
- Updated `.gitignore` so the local-private LM Studio and real-LLM planning notes stay hidden from repo status noise.

### Last session stop point (2026-04-19, snapshot layer + doc rules)

- Added the session snapshot/resume layer:
  - `obsidian-vault/Snapshots/` folder with `README.md` explaining when to write a snapshot and how it differs from `AGENT_MEMORY.md`, `Tasks/`, `Reports/`, `Inbox/Agents/`, and Git history.
  - `obsidian-vault/Templates/Session Snapshot.md` defining the snapshot structure (Active Phase, What Was In Flight, Last Decisions w/ why, Workspace State, Resume Entry Point, Blockers).
  - `.claude/skills/snapshot/SKILL.md` registering `/snapshot <title>` — gathers git state, reads memory, fills the template, links from `00 Home.md`.
- Updated `AGENTS.md`:
  - New **Documentation Rules** section: any feature add/remove/rename must update `README.md` and `AGENT_MEMORY.md` in the same change set; bump the test count in `README.md` whenever spec count changes.
  - New **Session Continuity Rules** section: write `/snapshot` before stopping, on token-cap risk, or on any cross-agent handoff.
- Updated `README.md`: bumped `33` → `41` in both spots, added the OpenAI fallback coverage note, added a `Snapshots/` line under Important Paths.
- No code/test changes this session — all updates are docs, vault scaffolding, and skill registration. No suite rerun needed; last run was 41/41 from the previous stop point.

### Last session stop point (2026-04-19, bug reporting guide note)

- Added `md/BUG_REPORTING_GUIDE.md` as a local/private reference note covering bug lifecycle, severity/priority, reporting channels, regression reporting, incident handling, and future bug-reporting-agent workflow ideas.
- Updated `README.md` and `obsidian-vault/AGENT_MEMORY.md` in the same change set so the new helper note is discoverable under the repo documentation rules.
- No code or test-count changes were made as part of this doc addition.

### Previous session stop point (2026-04-19, NarrativeEnricher coverage)

- Added `tests/e2e/scenarios/narrative-enricher.spec.ts` (8 tests) covering `framework/agents/diagnosis/NarrativeEnricher.ts`:
  - deterministic fallback when `OPENAI_API_KEY` missing, on non-ok status, on empty payload, and on fetch throw/abort
  - successful enrichment via `output_text` and via flattened `output[].content[].text`
  - request body carries the configured model and the 2-3-sentence rewrite prompt
  - endpoint lock: pins the OpenAI Responses API URL to `https://api.openai.com/v1/responses` so any provider-surface change is forced to ship with an updated assertion.
- Tests use `globalThis.fetch` swap with restore in `afterEach` and restore `OPENAI_API_KEY` / `OPENAI_MODEL` env vars between tests; no real network calls.
- Suite count moved from 33 → 41 specs. `npx playwright test tests/e2e/scenarios/narrative-enricher.spec.ts` → 8/8. `npm run test:e2e` → 41/41.
- No changes to other tests, framework code, configs, or CI files this session.

### Previous session stop point (2026-04-18)

- Added repo-level `.gitattributes` to normalize text files to LF across machines while keeping Windows-native command files (`.ps1`, `.bat`, `.cmd`) on CRLF, to prevent recurring line-ending mismatch churn between this workstation and the laptop.
- Added `.env` and `.env.*` to `.dockerignore` so local env files stay out of Docker build context if they exist on a developer machine.
- Performed a repo leak scan before push prep:
  - no tracked GitHub PATs, private keys, bearer tokens, or Jenkins local-path leaks found
  - no `.env` files currently present in the repo workspace
- Re-ran the repo suite after the Docker ignore hardening:
  - `npm.cmd run test:e2e` â†’ `33/33` passed
- Set up and validated a local Jenkins demo controller outside the repo:
  - root: `D:\Jenkins`
  - local files created there: `start-jenkins.bat`, `stop-jenkins.bat`, `README.txt`, `NEXT-STEPS.txt`
  - created a local Pipeline job pointing at `https://github.com/asaf-1/GenAI-AgenticAI-Demo.git`
  - Jenkins run succeeded against the repo `Jenkinsfile`
  - local Jenkins retention for the demo job was tightened to keep `1` build and `0` artifact builds
  - this Jenkins state is machine-local only and must not be committed or copied into the repo
- Implemented the deferred Docker hardening track end to end:
  - Added `Dockerfile.e2e` pinned to the Playwright `v1.59.1-noble` base image digest
  - Added `docker-compose.yml` and optional `.devcontainer/devcontainer.json` for shared local onboarding
  - Added `scripts/docker/resolve-playwright-runner.sh` and `scripts/docker/run-containerized-playwright.sh` for CI/container execution
  - Added package scripts: `docker:prepare-runner`, `docker:pull-runner`, `test:docker:smoke`, `test:docker:e2e`, `docker:shell`
  - Updated `Jenkinsfile` so browser-based validation runs inside the shared runner instead of host-installed Playwright browsers
  - Updated GitHub Actions (`pr-validation.yml`, `main-validation.yml`, `daily-regression.yml`) to run browser validation inside the shared runner and added `publish-playwright-runner.yml` for GHCR publishing
  - Tightened `.dockerignore` and updated `README.md`, `04 Daily Regression Automation.md`, `06 Agents Playground Guide.md`, and `md/NEXT_PHASE_MULTI_AGENT_ROADMAP.md`
  - Added `.claude/skills/docker-runtime/SKILL.md` plus Docker command permissions in `.claude/settings.json` so future agents know to refresh the runner image and container dependency volume after library changes
- Validation completed locally:
  - `docker compose config` → passed
  - `docker compose build qa-runner` → passed
  - `npm.cmd run test:docker:smoke` → passed
  - `npm.cmd run test:docker:e2e` → `33/33` passed
  - `npm.cmd run test:e2e` → `33/33` passed
  - `docker build -t ai-agentic-project-prepush .` → passed
  - Follow-up docs/skill addition: no tests rerun because product/runtime behavior did not change

### Earlier session stop point (2026-04-18, repair + new pages)

- Built `framework/agents/repair/` (PatchPlanner, PatchApplier, RepairVerifier, types) and wired the full plan → apply → verify flow into `IncidentRouter` behind an environment guard (QA/staging only; production is skipped).
- Patch artifacts now written to `.artifacts/patches/<incidentId>/patch-plan.json` when a plan is permitted.
- Added four new self-healing pages end to end: `OrdersPage`, `AdminPage`, `ProfilePage`, `SettingsPage` — each with HTML page under `public/`, page profile, page contract, POM, and `baseTest.ts` fixture. Server routes added in `server.js` for `/orders`, `/admin`, `/profile`, `/settings`.
- New specs: `tests/e2e/scenarios/repair-flow.spec.ts` (5 cases covering planner, applier, verifier, QA end-to-end, production skip) and `tests/e2e/sanity/new-pages.spec.ts` (4 cases, one per new page).
- Scheduled Claude daily regression trigger created via CronCreate at `7 5 * * *` local. Note: the harness returned session-only despite `durable:true` — persistence across agent restarts still relies on `.github/workflows/daily-regression.yml`.
- `npm.cmd test` passes locally at `33/33` (was 24 before this session).

### Previous session stop point (2026-04-17)

- Fixed state-pollution bug: `/api/create-user` and `/api/users` now use separate stores (`runtimeState.createdUsers` vs `runtimeState.managedUsers`). Added `POST /api/test/reset-users` for test isolation.
- Added visible `<label>Search</label>` on User Manager so `requiredTextTokens: ["Search"]` in the contract passes.
- Orchestrated-recovery spec now dismisses dialogs + resets managed users on setup.
- Built `framework/orchestrator/PolicyEngine.ts` and wired it into `IncidentRouter` so recovery strategies are filtered by environment-safe policy before auto-mitigation.
- Added `tests/e2e/scenarios/policy-engine.spec.ts` to lock QA-vs-production policy behavior and low-confidence approval gating.
- Built `framework/orchestrator/ExecutionPlanner.ts` and wired it into `IncidentRouter` so execution order is planned after policy and before recovery.
- Added `framework/memory/IncidentMemoryStore.ts` and `framework/agents/evidence/EvidenceCollectionAgent.ts`, both integrated into the orchestrated incident flow.
- Expanded `FailureClassifier.ts` with auth/session, RBAC, modal, navigation, timeout, empty-state, and delayed-data branches.
- Expanded `GenericLocatorHealer.ts` with select, menu, modal, row-context, label, placeholder, and section-context recovery.
- Added `.github/workflows/daily-regression.yml` with a fixed `05:00 UTC` schedule and artifact-only regression reporting.
- Added targeted coverage for planner, memory/evidence, classifier expansion, and advanced locator healing.
- `npm.cmd test` passes locally at `24/24`.
- Local Docker build passes: `docker build -t ai-agentic-project-prepush .`
- Commit `60d270d` pushed to `origin/main` after replacing `origin` with `GenAI-AgenticAI-Demo`.
- Fixed the first GitHub Actions failure on `Wait for server` by removing manual server startup from `pr-validation.yml`, `main-validation.yml`, and `daily-regression.yml`.
- Commit `1ab9fff` pushed to `origin/main` so all CI workflows use Playwright `webServer` for server lifecycle in GitHub Actions.
- Added `workflow_dispatch` to `main-validation.yml` so manual runs can target the latest `main` workflow definition instead of rerunning stale failed revisions.

---

## What Has Been Built (Completed Work)

### App

- `server.js` — Node.js on port 4173. Routes: `/`, `/dashboard`, `/product/:id`, `/api/health`, `/api/orders`, `/api/create-user`, `/api/product/:id`
- `public/` — index.html, dashboard.html, product.html + JS/CSS

### Framework

- `framework/pom/SelfHealingPage.ts` — abstract base with auto-recovery
- `framework/pom/HomePage.ts`, `DashboardPage.ts`, `ProductPage.ts`, `UserManagerPage.ts`, `OrdersPage.ts`, `AdminPage.ts`, `ProfilePage.ts`, `SettingsPage.ts`
- `framework/orchestrator/IncidentRouter.ts`, `AgentRegistry.ts` ← Slice 1
- `framework/orchestrator/PolicyEngine.ts` ← Slice 2
- `framework/orchestrator/ExecutionPlanner.ts` ← Slice 2
- `framework/agents/recovery/RecoveryRouter.ts`
- `framework/agents/recovery/GenericLocatorHealer.ts`
- `framework/agents/recovery/NetworkRecoveryAgent.ts`
- `framework/agents/evidence/EvidenceCollectionAgent.ts` ← Slice 2
- `framework/agents/repair/PatchPlanner.ts`, `PatchApplier.ts`, `RepairVerifier.ts`, `types.ts` ← roadmap #7
- `framework/agents/recovery/pageProfiles/` — home, dashboard, product, userManager, orders, admin, profile, settings profiles
- `framework/agents/diagnosis/FailureClassifier.ts`
- `framework/agents/diagnosis/ApiDiagnosisAgent.ts`
- `framework/agents/diagnosis/PatchProposalAgent.ts`
- `framework/agents/reporting/BugReportingAgent.ts`, `LocalBugStoreAdapter.ts`, `catalog.ts`, `types.ts` ← local-only bug reporting + tracker boundary
- `framework/agents/llm/SelfHealingLlmAgent.ts`, `OpenAiSelfHealingProvider.ts` ← bounded real self-healing LLM proof + opt-in OpenAI provider
- `framework/agents/obsidian/ObsidianMemoryAgent.ts` ← vault healing logs + workspace-state logs + task-result updates
- `framework/agents/obsidian/ObsidianCloseoutAgent.ts` ← git-status changed-file detection + documentation closeout gating + workspace reports
- `framework/agents/validation/PageValidationAgent.ts`
- `framework/agents/validation/contracts.ts` (home, dashboard, product, user-manager, orders, admin, profile, settings)
- `framework/fixtures/baseTest.ts` — exposes `userManagerPage` fixture
- `framework/memory/IncidentMemoryStore.ts` ← Slice 2
- `framework/reporting/scenarioArtifacts.ts`

### Tests (62 tests total; 60 pass locally by default, 2 skipped — the live OpenAI smoke + 1 other)

- `tests/e2e/sanity/`, `functional/positive|negative/`, `contracts/`, `non-functional/`, `scenarios/` (16 agentic scenario specs including `orchestrated-recovery.spec.ts`, `policy-engine.spec.ts`, `execution-planner.spec.ts`, `incident-memory-and-evidence.spec.ts`, `failure-classifier-expansion.spec.ts`, `advanced-locator-healing.spec.ts`, `repair-flow.spec.ts`, `real-agent-proof.spec.ts`, and `narrative-enricher.spec.ts`)
- `tests/e2e/sanity/new-pages.spec.ts` covers the four new pages (orders, admin, profile, settings)
- `tests/e2e/scenarios/narrative-enricher.spec.ts` (8 cases) covers the OpenAI enrichment fallback paths and locks the current `/v1/responses` endpoint URL as the explicit provider surface
- `tests/e2e/scenarios/real-agent-proof.spec.ts` (9 cases) covers real browser self-healing with a fake provider, real Obsidian vault healing and workspace-state writes, task-result updates, closeout documentation gating, unsafe LLM-output rejection, disabled mode, and a skipped-by-default `@live-openai` provider smoke
- `tests/e2e/scenarios/auth-session.spec.ts` (4 cases) — Phase 1 cookie-based auth/session flows
- `tests/e2e/scenarios/rbac.spec.ts` (5 cases, serial) — Phase 3 RBAC incl. the intentional `rbacBug=editor-delete` over-permission defect
- `tests/e2e/auth.setup.ts` mints an Admin session storageState (`.artifacts/auth/admin.json`) via the setup/authenticated/default `projects[]` split

### CI

- `.github/workflows/pr-validation.yml` runs formatting and full Playwright on PRs to main; `preMerge.dockerEnabled` selects host or Docker execution.
- `.github/workflows/main-validation.yml` runs on pushes to main and supports manual `workflow_dispatch`.
- `.github/workflows/post-merge-canary.yml` runs after merged PRs or manual dispatch; `postMerge.dockerEnabled` selects host or Docker execution for health, sanity, and contract checks.
- `.github/workflows/ai-review-gate.yml` requires trusted current-head Codex/Claude review evidence on PRs to main.
- `.github/workflows/daily-regression.yml` runs the scheduled full suite with artifact-only reporting.
- `.github/workflows/remote-test-runner.yml` is the on-demand outsourced runner: a `plan` job resolves and validates the flow, a sharded `test` matrix runs it, and a `report` job merges the blob reports. Triggers: `workflow_dispatch`, `repository_dispatch` (`remote-test-run`), `workflow_call`. Not a merge gate.
- `.github/workflows/flow-catalog.yml` regenerates and commits `scripts/test-runner/flow-catalog.json` on pushes to `main`. It is the only workflow with `contents: write`; the default `GITHUB_TOKEN` cannot retrigger workflows, so it cannot loop.
- `.github/workflows/publish-playwright-runner.yml` publishes the shared Playwright runner image to GHCR (`main` + commit SHA tags).
- Docker-enabled jobs use the shared runner image; policy-selected host jobs set up Chromium on the ephemeral GitHub runner.
- `CLAUDE.md`: advisory Claude pre-merge review guidance for manual/free-first review and optional later automation
- `jenkins/Jenkinsfile`: existing Jenkins validation remains present but is out of scope for the current GitHub-first merge/canary phase

### Codex / Claude Skills

- `/senior-leader <goal>` — create an AI-native pod plan and specialist dispatch briefs
- `/qa-run <suite>` — run any test suite
- `/new-page <PageName>` — scaffold full self-healing page
- `/next-phase` — build orchestration slice + auto-update this file
- `/incident-note <description>` — write structured vault note
- `/bug-report` — confirm a real website/API defect from a scenario artifact or manual page check, then create or update a local-only bug record
- `/snapshot <title>` — write a session snapshot for cold resume across sessions or agent handoffs
- `/docs [title]` — save the session: rewrite `STATUS.md` (latest state) and archive a dated snapshot
- `/recall` — read `STATUS.md`, verify it against live git/GitHub, report where to resume

### Playwright Agent Roster (`.claude/agents/`, via `playwright-test` MCP in `.mcp.json`)

- `playwright-test-senior-leader` (custom) — flattens goals into AI-native pods, handoff briefs, validation gates, and closeout criteria
- `playwright-test-planner` (official) — explores the app, writes a plan to `specs/`
- `playwright-test-generator` (official) — turns a plan item into a spec under `tests/e2e/generated/`
- `playwright-test-healer` (official) — runs tests, root-causes failures, rewrites the broken TEST
- `playwright-test-diagnostician` (NEW, custom) — read-only RCA: evidence + 14-category classify → HEAL vs REPORT verdict
- `playwright-test-reporter` (NEW, custom) — persists a local bug record + Obsidian incident/healing note
- Pipeline: senior leader → pod plan → planner/generator or diagnostician → (healer | reporter). Agents fix TESTS, never the app.

### Vault + Memory

- `obsidian-vault/AGENT_MEMORY.md` — this file
- `obsidian-vault/Reports/Daily|Incidents|Healing|Workspace|Bug Reports/`
- `obsidian-vault/Inbox/Agents/` — handoff drop zone
- `obsidian-vault/Snapshots/` — point-in-time session state for cold resume (write via `/snapshot`)
- `obsidian-vault/Tasks/`, `Templates/`

---

## What Is Next (Pending Work)

Roadmap tasks 1–10 and the deferred shared Docker hardening pass are complete (2026-04-18). Pick the next post-phase hardening item.

| Priority | Task                                                                                                                                             | Owner  | Status  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ------- |
| ~~1~~    | ~~Build `IncidentRouter` + `AgentRegistry`~~                                                                                                     | Claude | ✅ done |
| ~~2~~    | ~~Build `UserManagerPage` end to end~~                                                                                                           | Claude | ✅ done |
| ~~3~~    | ~~Write `orchestrated-recovery.spec.ts` proof test~~                                                                                             | Claude | ✅ done |
| ~~6a~~   | ~~Create GitHub Actions workflow files (pr + main)~~                                                                                             | Claude | ✅ done |
| ~~6b~~   | ~~Commit + push Slice 1 + approved Slice 2 scope to `origin main` at https://github.com/asaf-1/GenAI-AgenticAI-Demo~~                            | Codex  | ✅ done |
| ~~1~~    | ~~Build `PolicyEngine.ts` in `framework/orchestrator/` (enforces environment-safe actions)~~                                                     | Codex  | ✅ done |
| ~~2~~    | ~~Build `ExecutionPlanner.ts` in `framework/orchestrator/` (orders strategies/workers)~~                                                         | Codex  | ✅ done |
| ~~3~~    | ~~Build `framework/memory/IncidentMemoryStore.ts` (record what worked, history)~~                                                                | Codex  | ✅ done |
| ~~4~~    | ~~Add `EvidenceCollectionAgent` in `framework/agents/evidence/`~~                                                                                | Codex  | ✅ done |
| ~~5~~    | ~~Expand `FailureClassifier` (auth, RBAC, modal-not-opened, route-nav, api-timeout, 5xx, empty-state, delayed-data)~~                            | Codex  | ✅ done |
| ~~6~~    | ~~Expand `GenericLocatorHealer` (dropdown, menu, modal, table row/action, form-field by label/placeholder/section)~~                             | Codex  | ✅ done |
| ~~7~~    | ~~Repair agents: `PatchPlanner`, `PatchApplier`, `RepairVerifier` in `framework/agents/repair/` (QA/staging only)~~                              | Claude | ✅ done |
| ~~8~~    | ~~New pages: `OrdersPage`, `AdminPage`, `ProfilePage`, `SettingsPage` (use `/new-page` skill)~~                                                  | Claude | ✅ done |
| ~~9~~    | ~~`.github/workflows/daily-regression.yml` (scheduled nightly)~~                                                                                 | Codex  | ✅ done |
| ~~10~~   | ~~Set up scheduled Claude remote trigger (daily regression)~~                                                                                    | Claude | ✅ done |
| ~~11~~   | ~~Implement shared Docker runtime across CI and dev (`Dockerfile.e2e`, Compose, GHCR publish, Jenkins/GitHub Actions containerized validation)~~ | Codex  | ✅ done |

All roadmap tasks, the Docker hardening pass, local bug reporting, and the first real Obsidian/self-healing agent proof are complete. The Obsidian layer now records healing runs, workspace/session state, and closeout guard evidence from changed-file analysis. Remaining follow-ups: the workspace-to-LM Studio link remains deferred, the live OpenAI smoke can be run manually with a key, plus cross-browser coverage and auth flows.

---

## How Agents Use This File

### Session start

1. Read this file
2. Pick the highest-priority pending task

### Session end

1. If a task note under `obsidian-vault/Tasks/` is in scope, update its `Result` section before finishing substantial implementation work
2. Update `obsidian-vault/AGENT_MEMORY.md` to mark completed work and adjust pending items
3. Run `npm.cmd run obsidian:closeout -- --title <title> --summary <summary>` when the work changes code, tests, README, vault notes, or agent behavior; fix any blocked required-doc output before final handoff
4. When the workflow needs a direct report, write a `Reports/Workspace/` state note through `ObsidianMemoryAgent.writeWorkspaceStateLog()` covering current state, changed files, docs status, decisions, validation, and next actions
5. For substantive work or any agent handoff, drop a handoff note in `obsidian-vault/Inbox/Agents/`
6. Write a note to the relevant `Reports/` subfolder when the workflow calls for a report
7. State the end result clearly in the final user-facing closeout message
8. Commit when there are real repo changes worth preserving in Git history; recommended, not mandatory

### Handoff format (Claude ↔ Codex)

File: `obsidian-vault/Inbox/Agents/YYYY-MM-DD-handoff-<from>.md`

```
# Handoff: <phase>
**From / To / Date:**
## What was done
## What to do next
## Files changed
## Tests to run
```

---

## Known Issues

| Issue                                                                                                                                                    | File                                       | Severity                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------- |
| No cross-browser coverage                                                                                                                                | `playwright.config.ts`                     | medium                  |
| ~~No auth/session test flows~~ — RESOLVED by Phase 1 (`auth-session.spec.ts`, storageState, `/login`)                                                    | `tests/e2e/scenarios/auth-session.spec.ts` | ✅ resolved             |
| RBAC over-permission on `DELETE /api/users/:id` (`rbacBug=editor-delete` → wrong `200`) — **BY DESIGN**, the reporter agent's target; do NOT fix the app | `server.js`                                | by-design (intentional) |
| home-cta heal demo parked as `test.fixme`                                                                                                                | `tests/`                                   | parked (intentional)    |

---

## Key File Map

| Need                                          | Location                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Playwright agent roster (6 agents)            | `.claude/agents/`                                                                           |
| Codex senior leader skill                     | `.agents/skills/senior-leader/SKILL.md`                                                     |
| Claude senior leader skill mirror             | `.claude/skills/senior-leader/SKILL.md`                                                     |
| MCP server config (`playwright-test`)         | `.mcp.json`                                                                                 |
| Auth setup / storageState mint                | `tests/e2e/auth.setup.ts` → `.artifacts/auth/admin.json`                                    |
| Auth/session spec (Phase 1)                   | `tests/e2e/scenarios/auth-session.spec.ts`                                                  |
| RBAC spec (Phase 3, incl. intentional defect) | `tests/e2e/scenarios/rbac.spec.ts`                                                          |
| Login page UI                                 | `public/login.html`, `public/login.js`, `public/auth-guard.js`                              |
| App server + routes                           | `server.js`                                                                                 |
| App Docker image                              | `Dockerfile`                                                                                |
| Shared Playwright runner                      | `Dockerfile.e2e`, `docker-compose.yml`, `.devcontainer/devcontainer.json`                   |
| Page objects                                  | `framework/pom/`                                                                            |
| Recovery agents                               | `framework/agents/recovery/`                                                                |
| Diagnosis agents                              | `framework/agents/diagnosis/`                                                               |
| Real self-healing LLM agent                   | `framework/agents/llm/`                                                                     |
| Obsidian memory agent                         | `framework/agents/obsidian/`                                                                |
| Validation contracts                          | `framework/agents/validation/contracts.ts`                                                  |
| Container execution helpers                   | `scripts/docker/`                                                                           |
| Remote test runner (scripts + API)            | `scripts/test-runner/`                                                                      |
| Standalone Test Runner app                    | `test-runner/` (own server, UI, auth, Dockerfile)                                           |
| Flow catalog (generated, committed)           | `scripts/test-runner/flow-catalog.json`                                                     |
| Curated flow groups (hand-maintained)         | `scripts/test-runner/flow-groups.json`                                                      |
| Test runner workflow                          | `.github/workflows/remote-test-runner.yml`                                                  |
| Flow catalog refresh workflow                 | `.github/workflows/flow-catalog.yml`                                                        |
| Remote test runner runbook                    | `docs/remote-test-runner.md`                                                                |
| Docker Claude skill                           | `.claude/skills/docker-runtime/SKILL.md`                                                    |
| Local bug reporting skill                     | `.claude/skills/bug-report/SKILL.md`                                                        |
| Local bug reporting runner                    | `scripts/bug-reporting/run-local-bug-report.js`                                             |
| Local bug reporting agent                     | `framework/agents/reporting/BugReportingAgent.ts`                                           |
| Real agent proof task                         | `obsidian-vault/Tasks/007 Real Agent Proof.md`                                              |
| Runner publishing workflow                    | `.github/workflows/publish-playwright-runner.yml`                                           |
| Session snapshots                             | `obsidian-vault/Snapshots/` (template: `Templates/Session Snapshot.md`, skill: `/snapshot`) |
| This memory file                              | `obsidian-vault/AGENT_MEMORY.md`                                                            |
