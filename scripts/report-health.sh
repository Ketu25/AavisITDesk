#!/usr/bin/env bash
# Turns the result of check-health.mjs into one GitHub issue per outage.
#
#   report-health.sh <success|failure> <file with the check's output>
#
# Opens an issue when the desk goes down, says nothing more while it stays down,
# and closes it once the desk is back. GitHub emails whoever it is assigned to.
# The repository is public, so the issue is too: it names checks, never data.
# Needs GH_TOKEN, GITHUB_REPOSITORY, ALERT_USER and RUN_URL.
set -euo pipefail

RESULT="$1"
OUTPUT="$2"
LABEL="outage"

open=$(gh issue list --repo "$GITHUB_REPOSITORY" --label "$LABEL" --state open --limit 1 --json number --jq '.[0].number // empty')

if [ "$RESULT" = success ]; then
  if [ -n "$open" ]; then
    gh issue close "$open" --repo "$GITHUB_REPOSITORY" --comment "@$ALERT_USER The IT desk answers again. $RUN_URL" > /dev/null
    echo "Back up: closed issue $open."
  else
    echo "All is well."
  fi
  exit 0
fi

if [ -n "$open" ]; then
  echo "Still down: issue $open is already open."
  exit 0
fi

gh label create "$LABEL" --repo "$GITHUB_REPOSITORY" --color B60205 --description "The live site is not answering" --force > /dev/null
{
  [ -z "${TEST_RUN:-}" ] || printf '**This is a test of the alert. The desk is fine.**\n\n'
  echo "@$ALERT_USER Checks of the live IT desk have failed for about a minute:"
  echo
  sed -nE 's/^  FAIL  ([^:]*).*/- \1/p' "$OUTPUT" | grep . || echo "- the check itself did not finish"
  echo
  echo "1. Open the desk and see for yourself."
  echo "2. If it began with a deploy: **Actions → Roll back**."
  echo "3. Otherwise look at https://www.cloudflarestatus.com and https://status.supabase.com"
  echo
  echo "Details: $RUN_URL. This closes by itself when the desk answers again."
} > body.md
gh issue create --repo "$GITHUB_REPOSITORY" --title "${TEST_RUN:+TEST: }The IT desk is not answering" --label "$LABEL" --assignee "$ALERT_USER" --body-file body.md
