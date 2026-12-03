# AI Infrastructure Runbook

This is the executable operating guide for humans, Codex, Claude, and other repository-aware AI agents working on Agents-Playground infrastructure.

## 1. Scope And Authority

Use this precedence order when instructions conflict:

1. The user's latest explicit request.
2. `AGENTS.md`.
3. The active task note under `obsidian-vault/Tasks/`.
4. This runbook and `docs/pre-merge-review-and-canary.md`.
5. `obsidian-vault/AGENT_MEMORY.md`.
6. General guidance in `obsidian-vault/05 Enterprise Infrastructure Rules.md`.

For the GitHub-first flow completed in Task 009:

- Work through a feature branch and pull request.
- Jenkins is present but out of scope.
- The GitHub PR and canary process is the active product-specific release flow.
- Do not silently restore older Jenkins/Docker requirements from general notes.
- Do not push, merge, change versions, alter credentials, or change branch strategy without explicit user approval.

## 2. Current Baseline

| item                         | current state                                               |
| ---------------------------- | ----------------------------------------------------------- |
| default branch               | `main`                                                      |
| local hook path              | `.githooks`                                                 |
| PR validation                | formatting + full Playwright                                |
| AI review                    | exact-head Codex or Claude attestation                      |
| pre-merge Docker             | disabled by `pipeline.config.json`                          |
| post-merge Docker            | disabled by `pipeline.config.json`                          |
| post-merge canary            | the bank's ready check + the bank canary, on the host       |
| GitHub host Node             | Node 26, PR validation included (kept by hand)              |
| app image Node               | Node 26                                                     |
| native branch protection     | unavailable for this private repository on the current plan |
| paid automated Claude review | deferred                                                    |
| Jenkins                      | unchanged and out of scope                                  |

As of 2026-06-27 the host runners use Node 24, matching the app image. The earlier Node 20 pin existed only because Playwright 1.59's browser installer stalled on Node 24; upgrading to Playwright 1.61.1 (validated on Node 25) resolved that, so the pin was lifted deliberately. There is no permanent Node-version guard — revisit the runner version when Playwright is next upgraded. Since 2026-11-06 `npm run infra:update` moves Node to each new LTS in every workflow and both Dockerfiles (Node 26 then), except `pr-validation.yml`, which is changed by hand. It moved to Node 26 by hand the same day, after a full run of the suite on Node 26 on GitHub passed (Remote Test Runner, `group-regression`: 471 passed, 2 skipped).

## 3. Required Tools

| tool                | purpose                                           | required when                                      |
| ------------------- | ------------------------------------------------- | -------------------------------------------------- |
| Git                 | branches, commits, hooks, push                    | always                                             |
| Node.js + npm       | app, scripts, Playwright                          | always                                             |
| GitHub CLI `gh`     | PR discovery, review marker, check/run inspection | GitHub operations                                  |
| Playwright Chromium | host browser tests                                | host validation                                    |
| Docker              | app packaging and shared runner                   | only when the selected policy/workflow uses Docker |
| kind + kubectl      | local Kubernetes cluster and its CLI              | only for `npm run k8s:*`                           |
| Terraform 1.16      | builds that cluster and deploys the app to it     | only for `npm run k8s:tf:*`                        |
| k9s                 | watches that cluster live, in the terminal        | only for `npm run k8s:k9s` (`Derailed.k9s`)        |
| Obsidian            | project memory and handoffs                       | optional UI; files remain plain Markdown           |

Do not install a missing package or tool without user approval. PyYAML is not required because pipeline policy uses JSON.

## 4. Bootstrap A Fresh Clone

Run dependency and browser installation only after the user approves setup on that machine.

```powershell
npm.cmd install
npx.cmd playwright install chromium
git config core.hooksPath .githooks
gh auth status
npm.cmd run format:check
npm.cmd run test:e2e
```

Confirm the hook:

```powershell
git config --get core.hooksPath
```

Expected output:

```text
.githooks
```

## 5. End-To-End Change Procedure

