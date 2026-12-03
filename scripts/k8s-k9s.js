#!/usr/bin/env node

// Strict mode for the whole file.
"use strict";

// npm run k8s:k9s: k9s, a live view of the local kind cluster in the terminal.
//
// k9s (github.com/derailed/k9s, Apache 2.0) shows the cluster as it runs: the
// pods, their logs and details, the events, the deployments. Started next to
// `npm run k8s:test` or `k8s:tf:full`, it shows what the cluster does while the
// tests hit it (Asaf, 2026-12-03: "i want to trace and monitor our kube jobs
// and how they run when we run tests").
//
// This script finds k9s, finds the cluster, and opens k9s on the app's
// namespace and its pods. With no cluster yet it waits, so k9s can be started
// first and a whole k8s:tf:full, build to teardown, watched from a second
// terminal.
//
// It never prints a kubeconfig: the Terraform one holds the cluster's admin
// key (CLAUDE.md, the tehcyx/kind note). Only its path appears.
//
// k9s sees Kubernetes only. Tests run in plain Docker (docker compose's
// qa-runner) are not in the cluster, so they don't show here.

// Files, paths, the home folder, and starting k9s.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

// The app's namespace (k8s/00-namespace.yaml) and kind's name for the cluster's
// context: "kind-" plus the cluster name in kind/kind-config.yaml.
const NAMESPACE = "agents-playground";
const CONTEXT = "kind-agents-playground";

// Where `npm run k8s:tf:up` (scripts/k8s-tf.js) has the kind provider write the
// cluster's kubeconfig; `k8s:tf:down` deletes it.
const TERRAFORM_KUBECONFIG = path.join(
  __dirname,
  "..",
  "terraform",
  "agents-playground-config",
);

// How to install k9s on this PC, said when it is missing.
const INSTALL = "winget install --id Derailed.k9s --exact";

// How often to look for the cluster while waiting, and how often to say so.
const POLL_MS = 3000;
const SAY_EVERY_MS = 30000;

// Where k9s is: on PATH, or in winget's own folders. An editor that was open
// before the install keeps the old PATH, and its terminals can't see k9s, the
// same trap scripts/terraform-bin.js handles for Terraform. Null when missing.
function findK9s(env = process.env, platform = process.platform) {
  const file = platform === "win32" ? "k9s.exe" : "k9s";

  // Each PATH folder first.
  for (const dir of (env.PATH || env.Path || "").split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, file))) return path.join(dir, file);
  }

  // Then winget's package folder and its links folder, on Windows.
  if (platform === "win32" && env.LOCALAPPDATA) {
    const winget = path.join(env.LOCALAPPDATA, "Microsoft", "WinGet");
    const packages = path.join(winget, "Packages");
    const folder =
      fs.existsSync(packages) &&
      fs.readdirSync(packages).find((d) => d.startsWith("Derailed.k9s_"));
    const candidates = [
      folder && path.join(packages, folder, file),
      path.join(winget, "Links", file),
    ];
    const found = candidates.find((exe) => exe && fs.existsSync(exe));
    if (found) return found;
  }

  // Not installed.
  return null;
}

// The default kubeconfig: the first file KUBECONFIG names, else ~/.kube/config.
function defaultKubeconfig(env = process.env, home = os.homedir()) {
  const first = (env.KUBECONFIG || "").split(path.delimiter).find(Boolean);
  return first || path.join(home, ".kube", "config");
}

// Which cluster to open, from what is on disk: Terraform's kubeconfig first
// (the k8s:tf path), else the default kubeconfig's kind context (the k8s:up
// path, and the copy kind keeps there while a cluster runs). Null: none yet.
function findCluster({ terraformConfigExists, defaultConfigText }) {
  if (terraformConfigExists) return { kubeconfig: TERRAFORM_KUBECONFIG };

  // A context entry's own name line, not a mention elsewhere in the file.
  const named = new RegExp(`^\\s*name:\\s*${CONTEXT}\\s*$`, "m");
  if (named.test(defaultConfigText || "")) return { context: CONTEXT };

  return null;
}

// k9s's arguments for a cluster: which kubeconfig or context, the app's
// namespace, and the pods list to open on.
function k9sArgs(cluster) {
  return [
    ...(cluster.kubeconfig ? ["--kubeconfig", cluster.kubeconfig] : []),
    ...(cluster.context ? ["--context", cluster.context] : []),
    "--namespace",
    NAMESPACE,
    "--command",
    "pods",
  ];
}

// The cluster as the disk shows it now. The default kubeconfig is read only to
// look for the context's name; nothing of it is printed.
function currentCluster() {
  let defaultConfigText = "";
  try {
    defaultConfigText = fs.readFileSync(defaultKubeconfig(), "utf8");
  } catch {
    // No default kubeconfig: only Terraform's can name the cluster.
  }
  return findCluster({
    terraformConfigExists: fs.existsSync(TERRAFORM_KUBECONFIG),
    defaultConfigText,
  });
}

// Waits until a cluster shows up, saying so now and then; Ctrl+C stops it.
function waitForCluster() {
  console.log(
    "\nNo cluster yet. Waiting for it: start it in another terminal with\n" +
      "  npm run k8s:tf:up     (or npm run k8s:tf:full to build, test and tear down)\n" +
      "Ctrl+C stops waiting.\n",
  );

  const since = Date.now();
  let said = since;

  return new Promise((resolve) => {
    const timer = setInterval(() => {
      const cluster = currentCluster();
      if (cluster) {
        clearInterval(timer);
        resolve(cluster);
        return;
      }
      if (Date.now() - said >= SAY_EVERY_MS) {
        said = Date.now();
        console.log(
          `Still waiting (${Math.round((said - since) / 1000)} s)...`,
        );
      }
    }, POLL_MS);
  });
}

// Finds k9s and the cluster (waiting for one), then hands the terminal to k9s.
// --print only says the command it would run, for the tests and for a check
// with no screen.
async function main(argv) {
  const printOnly = argv.includes("--print");
  const k9s = findK9s();

  // Not installed: say how, and stop.
  if (!k9s) {
    console.error(`\nk9s is not installed. Install it with:\n  ${INSTALL}\n`);
    process.exit(1);
  }

  // The cluster, now or once it is up.
  let cluster = currentCluster();
  if (!cluster && printOnly) {
    console.log("No cluster yet: start one with npm run k8s:tf:up.");
    return;
  }
  if (!cluster) cluster = await waitForCluster();

  // The command, shown first (paths only, never a kubeconfig's contents).
  const args = k9sArgs(cluster);
  console.log(`\n> k9s ${args.join(" ")}\n`);
  if (printOnly) return;

  // k9s takes over the terminal until it quits (:q or Ctrl+C). An .exe with
  // an argument list needs no shell.
  const child = spawn(k9s, args, { stdio: "inherit" });
  child.on("error", (error) => {
    console.error(`\nCould not start k9s: ${error.message}\n`);
    process.exit(1);
  });
  child.on("exit", (code) => process.exit(code === null ? 1 : code));
}

// Run when called as a script; the tests import the functions.
if (require.main === module) {
  main(process.argv.slice(2));
}

// What tests/e2e/infra/k8s-k9s.spec.ts checks.
module.exports = {
  CONTEXT,
  INSTALL,
  NAMESPACE,
  TERRAFORM_KUBECONFIG,
  defaultKubeconfig,
  findCluster,
  findK9s,
  k9sArgs,
};
