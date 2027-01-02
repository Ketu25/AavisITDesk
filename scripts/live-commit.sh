#!/usr/bin/env bash
# Prints the commit a site says it was built from, or nothing if it does not say.
#
#   live-commit.sh [production|staging]
set -euo pipefail
case "${1:-production}" in
  production) url=https://aavisitdesk.ketupatel2599.workers.dev ;;
  staging) url=https://aavisitdesk-staging.ketupatel2599.workers.dev ;;
  *) echo "Usage: live-commit.sh [production|staging]" >&2; exit 1 ;;
esac
page=$(curl -fsS --retry 3 --max-time 20 "$url/login") || exit 0
sed -nE 's/.*name="x-build-commit" content="([0-9a-f]{40})".*/\1/p' <<< "$page" | head -1