1. Read `AGENTS.md`, `README.md`, `obsidian-vault/AGENT_MEMORY.md`, and the relevant task note.
2. Sync local `main` and create a feature branch.
3. Keep scope explicit; do not mix unrelated user changes.
4. Implement the smallest coherent change.
5. Update README, shared memory, and the task/report when required by `AGENTS.md`.
6. Run the smallest relevant validation, then `npm.cmd run format:check`.
7. Commit intentionally.
8. Push the feature branch. The tracked pre-push hook runs full Playwright and follows the pre-merge Docker policy.
9. Open a PR into `main`.
10. Wait for `PR Validation / Pre-Merge Gate`.
11. Have Codex or Claude review the exact current PR head.
12. Resolve or explicitly accept actionable findings.
13. Mark the reviewed SHA with `npm.cmd run review:ai:mark -- --pr <number> --reviewer <codex|claude>`.
14. Confirm both PR checks are green.
15. Merge only with user approval.
16. Watch `Post-Merge Canary` and inspect artifacts on failure.
17. Write a snapshot before a cross-agent handoff or long-session stop.

## 6. Hooks And Local Gates

### Tracked hook

File: `.githooks/pre-push`

Techniques:

- Reads pushed refs from standard input.
- Blocks ordinary direct pushes to `refs/heads/main`.
- Delegates to PowerShell on Windows and Node elsewhere.
- Keeps hook behavior versioned in the repository.

One-time activation per clone:

```powershell
git config core.hooksPath .githooks
```

### Platform checkers

- Windows: `scripts/pre-push-check.ps1`
- Cross-platform fallback: `scripts/pre-push-check.js`

They always run:

```powershell
npm.cmd run test:e2e
```

They run the app Docker build only when `pipeline.config.json -> preMerge.dockerEnabled` is `true`.

### Emergency controls

Direct-main emergency override:

```powershell
$env:ALLOW_DIRECT_MAIN_PUSH = "1"
git push origin main
Remove-Item Env:ALLOW_DIRECT_MAIN_PUSH
```

Skip only the local Docker build when Docker policy is enabled:

```powershell
$env:PREPUSH_SKIP_DOCKER = "1"
git push
Remove-Item Env:PREPUSH_SKIP_DOCKER
```

Do not use `git push --no-verify` except for an explicitly approved emergency. It bypasses the entire local gate.

## 7. Root Pipeline Policy

File: `pipeline.config.json`

```json
{
  "preMerge": {
    "dockerEnabled": false
  },
  "postMerge": {
    "dockerEnabled": false
  },
  "kubernetes": {
    "enabled": true,
    "provisioner": "terraform"
  }
}
```

Meaning:

- `preMerge.dockerEnabled: false`: local push and PR validation retain full host Playwright but skip Docker.
- `postMerge.dockerEnabled: false`: canary builds the bank's pages (`npm run build`), starts the app on the GitHub runner and still runs the bank's ready check and the bank canary.
- `kubernetes.enabled: true`: every PR merged into `main` runs the Kubernetes canary (`k8s-canary.yml`); a manual dispatch runs it whatever this says. Set it to `false` to stop the merge runs.
- `kubernetes.provisioner: terraform`: the Kubernetes canary builds its cluster with `terraform/`; `kind` switches it to the kind CLI steps. A manual dispatch can override it for one run.
- Set one flag to `true` only with explicit approval and matching validation/documentation.
- Disabling Docker must never disable test coverage.

## 8. GitHub Workflow Catalog

