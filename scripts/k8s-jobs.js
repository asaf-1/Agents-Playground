#!/usr/bin/env node

// Strict mode for the whole file.
"use strict";

// npm run k8s:test:jobs: the website's Playwright tests as Kubernetes Jobs,
// inside the local kind cluster, next to the website (plan
// md/plans/k8s-test-jobs-plan.md). Asaf, 2026-12-03, looking at k9s: "i want
// to see all the testrs that running there too".
//
// npm test, k8s:test and k8s:test:full stay as they are; this is a third way,
// for watching: each part of the suite is a pod in k9s (npm run k8s:k9s), its
// tests scrolling in its log.
//
// 1. The cluster must be up (npm run k8s:tf:up or k8s:up + k8s:deploy).
// 2. Build the test image: Dockerfile.e2e's image (cached after the first
//    time), then k8s/tests/Dockerfile copies the code on top, the files git
//    tracks and nothing it ignores; tagged by its content, as
//    scripts/k8s-tf.js tags the website, and loaded into kind.
// 3. Remove the last run's Jobs, then start one Job per part from
//    k8s/tests/website-tests-job.yaml, a few at a time (--parallel), because
//    the website has one CPU.
// 4. As each ends: its verdict and counts, its log saved to
//    .artifacts/k8s-jobs/<part>.log (the Job itself stays 10 minutes for k9s).
// 5. The summary; the test image removed from Docker (the cluster's copy goes
//    with npm run k8s:tf:down); exit 1 if any part failed.
//
// Options: --part bank-api[,canary] runs only those parts; --parallel N (1-7,
// default 3) parts at once; --workers N (1-4, default 1) tests at once in each.

// Files, paths, timing, and running commands.
const fs = require("node:fs");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
// The parts and their files.
const { PARTS, readCatalog, splitCatalog } = require("./k8s-jobs/areas");

// The repository root.
const ROOT = path.join(__dirname, "..");
// The cluster's kubectl context (kind writes it while the cluster runs), and
// the website's namespace.
const CONTEXT = "kind-agents-playground";
const NAMESPACE = "agents-playground";
const CLUSTER = "agents-playground";
// The images: the base Dockerfile.e2e builds, and the tests on top.
const BASE_IMAGE = "agents-playground-e2e:local";
const TEST_IMAGE = "agents-playground-tests";
// The Job template, and where the logs go.
const TEMPLATE = path.join(ROOT, "k8s", "tests", "website-tests-job.yaml");
const LOG_DIR = path.join(ROOT, ".artifacts", "k8s-jobs");
// How often to look at the running Jobs.
const POLL_MS = 5000;
// A pod that waits for one of these will never start: a failed part at once.
const FATAL_WAITS = [
  "ErrImageNeverPull",
  "ImagePullBackOff",
  "ErrImagePull",
  "CreateContainerConfigError",
  "InvalidImageName",
];

// A failed step stops the run with its message.
class StepError extends Error {}

// Runs a program (never through a shell: every one here is an .exe or a
// binary on PATH), printing its output; a failure throws.
function run(program, args, options = {}) {
  console.log(`\n> ${program} ${args.join(" ")}\n`);
  const result = spawnSync(program, args, {
    cwd: ROOT,
    stdio: options.input ? ["pipe", "inherit", "inherit"] : "inherit",
    input: options.input,
  });
  if (result.error || result.status !== 0) {
    throw new StepError(
      `Failed: ${program} ${args.join(" ")}` +
        (result.error ? `\n${result.error.message}` : ""),
    );
  }
}

// Runs a program quietly and returns what it printed; a failure gives "".
function read(program, args) {
  const result = spawnSync(program, args, { cwd: ROOT, encoding: "utf8" });
  return result.status === 0 ? String(result.stdout).trim() : "";
}

