#!/usr/bin/env node

// Strict mode for the whole file.
"use strict";

// Sets up the Python suite (md/plans/ui-only-tests-plan.md, Part B):
//
//   npm run py:setup
//
// 1. Finds Python 3.12: the `py -3.12` launcher on Windows, python3.12 (or a
//    python3 that is 3.12) elsewhere.
// 2. Makes the virtual environment .venv/ in the repository root, once. It
//    can't live under tests/ or framework/: Playwright for Python carries its
//    own Node driver, whose .ts files tsconfig.json and the tests/ guard
//    would pick up. .venv/ is in .gitignore and .dockerignore.
// 3. Installs config/python-requirements.txt with --require-hashes and
//    --only-binary=:all:, so only the exact files listed there are accepted.
// 4. Prints how big .venv/ is. Deleting the folder removes all of it.
//
// No browser is downloaded here: on the PC the tests use the installed Chrome.
// The Python Tests workflow downloads Playwright's Chromium on GitHub.

// Files, paths and child processes.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// The repository root, the virtual environment, and the pinned packages.
const ROOT = path.resolve(__dirname, "..", "..");
const VENV = path.join(ROOT, ".venv");
const REQUIREMENTS = path.join(ROOT, "config", "python-requirements.txt");
const isWindows = process.platform === "win32";

// The Python version the requirements were pinned for (greenlet's wheels are
// built per version).
const WANTED = "3.12";

// The virtual environment's own Python.
function venvPython() {
  return isWindows
    ? path.join(VENV, "Scripts", "python.exe")
    : path.join(VENV, "bin", "python");
}

// Runs a program and returns what it printed, or null when it can't run.
function output(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", shell: false });
  if (result.error || result.status !== 0) return null;
  return `${result.stdout}${result.stderr}`.trim();
}

// Runs a program with its output on the screen; stops this script if it fails.
function run(command, args, what) {
  console.log(`\n> ${what}`);
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: false,
  });
  if (result.error || result.status !== 0) {
    console.error(`\n${what} failed.`);
    process.exit(result.status || 1);
  }
}

// The command that starts Python 3.12 on this machine, as [program, ...args].
function findPython() {
  const candidates = isWindows
    ? [["py", "-3.12"]]
    : [["python3.12"], ["python3"], ["python"]];
  for (const [program, ...args] of candidates) {
    const version = output(program, [...args, "--version"]);
    if (version && version.startsWith(`Python ${WANTED}.`)) {
      return { program, args, version };
    }
  }
  return null;
}

// Every file's size under a folder, added up.
function folderBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += folderBytes(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

// 1-2. Python 3.12, and the virtual environment made once with it.
if (!fs.existsSync(venvPython())) {
  const python = findPython();
  if (!python) {
    console.error(
      `Python ${WANTED} was not found. On Windows: winget install --id Python.Python.3.12 --exact`,
    );
    process.exit(1);
  }
  console.log(
    `Using ${python.version} (${python.program} ${python.args.join(" ")})`,
  );
  run(python.program, [...python.args, "-m", "venv", VENV], "make .venv");
} else {
  console.log(`.venv already exists: ${output(venvPython(), ["--version"])}`);
}

// 3. The pinned packages, and nothing else.
run(
  venvPython(),
  [
    "-m",
    "pip",
    "install",
    "--disable-pip-version-check",
    "--require-hashes",
    "--only-binary=:all:",
    "-r",
    REQUIREMENTS,
  ],
  "install config/python-requirements.txt (exact versions and hashes)",
);

// 4. A .pth file in .venv's site-packages: Python reads it at every start, so
// this .venv always finds framework/python (the playground_fixtures plugin)
// and never writes __pycache__ folders, however pytest is started: npm run
// test:py, VS Code's ▶ buttons, or any terminal.
const sitePackages = output(venvPython(), [
  "-c",
  "import sysconfig; print(sysconfig.get_paths()['purelib'])",
]);
if (!sitePackages) {
  console.error("Could not find .venv's site-packages folder.");
  process.exit(1);
}
const pth = path.join(sitePackages, "agents_playground.pth");
fs.writeFileSync(
  pth,
  [
    path.join(ROOT, "framework", "python"),
    "import sys; sys.dont_write_bytecode = True",
    "",
  ].join("\n"),
);
console.log(
  `\nWrote ${path.relative(ROOT, pth)}: framework/python on the path, no bytecode.`,
);

// 5. How much disk it takes.
const megabytes = (folderBytes(VENV) / 1024 / 1024).toFixed(1);
console.log(
  `\n.venv is ready: ${megabytes} MB. Run the suite with npm run test:py.`,
);