| workflow                        | trigger                                                                                    | job/check             | purpose                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------ | --------------------- | ------------------------------------------------------------------------------- |
| `ai-review-gate.yml`            | PR label changes + new commits targeting `main`                                            | `Current Head Review` | green only after a Codex/Claude attestation; neutral (never red) until reviewed |
| `pr-validation.yml`             | PR to `main`; the gate fails on drafts                                                     | `Pre-Merge Gate`      | formatting + full Playwright; optional Docker path                              |
| `post-merge-canary.yml`         | merged PR to `main` or manual dispatch                                                     | `app-canary`          | exact merged revision: the bank's ready check + the bank canary                 |
| `k8s-canary.yml`                | manual dispatch; merged PR if `kubernetes.enabled`                                         | `k8s-canary`          | the app in a kind cluster: rollout, the bank's ready check, the bank canary     |
| `terraform-validate.yml`        | PR touching `terraform/`, or manual dispatch                                               | `validate`            | advisory Terraform fmt + validate + TFLint; never blocks a merge                |
| `infra-scan.yml`                | PR touching `terraform/`, `k8s/` or a Dockerfile, or manual dispatch                       | `scan`                | advisory Trivy misconfiguration scan; report only, never fails on findings      |
| `security-scan.yml`             | PR touching `server.js`, `public/`, `web/` or `scripts/zap-summary.js`, or manual dispatch | `zap`                 | advisory OWASP ZAP passive baseline scan of the website; report only            |
| `main-validation.yml`           | push to `main` or manual dispatch                                                          | `full-regression`     | full regression in shared Docker runner                                         |
| `daily-regression.yml`          | daily at 05:17 UTC or manual dispatch                                                      | `daily-regression`    | scheduled full suite + artifact report, and the Python suite beside it          |
| `python-tests.yml`              | manual dispatch, or called by the daily regression; never on a PR                          | `python-tests`        | the Python suite (pytest) on a fresh bank on the runner; JUnit report uploaded  |
| `publish-playwright-runner.yml` | relevant files pushed to `main` or manual dispatch                                         | `publish-runner`      | builds/publishes GHCR Playwright runner                                         |
| `dependabot-auto-merge.yml`     | daily at 07:43 UTC, or manual dispatch (a dry run by default)                              | `carry`               | merges the two bots' PRs after their gates and, when needed, a real cluster     |
| `infra-updates.yml`             | Tuesday 06:37 UTC, or manual dispatch (a dry run by default)                               | `update`              | runs the infra updater and opens a `bot/infra-updates-*` PR with the bot token  |

Dependabot (`.github/dependabot.yml`) is not a workflow: GitHub runs it weekly against `terraform/` and `terraform-github/` and opens a `chore(deps)` PR when a provider has a release at least 7 days old. Those PRs pass through the same gates as any other, and `dependabot-auto-merge.yml` carries them through (since 2026-11-16): only Dependabot's PRs whose files are all under those two folders; Pre-Merge Gate and Terraform Validate must have passed on the head; a `terraform/` update must also pass the Kubernetes canary started on the bot's branch; then it squash-merges the checked commit (`--match-head-commit`) and starts Main Branch Validation and both canaries on `main` by dispatch, because a merge made with a workflow's own token starts no other workflow. It runs one cluster canary at a time: it waits for any canary already running before starting its own, watches the exact run it started, and starts no post-merge runs when a person's PR merged after the bots' merge (that merge's own runs cover `main`). It runs on `main` rather than on the PR because a Dependabot-triggered run gets a restricted token and only Dependabot's secrets (the canary needs the Docker Hub log-in). A bot update ships inside the next normal release. TFLint and Trivy are not local requirements; the two workflows download them at a pinned version and check them against a SHA256 written in the workflow. `k8s-canary.yml` checks kind the same way (`KIND_VERSION` + `KIND_SHA256`, bumped together).

`scripts/infra-versions.js` keeps those pins current and in line (since 2026-11-06). `npm run infra:check` fails when copies disagree (the two `TF_VERSION`s, the Playwright package vs `Dockerfile.e2e`, Node everywhere, the kind CLI vs the kind inside `tehcyx/kind`) or a SHA256 is not the one the tool publishes; `npm run infra:report` lists what is out of date; `npm run infra:update` moves each version with its checksum and partners, using only releases at least 7 days old, read from each tool's own source. It never edits `pr-validation.yml`, `@axe-core/playwright`, npm majors, GitHub Actions versions or ingress-nginx; it reports them. `tests/e2e/infra/infra-versions.spec.ts` checks the repository's pins agree on every PR, offline. It runs on the user's PC by hand or with the `/update-infra` skill, and, since 2026-11-16, weekly on GitHub in `infra-updates.yml`: that run holds Prettier (`INFRA_HOLD=prettier`, because a Prettier move re-formats the repo), and when something moved it pushes a `bot/infra-updates-<date>` branch and opens a PR labelled `infra-update` with the `INFRA_UPDATE_TOKEN` secret, a fine-grained token for this repo only (a PR opened with `GITHUB_TOKEN` would start no checks). `dependabot-auto-merge.yml` then carries that PR like Dependabot's, allowing only the updater's own files. The PC follows with `/recall`, which runs `scripts/local-sync.js`: a fast-forward pull of a clean `main` and the installs the pull calls for, never a commit or push.

