# The remote test runner

[← Back to the README](../../README.md)

<p align="center">
  <img src="../assets/runner.gif" alt="The test runner: signing in, picking a suite, confirming, watching the run and reading which tests failed" width="900" />
</p>
<p align="center">
  <sub>Recorded with the runner's stub mode, so these runs are pretend; the screens are the real ones.</sub>
</p>

The problem it solves: someone needs to run your test suite, and giving them
repository access is the wrong answer.

They get a username and a password on a separate web app. The app holds one
fine-grained GitHub token server-side and dispatches
`.github/workflows/remote-test-runner.yml` on their behalf. They never see the
repository, the pipeline, or the token — and it works with your machine switched
off.

```mermaid
flowchart LR
  colleague["Colleague<br/>user + password"] --> runner["Test runner app<br/>one token, server-side"]
  runner --> gha["GitHub Actions<br/>your pipeline"]
  gha --> tests["274 flows / 730 tests"]
```

<p align="center">
  <img src="../assets/test-runner-dashboard.png" alt="The test runner's dashboard: run counts, and the suites under their headings, with how each went last time" width="900" />
</p>

- **Pick what to run, in plain words.** Three levels: **suites** for the usual
  runs, one per test type the way a QA team names them (Smoke, Sanity,
  Regression, API, End-to-End, Seeded Defect…) under four headings:
  Functional, Non-Functional, Performance (k6) and AI Agents; **pages** for one
  screen or API area of the site; and **single checks** for one block of
  tests. All three are lists of rows under headings. Each
  has a sentence on what it checks — read from the comment at the top of its
  spec — how many tests it holds, about how long it takes, and how it went last
  time. Search narrows any level and says where else a word turns up.
- **Two dropdowns, for a long list.** Next to the search: the first picks a
  **type** (E2E screens, UI-only, API, Planted faults, Python, Visual,
  Accessibility, Smoke & sanity, Infra, AI agents, Load (k6), Unit) or, on
  pages and single checks, a **part of the bank** (Back office, Cards, Shop &
  orders, Sign-in & security…); the second picks one **heading** of the list
  (Bank screens, Bank API…) and offers only the headings left after the
  first. Each choice shows its count, the counter says "3 of 132 pages", and
  **Clear filters** brings the whole level back when nothing is left.
  UI-only comes from the tests' own `@ui-only` tag, which the catalog
  carries, so a new UI-only spec joins by itself.
- **One question before it starts.** What runs, where, in which browser, on how
  many machines, and about how long, with a box for why.
- **Watch it go.** The run's own page shows Plan, the tests and the report as
  they happen, then which tests failed and the assertion that failed them, the
  files the run left, and the console output one job at a time, with each
  test's `[RESULT]` block under its line. Cancel it while it runs; run it again
  when it is done.
- **Leave it and come back.** Every screen and every run has its own address
  (`#/history`, `#/reports`, `#/runs/<id>`…), so a refresh, a new tab, a
  shared link or the browser's Back and Forward land on the same screen; a
  signed-out visitor signs in and lands there too. While a run is going, a
  **Running now** line under the tabs names it on every other screen, with how
  long it has been going and an **Open** link back to its page.
- **Python too.** The Python suite's tests sit under Functional, each right
  after its TypeScript twin, with a small Python icon: **Python API Test**
  after API Test, **Python End-to-End (E2E) Test** after End-to-End. A new
  file in `tests/python/` joins its suite by its name (`_api.py` goes to
  API), and a run sets Python up on the GitHub machine by itself. See
  [UI-only and Python tests](ui-only-and-python-tests.md).
- **Load tests too.** The six k6 stages (Baseline, Load, Stress, Spike, Soak,
  Breakpoint) run on a GitHub machine against a fresh bank started there,
  never a deployed host; a Render address is refused before anything starts.
  The run's `[RESULT]` block, with its speed and its money check, is in the
  run's summary. See [load tests](load-tests.md).
- **History you can search.** By flow or by person, filtered by outcome. A
  pipeline that broke before the tests ran is shown apart from a test failure.
- **Tested against a fake GitHub.** `TR_GITHUB_STUB=1` swaps GitHub for a stub
  inside the runner, so its own 70 tests (`npm run test:runner`, or
  `npm run test:runner:headed` to watch them in Chrome) can
  press Run as often as they like without starting a single real pipeline. Off
  unless set, and the header says so when it is on.
- **Self-updating.** `flow-catalog.yml` regenerates the catalog on every push, so
  a new spec appears in the runner without anyone touching the runner.
- **Zero npm dependencies.** CommonJS and `node:` builtins only, no build step;
  it wears Playground Bank's own fonts and colours.

<p align="center">
  <img src="../assets/runner-run-page.png" alt="A run's own page: Plan done, the tests failed on one of two machines, and the two failing tests named with their assertion" width="900" />
</p>

## Reports and Triage

<p align="center">
  <img src="../assets/runner-reports.gif" alt="The Reports tab's charts, a flow filter, then the Triage tab with a failing test opened to its similar known problems" width="900" />
</p>

Two tabs that read the last 1, 7 or 14 days of runs and need no database. The
run list and each run's results file are read on request, and a finished run's
results are cached. GitHub keeps a results file for 14 days, which is why 14 is
the longest period.

- **Reports.** Runs passed, tests run and average run time; a donut of how every
  test ended and one of why tests failed; the pass rate and the tests of each
  run; how long runs took; failures by flow. Filters for period, flow, person
  and outcome apply to every chart. The charts are SVG drawn by the page itself,
  with no chart library: the runner has no dependencies, and its CSP allows
  scripts from its own origin only.
- **Triage.** The tests that fail most, the flaky ones, and failures with the
  same error grouped into one line. Each failure gets a **kind**, named exactly
  as the framework's `FailureClassifier` names it (`api-server-error`,
  `ui-missing-locator`, `permissions-or-rbac`…), read from the error message by
  ordered rules, and a line on where to look.
- **Similar known problems (RAG, retrieval only).** For each failing test, the
  three notes most likely to explain it, chosen from the 44 planted bugs (built
  from `bank/practice.js` by `npm run knowledge:build`) and the failure kinds. The
  ranking is BM25, the classic search-engine formula, in plain JavaScript: no
  embeddings, no model, and nothing leaves the server. An eval in the runner's
  tests searches with every planted-bug test title, minus the bug's name, and
  checks the right bug comes back: **33 of 35 first, 34 in the top three**.
- **Download.** An HTML report — a summary and donut, then one section per kind
  of failure with its tests, errors and similar known problems — that opens in
  any browser and prints to PDF. Or a CSV, one row per failed or flaky test,
  with cells guarded against spreadsheet formulas.

<p align="center">
  <img src="../assets/runner-triage.png" alt="The Triage tab: a failing test opened to its error, where to look, and three similar known problems with their scores" width="900" />
</p>

```bash
npm run flows:list                        # every flow, with its id
npm run test:flow -- --flow group-sanity  # run one locally
npm run test:remote -- --flow group-sanity
npm run test:runner                       # the runner's own tests, stubbed
npm run test:runner:headed                # the same, in a Chrome window
npm run knowledge:build                   # refresh the Triage notes from bank/practice.js
```

`Sanity Test` is the label a colleague reads; `sanity` is its short name;
`group-sanity` is the id the CLI and the workflow take. Ids are stable —
names are not.

Full setup — token scope, accounts, deployment: **[`docs/remote-test-runner.md`](../remote-test-runner.md)**
and **[`test-runner/README.md`](../../test-runner/README.md)**.
