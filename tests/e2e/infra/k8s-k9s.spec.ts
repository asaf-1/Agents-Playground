// A temp folder for a fake k9s, the script's own text, and paths.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The script's decisions, as plain functions.
import {
  CONTEXT,
  INSTALL,
  NAMESPACE,
  TERRAFORM_KUBECONFIG,
  defaultKubeconfig,
  findCluster,
  findK9s,
  k9sArgs,
} from "../../../scripts/k8s-k9s.js";

// The guard on scripts/k8s-k9s.js (npm run k8s:k9s, 2026-12-03): which cluster
// it opens, where it opens, how it finds k9s, and that it never prints a
// kubeconfig's contents. Offline: no k9s run, no cluster, no network.

// A default kubeconfig with the kind context in it, as kind writes it, with a
// stand-in for the admin key so the test can prove it is never printed.
const KIND_KUBECONFIG = [
  "apiVersion: v1",
  "clusters:",
  "- cluster:",
  "    certificate-authority-data: STAND-IN-CA",
  "    server: https://127.0.0.1:6443",
  `  name: ${CONTEXT}`,
  "contexts:",
  "- context:",
  `    cluster: ${CONTEXT}`,
  `    user: ${CONTEXT}`,
  `  name: ${CONTEXT}`,
  `current-context: ${CONTEXT}`,
  "users:",
  `- name: ${CONTEXT}`,
  "  user:",
  "    client-key-data: STAND-IN-KEY",
].join("\n");

