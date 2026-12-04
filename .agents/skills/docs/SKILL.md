---
name: docs
description: Save where this session got to, so the next session can pick it up cold. Rewrites obsidian-vault/STATUS.md (the single "latest status" file that /recall reads) and archives a dated copy in obsidian-vault/Snapshots/. Use when the user says "docs", "save status", "write it down", "we're stopping", or before a long pause, a risky operation, or a Claude/Codex handoff.
allowed-tools: Read Write Edit Bash Glob Grep
---

Save the session status. User passed: $ARGUMENTS (optional title or focus).

All paths are relative to the repository root. Do not hard-code an absolute path.

**Only here, and only when the user runs `/docs`.** `obsidian-vault/STATUS.md`,
`obsidian-vault/Snapshots/` and the agent's private memory are written only
during a `/docs` run the user started. Never update them during other work,
whatever the reason: a lasting preference or a changed fact waits for the next
`/docs`. The user set this rule on 2026-10-05.

**HARD RULE: a `/docs` run documents everything the session did, all of it,
in this one run.** Asaf, 2026-12-04: "I want when u use docs skill idiot u
docs everything we did u dont do that mnistake again", "when u doc u doc alll
not waiting to part this or part that", "i wont accept this shit of
outdating and multiple pushes anymore". That day a repository rename was
planned as "step 6, the name in the docs, after the push": `/docs` ran twice
and still left Obsidian, the README's links, `CLAUDE.md` and the docs on the
old name, so the push had to be stopped and a second round of edits made.

- **Every doc, every run:** the README, `docs/`, every Obsidian note (`00
Home.md`, the project notes, `AGENT_MEMORY.md`), `CLAUDE.md`, `AGENTS.md`,
  the skills, `package.json`'s description, GitHub's About box
  (`terraform-github/main.tf`), the private plans and glossary. A
  runbook in `md/runbooks/` is the one exception (written once, never edited):
  name what it still says, so he can decide.
- **No part is left for later.** Never "after the push", "step 6", "next
  `/docs`" or "a cosmetic pass". If the session changed a name, a path, a
  count or a fact, every place that states it is fixed now; a sweep with
  `git grep` (and `md/`) proves nothing is left.
- **One push carries it all.** The docs are finished before the push, so one
  push and one PR hold the work and its docs together. Two pushes where one
  would do is the mistake this rule exists to stop.
- **Editor errors get fixed, not explained.** If VS Code's Problems panel
  shows type-check errors (for example a folder missing from
  `tsconfig.json`), fix the cause in the same run and prove it with
  `npx tsc --noEmit` and the Problems panel at 0.

## 0. Stop every process this session started, before writing anything

The user's rule, 2026-11-17: "every docs skill activate you clear all process
u created this session before u even write anything", and "make sure u only
touch what u made". Windows does not stop a program's children when it
closes, so a watcher or a server left running outlives the session: a
`tail -f | grep` watcher from 2026-11-16 later made the Git installer refuse
to update.

