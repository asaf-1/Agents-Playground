# Test Runner

A standalone web app. People sign in here, click a test flow, and it runs in the
pipeline. They get no GitHub account, no repository access, and no pipeline
access.

This is **not** part of the demo website in this repository. Different app,
different port, different UI, its own login. The demo website (`../server.js`) is
the thing being _tested_; this is the thing that _starts_ the tests.

```
   person  ──►  test runner (this app)  ──►  GitHub Actions  ──►  runs the specs
  (login)         holds the token            remote-test-runner     against a fresh
                                                                    copy of the site
```

Nothing here depends on your machine being on. Once this app is deployed, the
runs happen on GitHub's infrastructure.

## Run it locally

```bash
cd test-runner
node server.js
```

Open **http://127.0.0.1:4300**.

With no configuration you get the UI and the sign-up form, but starting a run is
refused with an explanation — it needs a GitHub token. That is deliberate: an
unconfigured checkout can never fire real CI runs by accident.

## What a colleague sees

- **Dashboard.** How recent runs went, and the suites as rows under four
  headings (Functional, Non-Functional, Performance (k6), AI Agents), each
  with what it checks, how many tests, about how long, and how it went last time.
- **Run.** Three levels: suites (one per test type, under the same four
  headings), pages (one spec file each) and single checks (one describe block
  each), with a search and two dropdowns (a type or a part of the bank, then
  one heading of the list). Run asks one question first: what runs, where, in
  which browser (none for a k6 load test), on how many machines, and about
  how long.
- **The run's own page.** Plan, the tests and the report as they happen; then
  which tests failed and why, read from the run's `remote-test-results`
  artifact; the files the run left; the console output one job at a time.
  Cancel while it runs, run again when it is done.
- **Addresses, and Running now.** Every screen and every run has its own
  address after a `#` (`#/dashboard`, `#/run`, `#/history`, `#/reports`,
  `#/triage`, `#/users`, `#/runs/<id>`), written by `public/app.js` and needing
  nothing from the server. A refresh, a new tab, a link or Back and Forward land
  on it; signed out, sign-in comes first and then the address; Sign out clears
  it. While a run is going, a Running now line under the tabs shows it on every
  other screen (at most three rows, then "+N more in History"), each with an
  Open link. Run, Reports, Triage and Users refresh the run list for it every
  5 seconds only while a run is going.
- **History.** Every run, searchable by flow or person, filtered by outcome.
- **Reports.** The last 1, 7 or 14 days as figures and charts: runs passed,
  tests run, average run time, a donut of how tests ended and one of why they
  failed, pass rate and tests per run, run time, and failures by flow. Filter by
  period, flow, person and outcome. Every chart is SVG drawn by `public/app.js`;
  no chart library.
- **Triage.** The tests that fail most, the flaky ones, and failures grouped by
  their error. Each failure gets a kind (FailureClassifier's names, from
  `src/triage.js`), where to look, and **similar known problems**: the
  retrieval half of RAG, a BM25 keyword search (`src/knowledge.js`) over the
  planted-bug notes and the failure kinds. No model writes anything. The page
  downloads as an HTML report grouped by kind, or as a CSV.

## Stub mode: a fake GitHub for tests and pictures

`TR_GITHUB_STUB=1` replaces GitHub with a fake that lives inside the process
(`src/github-stub.js`). Every request the runner makes still goes through the
real code in `src/github.js`; only the far end is pretend. A run started under
the stub moves from queued to finished on a clock and never reaches a pipeline.

It exists for two jobs: the runner's own browser tests (`npm run test:runner`
from the repository root), and recording the README's pictures
(`npm run media:record`). It is **off unless set**, Render does not set it, and
the header says "Stub" whenever it is on.

