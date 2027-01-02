#!/bin/bash
# Gives the backup login (backup_reader) a new random password on PRODUCTION and
# puts it in GitHub's `backups` environment. You type only the main database
# password. Nothing secret is shown, stored on this computer, or sent to the
# database in readable form. Run it again any time to replace the password.
set -euo pipefail
export PATH=/opt/homebrew/bin:$PATH
IMAGE="public.ecr.aws/supabase/postgres:17.12.0.012"
REF="${LOGIN_REF:-alslqimadvhrriwdkgrm}"; HOST="${LOGIN_HOST:-aws-0-us-east-1.pooler.supabase.com}"
PORT="${LOGIN_PORT:-5432}"; SSL="${LOGIN_SSL:-require}"; MAIN="${LOGIN_MAIN:-postgres.$REF}"; READER="${LOGIN_READER:-backup_reader.$REF}"
REPO="Ketu25/AavisITDesk"

docker info >/dev/null 2>&1 || { echo "Docker isn't running. Open Docker Desktop and try again."; exit 1; }
if [ -z "${LOGIN_DRY:-}" ]; then
  gh api "repos/$REPO/environments/backups/deployment-branch-policies" --jq '[.branch_policies[].name]|join(",")' 2>/dev/null | grep -qx main ||
    { echo "GitHub's backups environment does not exist yet, or is not limited to main. Set that up first."; exit 1; }
fi
if [ -z "${PGPASSWORD:-}" ]; then
  IFS= read -rsp "PRODUCTION main database password (nothing shows as you type): " PGPASSWORD; echo
  PGPASSWORD="${PGPASSWORD//$'\e[200~'/}"; PGPASSWORD="${PGPASSWORD//$'\e[201~'/}"
  case "$PGPASSWORD" in
    "") echo "No password was entered."; exit 1;;
    sb_*|eyJ*) echo "That looks like an API key. This needs the database password."; exit 1;;
    [[:space:]]*|*[[:space:]]) echo "There is a space at the start or end. Copy the password again."; exit 1;;
  esac
fi
export PGPASSWORD
sql() { docker run --rm -i -e PGPASSWORD --entrypoint psql "$IMAGE" "host=$HOST port=$PORT user=$1 dbname=postgres sslmode=$SSL connect_timeout=15" -v ON_ERROR_STOP=1 -qXAt; }

if ! FOUND=$(echo "select count(*) from pg_roles where rolname = 'backup_reader'" | sql "$MAIN" 2>&1); then
  case "$FOUND" in
    *"password authentication failed"*) echo "The database refused that password. Wait a minute before trying again.";;
    *) echo "Could not connect:"; echo "$FOUND" | tail -2;;
  esac
  exit 1
fi
[ "$FOUND" = 1 ] || { echo "The backup login is not in this database yet. Approve the deploy that adds it first."; exit 1; }

NEW=$(python3 -c 'import secrets,string; print("".join(secrets.choice(string.ascii_letters+string.digits) for _ in range(40)))')
# The database gets only the scrambled form, so its log never holds the password.
VERIFIER=$(NEW="$NEW" python3 -c '
import base64,hashlib,hmac,os
p=os.environ["NEW"].encode(); salt=os.urandom(16); n=4096
k=hashlib.pbkdf2_hmac("sha256",p,salt,n); b=lambda x: base64.b64encode(x).decode()
ck=hmac.new(k,b"Client Key",hashlib.sha256).digest(); sk=hmac.new(k,b"Server Key",hashlib.sha256).digest()
print(f"SCRAM-SHA-256${n}:{b(salt)}${b(hashlib.sha256(ck).digest())}:{b(sk)}")')
printf "alter role backup_reader with login password '%s';\n" "$VERIFIER" | sql "$MAIN"

for try in 1 2 3 4 5 6; do
  if OK=$(echo "select count(*) >= 0 from public.tickets" | PGPASSWORD="$NEW" sql "$READER" 2>/dev/null) && [ "$OK" = t ]; then break; fi
  [ "$try" = 6 ] && { echo "The new password was set, but signing in with it failed. Run this again."; exit 1; }
  sleep 10
done
echo "The backup login works."
if [ -n "${LOGIN_DRY:-}" ]; then printf '%s' "$NEW" > "$LOGIN_DRY"; else
  printf '%s' "$NEW" | gh secret set BACKUP_DB_PASSWORD --env backups --repo "$REPO" >/dev/null && echo "Its password is in GitHub's backups environment."
fi