// The test image's files: git's own list, the files it tracks plus new ones
// it doesn't ignore. So everything .gitignore and .git/info/exclude keep
// private (test-runner/.env with its token, md/, obsidian-vault/STATUS.md,
// the glossary, node_modules) never reaches the image, with no list of our own
// to keep in step, and the image holds what a GitHub checkout holds (the
// Obsidian notes the agent scenarios read included). A tracked file deleted
// on disk is skipped.
//
// `-c safe.directory` marks this one repository safe for this one command.
// Git refuses a folder owned by another user ("dubious ownership"), which is
// what a checkout mounted into a container looks like: Main Branch Validation
// runs the tests in the Playwright image as root over the runner's checkout,
// and the guard calling this failed there (2026-12-03). Nothing is written to
// any git config.
function gitFiles() {
  const result = spawnSync(
    "git",
    [
      "-c",
      `safe.directory=${ROOT.replace(/\\/g, "/")}`,
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
    ],
    { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error || result.status !== 0) {
    throw new StepError(
      "git ls-files failed: the repository's file list is needed.",
    );
  }
  return String(result.stdout)
    .split("\0")
    .filter((file) => file && fs.existsSync(path.join(ROOT, file)));
}

// Builds the test image from exactly those files: tar streams them to
// `docker build` as its whole context (Windows has tar built in).
function buildTestImage(files) {
  console.log(
    `\n> tar (git's ${files.length} files) | docker build -f k8s/tests/Dockerfile -t ${TEST_IMAGE}:local -\n`,
  );
  const tar = spawn("tar", ["-c", "-f", "-", "--null", "-T", "-"], {
    cwd: ROOT,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const docker = spawn(
    "docker",
    ["build", "-f", "k8s/tests/Dockerfile", "-t", `${TEST_IMAGE}:local`, "-"],
    { cwd: ROOT, stdio: ["pipe", "inherit", "inherit"] },
  );
  tar.stdout.pipe(docker.stdin);
  tar.stdin.end(files.join("\0") + "\0");

  // Both must finish well.
  const done = (child) =>
    new Promise((resolve) => {
      child.on("error", () => resolve(1));
      child.on("exit", (code) => resolve(code === null ? 1 : code));
    });
  return Promise.all([done(tar), done(docker)]).then(
    ([tarCode, dockerCode]) => {
      if (tarCode !== 0 || dockerCode !== 0) {
        throw new StepError(
          `Building the test image failed (tar exit ${tarCode}, docker exit ${dockerCode}).`,
        );
      }
    },
  );
}

// kubectl on the kind cluster, in the website's namespace.
function kubectlArgs(...args) {
  return ["--context", CONTEXT, "-n", NAMESPACE, ...args];
}

// One part's Job, from the template: exactly the lines marked "per part" and
// "per run" change. A line not found the expected number of times stops the
// run, so the template and this script can't drift apart quietly.
function renderJob(template, { part, tag, memory, workers }) {
  const swaps = [
    [/name: tests-canary # per part/g, `name: tests-${part} # per part`, 1],
    [/part: canary # per part/g, `part: ${part} # per part`, 2],
    [/value: canary # per part/g, `value: ${part} # per part`, 1],
    [
      /image: agents-playground-tests:local # per part: the run's tag/g,
      `image: ${TEST_IMAGE}:${tag} # per part: the run's tag`,
      1,
    ],
    [/memory: 2Gi # per part/g, `memory: ${memory} # per part`, 1],
    [
      /value: "1" # per run: --workers/g,
      `value: "${workers}" # per run: --workers`,
      1,
    ],
  ];

  let text = template;
  for (const [pattern, replacement, count] of swaps) {
    const found = (text.match(pattern) || []).length;
    if (found !== count) {
      throw new StepError(
        `k8s/tests/website-tests-job.yaml: expected ${count} line(s) like "${pattern.source}", found ${found}.`,
      );
    }
    text = text.replace(pattern, replacement);
  }
  return text;
}

// The counts at the end of a Playwright line-reporter log ("200 passed").
function countsOf(log) {
  const counts = {};
  for (const match of String(log).matchAll(
    /^\s+(\d+) (passed|failed|flaky|skipped|interrupted|did not run)\b/gm,
  )) {
    counts[match[2]] = Number(match[1]);
  }
  return counts;
}

// The counts in words: "200 passed, 1 skipped".
function countsInWords(counts) {
  const words = Object.entries(counts).map(([key, n]) => `${n} ${key}`);
  return words.length ? words.join(", ") : "no counts in the log";
}

// Seconds as "3m 10s".
function duration(ms) {
  const seconds = Math.round(ms / 1000);
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

// The command line: --part, --parallel, --workers.
function parseArgs(argv) {
  const options = { parts: null, parallel: 3, workers: 1 };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i + 1];
    if (argv[i] === "--part") {
      options.parts = String(value || "")
        .split(",")
        .filter(Boolean);
      i += 1;
    } else if (argv[i] === "--parallel") {
      options.parallel = Number(value);
      i += 1;
    } else if (argv[i] === "--workers") {
      options.workers = Number(value);
      i += 1;
    } else {
      throw new StepError(`Unknown option: ${argv[i]}`);
    }
  }
  if (
    !Number.isInteger(options.parallel) ||
    options.parallel < 1 ||
    options.parallel > PARTS.length
  ) {
    throw new StepError(`--parallel takes 1 to ${PARTS.length}.`);
  }
  if (
    !Number.isInteger(options.workers) ||
    options.workers < 1 ||
    options.workers > 4
  ) {
    throw new StepError("--workers takes 1 to 4.");
  }
  const keys = PARTS.map((part) => part.key);
  for (const key of options.parts || []) {
    if (!keys.includes(key)) {
      throw new StepError(`No part "${key}". Parts: ${keys.join(", ")}`);
    }
  }
  return options;
}

// How one running Job stands: "running", "passed" or "failed" (with why).
function jobState(name) {
  const status = read(
    "kubectl",
    kubectlArgs(
      "get",
      "job",
      name,
      "-o",
      "jsonpath={.status.succeeded}/{.status.failed}",
    ),
  );
  const [succeeded, failed] = status.split("/");
  if (Number(succeeded) > 0) return { state: "passed" };
  if (Number(failed) > 0) return { state: "failed" };

  // Still going: a pod waiting for something it will never get fails now.
  const waiting = read(
    "kubectl",
    kubectlArgs(
      "get",
      "pods",
      "-l",
      `job-name=${name}`,
      "-o",
      "jsonpath={.items[0].status.containerStatuses[0].state.waiting.reason}",
    ),
  );
  if (FATAL_WAITS.includes(waiting)) {
    return { state: "failed", why: `the pod can't start: ${waiting}` };
  }
  return { state: "running" };
}

// Saves a finished Job's log to .artifacts/k8s-jobs/<part>.log, written
// straight to the file (a long log would not fit a memory buffer).
function saveLog(name, part) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const file = path.join(LOG_DIR, `${part}.log`);
  const fd = fs.openSync(file, "w");
  try {
    spawnSync("kubectl", kubectlArgs("logs", `job/${name}`), {
      cwd: ROOT,
      stdio: ["ignore", fd, fd],
    });
  } finally {
    fs.closeSync(fd);
  }
  return file;
}

// Waits for the given time.
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The whole run.
async function main(argv) {
  const started = Date.now();
  const options = parseArgs(argv);

  // 1. The cluster must be up.
  const ready = spawnSync(
    "kubectl",
    kubectlArgs(
      "wait",
      "--for=condition=available",
      "deployment/agents-playground",
      "--timeout=60s",
    ),
    { stdio: "inherit" },
  );
  if (ready.status !== 0) {
    throw new StepError(
      "The website is not running in the cluster. Start it first:\n  npm run k8s:tf:up",
    );
  }

  // The parts to run, from the catalog; a spec that fits no part stops here.
  const split = splitCatalog(readCatalog());
  if (split.unmatched.length) {
    throw new StepError(
      `These specs fit no part in scripts/k8s-jobs/areas.js: ${split.unmatched.join(", ")}`,
    );
  }
  const parts = split.parts.filter(
    (part) =>
      part.files.length && (!options.parts || options.parts.includes(part.key)),
  );
  console.log(
    `\n${parts.length} part(s), ${parts.reduce((n, p) => n + p.tests, 0)} tests; ` +
      `${options.parallel} part(s) at once, ${options.workers} test(s) at once in each. ` +
      `Left out: ${split.leftOut.length} repo-check spec(s) (Infra).`,
  );

  // 2. The images, then into kind.
  let step = Date.now();
  run("docker", ["build", "-f", "Dockerfile.e2e", "-t", BASE_IMAGE, "."]);
  await buildTestImage(gitFiles());
  const id = read("docker", [
    "image",
    "inspect",
    `${TEST_IMAGE}:local`,
    "--format",
    "{{.Id}}",
  ]);
  const tag = id.replace(/^sha256:/, "").slice(0, 12);
  if (!/^[0-9a-f]{12}$/.test(tag)) {
    throw new StepError(`Unexpected image ID from docker: ${id}`);
  }
  run("docker", ["tag", `${TEST_IMAGE}:local`, `${TEST_IMAGE}:${tag}`]);
  const built = Date.now() - step;

  step = Date.now();
  run("kind", [
    "load",
    "docker-image",
    `${TEST_IMAGE}:${tag}`,
    "--name",
    CLUSTER,
  ]);
  const loaded = Date.now() - step;

  // 3. The last run's Jobs out, then the parts, a few at a time.
  run(
    "kubectl",
    kubectlArgs(
      "delete",
      "jobs",
      "-l",
      "app=website-tests",
      "--ignore-not-found",
      "--wait=true",
    ),
  );
  const template = fs.readFileSync(TEMPLATE, "utf8");
  const queue = [...parts];
  const running = new Map();
  const results = [];
  step = Date.now();

  while (queue.length || running.size) {
    // Start parts while there is room.
    while (queue.length && running.size < options.parallel) {
      const part = queue.shift();
      const name = `tests-${part.key}`;
      const job = renderJob(template, {
        part: part.key,
        tag,
        memory: part.memory,
        workers: options.workers,
      });
      run("kubectl", kubectlArgs("apply", "-f", "-"), { input: job });
      console.log(`started ${name}: ${part.label}, ${part.tests} tests`);
      running.set(name, { part, since: Date.now() });
    }

    await sleep(POLL_MS);

    // 4. Each part that ended: its verdict, counts and log.
    for (const [name, entry] of running) {
      const state = jobState(name);
      if (state.state === "running") continue;
      running.delete(name);
      const file = saveLog(name, entry.part.key);
      const counts = countsOf(fs.readFileSync(file, "utf8"));
      const result = {
        part: entry.part,
        state: state.state,
        why: state.why,
        counts,
        took: Date.now() - entry.since,
        file,
      };
      results.push(result);
      console.log(
        `${name}: ${state.state}${state.why ? ` (${state.why})` : ""}, ` +
          `${countsInWords(counts)}, in ${duration(result.took)}; log ${path.relative(ROOT, file)}`,
      );
    }
  }
  const ran = Date.now() - step;

  // 5. The test image off Docker (the base stays as a cache), then the summary.
  spawnSync("docker", ["rmi", `${TEST_IMAGE}:${tag}`, `${TEST_IMAGE}:local`], {
    stdio: "ignore",
  });
  const baseSize = read("docker", [
    "images",
    BASE_IMAGE,
    "--format",
    "{{.Size}}",
  ]);

  console.log("\nThe website's tests in the cluster:\n");
  for (const result of results) {
    console.log(
      `  ${result.state === "passed" ? "PASS" : "FAIL"}  ${result.part.label.padEnd(16)} ` +
        `${countsInWords(result.counts)}  (${duration(result.took)})`,
    );
  }
  console.log(
    `\nBuild ${duration(built)}, load into kind ${duration(loaded)}, tests ${duration(ran)}, ` +
      `all ${duration(Date.now() - started)}. The Jobs stay 10 minutes for k9s; ` +
      `the base image ${BASE_IMAGE} (${baseSize || "size unknown"}) stays as a cache.`,
  );

  if (results.some((result) => result.state !== "passed")) {
    process.exitCode = 1;
  }
}

// Run when called as a script; the guard test imports the functions.
if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`\n${error.message}\n`);
    process.exit(1);
  });
}

// What tests/e2e/infra/k8s-test-jobs.spec.ts checks.
module.exports = { countsOf, gitFiles, parseArgs, renderJob, TEMPLATE };
