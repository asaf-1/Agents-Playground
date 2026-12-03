// Reads the ignore files and the Dockerfiles.
import { readFileSync } from "node:fs";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";

// The guard on what Docker may copy from this PC (2026-12-03): the site's
// image built by npm run k8s:tf:up carried test-runner/.env (a real GitHub
// token), md/, obsidian-vault/ and .claude/. GitHub and Render build from a
// checkout without them; this keeps every local build the same. Offline: the
// files only, no Docker.

// A file's lines, without comments or blanks.
function entries(file: string): string[] {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

test.describe("Private files stay out of Docker images (guard)", () => {
  // The site's image (Dockerfile, COPY . .) and the Playwright image
  // (Dockerfile.e2e) both build from the root folder.
  test("the root .dockerignore keeps every private file out of the site's image", () => {
    expected(
      "every .env at any depth, md, obsidian-vault, .claude, .agents and .mcp.json are listed",
    );
    const ignore = entries(".dockerignore");
    fact("entries", ignore.length);
    for (const entry of [
      "**/.env",
      "**/.env.*",
      "md",
      "obsidian-vault",
      ".claude",
      ".agents",
      ".mcp.json",
    ]) {
      expect(ignore, `${entry} stays out of the site's image`).toContain(entry);
    }
    // The site's image copies the whole folder, which is why the list matters.
    expect(
      readFileSync("Dockerfile", "utf8"),
      "the site's image copies the folder",
    ).toMatch(/^COPY \. \.$/m);
  });

  // The runner's image copies named paths only, but its whole folder is the
  // build context, sent to Docker and kept in its cache.
  test("the runner's own .dockerignore keeps its token out of the build", () => {
    expected(
      "test-runner/.dockerignore lists .env and .env.*; the runner's Dockerfile never copies the whole folder",
    );
    const ignore = entries("test-runner/.dockerignore");
    expect(ignore, "the runner's .env is never sent to Docker").toContain(
      ".env",
    );
    expect(ignore, "nor any other .env file").toContain(".env.*");
    expect(
      readFileSync("test-runner/Dockerfile", "utf8"),
      "the runner's image copies named paths only",
    ).not.toMatch(/^COPY \. /m);
  });
});