| Variable            | What it does                                                  |
| ------------------- | ------------------------------------------------------------- |
| `TR_GITHUB_STUB`    | `1` turns the fake on. No token is needed or used.            |
| `TR_STUB_STEP_MS`   | How long each stage of a pretend run takes (default 1500 ms). |
| `TR_STUB_SEED`      | `0` starts with an empty history instead of 21 sample runs.   |
| `TR_STUB_FAIL`      | Flow ids whose pretend runs fail, comma-separated.            |
| `TR_STUB_REPO_ROOT` | Where the catalog is read from (default: this repository).    |

A run whose reason contains `[stub:fail]` fails, `[stub:flaky]` passes with two
flaky tests, and `[stub:infra]` breaks before the tests, so a test can ask for
any outcome. The sample runs span two weeks with failures of several kinds, so
Reports and Triage have something to show.

## Configure it

Copy `.env.example` and fill it in, or set the variables however your host does.
The two that matter:

| Variable          | What it does                                                               |
| ----------------- | -------------------------------------------------------------------------- |
| `TR_GITHUB_TOKEN` | Fine-grained PAT, **one repo**, **Actions: read and write**, nothing else. |
| `TR_REPO`         | `owner/repo` holding the tests and the workflow.                           |

Everything else has a working default. Full list with comments in
`.env.example`.

## How people get accounts

Set `TR_SIGNUP_MODE`:

- **`invite`** (default) — there is a sign-up form, but it requires
  `TR_INVITE_CODE`. Hand the code to whoever should get in; change it to cut off
  anyone who has not registered yet. This is the sane setting for a team. Make
  the code at least 24 random characters — the runner reports a configuration
  error below that, because a guessed code on a fresh deployment is an admin
  account.
- **`open`** — anyone who can reach the page can create an account. Only use
  this if the page is already behind something else (VPN, company SSO proxy,
  private network).
- **`off`** — no sign-up form at all. You create accounts yourself.

The **first account created becomes admin** — counting accounts from `TR_USERS`
below, so a runner that already has an operator-declared admin does not hand
admin to the next person who signs up. Passwords are stored only as salted scrypt
hashes. Sessions are httpOnly, `SameSite=Strict` cookies.

Accounts live in `TR_USERS_FILE` (`./data/users.json` by default). In Docker,
mount a volume at `/app/data` or every redeploy wipes the accounts.

### Accounts with no disk (`TR_USERS`)

Some hosts have no persistent disk at all — Render's free tier replaces the
filesystem on every restart and redeploy. There, a file-only store means every
account disappears and the first person to sign up becomes admin again. Declare
the accounts in the environment instead:

```
TR_USERS=alice:admin:scrypt$16384$8$1$<salt>$<derived>
bob:scrypt$16384$8$1$<salt>$<derived>
```

- Entries are separated by newlines **or** commas; `#` lines are comments.
- `username:hash` or `username:role:hash`, role being `admin` or `user`
  (defaults to `user`). Give at least one entry `admin`, or nobody can manage
  accounts — the runner reports a configuration error if none does.
- Usernames follow the sign-in rule: 3–32 characters, letters, digits, dot,
  underscore, hyphen. An entry the login form could not accept is refused with a
  reason rather than becoming an account nobody can use.
- Generate an entry with the account tool, one per person:

  ```bash
  cd test-runner
  npm run password -- --username alice --role admin --generate
  ```

These accounts are **immutable from inside the app**: the UI marks them `env`,
and delete, role change and password reset all answer `409` telling you to change
`TR_USERS` and restart. They are never written to the user store file. Where a
name exists in both places, `TR_USERS` wins.

With `TR_USERS` set, an unwritable or missing user store costs you **self-signup
only** — those accounts sign in, start runs and administer normally.

## Where the flow list comes from

The runner does not read your repository. It fetches the flow catalog that the
pipeline commits (`scripts/test-runner/flow-catalog.json`) through the GitHub
API, and caches it for a minute.

That means **the list updates itself**: push a new spec, the `flow-catalog`
workflow regenerates the catalog, and the new flow shows up here on the next
load. Nobody edits a list.