test.describe("k9s for the kind cluster (guard)", () => {
  // Terraform's kubeconfig first (npm run k8s:tf:up), then the default
  // kubeconfig's kind context (npm run k8s:up), else none yet.
  test("opens Terraform's kubeconfig first, then the default kind context, else waits", () => {
    expected(
      "Terraform's file wins; else the kind context; a context named only in a comment or another cluster's file is no cluster",
    );
    const cases = [
      [
        { terraformConfigExists: true, defaultConfigText: KIND_KUBECONFIG },
        { kubeconfig: TERRAFORM_KUBECONFIG },
        "Terraform's file wins when both exist",
      ],
      [
        { terraformConfigExists: false, defaultConfigText: KIND_KUBECONFIG },
        { context: CONTEXT },
        "the default kubeconfig's kind context",
      ],
      [
        { terraformConfigExists: false, defaultConfigText: "" },
        null,
        "no kubeconfig at all: wait",
      ],
      [
        {
          terraformConfigExists: false,
          defaultConfigText: `# ${CONTEXT} was here\ncurrent-context: ""`,
        },
        null,
        "a mention that is not a context's name: wait",
      ],
      [
        {
          terraformConfigExists: false,
          defaultConfigText: "contexts:\n- context: {}\n  name: docker-desktop",
        },
        null,
        "another cluster only: wait",
      ],
    ] as const;
    for (const [disk, cluster, why] of cases) {
      expect(findCluster(disk), why).toEqual(cluster);
    }
  });

  // It opens where the app runs: its namespace and the pods list, on the
  // cluster it found.
  test("opens on the app's namespace and its pods", () => {
    expected(
      "--kubeconfig <Terraform's file> or --context kind-agents-playground, then --namespace agents-playground --command pods",
    );
    expect(NAMESPACE, "the namespace in k8s/").toBe("agents-playground");
    expect(
      k9sArgs({ kubeconfig: TERRAFORM_KUBECONFIG }),
      "the Terraform path",
    ).toEqual([
      "--kubeconfig",
      TERRAFORM_KUBECONFIG,
      "--namespace",
      NAMESPACE,
      "--command",
      "pods",
    ]);
    expect(k9sArgs({ context: CONTEXT }), "the kind CLI path").toEqual([
      "--context",
      CONTEXT,
      "--namespace",
      NAMESPACE,
      "--command",
      "pods",
    ]);
    expect(
      TERRAFORM_KUBECONFIG.replace(/\\/g, "/"),
      "the file k8s-tf.js writes and deletes",
    ).toMatch(/\/terraform\/agents-playground-config$/);
  });

  // KUBECONFIG decides the default file when set, like kubectl. The sample
  // paths have no drive letter: KUBECONFIG's separator is ":" on Linux, so a
  // "D:" path would split there (it did on GitHub's runner, 2026-12-03).
  test("reads the default kubeconfig where kubectl would", () => {
    expected("KUBECONFIG's first file when set; else <home>/.kube/config");
    const home = path.join(path.sep, "home", "someone");
    expect(
      defaultKubeconfig({}, home),
      "no KUBECONFIG: the home folder's",
    ).toBe(path.join(home, ".kube", "config"));
    const first = path.join(path.sep, "configs", "kind.yaml");
    const second = path.join(path.sep, "configs", "other.yaml");
    expect(
      defaultKubeconfig({ KUBECONFIG: first + path.delimiter + second }, home),
      "KUBECONFIG's first file",
    ).toBe(first);
  });

  // An editor opened before the install can't see k9s on PATH; winget's
  // folder is the fallback. Missing everywhere: null, and the script says how
  // to install it.
  test("finds k9s on PATH or in winget's folder, and says how to install it when missing", () => {
    expected(
      "PATH first; else winget's Derailed.k9s_ package folder; else null; the install command is winget's, by its exact id",
    );
    const root = mkdtempSync(path.join(tmpdir(), "k9s-guard-"));
    try {
      const onPath = path.join(root, "bin");
      const local = path.join(root, "local");
      const packageDir = path.join(
        local,
        "Microsoft",
        "WinGet",
        "Packages",
        "Derailed.k9s_Microsoft.Winget.Source_test",
      );

      // Nothing anywhere: null.
      expect(
        findK9s({ PATH: onPath, LOCALAPPDATA: local }, "win32"),
        "not installed",
      ).toBeNull();

      // Only in winget's package folder.
      mkdirSync(packageDir, { recursive: true });
      mkdirSync(onPath, { recursive: true });
      writeFileSync(path.join(packageDir, "k9s.exe"), "");
      expect(
        findK9s({ PATH: onPath, LOCALAPPDATA: local }, "win32"),
        "winget's folder when PATH lacks it",
      ).toBe(path.join(packageDir, "k9s.exe"));

      // On PATH: PATH wins.
      writeFileSync(path.join(onPath, "k9s.exe"), "");
      expect(
        findK9s({ PATH: onPath, LOCALAPPDATA: local }, "win32"),
        "PATH first",
      ).toBe(path.join(onPath, "k9s.exe"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    fact("install", INSTALL);
    expect(INSTALL, "winget, by the exact id").toBe(
      "winget install --id Derailed.k9s --exact",
    );
  });

  // The kubeconfig holds the cluster's admin key: the script reads the default
  // one only to find a name, and prints paths, never contents.
  test("never prints a kubeconfig's contents", () => {
    expected(
      "the command it shows has paths and names only; the script never logs what it reads",
    );
    const shown = [
      ...k9sArgs(
        findCluster({
          terraformConfigExists: false,
          defaultConfigText: KIND_KUBECONFIG,
        }) as { context: string },
      ),
    ].join(" ");
    fact("shown", shown);
    expect(shown, "no key").not.toContain("STAND-IN-KEY");
    expect(shown, "no certificate").not.toContain("STAND-IN-CA");

    // In the code: whatever is read from a kubeconfig never reaches a log.
    const code = readFileSync("scripts/k8s-k9s.js", "utf8");
    const logs = [...code.matchAll(/console\.(log|error)\(([^;]*)\);/g)].map(
      (m) => m[2],
    );
    fact("log calls", logs.length);
    for (const call of logs) {
      expect(call, "a log never prints the kubeconfig's text").not.toMatch(
        /defaultConfigText|readFileSync/,
      );
    }
  });
});
