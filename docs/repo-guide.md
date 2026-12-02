# Repository guide

The detail that used to live in `README.md`. Nothing here is summarised or
rewritten - the sections are as they were, moved so the README can be read in
a minute while this stays the reference.

See also: [`docs/remote-test-runner.md`](remote-test-runner.md) for the runner,
[`docs/ai-infrastructure-runbook.md`](ai-infrastructure-runbook.md) for the
cold-start inventory, and [`docs/flow-naming.md`](flow-naming.md) for how test
flows are named.

---

## AI Agents

This repo is wired for the official Playwright agents plus three custom siblings, addressable from a Claude Code / VS Code / OpenCode harness through the `playwright-test` MCP server (`.mcp.json`). The senior-leader workflow is also exposed to Codex through `.agents/skills/senior-leader/SKILL.md` and mirrored for Claude skills in `.claude/skills/senior-leader/SKILL.md`:

- **senior leader** (custom) — flattens work into AI-native pods, writes specialist handoff briefs, and sets validation/closeout gates
- **planner** — explores the app and writes a test plan to `specs/`
- **generator** — turns a plan item into a real spec under `tests/e2e/generated/`
- **healer** — runs tests, root-causes failures, and rewrites the broken test
- **diagnostician** (custom) — read-only RCA: evidence + classification → heal-vs-report verdict
- **reporter** (custom) — persists a local bug record + Obsidian incident/healing note

Pipeline: `senior leader → pod plan → planner/generator or diagnostician → (healer | reporter)`. Drift (a renamed control, slow/flaky data, a 4xx/5xx, a 401/403) is healed; by-design defects are reported. The agents fix the **tests**, never the app. Claude agent definitions live in `.claude/agents/`; Codex-facing reusable workflows live in `.agents/skills/`. For a complete, workspace-agnostic walkthrough (installation, terminology, seed, `storageState`, flag store, RBAC, and the full agent definitions) see **`md/PORTABLE_AGENT_ADOPTION_GUIDE.md`**; this repo's specifics are in `md/PLAYWRIGHT_AGENTS_ADOPTION_PLAN.md` and `md/PLAYGROUND_EXPANSION_DESIGN.md`.

## What Is In The Repo

