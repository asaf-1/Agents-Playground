# Kubernetes, Terraform and the canary

[← Back to the README](../../README.md)

The app also runs inside a real Kubernetes cluster. kind runs the cluster as a
Docker container on your machine, and Terraform builds it. No cloud account and
no registry; the one secret on GitHub is a read-only Docker Hub token, so the
canary's image downloads are not rate-limited as anonymous ones are.

```mermaid
flowchart LR
  up["npm run k8s:tf:up"] --> tf["Terraform<br/>cluster, image load,<br/>ingress controller,<br/>every manifest in k8s/"]
  tf --> kind["kind cluster"]
  kind --> direct["127.0.0.1:4273<br/>direct"]
  kind --> host["127.0.0.1:4280<br/>bank.local"]
```

- **Terraform** (`terraform/`) builds the cluster from `kind/kind-config.yaml`,
  loads the app image, installs the ingress controller, and applies every
  manifest in `k8s/` unchanged — so a new one is picked up with no code change.
  It is three modules — `cluster`, `ingress` and `app` — under one short root
  that reads the files, so a managed cluster would swap only `cluster`. Run it
  again with nothing changed and the app is left alone (only ingress-nginx's
  two one-shot setup Jobs, which Kubernetes deletes once they finish, are
  re-run); after a code change it rolls out the new version.
- **The app runs in its own namespace**, `agents-playground`, with its settings
  in a ConfigMap, as a non-root user, on a read-only filesystem, and under the
  runtime's default seccomp profile. A NetworkPolicy limits it to its own port
  inbound and DNS outbound.
- **Two ways in.** `127.0.0.1:4273` goes straight to the app, which is what the
  tests use. `127.0.0.1:4280` is the ingress controller — ingress-nginx, kept
  unchanged in `ingress-nginx/` with its version and checksum beside it — which
  routes by hostname — add `127.0.0.1 bank.local` to your hosts file and open
  `http://bank.local:4280`, or send the name yourself with
  `curl -H "Host: bank.local" http://127.0.0.1:4280/api/bank/health/ready`. A
  new Ingress takes a few seconds to go live after the cluster is up.
- **Kubernetes** gates the rollout on the bank's own checks: startup and
  liveness probes ask `/api/bank/health/live` (the bank is running, never the
  database), and the readiness probe asks `/api/bank/health/ready` (its
  database answers and every migration ran). Traffic waits for the database,
  but a slow database never restarts the bank. One replica, because the app
  keeps its state in memory.
- **Watch it live with k9s.** `npm run k8s:k9s` opens
  [k9s](https://github.com/derailed/k9s) (a terminal screen for Kubernetes,
  free, `winget install --id Derailed.k9s --exact`) on the app's namespace and
  its pods. It finds the cluster by itself (Terraform's kubeconfig, else the
  `kind-agents-playground` context), and with no cluster yet it waits: start it
  first, then `npm run k8s:tf:full` in a second terminal, and watch the whole
  run, build to teardown. `l` shows a pod's log, `d` its details, `0` every
  namespace, `:q` quits. It never prints the kubeconfig (it holds the
  cluster's admin key).
- **The website's tests inside the cluster.** `npm run k8s:test:jobs` runs
  the website's Playwright tests (649 of them; the repo's own checks in
  `tests/e2e/infra/` are left out) inside the cluster, next to the app, as
  seven Kubernetes Jobs named like the test runner's headings:
  `tests-bank-screens`, `tests-bank-api`, `tests-planted-faults`,
  `tests-react-app`, `tests-classic-site`, `tests-agent-scenarios`,
  `tests-canary`. Three run at once, because the app has one CPU; each is a
  pod in k9s with its tests in its log, and the command ends with a PASS or
  FAIL line per part (about five and a half minutes on a PC) and each part's
  log in `.artifacts/k8s-jobs/`. The test image is built from git's own file
  list, so nothing git ignores (a `.env`, private notes) can get into it;
  its pods run as a non-root user on a read-only disk. The Jobs remove
  themselves 10 minutes after they end. `npm test`, `k8s:test` and
  `k8s:tf:full` are unchanged; this is one more way, for watching.

<p align="center">
  <img src="../assets/k8s-jobs.gif" alt="k9s showing the website's pod, then the test parts starting, finishing, one part's live log, and the seven PASS lines" width="900" />
</p>

- **The canary**, `.github/workflows/k8s-canary.yml`, builds a cluster on a
  GitHub runner, deploys the exact commit, and runs the bank canary
  (`npm run test:canary`) against it. It builds the cluster with Terraform or with the kind CLI,
  one per run: `kubernetes.provisioner` in `pipeline.config.json` is the switch,
  and a manual run can override it. It runs after every merge to `main`, because
  `kubernetes.enabled` is `true`, and on a manual dispatch.
