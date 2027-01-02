#!/usr/bin/env bash
# Puts what backup-database.sh needs on a GitHub runner. Run it in a step that
# has no secret.
set -euo pipefail

# Ubuntu's own age is too old for the kind of key backups are encrypted to.
tmp="$(mktemp -d)"
curl -fsSL --retry 3 -o "$tmp/age.tgz" https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz
echo "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd  $tmp/age.tgz" | sha256sum --check --quiet
sudo tar -xzf "$tmp/age.tgz" -C /usr/local/bin --strip-components=1 age/age

# The image registry limits how fast it can be used, so a refusal gets another go.
for attempt in 1 2 3 4 5; do
  if docker pull --quiet public.ecr.aws/supabase/postgres:17.12.0.012; then exit 0; fi
  echo "::warning::Attempt $attempt to fetch the database tools failed."
  sleep $((attempt * 20))
done
exit 1