Two steps, kept as simple as possible (the user, 2026-11-17: "u do dynamic
check to see what process u activate this session then u clear only those"):

1. **Check:** `node scripts/clear-leftovers.js --dry-run`. It finds, by itself,
   every process this session started (everything below this session's
   `claude.exe`, except Claude Code's own helpers), plus old leftovers of mine
   from earlier sessions that carry Claude's temp folder in their command line
   (like the 2026-11-16 `tail`), and lists them; it stops nothing.
2. **Clear only those:** `node scripts/clear-leftovers.js`. It stops what the
   check listed and says what it stopped. It touches nothing else: not VS
   Code or its terminals, not Codex, not the user's own programs.

An agent that is not Claude Code (Codex) has no `claude.exe` above it, so the
script finds nothing of its session: stop your own processes by hand. If this
session also built the local cluster, take it down too
(`npm run k8s:tf:down`). Put what was stopped (or "nothing was running") in
the report, then go on to step 1.

## 1. Gather the facts (parallel)

- `git rev-parse --abbrev-ref HEAD`
- `git log -5 --oneline`
- `git status --short`
- `git log --oneline origin/main..HEAD` (local commits not on main yet)
- `gh pr list --state open --json number,title,headRefName` (skip quietly if `gh` fails)
- Read the current `obsidian-vault/STATUS.md` if it exists: carry forward anything
  still true, drop what this session finished.

The session itself is the main source: what was asked, what was built, what was
decided and why, and what the user still has to decide. Git only confirms it.

## 2. Rewrite `obsidian-vault/STATUS.md`

Overwrite the whole file. It always describes **now**, never history. Use exactly
these sections:

```markdown
---
type: status
updated: <YYYY-MM-DD HH:MM local>
agent: Claude | Codex
---

# Status

**Updated:** <date time> · **Branch:** `<branch>` · **Last commit:** `<sha> <subject>`

## Where we are

Two or three sentences: the goal being worked on and how far it got.

## Done this session

- <what was finished, with file paths>

## In flight

- Uncommitted or unpushed work, and what state it is in. "Nothing" is a valid answer.

## Decisions (and why)

- <decision> — <why>. Only ones not already recorded in code or AGENT_MEMORY.md.

## Next step

> The single concrete action to resume with: file, command, or question.

## Waiting on the user

- Approvals or choices still open (push, merge, design calls). Empty if none.

## Watch out

- Traps the next session could fall into: things that look wrong but are
  deliberate, gotchas found, rules the user set this session.
```

Quality bar:

- **Next step** is one action someone can start without reading the chat. Vague
  entries ("continue the work") defeat the purpose.
- **When a plan is open, the Next step names its next part**, after any push
  or approval still pending: "push, then Part 1 of `md/plans/<plan>.md`", so
  `/recall` knows what follows (Asaf, 2026-11-19: "every docs if u know what
  the plan u add it"; that day the Next step said only "push").
- Write in plain English, briefly. Link files as repo-relative paths.
- Never record secrets, tokens, or passwords.
- Never describe the app's deliberate bugs as things to fix.

## 3. Archive a dated copy

Write the same content to `obsidian-vault/Snapshots/YYYY-MM-DD-HHMM-<slug>.md`
(slug from $ARGUMENTS or the goal, lower-case, hyphenated), with the frontmatter
`type: snapshot`.

Snapshots and `STATUS.md` are private. They are gitignored, stay on the machine
that wrote them, and must not be linked from tracked notes such as
`obsidian-vault/00 Home.md`.

## 4. README and feature pages, when needed

The user's rule, 2026-11-13: "the skill should in side /docs to update readme
when nessery". If the session changed something a visitor to the repository
sees or counts, update it here, in the same run:

**The README changes only here** (Asaf, 2026-11-19: "yes readme on when
docs"). A build, a fix or a plan part never edits `README.md`, even for its
own new feature or command; it leaves the README for this step, and this
step adds what the session built.

**So do every other doc** (the same day: "obsidian home and all the other
docs they only get update during docs u never write them after u finish a
task, some time i do few task then push"): `docs/`, the Obsidian notes
(`00 Home.md` and the rest), `CLAUDE.md`, `AGENTS.md`, the private runbooks
and glossary. A task changes code, tests and scripts only; this run brings
every doc up to what all the tasks since the last `/docs` built, in one go.

**And only for a major thing** (the same day: "it doesnt need to update read
me all the time ... only when is major thing; for test fix he dont need to
add anything"): a new feature, a new command, or something a visitor used
that is gone. A fix, a test fix, a refactor or a docs change leaves the
README alone, its counts included. When a major thing does change it, its
counts are refreshed in the same edit. The check of every README-linked doc
below still runs on every run.

- **`README.md`:** the counts (the test badge and `npm test` line, faults,
  flows), each new command in the Commands table, and each new big feature as
  one line in "What's in it" plus a short section that links to its page. The
  README is the front page and stays short: the detail goes in
  `docs/features/`.
- **`docs/features/<feature>.md`:** the feature as a visitor wants it (what it
  does, how to try it, what it never does), new or updated. Add a new page to
  the README's Documentation table.
- **Nothing a visitor sees changed** (notes, refactors, private `md/` work):
  skip the updates above, and say "README: no change needed" in the report.
  The check below still runs.
- Never link private files (`md/`, `STATUS.md`, `Snapshots/`, the glossary)
  from these.

**Every run: check every doc the README links to** (Asaf, 2026-11-19: "make
sure after this that docs go oover all the other docs in read me like the
test runner and check all is in par with new changes", then "i told u /docs
should cehck readmelinks ofc"). That day the test runner's page still said
"144 flows / 459 tests" and "25 of 25", which nobody had touched.

- List the README's links: `grep -o -E "\]\((docs/[^)#]+|[A-Za-z_./-]+\.md)" README.md`.
- In each one, and in the README itself, look for the session's moved or
  renamed paths and for counts (tests, flows, faults, notes, the runner's
  tests, eval scores, Node version). Take each number from its live source
  (`npm run flows:check`, the run's own output, the workflows), never from
  memory, and fix what is stale.
- A dated record of a past run stays as history. Skip `CHANGELOG.md`
  (history) and `docs/test-cases.md` (run `npm run docs:tests` instead).
- In the report: what was fixed, what was already right, what was not
  checked.

## 5. Long-term memory

If the session changed something durable about the project (a new workflow, a
new skill, a policy flag flipped, a feature shipped), update the `Current State`
section of `obsidian-vault/AGENT_MEMORY.md` with one dated bullet. Session
progress alone does not belong there; STATUS.md holds it.

## 6. Keep agent memory in step with Obsidian

Obsidian is the shared memory every agent reads; an agent's private memory
(Claude's auto-memory, if present) holds how this user likes to work. Keep them
consistent:

- **Save every piece of feedback the user gave this session**, the whole
  session and not only its last messages. The user's rule, 2026-10-26: "every
  doc please also document every feedback u got from me this session so u wont
  forget". Each correction, rule ("always", "never", "from now on") or
  approach the user confirmed goes into a `feedback` memory file with the
  user's words, **Why:** and **How to apply:**. Update the file that already
  covers it, or write a new one and add its line to the memory index
  (`MEMORY.md`). List each under **Watch out** in STATUS.md too.
- If a saved agent memory contradicts what Obsidian now says, fix the stale one.
- Agents without a private memory (Codex) skip this step; STATUS.md and
  AGENT_MEMORY.md carry everything they need.

## 7. Sweep for stale paths

The user's rule, 2026-10-26: files get moved and renamed (that day `md/` was
split into `plans/`, `runbooks/`, `guides/` and `miscellaneous/`), and the
pointers to the old place go stale without anyone noticing. Before reporting:

- List every path this session moved, renamed or deleted: `git status`, plus
  any moves inside the gitignored `md/`.
- Search for the old paths in tracked files, `md/`, the private glossary,
  `obsidian-vault/` and the agent's memory, and point them at the new place.
  `obsidian-vault/Snapshots/` is history: leave it alone.
- A pointer that tells the reader to open a file that no longer exists anywhere
  is removed. A session-log line that only records past work stays as history.
- In moved files, check relative Markdown links (`](../…)`) still resolve.
- Run Prettier on what changed.

## 8. Report

Tell the user, in two or three lines: the path written, the **Next step** line,
the README and feature pages updated (or "README: no change needed"), the
feedback memories saved, the stale paths fixed, and anything waiting on them.
Do not commit or push; that is the user's call.