- **Infra bots**, all free and advisory, so none of them blocks a merge:
  - `terraform-validate.yml` checks every PR that touches `terraform/`,
    `kind/` or `k8s/`: `terraform fmt`, `validate`, the guard tests in
    `terraform/tests/`, a plan, TFLint (rules in `terraform/.tflint.hcl`), and
    that the lock file still covers Windows and Linux. It builds no cluster.
    It checks `terraform-github/` the same way, minus the plan.
  - `infra-scan.yml` runs Trivy over `terraform/`, `k8s/` and both Dockerfiles
    and lists unsafe settings in the job summary. It reports, never fails.
  - Dependabot (`.github/dependabot.yml`) opens a PR when a Terraform provider
    ships a new version, once that version is 7 days old. The version lives in
    one place, `terraform/versions.tf` and the lock file; the modules only say
    `>=`, so Dependabot's two files are the whole change. The node image is not
    pinned by hand: it follows the kind inside the provider (Kubernetes 1.37 on
    `tehcyx/kind` 0.13.0).
  - Those PRs merge themselves. `dependabot-auto-merge.yml` takes only
    Dependabot's own PRs that change nothing outside `terraform/` and
    `terraform-github/`, waits for their gates, builds the real cluster with
    the new version (the Kubernetes canary on the bot's branch), then merges
    and starts the post-merge runs. It never starts a cluster canary while
    another is running, and never a second set of post-merge runs on a
    commit that already has its own. A red gate or cluster leaves the PR open
    for a person. Its dry run by hand changes nothing.
  - Every other pinned tool is checked against its own source: Playwright and
    its Docker image, Node, the npm packages, Terraform, kind, TFLint, Trivy
    and ZAP. Every Tuesday `infra-updates.yml` moves each one with its
    checksum and its partners, only to releases at least 7 days old, and
    opens a PR that merges itself the same way; on your own PC,
    `npm run infra:update` (or the `/update-infra` skill) does the same when
    you want it sooner. Majors, GitHub Actions, Prettier and
    `pr-validation.yml` are listed for a person, never changed. A test on
    every PR checks the pinned copies agree, and `/recall` pulls the result to
    your PC.
  - `neon-branch-tests.yml` gives each PR a throwaway copy of the live database
    and runs `npm run test:db` against it, then deletes the copy — on success,
    on failure, and again when the PR closes. It skips on pull requests from
    forks, which have no access to the key.
- **The repository's own settings are code too.** `terraform-github/` holds
  the ruleset that protects `main` — a pull request, a green `Pre-Merge Gate`,
  no deleting or force-pushing, nobody exempt — plus the labels, the
  description and topics, and which merge buttons exist. Terraform adopted
  them with import blocks instead of recreating them, so the first plan read
  12 to import and nothing to create or destroy. The state lives in HCP
  Terraform; Terraform itself runs on your machine with a token scoped to this
  one repository, never in CI. Guard tests refuse a plan that drops the gate,
  adds a bypass or removes the `ai-reviewed` label, and `prevent_destroy` turns
  a destroy of the repository or the ruleset into an error.

```bash
npm run k8s:tf:full      # build the cluster, run the whole suite in it, tear it down
npm run k8s:tf:up        # build or update the cluster and the app
npm run k8s:test         # the bank canary against the cluster
npm run k8s:test:full    # the whole suite against the cluster
npm run k8s:k9s          # watch the cluster live in k9s (waits for it if it isn't up)
npm run k8s:test:jobs    # the website's tests inside the cluster, as seven Jobs
npm run k8s:tf:check     # format, validity and the guard tests, no cluster
npm run k8s:tf:down      # delete the cluster and the app image
npm run github:tf:check  # format, validity and the guard tests for the GitHub settings
npm run github:tf:plan   # what Terraform would change on GitHub; the first plan only imports
npm run github:tf:apply  # make GitHub match the file, after you type yes
```

Needs Docker, kind, kubectl and Terraform 1.16+ (`winget install Hashicorp.Terraform`);
k9s for `k8s:k9s` (`winget install --id Derailed.k9s --exact`). The first
`k8s:test:jobs` builds the Playwright image once (4.22 GB, kept as a cache).
The GitHub settings need only Terraform, an HCP Terraform login and a
fine-grained token in `TF_VAR_github_token`.
Design and trade-offs: **[`docs/kubernetes-canary-plan.md`](../kubernetes-canary-plan.md)**.
