#!/usr/bin/env node

// Strict mode for the whole file.
"use strict";

// Runs the Python suite (md/plans/ui-only-tests-plan.md, Part B):
//
//   npm run test:py                 every test in tests/python
//   npm run test:py -- -k transfer  only the tests whose name has "transfer"
//   npm run test:py:headed          the same, in a visible Chrome window
//
// 1. Checks .venv/ exists (npm run py:setup makes it).
// 2. Builds the bank's pages (npm run build): a fresh checkout has none, and
//    every /app page would answer "Not found".
// 3. Runs pytest with config/pytest.ini from the repository root. The suite
//    starts its own bank on a free port (framework/python/bank_server.py), on
//    PGlite in memory, so Neon and port 4173 are never touched.
//
// Python writes no __pycache__ folders (PYTHONDONTWRITEBYTECODE), and this
// run's files (.artifacts/python/: the JUnit report and the bank's log)
// replace the last run's.

// Files, paths and child processes.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// The repository root, the virtual environment's Python, and this run's
// output folder.
const ROOT = path.resolve(__dirname, "..", "..");
const isWindows = process.platform === "win32";
const PYTHON = isWindows
  ? path.join(ROOT, ".venv", "Scripts", "python.exe")
  : path.join(ROOT, ".venv", "bin", "python");
const OUT = path.join(ROOT, ".artifacts", "python");

// Runs a program with its output on the screen and returns its exit code.
function run(command, args, env = process.env) {
  // npm on Windows is npm.cmd, which Node only starts through cmd.exe (the
  // same way scripts/pre-push-check.js runs it).
  const result =
    isWindows && command === "npm"
      ? spawnSync("cmd.exe", ["/d", "/s", "/c", "npm.cmd", ...args], {
          cwd: ROOT,
          stdio: "inherit",
          shell: false,
          env,
        })
      : spawnSync(command, args, {
          cwd: ROOT,
          stdio: "inherit",
          shell: false,
          env,
        });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

// 1. The virtual environment.
if (!fs.existsSync(PYTHON)) {
  console.error("No .venv yet. Run npm run py:setup first.");
  process.exit(1);
}

// 2. The bank's pages.
console.log("> npm run build");
const built = run("npm", ["run", "build"]);
if (built !== 0) process.exit(built);

// A fresh output folder for this run.
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// --headed is this script's own switch (npm run test:py:headed), not
// pytest's: it is taken out of the arguments and tells the fixtures to show
// the browser.
const args = process.argv.slice(2);
const headed = args.includes("--headed");
const pytestArgs = args.filter((arg) => arg !== "--headed");

// 3. pytest, with the helpers on the path, no bytecode files, and UTF-8 out
// (the [RESULT] blocks print €, • and other non-ASCII text).
const env = {
  ...process.env,
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONUTF8: "1",
  PYTHONIOENCODING: "utf-8",
  PYTHONPATH: [path.join(ROOT, "framework", "python"), process.env.PYTHONPATH]
    .filter(Boolean)
    .join(path.delimiter),
  PLAYGROUND_HEADED: headed ? "1" : "0",
};
console.log("\n> pytest -c config/pytest.ini");
const status = run(
  PYTHON,
  [
    "-m",
    "pytest",
    "-c",
    path.join("config", "pytest.ini"),
    "--rootdir",
    ".",
    `--junitxml=${path.join(".artifacts", "python", "junit.xml")}`,
    ...pytestArgs,
  ],
  env,
);
process.exit(status);
