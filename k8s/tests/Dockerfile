# The website's tests, as an image for the Kubernetes Jobs of
# `npm run k8s:test:jobs` (scripts/k8s-jobs.js, plan
# md/plans/k8s-test-jobs-plan.md).
#
# It starts FROM the image Dockerfile.e2e builds (the pinned Playwright image
# plus `npm ci`), which scripts/k8s-jobs.js builds first as
# agents-playground-e2e:local. So there is one pinned base to keep current,
# the one the infra updater already bumps, and this file never names a
# version of its own.
#
# What goes in: scripts/k8s-jobs.js streams git's own file list as the whole
# build context (`git ls-files --cached --others --exclude-standard`), so
# everything git ignores, every private file among them (test-runner/.env,
# md/, obsidian-vault/STATUS.md, the glossary), never reaches the image.
# Dockerfile.dockerignore next to this file is a second net.
#
# Kubernetes never applies anything in k8s/tests/: Terraform reads only
# k8s/*.yaml, and npm run k8s:deploy and k8s-canary.yml apply k8s/ without
# going into sub-folders.

FROM agents-playground-e2e:local

# The image's working folder, where Dockerfile.e2e put node_modules.
WORKDIR /workspace

# The code, owned by root and only read by the tests; the Job mounts the few
# folders the tests write to (/tmp, /dev/shm, .artifacts, obsidian-vault).
COPY . .

# The Obsidian notes git tracks, moved aside: the agent scenarios write notes
# into obsidian-vault/, so the Job mounts an empty, writable folder there and
# scripts/k8s-jobs/run-area.js copies these into it before the tests start.
RUN mv obsidian-vault /opt/obsidian-vault-seed

# The Playwright image's own non-root user (pwuser), by number, so Kubernetes'
# runAsNonRoot can check it.
USER 1001:1001

# One part of the website's tests: TEST_PART, SITE_URL and WORKERS come from
# the Job.
CMD ["node", "scripts/k8s-jobs/run-area.js"]