- A zero-framework Node server (`server.js`) that serves Playground Bank and every API; `/` redirects to `/app`. The original demo site's pages (`/login`, `/dashboard`, `/user-manager` and the rest) were removed on 2026-11-20 and answer 404; everything they showed now lives in the bank
- A Vite + React + TypeScript SPA at `/app` (Playground Bank, with the back office's Orders, Users, Products + detail, and Sign-in status) using React Router, TanStack Query, React Hook Form + Zod, and Radix UI — built to `public/app` and served by the same Node server with a client-side routing fallback
- An OpenAPI 3.1 spec (`bank/openapi.json`) served at `/api/openapi.json` with Swagger UI at `/api/docs`
- The bank's API under `/api/bank` with its own health checks (`/api/bank/health/live` and `/ready`), plus the back office's routes for orders loading (stable, slow, flaky), products, users with RBAC-gated changes (Delete is Admin-only), the back-office sign-in (`/api/login`, `/api/logout`, `/api/session`), and a per-runKey drift flag store (`/api/test/flags`)
- A Playwright suite of `718` tests (716 run + 2 opt-in skips), 37 of them UI-only (`@ui-only`: everything through the page, never the API), covering sanity, functional positive/negative, non-functional quality, API contracts, OpenAPI schema contracts, self-healing, diagnosis, orchestration, policy/planning, QA/staging repair flows, authentication/session and RBAC scenarios, the React `/app` surface and its injected defects, OpenAI narrative-enrichment fallback paths, and a real-agent proof with an opt-in live OpenAI smoke — plus `18` Vitest component/unit tests (Testing Library + MSW), k6 load tests in six stages (`tests/k6/`), and a Python suite of `12` tests (pytest and Playwright for Python, `tests/python/`; see `docs/features/ui-only-and-python-tests.md`)
- Agent modules under `framework/agents/` grouped by `recovery/`, `diagnosis/`, `validation/`, `repair/`, `reporting/`, `llm/`, and `obsidian/`, with explicit scenario artifact output under `.artifacts/scenarios/`, patch-plan output under `.artifacts/patches/`, and local bug-report evidence under `.artifacts/bug-reports/`
- Page-level self-healing through shared page objects, page profiles, page contracts, and fixture-backed UI actions under `framework/pom/`, `framework/agents/recovery/pageProfiles/`, `framework/agents/validation/contracts.ts`, and `framework/fixtures/baseTest.ts`
- Multi-agent orchestration layer under `framework/orchestrator/` (`IncidentRouter`, `AgentRegistry`, `PolicyEngine`, `ExecutionPlanner`) with a local `framework/memory/IncidentMemoryStore`
- Repair flow (`PatchPlanner`, `PatchApplier`, `RepairVerifier`) gated to QA/staging only — production is hard-skipped
- Obsidian vault notes for scoped task tracking, test mapping, daily regression reports, and handoffs between agents
- Obsidian closeout guard that inspects changed files, checks required README/memory/task/test-map documentation, and writes workspace-state evidence
- GitHub Actions workflows for PR validation, main-branch regression, post-merge canary validation, and scheduled daily regression artifacts

## Runtime Surface

The AI agents' demos and the sanity, functional, non-functional and contract tests run on Playground Bank's own pages (moved there from the original demo site on 2026-11-20):

- Home (`/app`): the hero, the four area cards, and the links into the back office; the generic healer's link heal
- Orders (`/app/orders`): stable, slow (7 s) and flaky modes, Refresh, the loading line, and an error with Retry; the planted HEAL fault `ordersRefreshLabel` renames Refresh to Reload for the UI-change healing demo, and an outage longer than the page's own retry drives the network-recovery agent
- Users (`/app/users`): search, the New user dialog, and a ⋯ menu per row (View, Edit, and Delete for an Admin), for advanced locator healing (row menu, menu item, dialog select, dialog field and buttons)
- Product (`/app/products/:id`): the page checker's contract; the AI agents' test flag `productRenderBroken` sends a `"NaN"` price drawn over the buy area, for render validation and the bug reporter
- Sign-in status (`/app/account`): the back-office sign-in (Alice Admin, Bob Editor, Carol inactive, password `demo1234`), Sign out, and the expired-session state; `storageState` is real via a `setup` Playwright project
- RBAC: Admin/Editor/Viewer gating on user create/edit, Delete for an Admin only, and the planted over-permission defect `rbacBug` for the reporter; the bank's own audit log is for its Admin only; all drift is armed deterministically per-runKey through the flag store
- Optional OpenAI narrative enrichment through `OPENAI_API_KEY`; pass/fail logic stays deterministic without it
- Optional real OpenAI self-healing smoke through `RUN_LIVE_OPENAI_AGENT_TEST=true` plus `OPENAI_API_KEY`; normal regression skips it, and passing live runs write Obsidian evidence under `Reports/Healing/` and `Reports/Workspace/`
- UI-facing tests use a page-level self-healing pattern so one page-level improvement benefits multiple tests

## Tech stack

- **App server:** Node.js (zero-framework `http` server in `server.js`) serving the JSON APIs + the built SPA.
- **React surface (`/app`):** Vite 8, React 19, TypeScript, React Router 7, TanStack Query 5 (server state), React Hook Form 7 + Zod 4 (forms/validation), Radix UI (dialog, dropdown).
- **API contract:** OpenAPI 3.1 (`bank/openapi.json`) served at `/api/openapi.json`, with Swagger UI at `/api/docs` (`swagger-ui-dist`).
- **E2E tests:** Playwright 1.65 (Chromium); `@axe-core/playwright` (accessibility); `ajv` + `ajv-formats` (OpenAPI schema contract validation).
- **Component/unit tests:** Vitest 4 + Testing Library (React) + jsdom; MSW 2 (network mocking).
- **Formatting:** Prettier 3.
- **CI/runtime:** GitHub Actions (PR validation, AI review gate, post-merge canary, main + daily regression, GHCR runner publish); Node 26 hosts, PR validation included; Docker runner image `Dockerfile.e2e` (Playwright 1.65.1) for containerized regression.

## Containerized with Docker

The repo now has a shared Playwright runner image for local Docker runs, Jenkins, and GitHub Actions. The app `Dockerfile` is still the lightweight packaging gate; browser-based validation uses `Dockerfile.e2e` and the GHCR runner image `ghcr.io/asaf-1/genai-agenticai-demo-playwright`.

1. Log in to GHCR before the first pull:

   ```powershell
   docker login ghcr.io
   ```

   Use your GitHub username and a token with package read access.

2. Expect the first pull to download roughly `500MB-1GB`. Later runs are much faster because Docker reuses cached layers.

3. Pull or build the runner image:

   ```powershell
   npm.cmd run docker:pull-runner
   ```

4. Run a Linux-parity smoke check:

   ```powershell
   npm.cmd run test:docker:smoke
   ```

5. Run the full containerized regression:

   ```powershell
   npm.cmd run test:docker:e2e
   ```

6. Open an interactive shell inside the runner:

   ```powershell
   npm.cmd run docker:shell
   ```

Notes:

- The Docker path bind-mounts this repo into `/workspace` and keeps Linux `node_modules` in a Docker-managed volume so the Windows workspace stays clean.
- `.artifacts/` and `test-results/` remain on the host workspace for easy inspection.
- `.dockerignore` affects Docker build context only; the bind-mounted repo remains the visible runtime workspace inside the container.
- The first local run may build from `Dockerfile.e2e` if the GHCR image is not available yet.

## Test Commands

Grouped by what you are trying to do. Every one of these is a script in
`package.json`; `npm run` with no arguments lists them all.

### Everyday

| Command                | What it does                                                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`             | Alias for the full Playwright suite                                                                                                                                          |
| `npm run test:e2e`     | Full Playwright regression                                                                                                                                                   |
| `npm run test:unit`    | Vitest component and unit tests                                                                                                                                              |
| `npm run test:ui-only` | The 37 UI-only tests (`@ui-only`); `test:ui-only:headed` shows Chrome, one test at a time                                                                                    |
| `npm run py:setup`     | Makes `.venv/` and installs the Python suite's pinned packages (exact versions and hashes)                                                                                   |
| `npm run test:py`      | The Python suite (pytest and Playwright for Python) on its own fresh bank; `test:py:headed` shows Chrome                                                                     |
| `npm run test:sanity`  | Fastest confidence check, one spec                                                                                                                                           |
| `npm run test:canary`  | The bank canary, run after a merge                                                                                                                                           |
| `npm run k6:baseline`  | A k6 load test on a fresh bank on this PC (also `load`, `stress`, `spike`, `soak`, `breakpoint`; the test runner runs them on GitHub too; see `docs/features/load-tests.md`) |
| `npm run format`       | Prettier, write                                                                                                                                                              |
| `npm run format:check` | Prettier, check only — what CI runs                                                                                                                                          |

### Build and serve

| Command           | What it does                            |
| ----------------- | --------------------------------------- |
| `npm run build`   | Build the React surface to `public/app` |
| `npm start`       | Serve the app on `127.0.0.1:4173`       |
| `npm run dev:web` | Vite dev server for the React surface   |

A local test run frees port 4173 first: a node server left running there
(with old code or other settings) is stopped and a fresh one is started, so a
run never reuses it. CI, `--list`, the test workers and the cluster run are
left alone (`framework/helpers/freeLocalPort.ts`). Every run also writes
`.artifacts/results.json`: each test's status, retries, the error with its
line, its steps and its `[RESULT]` block. New tests give every check a
message and split into named steps, so a failure says what broke and why;
API status checks go through `framework/helpers/apiCheck.ts`, which adds
what the server answered.

`node scripts/clear-leftovers.js` stops the processes an AI session started
and left running (shells, servers, watchers), and nothing else: everything
below that session's `claude.exe` except Claude Code's own helpers, plus old
leftovers that carry Claude's temp folder. `--dry-run` lists them first.
`/docs` runs it before it writes anything; `tests/e2e/infra/clear-leftovers.spec.ts`
checks its rules on a made-up process list.

### By test category

| Command                            | Covers                                               |
| ---------------------------------- | ---------------------------------------------------- |
| `npm run test:functional:positive` | Healthy user journeys                                |
| `npm run test:functional:negative` | Error paths and bad input                            |
| `npm run test:nonfunctional`       | Latency budgets, mobile layout, broken-page detector |
| `npm run test:contract`            | The bank's core API replies and their fields         |
| `npm run test:visual`              | Screenshot comparison (opt-in; Windows baselines)    |
| `npm run test:generated`           | Specs written by the generator agent                 |

### One agent scenario at a time

| Command                        | Scenario                                        |
| ------------------------------ | ----------------------------------------------- |
| `npm run test:ui-heal`         | A renamed control, healed                       |
| `npm run test:flaky`           | Flaky network, recovered                        |
| `npm run test:api`             | An API answer that breaks its schema, diagnosed |
| `npm run test:dynamic`         | Dynamic content validated                       |
| `npm run test:generic-healing` | Generic self-healing path                       |
| `npm run test:page-contracts`  | Page contracts validated                        |
| `npm run test:classification`  | Failure sorted, patch proposed                  |
| `npm run test:real-agent`      | Live agent proof (needs `OPENAI_API_KEY`)       |

Each scenario writes a `report.json` and a screenshot to
`.artifacts/scenarios/<scenario>/`. A failed test, any test, also keeps a
recording of its second run and a screenshot in `.artifacts/test-results/`
(open one with `npx playwright show-trace <trace.zip>`).

### Remote test runner

| Command                                              | What it does                                          |
| ---------------------------------------------------- | ----------------------------------------------------- |
| `npm run flows:list`                                 | Every flow the pipeline can run, with its id          |
| `npm run flows:discover`                             | Regenerate `flow-catalog.json`                        |
| `npm run flows:check`                                | Fail if the committed catalog is stale — what CI runs |
| `npm run test:flow -- --flow group-sanity`           | Run one catalog flow locally                          |
| `npm run test:remote -- --flow group-sanity --watch` | Start it on the GitHub-hosted runner                  |

Note the argument is the flow **id** (`group-sanity`), not the display name
(`sanity`). Ids are stable; names are not. `flows:list` prints both.

### Debugging a failure

| Command                   | What it does                       |
| ------------------------- | ---------------------------------- |
| `npm run test:e2e:headed` | Run with a visible browser         |
| `npm run test:e2e:ui`     | Playwright's UI mode               |
| `npm run test:e2e:debug`  | Playwright inspector, step through |

### Docker

| Command                         | What it does                            |
| ------------------------------- | --------------------------------------- |
| `npm run docker:prepare-runner` | Pull the GHCR runner image, or build it |
| `npm run test:docker:smoke`     | Sanity spec inside the container        |
| `npm run test:docker:e2e`       | Full regression inside the container    |
| `npm run docker:shell`          | A shell in the runner container         |

### Housekeeping

| Command                                                            | What it does                                                            |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `npm run obsidian:closeout -- --title <title> --summary <summary>` | Closeout guard: checks required docs changed, writes workspace evidence |
| `npm run review:claude:pull -- --pr <number>`                      | Pull a Claude PR review into the Obsidian inbox                         |
| `npm run review:ai:mark`                                           | Mark the AI review gate for the current head                            |

## Local Bug Reporting

- Run the local bug tracker against a scenario artifact:

  ```powershell
  node scripts/bug-reporting/run-local-bug-report.js --scenario flaky-network-recovery
  ```

- Scan the current scenario artifacts:

  ```powershell
  node scripts/bug-reporting/run-local-bug-report.js --scan-artifacts
  ```

- Confirm a manual page defect:

  ```powershell
  node scripts/bug-reporting/run-local-bug-report.js --manual-url /product/sku-123?state=broken --expect-text "Dynamic product output backed by the local validation API."
  ```

- The `/bug-report` skill wraps the same runner through `.claude/skills/bug-report/SKILL.md`.
- Local bug records are written under `obsidian-vault/Reports/Bug Reports/` and evidence is written under `.artifacts/bug-reports/`.
- The tracker never opens external tickets in v1. It confirms the defect on the initial detection plus 3 reruns before creating or updating a local bug record.
- The storage boundary is additive and future-ready: a later Jira adapter can be added without rewriting the core confirmation or dedupe flow.

## Test Layout

- `tests/e2e/sanity/`
- `tests/e2e/functional/positive/`
- `tests/e2e/functional/negative/`
- `tests/e2e/non-functional/`
- `tests/e2e/contracts/`
- `tests/e2e/scenarios/`
- `tests/e2e/generated/` (official-agent output; run with `npm run test:generated`)

## Obsidian Vault

This repo doubles as an **Obsidian vault** for shared agent memory, planning, and cross-session handoffs. It lives at the **repo root** in `obsidian-vault/` (moved up from `docs/obsidian-vault/`) — in Obsidian, **open the repo root as the vault** so every note is in scope, then exclude `node_modules` and `test-results` under Settings → Files & links.

- `AGENT_MEMORY.md` — canonical phase / status / next, the known-issues table, and the append-only stop-point history
- `00 Home.md` — vault index; plus `01 Project Map.md`, `02 Test Map.md`, `03 Agent and Obsidian Workflow.md`
- `06 Agents Playground Guide.md` — the operator guide
- `Tasks/` — scoped task notes (latest: `008 Agents Playground Auth RBAC and Agent Roster.md`)
- `Reports/` — incident, healing, workspace, and local bug-report artifacts (gitignored except `README.md`)
- `Snapshots/` (cold-resume session state via the `/snapshot` skill), `Templates/`, and `Inbox/Agents/` (agent-to-agent handoffs)

The six Playwright agents write here: the **senior leader** coordinates pod handoffs and closeout gates, the **reporter** persists local bug records to `Reports/Bug Reports/` and incident/healing notes to `Reports/Incidents/` and `Reports/Healing/`. The **closeout guard** inspects changed files, checks that the matching docs were updated, and writes workspace-state evidence:

```powershell
npm run obsidian:closeout -- --title <title> --summary <summary>
```

## Workflow For Codex And Obsidian

- Keep repo-wide rules in `AGENTS.md`
- Keep shared project knowledge in `obsidian-vault/`
- Keep scoped implementation notes in `obsidian-vault/Tasks/`
- Use `.agents/skills/senior-leader/SKILL.md` for Codex-side pod orchestration; use `.claude/agents/playwright-test-senior-leader.md` for Claude custom-agent orchestration
- The current source-of-truth task note is `obsidian-vault/Tasks/010 CSS Polish.md` for the CSS-only visual polish slice; the GitHub automation note remains `obsidian-vault/Tasks/009 GitHub Pre-Merge Review and Canary.md`, and the latest product expansion note remains `obsidian-vault/Tasks/008 Agents Playground Auth RBAC and Agent Roster.md`
- The main operator guide is `obsidian-vault/06 Agents Playground Guide.md`
- The local/private bug-reporting reference note is `md/BUG_REPORTING_GUIDE.md` for bug lifecycle, severity, escalation, and future bug-reporting-agent workflow ideas
- The reusable md-folder handoff for expanding page-level self-healing is `md/PAGE_LEVEL_SELF_HEALING_PATTERN.md`
- Use the prompt pattern:

  `Read obsidian-vault/Tasks/<task-file>.md, implement it, run the listed validation, and update the note with the result.`

- Use `obsidian-vault/04 Daily Regression Automation.md` for unattended suite execution
- Treat top-level `md/` helper files as local/private notes, not shared project truth

## Merge And CI Rules

- End-to-end runbook for the pre-push hook → exact-head AI review → user-approved merge → post-merge canary: `docs/pre-merge-review-and-canary.md`
- AI-operable infrastructure catalog and execution contract: `docs/ai-infrastructure-runbook.md`
- Work on a feature branch; ordinary direct pushes to `main` are blocked by `.githooks/pre-push`.
- The hook uses PowerShell on Windows and platform-native `npm`/`docker` commands through the Node fallback on other operating systems.
- Before pushing the feature branch, run:
  - `npm run test:e2e`
  - Docker build only when `pipeline.config.json -> preMerge.dockerEnabled` is `true` (currently `false`)
- Open a PR into `main`; do not merge until `PR Validation / Pre-Merge Gate` and `AI Review Gate / Current Head Review` are green.
- Use Codex or Claude for current-head review, resolve findings by human judgment, then record the reviewed SHA with `npm run review:ai:mark -- --pr <number> --reviewer <codex|claude>`.
- Claude review remains free-first/manual through `@claude review once`; no Anthropic API workflow or secret is required.
- Human judgment remains the merge authority.
- Pull Claude PR comments dynamically with `npm run review:claude:pull -- --pr <number>` instead of copy/pasting review text into chat
- This private repository cannot enable GitHub server-side branch protection on the current plan. The tracked hook and visible checks enforce the process locally; GitHub Pro or a public repository is required for a hard remote merge lock.
- Jenkins remains present for existing/local validation, but it is out of scope for the current GitHub-first merge gate
- GitHub Actions includes:
  - `ai-review-gate.yml` for current-head Codex/Claude review evidence
  - `pr-validation.yml` for pull requests — **4 shards × 4 workers** on the host, aggregated into one `Pre-Merge Gate` check
  - `main-validation.yml` for pushes to `main` — full regression **4 shards × 4 workers** in the shared Docker runner
  - `post-merge-canary.yml` for the bank's ready check and the short bank canary after a PR is merged into `main`
  - `daily-regression.yml` for scheduled daily regression at `05:17 UTC`, with the Python suite beside it (`python-tests.yml`, called as is)
  - `python-tests.yml` for the Python suite, by hand or from the daily regression; never on a pull request
  - `publish-playwright-runner.yml` for publishing the shared Playwright runner image to GHCR
- **Parallelism + sharding gate:** `PR Validation` runs formatting plus the full Playwright suite split into **4 shards × 4 workers** on the host (`--shard=<n>/4 --workers=4`, blob reporter); a final `Pre-Merge Gate` job aggregates formatting and all 4 shards into the single required check. That job is deliberately one step with no network: it used to also merge the shard blobs into an HTML report, and went red twice on GitHub's artifact storage while every test had passed. `Main Branch Validation` runs the same suite **4 shards × 4 workers** in the shared Docker runner. Execution is both parallel (workers) and distributed (shards) — details in `obsidian-vault/09 Infrastructure and CI Map.md`.
- Host PR validation (kept by hand), the post-merge canary, the other jobs and the app image run on Node 26 since 2026-11-06 (briefly pinned to Node 20 while Playwright 1.59's browser installer stalled on Node 24; Playwright 1.61.1 resolved it)
- GitHub post-merge canary checks out the merged revision, builds the bank's pages (`npm run build`), starts the app on the runner, probes the bank's ready check `/api/bank/health/ready`, and runs the bank canary, `npm run test:canary`, with `--retries=0 --trace=retain-on-failure` (a failed test keeps its recording); setting `postMerge.dockerEnabled` to `true` restores its Docker runtime
- The scheduled GitHub Actions daily regression uploads artifact reports only and does not commit generated report files back into the repo

## Important Paths

- `server.js`: route mapping, the back office's API, and the test hooks
- `web/src/pages/`: the bank's pages (Orders, Users, ProductDetail and Account carry the AI agents' demo surfaces)
- `framework/agents/`: deterministic recovery, diagnosis, validation, repair, local bug reporting, real LLM self-healing, and Obsidian memory agents grouped by responsibility
- `framework/agents/llm/`: bounded `SelfHealingLlmAgent` plus the opt-in `OpenAiSelfHealingProvider`
- `framework/agents/obsidian/`: `ObsidianMemoryAgent` for vault healing logs, workspace-state session logs, and task-result updates; `ObsidianCloseoutAgent` for changed-file documentation gating and closeout reports
- `framework/agents/reporting/`: local-only bug reporting agent, scenario catalog, and tracker adapter boundary
- `framework/agents/recovery/pageProfiles/`: page-level action intents for shared healing behavior
- `framework/agents/validation/contracts.ts`: reusable page contracts used by `PageValidationAgent`
- `framework/agents/repair/`: `PatchPlanner`, `PatchApplier`, `RepairVerifier` — QA/staging-only repair flow
- `framework/orchestrator/`: `IncidentRouter`, `AgentRegistry`, `PolicyEngine`, `ExecutionPlanner`
- `framework/memory/IncidentMemoryStore.ts`: local deterministic incident history
- `framework/pom/`: self-healing page objects for the bank's Home, Orders, Users, Product and Account pages
- `scripts/test-runner/`: pipeline side of the runner — flow discovery, the committed flow catalog, plan resolution, the shard executor, and the `gh`-based dispatch CLI
- `test-runner/`: the standalone Test Runner web app (own server, own UI, own login/sign-up, own Dockerfile). Independent of `server.js`
- `.github/workflows/remote-test-runner.yml`: the GitHub-hosted runner (plan, sharded matrix, merged report)
- `.github/workflows/flow-catalog.yml`: refreshes and commits the flow catalog on every push to `main`
- `framework/fixtures/baseTest.ts`: fixture-backed page object access used by the UI-facing tests
- `framework/data/scenarioPayloads.ts`: reusable API payloads for positive and negative coverage
- `framework/reporting/scenarioArtifacts.ts`: explicit scenario report, screenshot, and ownership-tracked trace writing
- `scripts/bug-reporting/`: standalone local bug-report runner and additive validation script
- `.agents/skills/senior-leader/SKILL.md`: Codex-side senior-leader pod orchestration workflow
- `.claude/skills/senior-leader/SKILL.md`: Claude skill mirror for the senior-leader workflow
- `.claude/skills/bug-report/SKILL.md`: local-only `/bug-report` workflow for confirmed bug tracking
- `pipeline.config.json`: root pipeline policy; `preMerge.dockerEnabled` and `postMerge.dockerEnabled` independently restore Docker for each stage (both currently `false`)
- `.claude/agents/`: the six QA agents — official `playwright-test-{planner,generator,healer}` + custom `playwright-test-{senior-leader,diagnostician,reporter}`
- `tests/e2e/auth.setup.ts`: mints the back-office Admin session for real `storageState`, consumed by the `authenticated` Playwright project
- `tests/e2e/generated/`: home for official-agent (generator) output; run with `npm run test:generated`
- `specs/`: planner output (test plans)
- `md/PORTABLE_AGENT_ADOPTION_GUIDE.md`: workspace-agnostic guide for adopting these agents anywhere
- `tests/e2e/`: category folders plus scenario and `app/` specs (`718` Playwright tests across the `default`/`authenticated`/`setup` projects, plus `18` Vitest component/unit tests under `web/src/`; the live OpenAI proof and the healer-demo fixme are skipped unless explicitly enabled)
- `obsidian-vault/Snapshots/`: point-in-time session-state snapshots for cold resume across sessions or agent handoffs (write via the `/snapshot` skill)
- `obsidian-vault/STATUS.md`: the latest session status, rewritten by `/docs` and read back by `/recall` at the start of the next session
