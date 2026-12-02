// Node's file and path tools.
import fs from "node:fs";
import path from "node:path";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";

// The guard on the Python suite (md/plans/ui-only-tests-plan.md, B7): its
// packages pinned with hashes, its workflow run only by hand and only reading,
// tests/ holding only test files, and its virtual environment kept out of git
// and the Docker image. Offline: it reads files as text.

// The repository root, three folders up from this file.
const ROOT = path.resolve(__dirname, "..", "..", "..");

// A file's text, from the repository root.
function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

// Every file under a folder, at any depth, as a path from the repository root.
function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      return entry.isDirectory() ? filesUnder(rel) : [rel];
    });
}

// A file's lines without comments and blank lines.
function codeLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

const WORKFLOW = ".github/workflows/python-tests.yml";

// A workflow's trigger names under `on:` (two-space indent), sorted.
function triggersOf(workflow: string): string[] {
  const block = workflow.match(/^on:\n([\s\S]*?)^\S/m)?.[1] ?? "";
  return [...block.matchAll(/^ {2}([a-z_]+):/gm)]
    .map((match) => match[1])
    .sort();
}

test.describe("The Python suite (guard)", () => {
  // Every package is one exact version, with the SHA256 of each file pip may
  // install, and the setup refuses anything else.
  test("every Python package is pinned to one version with a SHA256, and installed with --require-hashes", async () => {
    expected(
      "each requirement is name==version with at least one sha256 hash; playwright and greenlet carry a Windows and a Linux hash; setup.js passes --require-hashes and --only-binary=:all:",
    );
    // The requirements, one entry per package (continuation lines joined).
    const entries = codeLines(
      read("config/python-requirements.txt").replace(/\\\r?\n\s*/g, " "),
    );
    fact(
      "packages",
      entries.map((entry) => entry.split(" ")[0]),
    );

    await test.step("each entry is an exact version with hashes", () => {
      for (const entry of entries) {
        expect(entry, `"${entry.split(" ")[0]}" is pinned with ==`).toMatch(
          /^[A-Za-z0-9_.-]+==\d[\w.]*(\s*;[^-]+)?\s+--hash=sha256:/,
        );
        const hashes = entry.match(/--hash=sha256:[0-9a-f]{64}/g) ?? [];
        const words = entry.split(/\s+/).filter((w) => w.startsWith("--"));
        expect(
          hashes.length,
          `every option on "${entry.split(" ")[0]}" is a full sha256 hash`,
        ).toBe(words.length);
      }
    });

    await test.step("the packages built per platform have two hashes", () => {
      for (const name of ["playwright", "greenlet"]) {
        const entry = entries.find((line) => line.startsWith(`${name}==`));
        expect(entry, `${name} is in the requirements`).toBeTruthy();
        expect(
          entry!.match(/--hash=/g)?.length,
          `${name} has a Windows and a Linux wheel hash`,
        ).toBe(2);
      }
    });

    await test.step("setup.js installs only what is listed", () => {
      const setup = read("scripts/python/setup.js");
      expect(setup, "pip is told to require hashes").toContain(
        '"--require-hashes"',
      );
      expect(setup, "pip may install wheels only, never build").toContain(
        '"--only-binary=:all:"',
      );
    });
  });

  // By hand or from the daily run, read-only, no secret, and nothing on the
  // every-PR path (Asaf, 2026-12-01: the Python tests repeat what the
  // Playwright suite checks, so never on a pull request).
  test("the Python Tests workflow runs by hand or from the daily run, only reads, and nothing on the PR path runs the suite", async () => {
    expected(
      "triggers: workflow_dispatch and workflow_call only; permissions: contents read only; checkout keeps no credentials; no secrets; only python-tests.yml, the daily regression and the test runner run the suite, none on a PR or a push; pre-push never does",
    );
    const workflow = read(WORKFLOW);
    const code = codeLines(workflow).join("\n");

    await test.step("a person or the daily run starts it, nothing else", () => {
      const names = triggersOf(workflow);
      fact("triggers", names);
      expect(names, "by hand, or called by the daily run").toEqual([
        "workflow_call",
        "workflow_dispatch",
      ]);
    });

    await test.step("it only reads, keeps no token and uses no secret", () => {
      const permissions = workflow
        .match(/^permissions:\n((?: {2}.+\n)+)/m)?.[1]
        .trim()
        .split("\n")
        .map((line) => line.trim());
      expect(permissions, "permissions: contents read, nothing more").toEqual([
        "contents: read",
      ]);
      expect(code, "the checkout keeps no credentials").toContain(
        "persist-credentials: false",
      );
      expect(code, "no secret is used").not.toMatch(/secrets\./);
    });

    await test.step("only three workflows run the Python suite, none on a PR or a push", () => {
      // Every workflow whose steps (not its comments) reach the suite.
      const runners = filesUnder(".github/workflows").filter((file) =>
        /test:py|tests\/python|pytest|python-suite|python-tests\.yml/.test(
          codeLines(read(file)).join("\n"),
        ),
      );
      fact("workflows that run it", runners);
      expect(
        runners.sort(),
        "python-tests.yml, the daily regression that calls it, and the test runner",
      ).toEqual([
        ".github/workflows/daily-regression.yml",
        ".github/workflows/python-tests.yml",
        ".github/workflows/remote-test-runner.yml",
      ]);
      for (const file of runners) {
        const onPr = triggersOf(read(file)).filter((name) =>
          /^(pull_request|pull_request_target|push)$/.test(name),
        );
        expect(
          onPr,
          `${file} never starts on a pull request or a push`,
        ).toEqual([]);
      }
    });

    await test.step("pre-push and other npm scripts never run it", () => {
      expect(
        read("scripts/pre-push-check.js"),
        "the pre-push check runs only Playwright",
      ).not.toMatch(/test:py|pytest/);
      // package.json defines test:py; only another script that runs it counts.
      expect(
        read("package.json"),
        "no other npm script runs the Python suite",
      ).not.toMatch(/"(?!test:py")[^"]+":\s*"[^"]*test:py/);
    });

    await test.step("the runner and the daily run set up Python the same way", () => {
      const runner = codeLines(
        read(".github/workflows/remote-test-runner.yml"),
      ).join("\n");
      expect(
        runner,
        "the runner sets up Python only for a Python suite",
      ).toMatch(
        /if: needs\.plan\.outputs\.runner == 'pytest'\n\s*timeout-minutes: \d+\n\s*uses: \.\/\.github\/actions\/python-suite/,
      );
      expect(code, "python-tests.yml uses the same set-up").toContain(
        "uses: ./.github/actions/python-suite",
      );
      expect(
        codeLines(read(".github/workflows/daily-regression.yml")).join("\n"),
        "the daily run calls python-tests.yml as it is",
      ).toContain("uses: ./.github/workflows/python-tests.yml");
    });
  });

  // tests/ holds only tests: in Python, only test_*.py files.
  test("tests/python holds only test_*.py files, and no Python file sits in the root", () => {
    expected(
      "every file under tests/python is a test_*.py (no conftest.py, helper or .ts); no conftest.py anywhere under tests/; no .py file in the repository root",
    );
    const files = filesUnder("tests/python");
    fact("python test files", files);
    const others = files.filter(
      (file) => !/^test_[a-z0-9_]+\.py$/.test(path.basename(file)),
    );
    expect(others, "only test_*.py files in tests/python").toEqual([]);
    expect(files.length, "the suite has its test files").toBeGreaterThan(0);
    const conftests = filesUnder("tests").filter((file) =>
      file.endsWith("conftest.py"),
    );
    expect(conftests, "fixtures live in framework/python, not tests/").toEqual(
      [],
    );
    const rootPython = fs
      .readdirSync(ROOT)
      .filter((name) => name.endsWith(".py"));
    expect(rootPython, "no Python file in the root").toEqual([]);
  });

  // The virtual environment and bytecode stay on the PC, and pytest writes
  // under .artifacts.
  test("the virtual environment and bytecode stay out of git and the Docker image", () => {
    expected(
      ".gitignore has .venv/ and __pycache__/; .dockerignore has .venv and **/__pycache__; pytest.ini reads tests/python, loads playground_fixtures, caches under .artifacts; test.js turns bytecode off",
    );
    const gitignore = codeLines(read(".gitignore"));
    const dockerignore = codeLines(read(".dockerignore"));
    expect(gitignore, ".venv is not committed").toContain(".venv/");
    expect(gitignore, "bytecode is not committed").toContain("__pycache__/");
    expect(dockerignore, ".venv is not in the image").toContain(".venv");
    expect(dockerignore, "bytecode is not in the image").toContain(
      "**/__pycache__",
    );
    const ini = codeLines(read("config/pytest.ini"));
    fact("pytest.ini", ini);
    expect(ini, "pytest reads tests/python").toContain(
      "testpaths = tests/python",
    );
    expect(ini, "the fixtures load as a plugin").toContain(
      "addopts = -p playground_fixtures -ra",
    );
    expect(ini, "pytest's cache goes under .artifacts").toContain(
      "cache_dir = .artifacts/pytest-cache",
    );
    expect(
      read("scripts/python/test.js"),
      "the run writes no __pycache__ folders",
    ).toContain('PYTHONDONTWRITEBYTECODE: "1"');
  });
});
