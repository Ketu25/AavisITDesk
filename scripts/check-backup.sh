#!/bin/bash
# Proves that an encrypted backup can be opened and restored.
#
#   check-backup.sh [--keep] <name of the backup in the bucket, or a downloaded .age file>
#
# Downloads it if needed, opens it with the private key, restores it into a
# throwaway database with no network, prints only counts, and removes everything
# it unpacked. Needs Docker, age, and `npx wrangler login` to download. Touches
# neither production nor the bucket.
#
# --keep leaves that database running, to look something up in it. It holds real
# staff data: remove it as soon as you are done, with the command it prints.
set -euo pipefail
umask 077
export PATH=/opt/homebrew/bin:$PATH WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true

KEY="${BACKUP_KEY:-$HOME/AavisITDesk-backups/backup-key.txt}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="public.ecr.aws/supabase/postgres:17.12.0.012"
BOX="aavisitdesk-backup-check"
KEEP=""
[ "${1:-}" != --keep ] || { KEEP=yes; shift; }
SOURCE="${1:-}"

[ -n "$SOURCE" ] || { echo "Say which backup: check-backup.sh production-....dump.age"; exit 1; }
[ -f "$KEY" ] || { echo "The private key is not at $KEY."; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker isn't running. Open Docker Desktop and try again."; exit 1; }

WORK="$(mktemp -d)"
finish() { [ -n "${KEPT:-}" ] || docker rm -f "$BOX" >/dev/null 2>&1 || true; rm -rf "${WORK:?}"; }
trap finish EXIT

if [ -f "$SOURCE" ]; then
  FILE="$SOURCE"
else
  echo "Downloading ${SOURCE}…"
  FILE="$WORK/backup.age"
  (cd "$REPO" && npx --no-install wrangler r2 object get "aavisitdesk-backups/$SOURCE" --remote --file "$FILE" > "$WORK/download.log" 2>&1) || { tail -5 "$WORK/download.log"; exit 1; }
fi

age --decrypt --identity "$KEY" --output "$WORK/db.dump" "$FILE"
echo "Opened with your private key."

docker rm -f "$BOX" >/dev/null 2>&1 || true
docker run -d --name "$BOX" --network none -e POSTGRES_PASSWORD=throwaway "$IMAGE" >/dev/null
db() { docker exec -e PGPASSWORD=throwaway -i "$BOX" "$@"; }
for _ in $(seq 1 60); do
  db psql -h 127.0.0.1 -U supabase_admin -d postgres -qXAtc 'select 1' >/dev/null 2>&1 && break
  sleep 1
done
db psql -h 127.0.0.1 -U supabase_admin -d postgres -qXAtc 'create database restored template template0' >/dev/null
db psql -h 127.0.0.1 -U supabase_admin -d restored -qXAt -c 'drop schema public' -c 'create schema extensions' \
  -c 'create extension pgcrypto schema extensions' -c 'create extension "uuid-ossp" schema extensions' \
  -c 'create publication supabase_realtime' >/dev/null
if ! db pg_restore -h 127.0.0.1 -U supabase_admin -d restored --no-owner < "$WORK/db.dump" > "$WORK/restore.log" 2>&1; then
  echo "Restored with $(grep -c 'error:' "$WORK/restore.log" || true) problem(s). The first ones:"
  # Only the kind of error: a full line could quote somebody's data.
  grep 'error:' "$WORK/restore.log" | sed -E 's/(ERROR: +[^"]*).*/\1/' | cut -c1-120 | head -5
  FAILED=1
fi
db psql -h 127.0.0.1 -U supabase_admin -d restored -qXAt <<'SQL'
select 'accounts:     ' || count(*) from auth.users;
select 'profiles:     ' || count(*) from public.profiles;
select 'tickets:      ' || count(*) from public.tickets;
select 'newest ticket: ' || coalesce(max(created_at)::text, 'none') from public.tickets;
select 'migrations:   ' || count(*) from supabase_migrations.schema_migrations;
select 'access rules: ' || count(*) from pg_policies where schemaname = 'public';
SQL
[ -z "${FAILED:-}" ] || exit 1
if [ -n "$KEEP" ]; then
  KEPT=yes
  echo "The backup restores. To look around in it:"
  echo "  docker exec -it -e PGPASSWORD=throwaway $BOX psql -h 127.0.0.1 -U supabase_admin -d restored"
  echo "It holds real staff data. Remove it when you are done:"
  echo "  docker rm -f $BOX"
else
  echo "The backup restores. Everything unpacked has been removed."
fi
