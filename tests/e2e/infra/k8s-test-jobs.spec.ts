// Reads the files the guard checks.
import { readFileSync } from "node:fs";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The parts, from the same module the Jobs use.
import {
  LEFT_OUT,
  PARTS,
  readCatalog,
  specsOf,
  splitCatalog,
} from "../../../scripts/k8s-jobs/areas.js";
// The launcher's own functions.
import {
  countsOf,
  gitFiles,
  parseArgs,
  renderJob,
  TEMPLATE,
} from "../../../scripts/k8s-jobs.js";

// The guard on npm run k8s:test:jobs (2026-12-03, plan
// md/plans/k8s-test-jobs-plan.md): every website spec runs in exactly one
// part, the Jobs keep the website's security settings, nothing else ever
// applies them, and the test image keeps private files out. Offline: no
// Docker, no cluster.

// A file's text.
function text(file: string): string {
  return readFileSync(file, "utf8");
}

test.describe("Website tests as Kubernetes Jobs (guard)", () => {
  // A new spec joins a part by itself; one that fits none fails here, so a
  // test can never be quietly left out of the cluster run.
  test("every website spec runs in exactly one part, and only the repo's own checks are left out", () => {
    expected(
      "no spec fits no part; no file in two parts; the left-out specs are all infra; the parts' tests add up to every browser test but infra's",
    );
    const catalog = readCatalog();
    const split = splitCatalog(catalog);
    fact(
      "parts",
      split.parts.map(
        (part) => `${part.key} ${part.files.length}/${part.tests}`,
      ),
    );

    expect(split.unmatched, "every spec fits a part").toEqual([]);
    const files = split.parts.flatMap((part) => part.files);
    expect(new Set(files).size, "no file is in two parts").toBe(files.length);

    const specs = specsOf(catalog);
    const infra = specs.filter((spec: { name: string }) =>
      LEFT_OUT.test(spec.name),
    );
    expect(split.leftOut.length, "only infra is left out").toBe(infra.length);
    const total = split.parts.reduce((n, part) => n + part.tests, 0);
    const expectedTotal = specs
      .filter((spec: { name: string }) => !LEFT_OUT.test(spec.name))
      .reduce(
        (n: number, spec: { testCount?: number }) => n + (spec.testCount || 0),
        0,
      );
    fact("website tests", total);
    expect(total, "the parts hold every website test").toBe(expectedTotal);
    for (const part of split.parts) {
      expect(part.files.length, `${part.label} has spec files`).toBeGreaterThan(
        0,
      );
    }
  });

  // The Job runs the tests the way the website's own pod runs: not root, no
  // escalation, nothing written but its scratch folders.
  test("the Job keeps the website's security settings and never wears the website's label", () => {
    expected(
      "non-root 1001, no privilege escalation, read-only root, every capability dropped, RuntimeDefault seccomp, no service-account token, never pulled, no retry, removed after 10 minutes; app: website-tests, never app: agents-playground",
    );
    const job = text(TEMPLATE);
    const needed = [
      "kind: Job",
      "namespace: agents-playground",
      "app: website-tests",
      "backoffLimit: 0",
      "ttlSecondsAfterFinished: 600",
      "automountServiceAccountToken: false",
      "runAsNonRoot: true",
      "runAsUser: 1001",
      "type: RuntimeDefault",
      "imagePullPolicy: Never",
      "allowPrivilegeEscalation: false",
      "readOnlyRootFilesystem: true",
      "- ALL",
      "medium: Memory",
    ];
    for (const line of needed) {
      expect(job, `the Job has "${line}"`).toContain(line);
    }
    // The website's Service and NetworkPolicy select app: agents-playground.
    // The settings only: the file's comments name that label to explain it.
    const settings = job
      .split("\n")
      .map((line) => line.replace(/#.*$/, ""))
      .join("\n");
    expect(settings, "never the website's own label").not.toMatch(
      /app:\s*agents-playground\b/,
    );
  });

  // One copy per part changes exactly the marked lines; a template that lost
  // one stops the run instead of starting the wrong Job.
  test("a part's Job changes only its marked lines, and a missing line stops the run", () => {
    expected(
      "bank-api: its name, label twice, TEST_PART, the run's image tag, 3Gi and the workers, and no other line; a template without a marked line throws",
    );
    const template = text(TEMPLATE);
    const job = renderJob(template, {
      part: "bank-api",
      tag: "0123456789ab",
      memory: "3Gi",
      workers: 2,
    });
    const before = template.split("\n");
    const after = job.split("\n");
    expect(after.length, "the same number of lines").toBe(before.length);
    const changed = after.filter((line, i) => line !== before[i]);
    fact(
      "changed lines",
      changed.map((line) => line.trim()),
    );
    expect(changed.map((line) => line.trim())).toEqual([
      "name: tests-bank-api # per part",
      "part: bank-api # per part",
      "part: bank-api # per part",
      "image: agents-playground-tests:0123456789ab # per part: the run's tag",
      "value: bank-api # per part",
      'value: "2" # per run: --workers',
      "memory: 3Gi # per part",
    ]);

    const broken = template.replace("memory: 2Gi # per part", "memory: 2Gi");
    expect(
      () =>
        renderJob(broken, {
          part: "canary",
          tag: "0123456789ab",
          memory: "2Gi",
          workers: 1,
        }),
      "a lost marked line stops the run",
    ).toThrow(/memory: 2Gi # per part/);
  });

  // k8s/tests/ is the launcher's alone: the cluster builds and the canary
  // apply only the files directly in k8s/.
  test("only the launcher applies k8s/tests/, and it removes only its own Jobs", () => {
    expected(
      "Terraform reads k8s/*.yaml only; k8s:deploy applies k8s/ without going into folders; the canary copies k8s/*.yaml; the launcher applies from stdin and deletes only app=website-tests",
    );
    expect(
      text("terraform/main.tf"),
      "Terraform reads only the files directly in k8s/",
    ).toContain('fileset(local.manifest_dir, "*.yaml")');

    const deploy = JSON.parse(text("package.json")).scripts["k8s:deploy"];
    expect(deploy, "k8s:deploy applies k8s/").toContain(
      "kubectl apply -f k8s/",
    );
    expect(deploy, "without going into folders").not.toMatch(
      /\s(-R|--recursive)\b/,
    );
    expect(
      text(".github/workflows/k8s-canary.yml"),
      "the canary copies only k8s/*.yaml",
    ).toContain("cp k8s/*.yaml");

    const launcher = text("scripts/k8s-jobs.js");
    const applies = [...launcher.matchAll(/"apply"[^)]*/g)].map((m) => m[0]);
    fact("applies", applies);
    for (const apply of applies) {
      expect(apply, "applies only the rendered Job, from stdin").toContain(
        '"-f", "-"',
      );
    }
    const deletes = [...launcher.matchAll(/"delete"[^)]*/g)].map((m) => m[0]);
    fact("deletes", deletes);
    expect(deletes.length, "one delete").toBe(1);
    expect(deletes[0], "only its own Jobs").toContain('"app=website-tests"');
  });

  // The image is built on the PC, where private files live: it is built from
  // git's own list, so nothing git ignores goes in; its ignore file is a
  // second net; it runs as the Playwright image's own non-root user.
  test("the test image keeps private files out and runs as a non-root user", () => {
    expected(
      "built from git ls-files --exclude-standard, which lists no md/, .env or private note; the ignore file names them too; FROM the Dockerfile.e2e image (no pin of its own); USER 1001; the notes git tracks are in, set aside for a writable copy",
    );
    const launcher = text("scripts/k8s-jobs.js");
    expect(launcher, "the image is built from git's list").toMatch(
      /"ls-files",\s*"-z",\s*"--cached",\s*"--others",\s*"--exclude-standard"/,
    );
    expect(launcher, "streamed as the whole context").toMatch(
      /"build",\s*"-f",\s*"k8s\/tests\/Dockerfile",[^\]]*"-"\]/,
    );

    const files = gitFiles();
    fact("files in the image's context", files.length);
    // A real .env, never the tracked .env.example (placeholders only).
    const privateFiles = files.filter((file) =>
      /^md\/|(^|\/)\.env($|\.(?!example$))|^obsidian-vault\/(STATUS\.md|Snapshots\/(?!README)|Inbox\/Agents\/(?!\.gitkeep)|Reports\/(?!README))/.test(
        file,
      ),
    );
    expect(privateFiles, "no private file in git's list").toEqual([]);
    expect(
      files.filter((file) => file.startsWith("obsidian-vault/")).length,
      "the shared notes the agent scenarios need are in",
    ).toBeGreaterThan(0);

    const ignore = text("k8s/tests/Dockerfile.dockerignore").split(/\r?\n/);
    for (const entry of [
      "md",
      "obsidian-vault/STATUS.md",
      "obsidian-vault/Snapshots",
      "**/.env",
      "**/.env.*",
      ".claude",
    ]) {
      expect(ignore, `${entry} stays out (second net)`).toContain(entry);
    }

    expect(text(TEMPLATE), "the notes get a writable folder").toContain(
      "mountPath: /workspace/obsidian-vault",
    );
    const dockerfile = text("k8s/tests/Dockerfile");
    expect(dockerfile, "built on the Dockerfile.e2e image").toMatch(
      /^FROM agents-playground-e2e:local$/m,
    );
    expect(dockerfile, "no pinned version of its own").not.toMatch(
      /^FROM .*(@sha256:|mcr\.microsoft\.com)/m,
    );
    expect(dockerfile, "not root").toMatch(/^USER 1001:1001$/m);
  });

  // The verdicts come from the end of each part's log; the options stay in
  // range.
  test("reads a part's counts from its log, and keeps the options in range", () => {
    expected(
      "'200 passed', '2 failed', '1 skipped' read back; --parallel 1-7, --workers 1-4, a known --part",
    );
    expect(
      countsOf("  ✓ a\n\n  2 failed\n  1 skipped\n  200 passed (3.1m)\n"),
    ).toEqual({ failed: 2, skipped: 1, passed: 200 });
    expect(parseArgs([]), "the defaults").toEqual({
      parts: null,
      parallel: 3,
      workers: 1,
    });
    expect(parseArgs(["--part", "bank-api,canary"]).parts).toEqual([
      "bank-api",
      "canary",
    ]);
    expect(() => parseArgs(["--parallel", "0"]), "at least one part").toThrow();
    expect(
      () => parseArgs(["--parallel", String(PARTS.length + 1)]),
      "at most every part",
    ).toThrow();
    expect(() => parseArgs(["--workers", "5"]), "at most 4 workers").toThrow();
    expect(() => parseArgs(["--part", "nope"]), "a known part").toThrow(
      /No part "nope"/,
    );
  });
});
