#!/usr/bin/env bash
# Puts an earlier version of the site back, then checks it.
#
#   roll-back.sh production|staging [version]
#
# Without a version it takes the one that was live before the current one, so
# running it twice goes back and then forward again. Migrations are not undone.
# Anyone can read this output on GitHub: print versions and commits only.
set -euo pipefail

TARGET="${1:-}"
VERSION="${2:-}"
# Secrets belong to a version. Production's older ones hold a Supabase key that is
# switched off, so adding people and auto-assign would fail on them.
OLDEST_PRODUCTION="2027-01-01T22:58:00Z"

case "$TARGET" in
  production) ENVIRONMENT="" ;;
  staging) ENVIRONMENT="staging" ;;
  *) echo "Usage: roll-back.sh production|staging [version]"; exit 1 ;;
esac
if [ -n "$VERSION" ] && ! [[ "$VERSION" =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]]; then
  echo "That is not a version. It looks like 6f669dae-c117-4e4d-81d9-c178c5edc077."
  exit 1
fi

wrangler() { npx --no-install wrangler "$@" --env="$ENVIRONMENT"; }
live_version() { wrangler deployments status --json | jq -er '.versions | max_by(.percentage) | .version_id'; }

current=$(live_version)
if [ -z "$VERSION" ]; then
  VERSION=$(wrangler deployments list --json | jq -er --arg current "$current" \
    'sort_by(.created_on) | map(.versions | max_by(.percentage) | .version_id) | map(select(. != $current)) | last // empty') ||
    { echo "There is no earlier version to go back to."; exit 1; }
fi
if [ "$VERSION" = "$current" ]; then
  echo "$TARGET already runs $VERSION."
  exit 1
fi

created=$(wrangler versions view "$VERSION" --json | jq -er '.metadata.created_on') ||
  { echo "Cloudflare does not know version $VERSION."; exit 1; }
if [ "$TARGET" = production ] && [[ "$created" < "$OLDEST_PRODUCTION" ]]; then
  echo "Version $VERSION is from $created, before the Supabase key was replaced."
  echo "Adding people and auto-assign would not work on it. Choose a newer one."
  exit 1
fi

before=$(scripts/live-commit.sh "$TARGET")
echo "Going from $current"
echo "        to $VERSION, made $created"
wrangler rollback "$VERSION" --yes --message "Rolled back from $current" > /dev/null
[ "$(live_version)" = "$VERSION" ] || { echo "Cloudflare did not switch to it."; exit 1; }

# The old site can still answer for a few seconds.
for _ in $(seq 1 10); do
  now=$(scripts/live-commit.sh "$TARGET")
  [ "$now" = "$before" ] || break
  sleep 3
done
if [ "$now" = "$before" ]; then
  echo "It still says it runs commit ${now:0:7}: both versions were built from the same one."
else
  echo "It went from commit ${before:0:7} to ${now:0:7}."
fi
node scripts/check-site.mjs "$TARGET" "$now"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## $TARGET was put back to an earlier version"
    echo
    echo "- Now: \`$VERSION\`, commit \`${now:0:7}\`"
    echo "- Before: \`$current\`, commit \`${before:0:7}\`"
    echo
    echo "**This does not change main.** Approving the next deploy puts whatever main holds live, so fix or revert the problem there first."
  } >> "$GITHUB_STEP_SUMMARY"
fi
