#!/usr/bin/env node

// Strict mode for the whole file.
"use strict";

// Runs inside a test pod of `npm run k8s:test:jobs`: one part of the
// website's Playwright tests, against the website in the same cluster.
//
// TEST_PART names the part (scripts/k8s-jobs/areas.js), SITE_URL is the
// website's address inside the cluster (its Service, http://agents-playground:4173),
// WORKERS how many tests run at once in this pod. Like `npm run k8s:test:full`
// (scripts/k8s-test.js): no local server (PLAYWRIGHT_EXTERNAL_TARGET), every
// test once (--retries=0, so a flaky answer is a failure, not hidden), and the
// line reporter, so `kubectl logs` and k9s's `l` show each test as it ends.

// Starting Playwright, the forward below, copying the notes, and the parts.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { PARTS, readCatalog, splitCatalog } = require("./areas");

// The repository root inside the image (/workspace).
const ROOT = path.join(__dirname, "..", "..");

// The settings the Job gives, with their defaults.
const PART = process.env.TEST_PART || "";
const SITE_URL = process.env.SITE_URL || "http://agents-playground:4173";
const WORKERS = /^\d{1,2}$/.test(process.env.WORKERS || "")
  ? process.env.WORKERS
  : "1";

// Where the browser sees the website: a forward on this pod's own 127.0.0.1.
// Chrome trusts only https and localhost; on http://agents-playground:4173 it
// ignores the site's Cross-Origin-Opener-Policy header (a console error, which
// the tests count as a failure) and switches off what a page may use only on
// a trusted origin, so the transfer review never showed its amount (the first
// run, 2026-12-03: 4 of 5 Canary tests failed). Every byte still goes through
// the cluster to the website's pod, as from any other pod; only the address
// the browser reads is local. 4273 is the port `npm run k8s:test` uses from
// the PC, and an external-target run never frees a port
// (playwright.config.ts), so nothing stops the forward.
const LOCAL_PORT = 4273;
const LOCAL_URL = `http://127.0.0.1:${LOCAL_PORT}`;

// The part, and its files from the catalog.
const known = PARTS.map((part) => part.key);
if (!known.includes(PART)) {
  console.error(
    `TEST_PART "${PART}" is not a part. Parts: ${known.join(", ")}`,
  );
  process.exit(2);
}
const part = splitCatalog(readCatalog()).parts.find((p) => p.key === PART);
if (!part.files.length) {
  console.error(`Part ${part.label} has no spec files in the catalog.`);
  process.exit(2);
}

// A plain TCP forward from 127.0.0.1:LOCAL_PORT to the website's Service.
function startForward(target) {
  const url = new URL(target);
  const port = Number(url.port || 80);
  return new Promise((resolve, reject) => {
    const server = net.createServer((client) => {
      const upstream = net.connect(port, url.hostname);
      client.pipe(upstream).pipe(client);
      // One side closing or failing closes the other.
      client.on("error", () => upstream.destroy());
      upstream.on("error", () => client.destroy());
    });
    server.on("error", reject);
    server.listen(LOCAL_PORT, "127.0.0.1", () => resolve(server));
  });
}

// The Obsidian notes git tracks, set aside in the image (k8s/tests/Dockerfile)
// and copied into the Job's writable obsidian-vault/ folder: the agent
// scenarios read them and write notes of their own beside them.
const VAULT_SEED = "/opt/obsidian-vault-seed";
const VAULT = path.join(ROOT, "obsidian-vault");

// The notes, the forward, then Playwright; the part's verdict last.
async function main() {
  if (fs.existsSync(VAULT_SEED)) {
    fs.cpSync(VAULT_SEED, VAULT, { recursive: true });
  }
  const forward = await startForward(SITE_URL);

  // What runs, said first, so the log and k9s name it.
  console.log(
    `Part: ${part.label} (${part.files.length} files, ${part.tests} tests) ` +
      `against ${SITE_URL} (the browser sees it at ${LOCAL_URL}), ` +
      `${WORKERS} at a time\n`,
  );

  // Each file as an exact filter: Playwright reads a filter as a pattern, so
  // its dots are escaped and it can only match that one file.
  const filters = part.files.map((file) => file.replace(/\./g, "\\."));

  // Playwright's own CLI from the image's node_modules: no npm or npx, which
  // would write caches to a read-only disk.
  const cli = path.join(ROOT, "node_modules", "@playwright", "test", "cli.js");
  const child = spawn(
    process.execPath,
    [
      cli,
      "test",
      ...filters,
      "--retries=0",
      `--workers=${WORKERS}`,
      "--reporter=line",
    ],
    {
      cwd: ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        PLAYWRIGHT_EXTERNAL_TARGET: "true",
        PLAYWRIGHT_BASE_URL: LOCAL_URL,
      },
    },
  );

  // The part's verdict, last in the log, then Playwright's exit code.
  child.on("exit", (code) => {
    const status = code === null ? 1 : code;
    forward.close();
    console.log(
      `\nPart ${part.label}: ${status === 0 ? "passed" : `failed (exit ${status})`}`,
    );
    process.exit(status);
  });
}

main().catch((error) => {
  console.error(`Could not start the forward to ${SITE_URL}: ${error.message}`);
  process.exit(2);
});
