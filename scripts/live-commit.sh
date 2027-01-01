#!/usr/bin/env bash
# Prints the commit production says it was built from, or nothing if it does not say.
set -euo pipefail
page=$(curl -fsS --retry 3 --max-time 20 https://aavisitdesk.ketupatel2599.workers.dev/login) || exit 0
sed -nE 's/.*name="x-build-commit" content="([0-9a-f]{40})".*/\1/p' <<< "$page" | head -1