### Workflow techniques

- Least-privilege `permissions`.
- Per-PR concurrency cancels stale validation and review runs.
- Review evidence binds to the exact head SHA, so every new commit requires a new review.
- Label remove/add retriggers the AI review gate.
- Canary concurrency is keyed by merged revision and does not cancel a previous merge's canary.
- Canary checks out the exact merge commit.
- Host and Docker runtime branches preserve equivalent canary checks.
- Artifacts retain logs, health evidence, and Playwright output.
- Main and daily validation resolve a shared Playwright runner image with a local build fallback.
- The runner publish workflow uses Buildx, GHCR, commit tags, and GitHub Actions cache.

## 9. AI Review Attestation

Script: `scripts/github/mark-ai-review.js`

Command:

```powershell
npm.cmd run review:ai:mark -- --pr <number> --reviewer <codex|claude>
```

Optional exact-SHA protection:

```powershell
npm.cmd run review:ai:mark -- --pr <number> --reviewer codex --head-sha <40-character-sha>
```

The script:

1. Reads PR metadata through `gh`.
2. Rejects PRs that do not target `main`.
3. Rejects a mismatched expected SHA.
4. Posts `AI-REVIEWED-SHA` and `AI-REVIEWER` evidence.
5. Refreshes the `ai-reviewed` label to rerun the gate.

### How the gate reports

`ai-review-gate.yml` is designed so `Current Head Review` is **never a red
failure for un-reviewed code**:

- It does **not** run on `opened`/`synchronize`, so a fresh PR shows no AI-review
  check (neutral) rather than a red ❌.
- `current-head-review` runs only when the `ai-reviewed` label is present and the
  head did not just change. It verifies a trusted, SHA-bound
  `AI-REVIEWED-SHA: <head>` + `AI-REVIEWER: (codex|claude)` comment, then turns
  **green**. Both Codex and Claude are accepted reviewers — neither is exclusive.
- `reset-on-new-commit` removes the `ai-reviewed` label on every new commit
  (`synchronize`), so a changed head returns to neutral (awaiting review) instead
  of failing. Re-review and re-mark the new head.

### Review the diff before you mark

The attestation must follow a real review, not a rubber-stamp. Run the
`/code-review` skill against the current PR head, resolve or explicitly accept
the findings, and only then run `review:ai:mark`. Never mark a SHA before the
named AI (Codex or Claude) reviewed that exact revision and findings were
resolved by human judgment.

Claude PR comments can be pulled into Obsidian with:

```powershell
npm.cmd run review:claude:pull -- --pr <number>
```

## 10. Skills Catalog

Codex skills live under `.agents/skills/`. Claude mirrors live under `.claude/skills/`.

| skill            | use                                                                          |
| ---------------- | ---------------------------------------------------------------------------- |
| `senior-leader`  | decompose mixed work into creation, recovery, reporting, and governance pods |
| `qa-run`         | run a named Playwright suite and report failures                             |
| `docker-runtime` | maintain Dockerfiles, Compose, runner dependencies, and CI portability       |
| `bug-report`     | confirm a defect and write local-only bug evidence                           |
| `incident-note`  | write an Obsidian incident/healing note                                      |
| `new-page`       | scaffold page object, profile, contract, and fixture wiring                  |
| `next-phase`     | advance the multi-agent orchestration roadmap                                |
| `snapshot`       | write cold-resume session state before handoff or stop                       |
| `docs`           | save the session: rewrite `obsidian-vault/STATUS.md` + archive a snapshot    |
| `recall`         | read `STATUS.md`, check it against live git/GitHub, report where to resume   |

