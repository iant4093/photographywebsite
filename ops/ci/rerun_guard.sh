#!/usr/bin/env bash
set -euo pipefail

# GitHub's "Re-run" repeats a release with its original commit. Once a later
# release has run, that would put older code back over a newer site. Releases
# wait for each other, so any later run that finished came before this attempt.
: "${GH_TOKEN:?GH_TOKEN is required}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${GITHUB_RUN_NUMBER:?GITHUB_RUN_NUMBER is required}"
: "${GITHUB_RUN_ATTEMPT:?GITHUB_RUN_ATTEMPT is required}"

[[ "$GITHUB_RUN_ATTEMPT" != 1 ]] || exit 0
later="$(gh api "repos/${GITHUB_REPOSITORY}/actions/workflows/release-production.yml/runs?branch=main&status=completed&per_page=100" \
  | jq --argjson number "$GITHUB_RUN_NUMBER" \
    '[.workflow_runs[] | select(.run_number > $number and .conclusion != "cancelled")] | length')"
if [[ "$later" != 0 ]]; then
  echo '::error::A newer release has already run. Re-run the newest one instead, or use the manual redeploy to go back on purpose.'
  exit 2
fi
