#!/usr/bin/env bash
# a11y gate for any CI system. `<a11y> ci --script --config a11y.config.json` fills the <PLACEHOLDERS> and deletes the blocks the
# project does not use, then prints the script (`--write` saves a11y-gate.sh next to a11y.config.json, executable).
# Blocks: `# a11y:block <name>` ... `# a11y:end` (they can nest). An optional `# a11y:else` splits a block: the part after it
# stays when the block is deleted. Block names: corepack, project-install, env, lint, walk.
#
# a11y:output-starts-here
# This script does not set up Node, cache anything or upload artifacts: your CI file does that. It needs Node <NODE_MAJOR> or later on PATH.
# Keep `.a11y/` (the gate's raw output)<LINT_REPORT_NOTE> as artifacts of the job, also when it fails.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

# The kit commit, set once: it is `kit.commit` in a11y.config.json. To bump it, change that and re-run `<A11Y> ci --script --write --force`.
A11Y_COMMIT=<COMMIT>

# Node: the kit needs <NODE_MAJOR> or later.
if ! command -v node >/dev/null 2>&1; then
  echo "a11y-gate: node is not on PATH. Set Node <NODE_MAJOR> or later up in your CI file." >&2
  exit 2
fi
node_major="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$node_major" -lt <NODE_MAJOR> ]; then
  echo "a11y-gate: Node <NODE_MAJOR> or later is needed, found $(node -v). Set Node up in your CI file." >&2
  exit 2
fi

# a11y:block walk
# The walk's Chromium needs glibc and `install-browser --with-deps` uses apt, so an Alpine image cannot run it.
if [ -e /etc/alpine-release ]; then
  echo "a11y-gate: this is an Alpine image. The walk needs a Debian-based image (node:24, node:24-bookworm-slim, or the Playwright image mcr.microsoft.com/playwright), not -alpine: its Chromium needs glibc and install-browser --with-deps uses apt." >&2
  exit 2
fi
# a11y:end

# a11y:block env
# Secrets: the `valueEnv` of the main flows and the setup flows they run `after`, plus `stack.app.secretEnv`. Their values must come from the CI's secret store; they are never printed.
missing=""
for name in <ENV_NAMES>; do
  if [ -z "${!name:-}" ]; then missing="$missing $name"; fi
done
if [ -n "$missing" ]; then
  echo "a11y-gate: these environment variables are not set or empty:$missing" >&2
  exit 2
fi
# a11y:end

# a11y:block corepack
if ! command -v corepack >/dev/null 2>&1; then
  echo "a11y-gate: corepack is not installed (Node 25 and later do not bundle it). Install it (npm install -g corepack) or use Node 24." >&2
  exit 2
fi
corepack enable
# a11y:end
# a11y:block project-install
<INSTALL_COMMAND>
# a11y:end

# a11y:block lint
# The command below writes the lint report (ESLint or html-validate JSON). Exit 1 (problems found) is fine: the gate compares
# with known-failures. Exit 2 or more (the linter itself broke) fails the script.
set +e
<LINT_COMMAND>
code=$?
set -e
if [ "$code" -ge 2 ]; then exit "$code"; fi
# a11y:end

# a11y:block walk
# The kit's browser.
# a11y:block mock
# The gate itself starts the mock and the app for each data state and stops them; their logs are in `.a11y/`.
# a11y:else
# The gate itself starts the app and stops it; its log is in `.a11y/`.
# a11y:end
<A11Y> install-browser --with-deps
# a11y:end

# On pull requests the gate also lists the known failures added since the base branch. A11Y_BASE_REF wins; otherwise the
# target branch the CI exports: Jenkins CHANGE_TARGET, Bitbucket BITBUCKET_PR_DESTINATION_BRANCH, GitLab CI_MERGE_REQUEST_TARGET_BRANCH_NAME.
base="${A11Y_BASE_REF:-}"
for candidate in "${CHANGE_TARGET:-}" "${BITBUCKET_PR_DESTINATION_BRANCH:-}" "${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"; do
  if [ -z "$base" ]; then base="$candidate"; fi
done
base_ref=""
if [ -n "$base" ]; then
  if ! git check-ref-format --branch "$base" >/dev/null 2>&1; then
    echo "a11y-gate: the base branch name is not a valid branch name: $base" >&2
    exit 2
  fi
  # The base ref only lists the known failures added since the base branch; it never changes the exit code. A failed fetch (no credentials, no network) is a warning.
  if git fetch --depth=1 origin "+refs/heads/$base:refs/remotes/origin/$base"; then
    base_ref="origin/$base"
  else
    echo "a11y-gate: could not fetch origin/$base; running the gate without --base-ref (added known failures are not listed)." >&2
  fi
fi

# a11y:block walk
<A11Y> gate --config a11y.config.json --flows main <LINT_ARGS> ${base_ref:+--base-ref "$base_ref"}
# a11y:else
<A11Y> gate --config a11y.config.json --lint-only <LINT_ARGS> ${base_ref:+--base-ref "$base_ref"}
# a11y:end
