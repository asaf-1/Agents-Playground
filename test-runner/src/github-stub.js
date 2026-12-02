// A GitHub that lives inside this process.
//
// Switched on by TR_GITHUB_STUB=1 and never on by default. It exists for two
// jobs: the runner's own Playwright tests, and recording screenshots for the
// README. In both, a real dispatch would be the wrong thing - thirty pipeline
// runs for one check of a button, each one minutes long, each one real.
//
// github.js keeps every line of its real code: the stub sits below it, where
// fetch() would be, and answers the handful of GitHub API calls this app makes
// with the shapes GitHub answers them in. Nothing here touches the network.
//
// A run started here is time-driven rather than timer-driven: its state is a
// pure function of how long ago it was dispatched and TR_STUB_STEP_MS, so a
// snapshot is the same whoever asks and nothing has to be scheduled or torn
// down. Five steps take a run from queued to completed:
//
//   step 0  queued            Plan waiting
//   step 1  in progress       Plan running
//   step 2                    Plan done, shards running
//   step 4                    shards done, Report running
//   step 5  completed         Report done, artifacts up
//
// The reason a colleague types steers the outcome, so a test can ask for any
// of them: "[stub:fail]" makes two tests fail in shard 1, "[stub:infra]" makes
// Plan break before any test runs, anything else passes. Cancelling freezes the
// run at the moment of the cancel, as GitHub does.

// Files and paths, and this app's settings.
const fs = require("node:fs");
const path = require("node:path");
const { config } = require("./config.js");

// What the stub pretends to be: GitHub's API address, the workflow's name, the
// token's owner, the results artifact's name, and what a requester's name may
// look like.
const API_ROOT = "https://api.github.com";
const WORKFLOW_NAME = "Remote Test Runner";
const TOKEN_OWNER = "stub-token-owner";
const RESULTS_ARTIFACT = "remote-test-results";
const REQUESTED_BY_SHAPE = /^[A-Za-z0-9._-]{1,48}$/;

// Where the run stands after this many steps.
const STEP_PLAN_STARTS = 1;
const STEP_SHARDS_START = 2;
const STEP_REPORT_STARTS = 4;
const STEP_DONE = 5;

// How many of a failing run's tests fail. Two: one would read as a fluke.
const FAILING_TESTS = 2;
// results.json lists every test; a 444-test regression is a few hundred
// kilobytes, which is what the real artifact weighs too.
const MAX_RESULT_TESTS = 1000;

// Seeded history, so a fresh stub has a dashboard worth looking at. Ages are
// relative to the moment the stub is first asked anything.
const SEEDS = [
  {
    flow: "group-sanity",
    who: "maya",
    ago: 11 * 60,
    seconds: 81,
    scenario: "pass",
  },
  {
    flow: "group-regression",
    who: "sam",
    ago: 47 * 60,
    seconds: 372,
    scenario: "fail",
  },
  {
    flow: "spec-app-react-bank-cards",
    who: "maya",
    ago: 75 * 60,
    seconds: 100,
    scenario: "pass",
  },
  {
    flow: "group-api",
    who: "alex",
    ago: 2 * 3600,
    seconds: 40,
    scenario: "cancel",
  },
  {
    flow: "group-sanity",
    who: "sam",
    ago: 3 * 3600,
    seconds: 25,
    scenario: "infra",
  },
  {
    flow: "group-functional",
    who: "maya",
    ago: 5 * 3600,
    seconds: 95,
    scenario: "pass",
  },
  {
    flow: "group-sanity",
    who: "alex",
    ago: 26 * 3600,
    seconds: 78,
    scenario: "pass",
  },
  // Older than a day: the two weeks the Reports and Triage tabs read. `fail`,
  // `flaky` and `skip` say how many tests ended each way. None of these flows
  // is run more recently above, except where the newer run is the one the
  // picker shows (group-functional passed, group-api cancelled).
  {
    flow: "group-e2e",
    who: "maya",
    ago: 1.5 * 86400,
    seconds: 300,
    scenario: "fail",
    fail: 3,
    flaky: 1,
    skip: 2,
  },
  {
    flow: "spec-app-bank-money-bugs",
    who: "sam",
    ago: 2 * 86400,
    seconds: 90,
    scenario: "fail",
    fail: 2,
  },
  {
    flow: "group-regression",
    who: "alex",
    ago: 2.5 * 86400,
    seconds: 380,
    scenario: "pass",
    flaky: 2,
    skip: 2,
  },
  {
    flow: "group-agents",
    who: "maya",
    ago: 3 * 86400,
    seconds: 120,
    scenario: "fail",
    fail: 2,
    flaky: 1,
  },
  {
    flow: "spec-app-api-bank-trading",
    who: "sam",
    ago: 4 * 86400,
    seconds: 70,
    scenario: "pass",
    flaky: 1,
  },
  {
    flow: "group-e2e",
    who: "alex",
    ago: 5 * 86400,
    seconds: 310,
    scenario: "fail",
    fail: 2,
    flaky: 1,
    skip: 2,
  },
  {
    flow: "spec-scenarios-rbac",
    who: "maya",
    ago: 6 * 86400,
    seconds: 60,
    scenario: "fail",
    fail: 1,
  },
  {
    flow: "group-sanity",
    who: "sam",
    ago: 7 * 86400,
    seconds: 80,
    scenario: "pass",
  },
  {
    flow: "group-regression",
    who: "maya",
    ago: 8 * 86400,
    seconds: 400,
    scenario: "fail",
    fail: 4,
    flaky: 2,
    skip: 2,
  },
  {
    flow: "spec-app-react-bank-money",
    who: "alex",
    ago: 9 * 86400,
    seconds: 95,
    scenario: "pass",
    flaky: 1,
  },
  {
    flow: "group-e2e",
    who: "sam",
    ago: 10 * 86400,
    seconds: 305,
    scenario: "fail",
    fail: 2,
    skip: 2,
  },
  {
    flow: "group-sanity",
    who: "alex",
    ago: 11 * 86400,
    seconds: 30,
    scenario: "infra",
  },
  {
    flow: "spec-app-bank-money-bugs",
    who: "maya",
    ago: 12 * 86400,
    seconds: 88,
    scenario: "pass",
  },
  {
    flow: "group-regression",
    who: "sam",
    ago: 13 * 86400,
    seconds: 390,
    scenario: "fail",
    fail: 3,
    flaky: 2,
    skip: 2,
  },
];

