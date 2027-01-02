#!/usr/bin/env bash
# Turns the result of a scheduled check into one GitHub issue per problem.
#
#   report-alert.sh outage|backup|timer <success|failure> [file with the check's output]
#
# Opens an issue when something starts to fail, says nothing more while it keeps
# failing, and closes it once it works. GitHub emails whoever it is assigned to.
# The repository is public, so the issue is too: it names checks, never data.
# Needs GH_TOKEN, GITHUB_REPOSITORY, ALERT_USER and RUN_URL.
set -euo pipefail

KIND="${1:-}"
RESULT="${2:-}"
OUTPUT="${3:-/dev/null}"

case "$KIND" in
  outage)
    title="The IT desk is not answering"
    about="The live site is not answering"
    back="The IT desk answers again."
    happened="Checks of the live IT desk have failed for about a minute:"
    advice="1. Open the desk and see for yourself.
2. If it began with a deploy: **Actions → Roll back**.
3. Otherwise look at https://www.cloudflarestatus.com and https://status.supabase.com"
    ;;
  backup)
    title="Last night's backup failed"
    about="The nightly backup did not work"
    back="The nightly backup works again."
    happened="The nightly backup of the live database did not finish. The desk itself is not affected, and earlier backups are still there."
    advice="1. Open the run below and read the step that failed.
2. Try again: **Actions → Nightly backup → Run workflow**.
3. Until it works, approving a deploy also makes a backup."
    ;;
  timer)
    title="The outage check has stopped running on time"
    about="The Cloudflare timer no longer starts the outage check"
    back="The outage check runs on time again."
    happened="The timer that checks the desk every 5 minutes has been silent for over an hour. The desk may be fine, but an outage could go unnoticed for hours."
    advice="1. Most likely its GitHub token has expired: make a new one and run \`npx wrangler secret put GITHUB_TOKEN --config monitor/wrangler.jsonc\`.
2. Otherwise look in Cloudflare at the Worker **aavisitdesk-monitor**, under Observability."
    ;;
  *) echo "Usage: report-alert.sh outage|backup|timer success|failure [output]"; exit 1 ;;
esac

open=$(gh issue list --repo "$GITHUB_REPOSITORY" --label "$KIND" --state open --limit 1 --json number --jq '.[0].number // empty')

if [ "$RESULT" = success ]; then
  if [ -n "$open" ]; then
    gh issue close "$open" --repo "$GITHUB_REPOSITORY" --comment "@$ALERT_USER $back $RUN_URL" > /dev/null
    echo "Works again: closed issue $open."
  else
    echo "All is well."
  fi
  exit 0
fi

if [ -n "$open" ]; then
  echo "Still failing: issue $open is already open."
  exit 0
fi

gh label create "$KIND" --repo "$GITHUB_REPOSITORY" --color B60205 --description "$about" --force > /dev/null
{
  [ -z "${TEST_RUN:-}" ] || printf '**This is a test of the alert. Nothing is wrong.**\n\n'
  echo "@$ALERT_USER $happened"
  echo
  if [ "$KIND" = outage ]; then
    sed -nE 's/^  FAIL  ([^:]*).*/- \1/p' "$OUTPUT" | grep . || echo "- the check itself did not finish"
    echo
  fi
  echo "$advice"
  echo
  echo "Details: $RUN_URL. This closes by itself once it works again."
} > body.md
gh issue create --repo "$GITHUB_REPOSITORY" --title "${TEST_RUN:+TEST: }$title" --label "$KIND" --assignee "$ALERT_USER" --body-file body.md
