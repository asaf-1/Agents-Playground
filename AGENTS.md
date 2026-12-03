# Repository Workflow

## Obsidian Task Flow

- The project vault lives in `obsidian-vault`.
- When the user points to a task note under `obsidian-vault/Tasks`, treat that note as the source of truth for scope, acceptance criteria, and validation.
- Prefer updating the task note `Result` section before finishing substantial implementation work.

## Validation Rules

- If changes touch `public/`, `server.js`, `framework/`, or `tests/`, run relevant Playwright coverage before finishing.
- Prefer the smallest relevant command first, then expand if needed.
- Report the exact validation command you ran and whether it passed.
- Before a push from a local clone, require the tracked pre-push gate to pass: full `npm run test:e2e`, plus the Docker build only when `pipeline.config.json -> preMerge.dockerEnabled` is `true`.
- For code intended for merge, require `PR Validation / Pre-Merge Gate` and `AI Review Gate / Current Head Review` to pass on the current PR head.
- The merge rule is: local validation passed, both PR checks are green, actionable review findings are resolved or accepted by human judgment, and the user approved the merge.
- After merge, verify `Post-Merge Canary` for the merged revision. Docker is controlled independently by `pipeline.config.json -> postMerge.dockerEnabled`.
- `main-validation.yml` and `daily-regression.yml` remain additional regression signals; they are not pre-merge gates.
- Jenkins remains present for historical/local use but is out of scope for the current GitHub-first merge and canary flow unless the user explicitly reopens it.
- For broader infrastructure or company-scale work, also follow `obsidian-vault/05 Enterprise Infrastructure Rules.md`.
- For multi-platform or multi-product work, also follow `obsidian-vault/05 Enterprise Infrastructure Rules.md` and keep scope explicit in the task note.

## Editing Rules

- Keep the demo local-only.
- Preserve existing `data-testid` hooks unless the task explicitly changes them.
- Keep the Obsidian vault content aligned with the current codebase when adding or changing product flows.
- For multi-platform or multi-product work, keep scope explicit in the task note and do not assume settings from one platform apply to another.
- Keep the project Obsidian vault project-specific only. Personal Codex usage notes and personal workflow guides should stay outside the vault.

## Documentation Rules

- When a change adds, removes, or renames a feature, page, agent, test category, skill, or workflow, update **both** `README.md` (root) and `obsidian-vault/AGENT_MEMORY.md` in the same change set. Memory-only updates are not enough — `README.md` is the public-facing entry point and must stay accurate.
- Bump the test count in `README.md` whenever the spec count changes (search for the current number, update both occurrences).
- A change is not "done" until README, memory, and the relevant vault note (`Tasks/`, `Reports/`, or `Snapshots/`) all reflect the new state.

## Session Continuity Rules

- Before stopping a long session, on token-cap risk, or before any cross-agent handoff, write a session snapshot via the `/snapshot <title>` skill. Snapshots live in `obsidian-vault/Snapshots/` and exist so the next agent can resume cold without the chat thread.
- `/docs` saves the session: it rewrites `obsidian-vault/STATUS.md` (the single "where we are now" file) and archives a dated copy in `Snapshots/`. `/recall` reads `STATUS.md` at the start of a session, checks it against live git and GitHub state, and reports where to resume. Prefer `/docs` over a bare `/snapshot`, because only `/docs` keeps `STATUS.md` current.
- A snapshot is not a replacement for `AGENT_MEMORY.md` updates — it is the point-in-time session-state layer on top of long-term project memory. See `obsidian-vault/Snapshots/README.md` for the layering.

## Automation Rules

- Automation runs must stay inside this repository only.
- A version check ("check version", "what needs update") covers only the repo's pins (`npm run infra:report`) and the PC's work tools, each by its own winget id (`winget list --id <id> --exact`): `Hashicorp.Terraform`, `Kubernetes.kind`, `GrafanaLabs.k6`, `Python.Python.3.12`, `GitHub.cli`, `Git.Git`, `OpenJS.NodeJS.LTS`, `Derailed.k9s`. Never a bare `winget upgrade` or `winget list`, and never games, launchers, other apps, Windows, .NET runtimes, drivers or WSL.
- Do not inspect, modify, validate, or report on any other repository or folder unless the user explicitly asks for it.
- Treat the scheduled daily automation as the daily regression run for this repository.
- For the daily regression run, default to reading the key Markdown context files, running the full project test suite, and writing a report.
- For the daily regression run, do not modify product code unless a task note explicitly requests a code change.
- The default full-suite validation command for this repo is `npm run test:e2e`.
- Write daily automation reports under `obsidian-vault/Reports/`.