// Used only when the checkout has no catalog to serve: enough to sign in, pick
// something and watch it run, which is all a stub without a repository needs.
const BUILT_IN_CATALOG = {
  schemaVersion: 1,
  discovery: "stub",
  totals: {
    flows: 4,
    specFiles: 2,
    e2eTests: 12,
    visualTests: 0,
    unitTestFiles: 0,
  },
  flows: [
    {
      id: "group-sanity",
      kind: "group",
      name: "sanity:smoke",
      description: "home, orders, product; one browser pass, a few seconds",
      area: "groups",
      runner: "playwright",
      specs: ["tests/e2e/sanity/sanity-smoke.spec.ts"],
      grep: null,
      path: null,
      testCount: 1,
      maxShards: 1,
      needsApp: true,
      tags: ["fast", "smoke"],
    },
    {
      id: "group-regression",
      kind: "group",
      name: "regression:full",
      description:
        "every Playwright test under tests/e2e; minutes, even across 8 shards",
      area: "groups",
      runner: "playwright",
      specs: [],
      grep: null,
      path: null,
      testCount: 12,
      maxShards: 8,
      needsApp: true,
      tags: ["slow", "regression"],
    },
    {
      id: "spec-app-react-orders",
      kind: "spec",
      name: "app:react-orders",
      description:
        "7 checks in tests/e2e/app/react-orders.spec.ts; under a minute",
      summary:
        "The orders screen of the React app: list, filters and the refresh button.",
      area: "app",
      runner: "playwright",
      specs: ["tests/e2e/app/react-orders.spec.ts"],
      grep: null,
      path: "tests/e2e/app/react-orders.spec.ts",
      testCount: 7,
      maxShards: 1,
      needsApp: true,
      tags: ["app"],
    },
    {
      id: "suite-app-react-orders-orders-page",
      kind: "suite",
      name: "app:react-orders > orders-page",
      description: '5 checks in "Orders page"; under a minute',
      title: "Orders page",
      area: "app",
      runner: "playwright",
      specs: ["tests/e2e/app/react-orders.spec.ts"],
      grep: "Orders page",
      path: "tests/e2e/app/react-orders.spec.ts",
      testCount: 5,
      maxShards: 1,
      needsApp: true,
      tags: ["app"],
    },
  ],
};