For local development, point `TR_LOCAL_CATALOG` at the file on disk instead.

## Deploy it

It has no dependencies and no build step, so anywhere that runs a container
works:

```bash
docker build -t test-runner ./test-runner
docker run -d -p 4300:4300 \
  -e TR_GITHUB_TOKEN=... \
  -e TR_REPO=asaf-1/Agents-Playground \
  -e TR_INVITE_CODE=... \
  -e TR_SECURE_COOKIE=true \
  -v test-runner-data:/app/data \
  test-runner
```

Put it behind HTTPS and set `TR_SECURE_COOKIE=true`. Without HTTPS the session
cookie travels in the clear.

Login, sign-up and invite-code attempts are rate limited per client address, and
password hashing is bounded so a burst of anonymous attempts cannot starve the
process. Repeated failed sign-ins lock the **(account + address)** pair, never
the account alone, so no stranger can lock a colleague — or the only
administrator — out of their own runner. A far higher per-account threshold
catches a spray spread across many addresses, and it is applied only to attempts
that have already failed, so a correct password from an address that is not
itself locked always works.

Configuration problems are reported twice: signed-in users see a summary that
names the variable, and the value behind it (a path, a URL, how short the invite
code is) goes only to the server log and to administrators. If a reverse proxy you control terminates TLS in front of the runner,
set `TR_TRUST_PROXY=true` so those limits count the real client rather than the
proxy. Leave it unset otherwise — trusting `X-Forwarded-For` with no proxy in
front lets any caller pick their own rate-limit bucket.

## API

Same-origin JSON. The session is a cookie; the browser never handles a token.

| Method | Path                    | Auth | Purpose                                            |
| ------ | ----------------------- | ---- | -------------------------------------------------- |
| GET    | `/api/health`           | —    | Liveness, and whether the stub is on.              |
| GET    | `/api/session`          | —    | Who am I, and is sign-up available.                |
| POST   | `/api/signup`           | —    | Create an account and sign in.                     |
| POST   | `/api/login`            | —    | Sign in.                                           |
| POST   | `/api/logout`           | —    | Sign out.                                          |
| GET    | `/api/flows`            | user | The flow catalog plus dispatch state.              |
| POST   | `/api/runs`             | user | Start a run.                                       |
| GET    | `/api/runs`             | user | Recent runs.                                       |
| GET    | `/api/runs/:id`         | user | One run, with jobs and artifacts.                  |
| GET    | `/api/runs/:id/logs`    | user | Console output, one entry per job.                 |
| GET    | `/api/runs/:id/results` | user | Passed, failed and flaky counts, and the failures. |
| POST   | `/api/runs/:id/cancel`  | user | Cancel a run that is still going.                  |
| GET    | `/api/reports`          | user | Reports and Triage, for the filters given.         |
| GET    | `/api/reports/download` | user | The same as an HTML (`format=html`) or CSV file.   |

`/api/flows` needs a login too: flow entries name internal spec paths.

## What it deliberately does not do

- **No repository access for users.** They cannot read code, push, see secrets,
  or open the Actions tab. Only start a catalogued flow and read its status.
- **No token in the browser.** It is never sent to the client, echoed in a
  response, or logged.
- **No artifact proxying.** Downloading run artifacts needs GitHub auth, so the
  UI links to the run page rather than streaming files through this server.

## Known limits

- Sessions are in memory: restarting signs everyone out, and running more than
  one instance needs a shared session store.
- `workflow_dispatch` returns no run id, so the runner polls for the newest run
  created after dispatch. Under simultaneous dispatches of the same flow the
  reported run could be someone else's; the run page is authoritative.
- The account store is a JSON file. Fine for a team; not for thousands of users.
- `TR_USERS` is parsed on every request, so it is capped at 100 accounts. Past a
  handful of colleagues, use the file store on a real disk.