Invocation examples:

```text
Use the senior-leader skill to plan <goal>.
Use the qa-run skill to run all tests.
Use the snapshot skill for <title>.
```

Claude slash/skill surfaces may use:

```text
/senior-leader <goal>
/qa-run all
/snapshot <title>
```

### Review skills (Claude Code built-ins)

These ship with the Claude Code harness (not repo skills under `.claude/skills/`)
and back the review-before-attest step in section 9:

| skill              | use                                                              |
| ------------------ | ---------------------------------------------------------------- |
| `/code-review`     | review the current diff for correctness + cleanup before marking |
| `/security-review` | security-focused review of the pending changes on the branch     |
| `/verify`          | run the app and confirm a change behaves as intended             |

## 11. Specialist Agent Catalog

Claude agent definitions live under `.claude/agents/`.

| agent                           | responsibility                                       | boundary                                  |
| ------------------------------- | ---------------------------------------------------- | ----------------------------------------- |
| `playwright-test-senior-leader` | pod planning, sequencing, risk, validation, closeout | coordinates; does not replace specialists |
| `playwright-test-planner`       | explores the app and writes plans under `specs/`     | plans only                                |
| `playwright-test-generator`     | turns a plan item into a generated Playwright spec   | writes tests from approved plan           |
| `playwright-test-diagnostician` | evidence-first RCA and HEAL/REPORT verdict           | read-only diagnosis                       |
| `playwright-test-healer`        | repairs test drift after a HEAL verdict              | fixes tests, not intentional app defects  |
| `playwright-test-reporter`      | writes local bug and Obsidian evidence after REPORT  | never opens external tickets              |

Routing:

```text
creation: senior leader -> planner -> generator
recovery: senior leader -> diagnostician -> healer
reporting: senior leader -> diagnostician -> reporter
mixed: senior leader -> ordered pods -> governance closeout
```

## 12. Validation Commands

```powershell
npm.cmd run format:check
npm.cmd run test:sanity
npm.cmd run test:contract
npm.cmd run test:canary
npm.cmd run test:e2e
npm.cmd run test:docker:smoke
npm.cmd run test:docker:e2e
```

Use relevant Playwright coverage whenever `public/`, `server.js`, `framework/`, or `tests/` changes.

For workflow YAML, use a locally available Actionlint binary or the already-cached image. Do not download a tool without approval.

```powershell
docker run --rm -v "${PWD}:/repo" -w /repo rhysd/actionlint:latest -color
```

## 13. Evidence And State

| evidence                       | location                                                |
| ------------------------------ | ------------------------------------------------------- |
| Playwright artifacts           | `.artifacts/`, `test-results/`                          |
| daily CI report                | uploaded GitHub artifact                                |
| canary health/runtime evidence | `.artifacts/` in post-merge run                         |
| local bug records              | `obsidian-vault/Reports/Bug Reports/`                   |
| incidents/healing              | `obsidian-vault/Reports/Incidents/`, `Reports/Healing/` |
| cross-agent handoffs           | `obsidian-vault/Inbox/Agents/`                          |
| cold-resume snapshots          | `obsidian-vault/Snapshots/`                             |
| long-term state                | `obsidian-vault/AGENT_MEMORY.md`                        |
| scoped acceptance/results      | `obsidian-vault/Tasks/`                                 |

Reports are generally local/generated and may be Git-ignored. Confirm tracking before staging.

## 14. Failure Recovery

### Playwright browser installation stalls

Resolved case (2026-06-27): Playwright 1.59's host browser installer stalled under Node 24, which is why host CI was temporarily pinned to Node 20. Upgrading to Playwright 1.61.1 (validated on Node 25) fixed it, and host CI now runs on Node 24. If a browser-install stall recurs after a future upgrade:

1. Inspect the live job with `gh pr checks` and `gh run view`.
2. Cancel only the stuck run with `gh run cancel <run-id>`.
3. Pin host CI to the last known-good Node major for the current dependency set.
4. Do not add a permanent Node-version guard.
5. Re-test a newer Node version only after a deliberate Playwright upgrade.

### AI review gate is not green yet

The gate stays neutral (no check) until a Codex **or** Claude review is attested
for the current head; it is never a red failure for un-reviewed code. To turn it
green:

1. Confirm the current PR head SHA.
2. Review that exact SHA.
3. Resolve findings.
4. Run `review:ai:mark`.
5. Refresh the PR page and wait for the retriggered check.

### Push to main is blocked

Create/push a feature branch and open a PR. Use `ALLOW_DIRECT_MAIN_PUSH=1` only for an approved emergency.

### Docker is unavailable

- If the relevant policy flag is `false`, continue with host validation.
- If Docker is required, stop and ask before changing policy.
- `PREPUSH_SKIP_DOCKER=1` skips only the local Docker build; full Playwright still runs.

### Post-merge canary fails

1. Download `post-merge-canary-<sha>`.
2. Check `canary-health.json`.
3. Host mode: inspect `canary-host.log`.
4. Docker mode: inspect container log and inspect JSON.
5. Reproduce with the bank canary: `npm.cmd run test:canary -- --retries=0`.
6. Record an incident note when investigation is substantive.

### Formatting fails on local Obsidian state

Files such as `.obsidian/app.json`, `appearance.json`, and `core-plugins.json` may change as the user operates Obsidian.

- Do not revert or format unrelated user changes.
- Do not stage them silently.
- Validate intended files directly when necessary.
- PR validation runs against committed repository state.

## 15. Local-Only Configuration

Do not stage or publish:

- Secrets or tokens.
- Personal paths or machine-specific settings.
- `.obsidian/graph.json` graph position/color state.
- Generated Reports unless the repository explicitly tracks the target.
- Unrelated Obsidian workspace/UI churn.

The local graph color groups currently distinguish Tasks, Reports, Snapshots, handoffs, Templates, docs, and agent definitions. They are intentionally ignored.

## 16. Rollback And Reversal

- Prefer a new revert PR over history rewriting.
- Never use `git reset --hard` or force push without explicit approval.
- Docker can be restored independently by changing one policy flag and validating both paths.
- A new commit invalidates the previous AI review evidence automatically.
- Cancel a stuck workflow run; do not delete evidence from earlier runs.

## 17. Copy-Paste AI Operating Prompt

```text
Read AGENTS.md, docs/ai-infrastructure-runbook.md, README.md,
obsidian-vault/AGENT_MEMORY.md, and the relevant task note.

Operate only inside this repository. Work on a feature branch. Preserve unrelated user changes.
Classify the request, use the matching skill/agent, implement the smallest coherent change, and update
README, shared memory, and the task/report when required. Run relevant validation and the tracked
pre-push gate. Open a PR into main, wait for PR Validation, review the exact current head with Codex
or Claude, mark the reviewed SHA, and merge only after user approval and green checks. Then verify
the post-merge canary and write a snapshot before handoff.

Do not install packages, change versions, enable Docker, alter Jenkins, expose secrets, run npm audit
fix, or bypass hooks without explicit approval.
```

## 18. Related Files

- `docs/pre-merge-review-and-canary.md`: detailed operator flow.
- `docs/kubernetes-canary-plan.md`: the Kubernetes canary's design.
- `docs/github-premerge-canary-plan.md`: design history and rollout decisions.
- `docs/claude-review-handoff.md`: pulling Claude review comments into Obsidian.
- `CLAUDE.md`: Claude review contract.
- `obsidian-vault/09 Infrastructure and CI Map.md`: architecture map.
- `obsidian-vault/10 Agent Roster.md`: canonical agent inventory.
- `obsidian-vault/Tasks/009 GitHub Pre-Merge Review and Canary.md`: scoped implementation record.
