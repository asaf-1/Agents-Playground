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

// The guard on the UI-only specs (md/plans/ui-only-tests-plan.md, Part A7). A
// spec whose describe carries the @ui-only tag does everything through the
// page, so it must never touch the API: no `request` fixture, no
// page.request / context.request / playwright.request, no fetch, and no helper
// from framework/helpers/bank.ts that takes a request context. The helpers
// those specs share (framework/helpers/bankUi.ts) follow the same rule.
// Offline: it reads files and checks text.

// The repository root, three folders up from this file.
const ROOT = path.resolve(__dirname, "..", "..", "..");
// This file, which names the tag in its own text and is not a UI-only spec.
const SELF = "tests/e2e/infra/ui-only-specs.spec.ts";
// The helper file every UI-only spec may use.
const UI_HELPERS = "framework/helpers/bankUi.ts";

// Every file under a folder, at any depth, as a path from the repository root.
function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      return entry.isDirectory() ? filesUnder(rel) : [rel];
    });
}

// A file's text, from the repository root.
function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

// The names of bank.ts's exported functions that take a request context,
// read from the file itself, so a new one is covered with no change here.
function requestHelpers(bankSource: string): string[] {
  const names: string[] = [];
  for (const match of bankSource.matchAll(
    /export\s+(?:async\s+)?function\s+(\w+)[^(]*\(([^)]*)\)/g,
  )) {
    if (match[2].includes("APIRequestContext")) names.push(match[1]);
  }
  return names;
}

// Every name a file imports from framework/helpers/bank (not bankUi).
function bankImports(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*["'][^"']*framework\/helpers\/bank["']/g,
  )) {
    names.push(
      ...match[1]
        .split(",")
        .map((name) => name.trim().split(/\s+as\s+/)[0])
        .filter(Boolean),
    );
  }
  return names;
}

// Whether a file takes `test` from the [RESULT] block (or appTest).
function takesResultBlockTest(source: string): boolean {
  for (const match of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g,
  )) {
    const names = match[1].split(",").map((name) => name.trim());
    if (
      names.includes("test") &&
      /framework\/fixtures\/(resultBlock|appTest)$/.test(match[2])
    ) {
      return true;
    }
  }
  return false;
}

// What is wrong with one file, as short lines; empty when it is UI only.
// `isSpec` adds the rule that a spec takes `test` from the result block.
function problems(source: string, helpers: string[], isSpec: boolean) {
  const found: string[] = [];
  if (isSpec && !takesResultBlockTest(source)) {
    found.push("does not take test from framework/fixtures/resultBlock");
  }
  // The `request` fixture in a test's or hook's arguments.
  if (/async\s*\(\s*\{[^}]*\brequest\b[^}]*\}/.test(source)) {
    found.push("asks for the request fixture");
  }
  // page.request, context.request, playwright.request, anything.request.
  if (/\.request\b/.test(source)) found.push("uses .request");
  // A request context's type, or fetch.
  if (/APIRequestContext/.test(source)) found.push("names APIRequestContext");
  if (/\bfetch\s*\(/.test(source)) found.push("calls fetch");
  // A bank.ts helper that takes a request context.
  for (const name of bankImports(source)) {
    if (helpers.includes(name)) found.push(`imports ${name} from bank.ts`);
  }
  return found;
}

test.describe("The UI-only specs guard", () => {
  // The rule itself catches each way of reaching the API, so the real check
  // below can't pass by finding nothing.
  test("the check finds each way a spec could reach the API", () => {
    expected(
      "a made-up spec with each break is caught once per break; a clean one has none",
    );
    const helpers = requestHelpers(read("framework/helpers/bank.ts"));
    fact("bank.ts request helpers", helpers.length);
    expect(
      helpers,
      "bank.ts's request helpers are found by reading the file",
    ).toEqual(expect.arrayContaining(["signUpCustomer", "signIn"]));
    expect(
      helpers,
      "uniqueEmail takes no request, so a UI-only spec may use it",
    ).not.toContain("uniqueEmail");

    // One made-up file with every break, and one clean file.
    const broken = [
      'import { test } from "@playwright/test";',
      'import { signUpCustomer, usd } from "../../../framework/helpers/bank";',
      "test('x', async ({ page, request }) => {",
      "  await page.request.get('/api/bank/accounts');",
      "  const ctx: APIRequestContext = null!;",
      "  await fetch('/api/bank/status');",
      "});",
    ].join("\n");
    const clean = [
      'import { test } from "../../../framework/fixtures/resultBlock";',
      'import { usd } from "../../../framework/helpers/bank";',
      "test('x', async ({ page }) => {",
      "  await page.getByTestId('request-from').fill('PB-1234-5678');",
      "});",
    ].join("\n");
    const caught = problems(broken, helpers, true);
    fact("caught", caught);
    expect(caught, "every break is caught").toEqual([
      "does not take test from framework/fixtures/resultBlock",
      "asks for the request fixture",
      "uses .request",
      "names APIRequestContext",
      "calls fetch",
      "imports signUpCustomer from bank.ts",
    ]);
    expect(
      problems(clean, helpers, true),
      "a test id with 'request' in it is not the API",
    ).toEqual([]);
  });

  // Every spec tagged @ui-only, and the helpers they share, never reach the
  // API.
  test("every spec tagged UI-only, and the UI helpers, stay off the API", () => {
    expected(
      "at least the 15 Part A and A+ files are tagged @ui-only; each takes test from the result block and never reaches the API; bankUi.ts never does either",
    );
    const helpers = requestHelpers(read("framework/helpers/bank.ts"));
    // The specs whose describe carries the tag.
    const tagged = filesUnder("tests")
      .filter((file) => file.endsWith(".spec.ts") && file !== SELF)
      .filter((file) => /tag:\s*\[?\s*["']@ui-only["']/.test(read(file)));
    fact("tagged", tagged);
    expect(
      tagged.length,
      "the 15 Part A and A+ spec files carry the tag",
    ).toBeGreaterThanOrEqual(15);

    // Each tagged spec, then the shared helpers.
    const wrong = [
      ...tagged.flatMap((file) =>
        problems(read(file), helpers, true).map((p) => `${file}: ${p}`),
      ),
      ...problems(read(UI_HELPERS), helpers, false).map(
        (p) => `${UI_HELPERS}: ${p}`,
      ),
    ];
    fact("wrong", wrong);
    expect(wrong, wrong.join("\n")).toEqual([]);
  });
});
