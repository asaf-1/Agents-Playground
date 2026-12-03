// Strict mode for the whole file.
"use strict";

// The website's Playwright tests, in the parts that run as Kubernetes Jobs
// (npm run k8s:test:jobs, plan md/plans/k8s-test-jobs-plan.md). One Job per
// part, named after the test runner's own headings (AREAS in
// test-runner/public/app.js), so k9s reads like the runner: tests-bank-api,
// tests-bank-screens…
//
// The files come from the committed catalog (scripts/test-runner/flow-catalog.json),
// the same list the runner shows and `npm run flows:check` keeps current, so a
// new spec joins its part by itself. A spec that fits no part is an error,
// never a test quietly left out (tests/e2e/infra/k8s-test-jobs.spec.ts).

// Reading the catalog.
const fs = require("node:fs");
const path = require("node:path");

// The catalog, from the repository root.
const CATALOG = path.join(__dirname, "..", "test-runner", "flow-catalog.json");

// The parts, in the runner's order: a spec joins the first part whose rule
// fits its catalog name. `memory` is the pod's limit; Bank API's two specs
// that start a bank of their own (PGlite needs about 1 GB to start) get more.
const PARTS = [
  {
    key: "bank-screens",
    label: "Bank screens",
    test: /^app:react-bank/,
    memory: "2Gi",
  },
  { key: "bank-api", label: "Bank API", test: /^app:api-bank/, memory: "3Gi" },
  {
    key: "planted-faults",
    label: "Planted faults",
    test: /^app:bank-.*-?bugs|^app:(api|react)-practice/,
    memory: "2Gi",
  },
  { key: "react-app", label: "React app", test: /^app:/, memory: "2Gi" },
  {
    key: "classic-site",
    label: "Classic site",
    test: /^(sanity|functional|contract|nonfunctional|generated|e2e):/,
    memory: "2Gi",
  },
  {
    key: "agent-scenarios",
    label: "Agent scenarios",
    test: /^scenarios:/,
    memory: "2Gi",
  },
  { key: "canary", label: "Canary", test: /^canary:/, memory: "2Gi" },
];

// Left out on purpose: the repo's own checks (scripts, workflows, files), which
// test this repository, not the website, and need no cluster.
const LEFT_OUT = /^infra:/;

// The part a spec's catalog name joins, or null.
function partOf(name) {
  return PARTS.find((part) => part.test.test(name)) || null;
}

// The catalog's browser specs (one per file), each with its part. Visual
// snapshots run under their own config and Python is not Playwright, so only
// runner "playwright" counts.
function specsOf(catalog) {
  return (catalog.flows || []).filter(
    (flow) => flow.kind === "spec" && flow.runner === "playwright",
  );
}

// Every part with its spec files and test count; the specs left out; and any
// spec that fits no part (an error for the caller to report).
function splitCatalog(catalog) {
  const parts = PARTS.map((part) => ({ ...part, files: [], tests: 0 }));
  const leftOut = [];
  const unmatched = [];

  for (const spec of specsOf(catalog)) {
    if (LEFT_OUT.test(spec.name)) {
      leftOut.push(spec.path);
      continue;
    }
    const part = partOf(spec.name);
    if (!part) {
      unmatched.push(spec.name);
      continue;
    }
    const entry = parts.find((candidate) => candidate.key === part.key);
    entry.files.push(spec.path);
    entry.tests += spec.testCount || 0;
  }

  return { parts, leftOut, unmatched };
}

// The committed catalog, read from disk.
function readCatalog() {
  return JSON.parse(fs.readFileSync(CATALOG, "utf8"));
}

// What scripts/k8s-jobs.js, run-area.js and the guard use.
module.exports = {
  LEFT_OUT,
  PARTS,
  partOf,
  readCatalog,
  specsOf,
  splitCatalog,
};