// The built-in environment list: the pipeline's own build only.
const BUILT_IN_PIPELINE_CONFIG = {
  environments: {
    schemaVersion: 1,
    default: "pipeline",
    entries: [
      {
        name: "pipeline",
        label: "Pipeline build (this run)",
        description:
          "The run builds the app from the checked-out commit and serves it itself. No deployed host is involved.",
        baseURL: null,
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  seeded: false,
  runs: new Map(), // id -> record
  nextNumber: 1,
  // Eleven digits, like GitHub's, so requireRunId's shape check still passes
  // and nothing downstream has to know the run is pretend.
  nextId: 90_000_000_001,
};

// The time now, in milliseconds.
function nowMs() {
  return Date.now();
}

// ---------------------------------------------------------------------------
// Repository files
// ---------------------------------------------------------------------------

function readRepoFile(relativePath) {
  // A file in the stub's repository checkout, or null.
  const cfg = config();
  const absolute = path.join(cfg.stubRepoRoot, ...relativePath.split("/"));

  try {
    return fs.readFileSync(absolute, "utf8");
  } catch {
    return null;
  }
}

// The flow catalog: the checkout's copy, or the built-in one.
function catalogText() {
  const cfg = config();

  return (
    readRepoFile(cfg.catalogPath) ||
    `${JSON.stringify(BUILT_IN_CATALOG, null, 2)}\n`
  );
}

// pipeline.config.json: the checkout's copy, or the built-in one.
function pipelineConfigText() {
  const cfg = config();

  return (
    readRepoFile(cfg.pipelineConfigPath) ||
    `${JSON.stringify(BUILT_IN_PIPELINE_CONFIG, null, 2)}\n`
  );
}

// The catalog's flows; an unreadable catalog falls back to the built-in flows.
function catalogFlows() {
  try {
    const parsed = JSON.parse(catalogText());

    return Array.isArray(parsed.flows) ? parsed.flows : [];
  } catch {
    return BUILT_IN_CATALOG.flows;
  }
}

// One flow, by its id.
function findFlow(flowId) {
  return catalogFlows().find((flow) => flow && flow.id === flowId) || null;
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

function scenarioFor(reason, flowId) {
  // [stub:fail], [stub:infra] or [stub:flaky] in the reason, or a flow named in
  // TR_STUB_FAIL, decides how the run ends.
  const text = typeof reason === "string" ? reason.toLowerCase() : "";

  if (text.includes("[stub:fail]")) return "fail";
  if (text.includes("[stub:infra]")) return "infra";
  if (text.includes("[stub:flaky]")) return "flaky";
  if (config().stubFailFlows.includes(flowId)) return "fail";

  return "pass";
}

// The spec files a flow covers, from the catalog: the flow's own file, or for
// a suite, every page under the folders it names. A stub run's tests carry
// these names, so its failures point at files that exist.
function filesOf(flow) {
  // A spec flow is its own file.
  if (!flow) return [];
  if (typeof flow.path === "string" && flow.path) return [flow.path];

  // A group's files: every spec flow under its roots (all of them when it has
  // none).
  const roots = Array.isArray(flow.specs) ? flow.specs : [];

  return catalogFlows()
    .filter(
      (candidate) =>
        candidate &&
        candidate.kind === "spec" &&
        typeof candidate.path === "string" &&
        (roots.length === 0 ||
          roots.some((root) => specFilterPicks(root, candidate.path))),
    )
    .map((candidate) => candidate.path);
}

// Whether a suite's spec filter picks this file: a file, a folder, or the
// start of file names in one folder ("tests/e2e/app/api-"). A copy of
// scripts/test-runner/catalog.js specFilterPicks, because this app ships on
// its own; tests/e2e/infra/runner-suites.spec.ts checks the two agree.
function specFilterPicks(filter, specPath) {
  const wanted = String(filter).replace(/\\/g, "/").replace(/\/$/, "");
  const file = String(specPath).replace(/\\/g, "/");
  if (file === wanted || file.startsWith(`${wanted}/`)) return true;
  const folder = wanted.slice(0, wanted.lastIndexOf("/") + 1);
  return file.startsWith(wanted) && !file.slice(folder.length).includes("/");
}

// The describe titles inside a spec file, from the catalog's single checks.
function blocksOf(file) {
  // A spec file's describe blocks, from the catalog's suite flows.
  return catalogFlows()
    .filter(
      (candidate) =>
        candidate &&
        candidate.kind === "suite" &&
        candidate.path === file &&
        typeof candidate.title === "string" &&
        candidate.title,
    )
    .map((candidate) => candidate.title);
}

// A pretend run: its flow, who asked, shards, browser, timing, and how it ends.
function createRun(
  inputs,
  {
    createdAt,
    stepMs,
    scenario,
    cancelAtStep,
    failCount,
    flakyCount,
    skipCount,
  } = {},
) {
  // The flow, who asked, and the shard count (capped at the flow's maximum).
  const cfg = config();
  const flowId =
    (typeof inputs.flow_override === "string" && inputs.flow_override.trim()) ||
    (typeof inputs.flow === "string" && inputs.flow.trim()) ||
    "group-sanity";
  const flow = findFlow(flowId);
  const requestedBy =
    typeof inputs.requested_by === "string" &&
    REQUESTED_BY_SHAPE.test(inputs.requested_by.trim())
      ? inputs.requested_by.trim()
      : "";
  const askedShards = Number(inputs.shards);
  const maxShards =
    flow && Number.isFinite(flow.maxShards) ? flow.maxShards : 1;
  const shards =
    Number.isInteger(askedShards) && askedShards >= 1
      ? Math.min(askedShards, Math.max(maxShards, 1))
      : Math.max(maxShards, 1);
  const testCount =
    flow && Number.isFinite(flow.testCount)
      ? Math.max(flow.testCount, 0)
      : null;

  // The run's record.
  const record = {
    id: state.nextId,
    number: state.nextNumber,
    flowId,
    flowName: flow && typeof flow.name === "string" ? flow.name : flowId,
    specPath:
      (flow && typeof flow.path === "string" && flow.path) ||
      (flow && Array.isArray(flow.specs) && flow.specs[0]) ||
      "tests/e2e",
    files: filesOf(flow),
    title: flow && typeof flow.title === "string" ? flow.title : "",
    runner:
      flow && typeof flow.runner === "string" ? flow.runner : "playwright",
    testCount,
    shards: flow && flow.runner !== "playwright" ? 1 : shards,
    browser: typeof inputs.browser === "string" ? inputs.browser : "chromium",
    requestedBy,
    reason: typeof inputs.reason === "string" ? inputs.reason : "",
    ref: typeof inputs.ref === "string" ? inputs.ref : cfg.ref,
    createdAt: createdAt ?? nowMs(),
    stepMs: stepMs ?? cfg.stubStepMs,
    scenario: scenario ?? scenarioFor(inputs.reason, flowId),
    cancelledAt: null,
    cancelAtStep: cancelAtStep ?? null,
    failCount: failCount ?? null,
    flakyCount: flakyCount ?? null,
    skipCount: skipCount ?? null,
  };

  // Give it the next id and number, and keep it.
  state.nextId += 1;
  state.nextNumber += 1;
  state.runs.set(String(record.id), record);

  return record;
}

// Once per process: fill the history with the seed runs, oldest first, unless
// TR_STUB_SEED is off.
function seedIfWanted() {
  if (state.seeded) return;
  state.seeded = true;

  if (!config().stubSeed) return;

  const now = nowMs();

  // Oldest first, so run numbers climb with time the way GitHub's do.
  [...SEEDS]
    .sort((a, b) => b.ago - a.ago)
    .forEach((seed) => {
      // When it started, how fast its steps go, and whether it gets cancelled.
      const createdAt = now - seed.ago * 1000;
      const stepMs = Math.max(
        50,
        Math.round((seed.seconds * 1000) / STEP_DONE),
      );
      const cancel = seed.scenario === "cancel";

      // Make the run.
      createRun(
        {
          flow: seed.flow,
          requested_by: seed.who,
          reason: `${seed.who} via test runner`,
        },
        {
          createdAt,
          stepMs,
          scenario: cancel ? "pass" : seed.scenario,
          // Cancelled mid-shards: the shape a colleague who pressed Cancel sees.
          cancelAtStep: cancel ? 3.2 : null,
          failCount: seed.fail,
          flakyCount: seed.flaky,
          skipCount: seed.skip,
        },
      );
    });
}

// Elapsed steps at `now`, frozen at the cancel when there was one.
function stepsAt(record, now) {
  const frozen = record.cancelledAt !== null ? record.cancelledAt : now;
  const raw = (frozen - record.createdAt) / record.stepMs;

  // How many steps it has gone through, stopping at a cancel.
  return Math.max(0, raw);
}

// When the run was cancelled, or will be, or null.
function cancelMoment(record) {
  if (record.cancelledAt !== null) return record.cancelledAt;
  if (record.cancelAtStep !== null) {
    return record.createdAt + record.cancelAtStep * record.stepMs;
  }

  return null;
}

// A seeded cancel happens by itself once its moment has passed, so a seeded
// run reads the same whether it is inspected a second or a day later.
function settleCancel(record, now) {
  // A planned cancel takes effect once its moment has passed.
  if (record.cancelledAt === null && record.cancelAtStep !== null) {
    const moment = record.createdAt + record.cancelAtStep * record.stepMs;

    if (now >= moment) record.cancelledAt = moment;
  }
}

// A time in milliseconds, as an ISO date.
function iso(ms) {
  return new Date(ms).toISOString();
}

// When a step starts.
function at(record, step) {
  return record.createdAt + step * record.stepMs;
}

// The run's address on GitHub, and a job's.
function runUrl(record) {
  return `https://github.com/${config().repo}/actions/runs/${record.id}`;
}

function jobUrl(record, jobId) {
  return `${runUrl(record)}/job/${jobId}`;
}

// The run's own title, exactly as the workflow's run-name writes it.
function displayTitle(record) {
  const who = record.requestedBy
    ? `requested by ${record.requestedBy}`
    : TOKEN_OWNER;

  return `${record.flowId} · ${who}`;
}

// Where each part of the run stands, from the clock alone.
function phases(record, now) {
  // Apply any cancel that is due, then how far the run has got.
  settleCancel(record, now);

  const steps = stepsAt(record, now);
  const cancelled = record.cancelledAt !== null;
  const infra = record.scenario === "infra";
  const failing = record.scenario === "fail";

  // The Plan job: started after step 1, done after step 2, and failed when the
  // pipeline is broken.
  const plan = {
    started: steps >= STEP_PLAN_STARTS,
    done: steps >= STEP_SHARDS_START,
    conclusion: infra ? "failure" : "success",
  };

  // The shards and the Report job follow, unless the pipeline broke.
  const shardsStarted = plan.done && !infra && steps >= STEP_SHARDS_START;
  const shardsDone = shardsStarted && steps >= STEP_REPORT_STARTS;
  const reportStarted = shardsDone && steps >= STEP_REPORT_STARTS;
  const reportDone = reportStarted && steps >= STEP_DONE;

  // Everything below the cancel line is frozen: whatever was running becomes
  // cancelled, whatever had not started is skipped.
  const finished = cancelled || reportDone || (infra && plan.done);

  // The run's status and conclusion, as GitHub would give them.
  let status = "queued";
  let conclusion = null;

  if (finished) {
    status = "completed";
    conclusion = cancelled
      ? "cancelled"
      : infra || failing
        ? "failure"
        : "success";
  } else if (steps >= STEP_PLAN_STARTS) {
    status = "in_progress";
  }

  return {
    steps,
    cancelled,
    infra,
    failing,
    plan,
    shardsStarted,
    shardsDone,
    reportStarted,
    reportDone,
    finished,
    status,
    conclusion,
  };
}

// When the run last changed: its cancel, its end, or its latest step.
function updatedAt(record, now) {
  const p = phases(record, now);

  if (p.cancelled) return record.cancelledAt;
  if (p.infra && p.plan.done) return at(record, STEP_SHARDS_START);
  if (p.reportDone) return at(record, STEP_DONE);

  return Math.min(now, at(record, Math.ceil(p.steps)));
}

// The run as GitHub's API returns it.
function rawRun(record, now) {
  const cfg = config();
  const p = phases(record, now);

  return {
    id: record.id,
    name: WORKFLOW_NAME,
    display_title: displayTitle(record),
    run_number: record.number,
    event: "workflow_dispatch",
    status: p.status,
    conclusion: p.conclusion,
    workflow_id: 1,
    head_branch: record.ref,
    path: `.github/workflows/${cfg.workflowFile}`,
    workflow_url: `${API_ROOT}/repos/${cfg.repo}/actions/workflows/1`,
    html_url: runUrl(record),
    created_at: iso(record.createdAt),
    updated_at: iso(updatedAt(record, now)),
    run_started_at: iso(record.createdAt),
    actor: { login: TOKEN_OWNER },
  };
}

// Job state from the run's phases. `startStep`/`endStep` are where the job
// runs on the step line; `wanted` false means the job never gets to run
// (shards after a broken Plan, Report after a cancel).
function jobState(record, p, { startStep, endStep, wanted, conclusion }) {
  // A job's start, end, and any cancel.
  const cancelAt = cancelMoment(record);
  const startedAt = at(record, startStep);
  const endedAt = at(record, endStep);

  // A job that won't run: skipped once the run is over, unseen before that.
  if (!wanted) {
    // A job that will never run is skipped once the run has settled, and
    // simply absent from GitHub's list before that.
    return p.finished
      ? {
          status: "completed",
          conclusion: "skipped",
          startedAt: null,
          completedAt: null,
        }
      : null;
  }

  // Not started yet: skipped if cancelled; only the Plan job shows as queued.
  if (p.steps < startStep) {
    if (p.cancelled) {
      return {
        status: "completed",
        conclusion: "skipped",
        startedAt: null,
        completedAt: null,
      };
    }

    // GitHub lists a job only once the jobs it needs have finished: the test
    // machines appear after Plan, Report after the tests. Plan exists from
    // the start, waiting for a machine.
    return startStep > STEP_PLAN_STARTS
      ? null
      : {
          status: "queued",
          conclusion: null,
          startedAt: null,
          completedAt: null,
        };
  }

  // Cancelled while running.
  if (p.cancelled && cancelAt < endedAt) {
    return {
      status: "completed",
      conclusion: "cancelled",
      startedAt,
      completedAt: cancelAt,
    };
  }

  // Still running.
  if (p.steps < endStep) {
    return {
      status: "in_progress",
      conclusion: null,
      startedAt,
      completedAt: null,
    };
  }

  // Finished, with its conclusion.
  return { status: "completed", conclusion, startedAt, completedAt: endedAt };
}

// The Plan job's steps.
const PLAN_STEPS = [
  "Set up job",
  "Resolve revision",
  "Checkout",
  "Set up Node.js",
  "Install dependencies",
  "Resolve flow into an execution plan",
  "Upload plan",
];

// A shard's steps.
const SHARD_STEPS = [
  "Set up job",
  "Checkout",
  "Set up Node.js",
  "Install dependencies",
  "Install Playwright browser",
  "Resolve plan for this shard",
  "Run flow",
  "Upload blob report",
  "Upload run artifacts",
];

// The Report job's steps.
const REPORT_STEPS = [
  "Set up job",
  "Checkout",
  "Set up Node.js",
  "Install dependencies",
  "Download blob reports",
  "Merge shard reports into one HTML report",
  "Upload merged HTML report",
  "Produce machine-readable results",
  "Upload machine-readable results",
  "Write run summary",
  "Reflect the test result",
];

// Steps mirror the job: all done when the job is done, the first few done and
// one running while it runs, none before it starts. A broken job breaks on its
// main step.
function rawSteps(names, job, brokenStep) {
  // Each step's state, from its job's: all queued, half done, skipped,
  // cancelled after the first half, or failed at brokenStep.
  return names.map((name, index) => {
    const number = index + 1;

    if (!job || job.status === "queued") {
      return { number, name, status: "queued", conclusion: null };
    }

    // Running: the steps before the middle are done, and the middle one is
    // running.
    if (job.status === "in_progress") {
      const running = Math.min(Math.floor(names.length / 2), names.length - 1);

      if (index < running) {
        return { number, name, status: "completed", conclusion: "success" };
      }
      if (index === running) {
        return { number, name, status: "in_progress", conclusion: null };
      }

      return { number, name, status: "queued", conclusion: null };
    }

    if (job.conclusion === "skipped") {
      return { number, name, status: "completed", conclusion: "skipped" };
    }

    if (job.conclusion === "cancelled") {
      return {
        number,
        name,
        status: "completed",
        conclusion:
          index < Math.floor(names.length / 2) ? "success" : "cancelled",
      };
    }

    // A failure: the steps before brokenStep pass, it fails, and the rest are
    // skipped.
    if (job.conclusion === "failure" && typeof brokenStep === "number") {
      return {
        number,
        name,
        status: "completed",
        conclusion:
          index < brokenStep
            ? "success"
            : index === brokenStep
              ? "failure"
              : "skipped",
      };
    }

    return { number, name, status: "completed", conclusion: "success" };
  });
}

// The run's jobs, Plan, one per shard, and Report, each with its steps.
function jobRecords(record, now) {
  const p = phases(record, now);
  const jobs = [];
  const planJob = jobState(record, p, {
    startStep: STEP_PLAN_STARTS,
    endStep: STEP_SHARDS_START,
    wanted: true,
    conclusion: p.infra ? "failure" : "success",
  });

  // Plan, which breaks at "Resolve flow" when the pipeline is broken.
  jobs.push({
    kind: "plan",
    id: record.id * 100 + 1,
    name: "Plan",
    state: planJob,
    steps: rawSteps(PLAN_STEPS, planJob, 5),
    shard: 0,
  });

  // One job per shard; the first one fails when the run fails.
  for (let shard = 1; shard <= record.shards; shard += 1) {
    const failsHere = p.failing && shard === 1;
    const shardJob = jobState(record, p, {
      startStep: STEP_SHARDS_START,
      endStep: STEP_REPORT_STARTS,
      wanted: !p.infra,
      conclusion: failsHere ? "failure" : "success",
    });

    jobs.push({
      kind: "shard",
      id: record.id * 100 + 1 + shard,
      name: `${record.flowName} (${shard}/${record.shards})`,
      state: shardJob,
      steps: rawSteps(SHARD_STEPS, shardJob, 6),
      shard,
    });
  }

  // Report, after the shards.
  const reportJob = jobState(record, p, {
    startStep: STEP_REPORT_STARTS,
    endStep: STEP_DONE,
    wanted: !p.infra,
    conclusion: p.failing ? "failure" : "success",
  });

  jobs.push({
    kind: "report",
    id: record.id * 100 + 99,
    name: "Report",
    state: reportJob,
    steps: rawSteps(REPORT_STEPS, reportJob, 10),
    shard: 0,
  });

  // GitHub lists only jobs that exist yet. A skipped-because-never-started job
  // appears once the run has settled, which jobState already encodes as null
  // versus "skipped".
  return jobs.filter((job) => job.state !== null);
}

// A job as GitHub's API returns it.
function rawJob(record, job) {
  return {
    id: job.id,
    run_id: record.id,
    name: job.name,
    status: job.state.status,
    conclusion: job.state.conclusion,
    started_at: job.state.startedAt === null ? null : iso(job.state.startedAt),
    completed_at:
      job.state.completedAt === null ? null : iso(job.state.completedAt),
    html_url: jobUrl(record, job.id),
    steps: job.steps,
  };
}

// A job by its id, in any run.
function findJob(jobId) {
  const wanted = String(jobId);

  for (const record of state.runs.values()) {
    const job = jobRecords(record, nowMs()).find(
      (entry) => String(entry.id) === wanted,
    );

    if (job) return { record, job };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Tests, logs and results
// ---------------------------------------------------------------------------

// The tests a run claims to have executed. The catalog knows how many, and
// which files and describe blocks they live in; the test titles themselves
// are "check N", because the catalog does not list single tests and the stub
// will not invent names that look like real ones.
// The ways a stub test fails, worded as Playwright words them, one per kind of
// failure the Triage tab sorts into. The first is what every run's first
// failure says, so a test can count on it; the rest rotate with the run, so a
// fortnight of seeded history has something to group and rank.
const FAILURE_MESSAGES = [
  ({ file, line }) =>
    `Error: expect(received).toBe(expected)\n\nExpected: 200\nReceived: 500\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: locator.click: Timeout 5000ms exceeded.\nCall log:\n  - waiting for getByTestId('confirm-transfer')\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: expect(received).toBe(expected)\n\nExpected: 403\nReceived: 200\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: expect(locator).toHaveText(expected) failed\n\nLocator: getByTestId('balance-total')\nExpected: "1,250.00"\nReceived: "1,500.00"\nTimeout: 5000ms\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: expect(received).toMatchObject(expected)\n\n- Expected\n+ Received\n\n  Object {\n-   "price": Any<Number>,\n+   "price": "64250.10",\n  }\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: expect(page).toHaveURL(expected) failed\n\nExpected pattern: /\\/app\\/cards/\nReceived string: "http://127.0.0.1:4173/app/login"\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Test timeout of 30000ms exceeded.\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: expect(locator).toHaveCount(expected) failed\n\nLocator: getByTestId('history-row')\nExpected: 3\nReceived: 0\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: expect(received).toBe(expected)\n\nExpected: 201\nReceived: 409\n\n    at ${file}:${line}:5`,
];

// A flaky test failed first and passed on its retry; this is what its failed
// attempt said.
const FLAKY_MESSAGES = [
  ({ file, line }) =>
    `Error: expect(locator).toBeVisible() failed\n\nLocator: getByTestId('toast')\nExpected: visible\nTimeout: 5000ms\n\n    at ${file}:${line}:5`,
  ({ file, line }) =>
    `Error: apiRequestContext.post: Timeout 10000ms exceeded.\n\n    at ${file}:${line}:5`,
];

// Which message a failed test gets: the first one always the 200/500 one, the
// rest in turn.
function failureMessage(record, index, where) {
  const pick =
    index === 1 ? 0 : (record.id * 3 + index) % FAILURE_MESSAGES.length;

  return FAILURE_MESSAGES[pick](where);
}

// The run's pretend tests: failed, flaky, skipped or passed, spread over its
// shards and files.
function testsOf(record) {
  const count = Math.min(record.testCount ?? 0, MAX_RESULT_TESTS);
  const tests = [];
  const failing =
    record.scenario === "fail"
      ? Math.min(record.failCount ?? FAILING_TESTS, count)
      : 0;
  // Flaky tests sit at fixed positions just after the failing ones, so the
  // same test turns up flaky run after run - which is what makes a flaky
  // ranking worth reading.
  const flakyFrom = failing + 1;
  const flakyTo = Math.min(
    failing + (record.flakyCount ?? (record.scenario === "flaky" ? 2 : 0)),
    count,
  );
  // Skipped tests are the last few, as a `test.skip` near the end of a file is.
  const skippedFrom = count - (record.skipCount ?? 0) + 1;
  const files = record.files.length ? record.files : [record.specPath];
  // blocksOf reads the catalog from disk; once per file, not once per test,
  // or a 459-test run re-reads it 459 times.
  const blocksByFile = new Map();

  // Each test: its shard, its result, its file, its describe block, and its
  // line.
  for (let index = 1; index <= count; index += 1) {
    const shard = ((index - 1) % record.shards) + 1;
    const failed = index <= failing;
    const flaky = !failed && index >= flakyFrom && index <= flakyTo;
    const skipped = !failed && !flaky && index >= skippedFrom;
    const file = files[(index - 1) % files.length];
    if (!blocksByFile.has(file)) blocksByFile.set(file, blocksOf(file));
    const blocks = record.title ? [record.title] : blocksByFile.get(file);
    const block = blocks.length
      ? blocks[Math.floor((index - 1) / files.length) % blocks.length]
      : record.flowName;
    const line = 10 + index * 7;

    // Its record, with an error when it failed or was flaky.
    tests.push({
      title: `${block} › check ${index}`,
      file,
      line,
      shard,
      // Seconds, spread so a table of durations does not read as one number.
      durationMs: 400 + ((index * 137) % 2600),
      status: failed
        ? "unexpected"
        : flaky
          ? "flaky"
          : skipped
            ? "skipped"
            : "expected",
      error: failed
        ? failureMessage(record, index, { file, line })
        : flaky
          ? FLAKY_MESSAGES[index % FLAKY_MESSAGES.length]({ file, line })
          : null,
    });
  }

  return tests;
}

// A shard's log, as Playwright's list reporter would print it.
function shardLog(record, job, now) {
  const p = phases(record, now);
  const tests = testsOf(record).filter((test) => test.shard === job.shard);
  const lines = [
    `##[group]Run node scripts/test-runner/exec-flow.js --shard ${job.shard}`,
    `[flow] ${record.flowId} (${record.flowName}) shard ${job.shard}/${record.shards}, browser ${record.browser}`,
    `Running ${tests.length} test${tests.length === 1 ? "" : "s"} using 2 workers`,
    "",
  ];

  // Queued: no log yet.
  if (job.state.status === "queued") {
    return "";
  }

  // Running: the first half of the tests so far.
  const shown =
    job.state.status === "in_progress"
      ? tests.slice(0, Math.max(1, Math.floor(tests.length / 2)))
      : tests;

  // One line per test, with the error under a failure.
  for (const [index, test] of shown.entries()) {
    const mark =
      { unexpected: "✘", flaky: "±", skipped: "-" }[test.status] || "✓";

    lines.push(
      `  ${mark}  ${index + 1} [default] › ${test.file}:${test.line}:5 › ${test.title} (${(test.durationMs / 1000).toFixed(1)}s)`,
    );

    // Each test's [RESULT] block, as a real run's log prints it (the runner
    // runs Playwright with "blob,list"); made up here, and it says so.
    lines.push(
      "",
      `================ [RESULT] ================`,
      `  test      : ${test.title}`,
      `  spec      : ${test.file}:${test.line}`,
      `  status    : ${test.status === "unexpected" ? "FAILED" : test.status === "skipped" ? "SKIPPED" : "PASSED"}`,
      `  expected  : (demo run: nothing really ran)`,
      "==========================================",
      "",
    );

    if (test.status === "unexpected") {
      lines.push(
        "",
        ...test.error.split("\n").map((line) => `    ${line}`),
        "",
      );
    }
  }

  // Finished: the counts, then the error line a failed or cancelled job ends
  // with.
  if (job.state.status === "completed") {
    const failed = shown.filter((test) => test.status === "unexpected").length;
    const passed = shown.length - failed;

    lines.push("");
    if (failed) lines.push(`  ${failed} failed`);
    lines.push(`  ${passed} passed (${(shown.length * 1.4).toFixed(1)}s)`);

    if (job.state.conclusion === "cancelled") {
      lines.push("", "##[error]The operation was canceled.");
    } else if (failed) {
      lines.push("", "##[error]Process completed with exit code 1.");
    }
  } else if (p.cancelled) {
    lines.push("", "##[error]The operation was canceled.");
  }

  return `${lines.join("\n")}\n`;
}

// The Plan job's log; a broken pipeline ends on an npm ci error.
function planLog(record, job) {
  const lines = [
    "[plan] resolving flow against scripts/test-runner/flow-catalog.json",
    `[plan] flow ${record.flowId} -> ${record.flowName}`,
    `[plan] shards ${record.shards}, browser ${record.browser}, environment pipeline`,
  ];

  if (job.state.conclusion === "failure") {
    lines.push(
      "",
      "##[error]npm ci failed: ENOTFOUND registry.npmjs.org (stub pipeline problem)",
      "##[error]Process completed with exit code 1.",
    );
  } else if (job.state.status === "completed") {
    lines.push("[plan] wrote .artifacts/test-runner/plan.json");
  }

  return `${lines.join("\n")}\n`;
}

// The Report job's log.
function reportLog(record, job) {
  const lines = [
    `[report] merging ${record.shards} blob report${record.shards === 1 ? "" : "s"}`,
    "[report] wrote playwright-report/index.html",
    "[report] wrote .artifacts/test-runner/results.json",
  ];

  if (job.state.conclusion === "failure") {
    lines.push("", "##[error]Remote test run failed (shards: failure)");
  }

  return `${lines.join("\n")}\n`;
}

// A job's log, by its kind.
function jobLog(record, job, now) {
  if (job.kind === "plan") return planLog(record, job);
  if (job.kind === "report") return reportLog(record, job);

  return shardLog(record, job, now);
}

// Playwright's JSON report, as `merge-reports --reporter=json` writes it: a
// suite per file, a spec per test, the status vocabulary of expected,
// unexpected, flaky and skipped.
function resultsJson(record) {
  // The run's tests, grouped by file.
  const tests = testsOf(record);
  const byFile = new Map();

  for (const test of tests) {
    if (!byFile.has(test.file)) byFile.set(test.file, []);
    byFile.get(test.file).push(test);
  }

  // One suite per file, each test with its results (a flaky one fails, then
  // passes), as Playwright's JSON reporter writes them.
  const suites = [...byFile.entries()].map(([file, list]) => ({
    title: file,
    file,
    line: 0,
    column: 0,
    specs: list.map((test) => ({
      title: test.title,
      ok: test.status !== "unexpected",
      tags: [],
      tests: [
        {
          timeout: 30000,
          annotations: [],
          expectedStatus: "passed",
          projectId: "default",
          projectName: "default",
          // A flaky test is two attempts: the failure, then the retry that
          // passed. Everything else is one.
          results: (test.status === "flaky"
            ? ["failed", "passed"]
            : [
                { expected: "passed", skipped: "skipped" }[test.status] ||
                  "failed",
              ]
          ).map((status, retry) => ({
            workerIndex: test.shard - 1,
            status,
            duration: test.durationMs,
            error:
              status === "failed" && test.error
                ? { message: test.error }
                : undefined,
            errors:
              status === "failed" && test.error
                ? [{ message: test.error }]
                : [],
            retry,
            startTime: iso(at(record, STEP_SHARDS_START)),
            attachments: [],
          })),
          status: test.status,
        },
      ],
      id: `stub-${record.id}-${test.line}`,
      file,
      line: test.line,
      column: 5,
    })),
  }));

  // How many failed, were flaky, or were skipped.
  const unexpected = tests.filter(
    (test) => test.status === "unexpected",
  ).length;
  const flaky = tests.filter((test) => test.status === "flaky").length;
  const skipped = tests.filter((test) => test.status === "skipped").length;

  // The whole file, with its totals.
  return {
    config: {
      rootDir: "tests/e2e",
      projects: [{ id: "default", name: "default" }],
    },
    suites,
    errors: [],
    stats: {
      startTime: iso(at(record, STEP_SHARDS_START)),
      duration: (STEP_REPORT_STARTS - STEP_SHARDS_START) * record.stepMs,
      expected: tests.length - unexpected - flaky - skipped,
      skipped,
      unexpected,
      flaky,
    },
  };
}

// ---------------------------------------------------------------------------
// A zip file, stored, no compression: the one format the artifact endpoint
// answers in. Small enough to write by hand, and nothing in Node writes one.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  // The CRC-32 table: one value for each byte, worked out once.
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n += 1) {
    let c = n;

    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }

    table[n] = c >>> 0;
  }

  return table;
})();

// A buffer's CRC-32, which a zip file needs.
function crc32(buffer) {
  let crc = 0xffffffff;

  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

// A zip file with its entries stored as they are, not compressed: enough for
// one small JSON file.
function storedZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;

  // Each entry: its local header, name and data, and its line in the central
  // directory.
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(entry.data, "utf8");
    const crc = crc32(data);

    // The local header.
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // utf-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x21, 12); // date: 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    // Its central-directory entry.
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0, 12);
    header.writeUInt16LE(0x21, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt16LE(0, 30);
    header.writeUInt16LE(0, 32);
    header.writeUInt16LE(0, 34);
    header.writeUInt16LE(0, 36);
    header.writeUInt32LE(0, 38);
    header.writeUInt32LE(offset, 42);

    // Add both, and move the offset on.
    parts.push(local, name, data);
    central.push(header, name);
    offset += local.length + name.length + data.length;
  }

  // The end record: how many entries, and where the directory starts.
  const centralSize = central.reduce((total, part) => total + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  // All of it together.
  return Buffer.concat([...parts, ...central, end]);
}

// ---------------------------------------------------------------------------
// Artifacts
// ---------------------------------------------------------------------------

function artifactRecords(record, now) {
  // The run's artifacts, as they come into being; a unit-test run has none.
  const p = phases(record, now);
  const artifacts = [];

  // No Playwright report for a unit-test, k6 load-test or Python run.
  if (
    record.runner === "vitest" ||
    record.runner === "k6" ||
    record.runner === "pytest"
  ) {
    return artifacts;
  }

  // A blob report per shard once the shards are done (or cancelled after
  // starting).
  if (p.shardsDone || (p.cancelled && p.shardsStarted)) {
    for (let shard = 1; shard <= record.shards; shard += 1) {
      artifacts.push({
        id: record.id * 10 + shard,
        name: `remote-test-blob-${record.number}-${shard}`,
        size_in_bytes: 18_000 + shard * 911,
        expired: false,
      });
    }
  }

  // Once the report is done: the HTML report, and the results file, zipped.
  if (p.reportDone) {
    artifacts.push({
      id: record.id * 10 + 9,
      name: `remote-test-report-${record.flowId}-${record.number}`,
      size_in_bytes: 412_000,
      expired: false,
    });

    const results = Buffer.from(JSON.stringify(resultsJson(record)), "utf8");

    artifacts.push({
      id: record.id * 10,
      name: RESULTS_ARTIFACT,
      size_in_bytes: results.length,
      expired: false,
      zip: () => storedZip([{ name: "results.json", data: results }]),
    });
  }

  return artifacts;
}

// An artifact as GitHub's API returns it.
function rawArtifact(artifact) {
  return {
    id: artifact.id,
    name: artifact.name,
    size_in_bytes: artifact.size_in_bytes,
    expired: artifact.expired,
  };
}

// An artifact by its id, in any run.
function findArtifact(artifactId) {
  const wanted = String(artifactId);

  for (const record of state.runs.values()) {
    const artifact = artifactRecords(record, nowMs()).find(
      (entry) => String(entry.id) === wanted,
    );

    if (artifact) return artifact;
  }

  return null;
}

// ---------------------------------------------------------------------------
// The API
// ---------------------------------------------------------------------------

function json(status, payload, headers = {}) {
  return new Response(payload === null ? null : JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

// A 404, in GitHub's words.
function notFound() {
  return json(404, { message: "Not Found" });
}

// A path's parts, decoded.
function segmentsOf(pathname) {
  return pathname.split("/").filter(Boolean).map(decodeURIComponent);
}

// A request's JSON body, or {}.
function parseJsonBody(init) {
  if (!init || typeof init.body !== "string" || !init.body) return {};

  try {
    const parsed = JSON.parse(init.body);

    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

// The runs, newest first.
function sortedRuns() {
  return [...state.runs.values()].sort((a, b) => b.createdAt - a.createdAt);
}

// Answers like fetch() would, for the URLs github.js builds. Anything it does
// not know is a 404 in GitHub's own words, which is also what the real API
// says to a path that does not exist.
async function stubFetch(url, init = {}) {
  // Fill the history the first time.
  seedIfWanted();

  // The address, the method, its path parts, and the time now.
  const parsed = new URL(String(url));
  const method = (init.method || "GET").toUpperCase();
  const segments = segmentsOf(parsed.pathname);
  const now = nowMs();

  // Anything that isn't one of GitHub's repository paths: 404.
  if (
    parsed.origin !== API_ROOT ||
    segments[0] !== "repos" ||
    segments.length < 3
  ) {
    return notFound();
  }

  // The part after /repos/owner/repo.
  const rest = segments.slice(3);

  // GET /repos/:o/:r/contents/<path>
  if (method === "GET" && rest[0] === "contents") {
    // A file from the checkout, the catalog or pipeline.config.json,
    // base64-encoded.
    const repoPath = rest.slice(1).join("/");
    const cfg = config();
    let text = null;

    if (repoPath === cfg.catalogPath) text = catalogText();
    if (repoPath === cfg.pipelineConfigPath) text = pipelineConfigText();

    if (text === null) return notFound();

    return json(200, {
      name: repoPath.split("/").pop(),
      path: repoPath,
      encoding: "base64",
      content: Buffer.from(text, "utf8").toString("base64"),
    });
  }

  // Everything else is under /actions.
  if (rest[0] !== "actions") return notFound();

  // POST /repos/:o/:r/actions/workflows/:wf/dispatches
  if (
    method === "POST" &&
    rest[1] === "workflows" &&
    rest[3] === "dispatches"
  ) {
    // Start a run from the dispatch's inputs; GitHub answers 204.
    const body = parseJsonBody(init);
    const inputs =
      body.inputs && typeof body.inputs === "object" ? body.inputs : {};

    createRun({
      ...inputs,
      ref: typeof body.ref === "string" ? body.ref : undefined,
    });

    return new Response(null, { status: 204 });
  }

  // GET /repos/:o/:r/actions/workflows/:wf/runs
  if (method === "GET" && rest[1] === "workflows" && rest[3] === "runs") {
    // The latest runs, up to per_page (30 by default, at most 100).
    const perPage = Math.min(
      Math.max(Number(parsed.searchParams.get("per_page")) || 30, 1),
      100,
    );
    const runs = sortedRuns()
      .slice(0, perPage)
      .map((record) => rawRun(record, now));

    return json(200, { total_count: state.runs.size, workflow_runs: runs });
  }

  // One run, its jobs, its artifacts, or cancelling it.
  if (rest[1] === "runs" && rest[2]) {
    const record = state.runs.get(rest[2]);

    if (!record) return notFound();

    if (method === "GET" && rest.length === 3) {
      return json(200, rawRun(record, now));
    }

    if (method === "GET" && rest[3] === "jobs") {
      const jobs = jobRecords(record, now).map((job) => rawJob(record, job));

      return json(200, { total_count: jobs.length, jobs });
    }

    if (method === "GET" && rest[3] === "artifacts") {
      const artifacts = artifactRecords(record, now).map(rawArtifact);

      return json(200, { total_count: artifacts.length, artifacts });
    }

    // Cancel: 409 once it is finished, otherwise stop it now.
    if (method === "POST" && rest[3] === "cancel") {
      const p = phases(record, now);

      if (p.finished) {
        return json(409, {
          message: "Cannot cancel a workflow run that is completed.",
        });
      }

      record.cancelledAt = now;

      return new Response(null, { status: 202 });
    }

    return notFound();
  }

  // GET /repos/:o/:r/actions/jobs/:id/logs
  if (method === "GET" && rest[1] === "jobs" && rest[3] === "logs") {
    // A job's log; none yet is a 404.
    const found = findJob(rest[2]);

    if (!found) return notFound();

    const text = jobLog(found.record, found.job, now);

    if (!text) return json(404, { message: "Not Found" });

    return new Response(text, {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  // GET /repos/:o/:r/actions/artifacts/:id/zip
  if (method === "GET" && rest[1] === "artifacts" && rest[3] === "zip") {
    // An artifact's zip; one that can't be downloaded is a 410.
    const artifact = findArtifact(rest[2]);

    if (!artifact) return notFound();

    if (!artifact.zip) {
      return json(410, {
        message: "Artifact has expired or is not downloadable here.",
      });
    }

    return new Response(artifact.zip(), {
      status: 200,
      headers: { "content-type": "application/zip" },
    });
  }

  return notFound();
}

// The stub's fetch, used in place of the real one, and the results artifact's
// name.
module.exports = { fetch: stubFetch, RESULTS_ARTIFACT };
