#!/usr/bin/env bash
# Backs up the production database, in two steps so that neither has the other's secret:
#
#   backup-database.sh dump <file.age>     needs PGPASSWORD, DB_HOST and DB_USER
#   backup-database.sh upload <file.age>   needs the AWS_* keys, R2_ENDPOINT and R2_BUCKET
#
# The backup holds staff details and password hashes, and this runs where anyone
# can read the log. So it is encrypted before it is stored, and nothing from it
# is ever printed. Only the owner of the private key for backup-recipient.txt
# can open it. Uploaded screenshots are not in the database, so not in here.
set -euo pipefail
umask 077

IMAGE="public.ecr.aws/supabase/postgres:17.12.0.012"
HERE="$(cd "$(dirname "$0")" && pwd)"
STEP="${1:-}"
FILE="${2:-}"
[ -n "$FILE" ] || { echo "Usage: backup-database.sh dump|upload <file.age>"; exit 1; }

# Spelled out rather than ${NAME:?}: with a trap set, older versions of bash
# stop there but report success.
need() {
  local name
  for name in "$@"; do
    [ -n "${!name:-}" ] || { echo "$name is not set."; exit 1; }
  done
}

WORK="$(mktemp -d)"
trap 'rm -rf "${WORK:?}"' EXIT

case "$STEP" in
  dump)
    need PGPASSWORD DB_HOST DB_USER
    docker run --rm -e PGPASSWORD --entrypoint pg_dump "$IMAGE" \
      "host=$DB_HOST port=${DB_PORT:-5432} user=$DB_USER dbname=postgres sslmode=${DB_SSLMODE:-require} connect_timeout=15" \
      --format=custom --no-owner \
      -n public -n private -n auth -n storage -n supabase_migrations > "$WORK/db.dump"

    # A dump cut short can still look like a file. Reading all of it back proves it is whole.
    docker run --rm -i --entrypoint pg_restore "$IMAGE" -f /dev/null < "$WORK/db.dump"
    docker run --rm -i --entrypoint pg_restore "$IMAGE" --list < "$WORK/db.dump" > "$WORK/list"
    for table in "public tickets" "public profiles" "auth users" "supabase_migrations schema_migrations"; do
      grep -q "TABLE DATA $table " "$WORK/list" || { echo "The backup has no data for: $table"; exit 1; }
    done

    age --encrypt --recipients-file "$HERE/backup-recipient.txt" --output "$FILE" "$WORK/db.dump"
    echo "Backed up $(grep -c "TABLE DATA" "$WORK/list") tables and encrypted them."
    ;;

  upload)
    need AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY R2_ENDPOINT R2_BUCKET
    # Last line of defence: an age file starts with its name, a dump does not.
    [ "$(head -c 21 "$FILE")" = "age-encryption.org/v1" ] || { echo "That file is not encrypted. Not sending it."; exit 1; }
    export AWS_DEFAULT_REGION=auto
    # R2 does not take the checksums newer AWS tools add by default.
    export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
    NAME="$(basename "$FILE")"
    aws s3 cp "$FILE" "s3://$R2_BUCKET/$NAME" --endpoint-url "$R2_ENDPOINT" --only-show-errors
    aws s3 cp "s3://$R2_BUCKET/$NAME" "$WORK/stored" --endpoint-url "$R2_ENDPOINT" --only-show-errors
    cmp "$FILE" "$WORK/stored"
    echo "Stored $NAME ($(wc -c < "$FILE" | tr -d ' ') bytes), read back and identical."
    ;;

  *)
    echo "Usage: backup-database.sh dump|upload <file.age>"
    exit 1
    ;;
esac
