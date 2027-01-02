# Runbook

What to do when something goes wrong with the Aavis IT Desk, and how to look
after it. Written for someone who has not worked on it before.

| | |
|---|---|
| The desk | https://aavisitdesk.ketupatel2599.workers.dev |
| Staging, a practice copy with made-up people | https://aavisitdesk-staging.ketupatel2599.workers.dev |
| Deploys, rollbacks, checks | [GitHub Actions](https://github.com/Ketu25/AavisITDesk/actions) |
| The sites | [Cloudflare](https://dash.cloudflare.com): Workers `aavisitdesk`, `aavisitdesk-staging`, `aavisitdesk-monitor` |
| The data | [Supabase](https://supabase.com/dashboard): projects AavisITDesk and AavisITDesk-staging |

This file is public. It says where keys are kept, never what they are.

## The desk is down

You get a GitHub email, "The IT desk is not answering", within about 10 minutes.

1. **Open the desk.** If it works, wait five minutes: the alert closes by itself.
2. **Was something deployed just before?** Look at **Actions → Deploy**. If so, go
   back: see the next section.
3. **Is it a supplier?** Look at https://www.cloudflarestatus.com and
   https://status.supabase.com. If one of them is down, tell staff and wait.
4. **Is the database paused?** In Supabase, open AavisITDesk. Free projects are
   paused after a quiet week, with a warning email first. Press **Resume project**.
5. **Still down?** In Cloudflare, open the Worker `aavisitdesk` → Observability to
   read its errors.

Meanwhile, staff can reach IT as they did before the desk. Nothing already saved is
lost while it is down.

## Going back to the previous version

It takes about two minutes, and was rehearsed on 2 January 2027.

1. **Actions → Roll back → Run workflow.** Leave the box empty for the version
   before the current one.
2. Open the run, then **Review deployments → production → Approve and deploy**.
3. It switches, checks the site, and says what it did.

It does not undo database changes. It does not change the code on `main` either,
so **do not approve another deploy until the problem is fixed there**, or it comes
back.

## An everyday deploy

1. Merge a pull request whose checks are all green. Staging updates by itself.
2. Try the change on staging.
3. Open the waiting run under **Actions → Deploy**. Read "Production now, and after
   this": it should list only what you expect, and any migrations.
4. **Review deployments → production → Approve and deploy.** It backs up, applies
   migrations, publishes and checks, and stops at the first failure.

If you do not approve, production stays as it is. A newer merge replaces a waiting
request and includes its changes.

**If a deploy fails,** open it. Its page says whether the site was touched. "Rate
exceeded" or "toomanyrequests" means a supplier was busy: use **Re-run failed
jobs**, and approve again.

**Ticket alerts to Teams** come from a Supabase Edge Function, `notify-new-ticket`.
Deploys do not update it. After changing its code:
`npx supabase@3.8.0 login`, then
`npx supabase@3.8.0 functions deploy notify-new-ticket --remote=alslqimadvhrriwdkgrm`.
Try it on staging first.

## Getting data back

A backup is made every night and before every deploy, and kept for a year. For the
first 30 days it cannot be changed or deleted. **Uploaded screenshots are not in
it.**

You need Docker, [age](https://age-encryption.org) (`brew install age`), this
repository with `npm ci` done, and the private key: the password manager entry
"AavisITDesk backup key", saved as `~/AavisITDesk-backups/backup-key.txt`.

1. **Find a backup.** Cloudflare → R2 → `aavisitdesk-backups`. Names carry the date
   and time in UTC: `nightly-2027-01-02-153535.dump.age`.
2. **Check it.** This changes nothing in production:

   ```bash
   scripts/check-backup.sh nightly-2027-01-02-153535.dump.age
   ```

3. **Look something up in it**, such as a ticket that was deleted:

   ```bash
   scripts/check-backup.sh --keep nightly-2027-01-02-153535.dump.age
   ```

   It prints how to get in, and how to remove the copy. It holds real staff data, so
   remove it as soon as you are done.

**Putting data back into production has never been rehearsed.** For a few rows,
copy them from the backup by hand. If the whole database is lost, restore into a
**new** Supabase project and point the desk at that, rather than overwriting what is
left. Get someone who knows Postgres, and make a fresh backup first: **Actions →
Nightly backup → Run workflow**.

## Alerts

Each one is a GitHub issue, emailed to the owner. It closes by itself once things
work again.

| Issue | What to do |
|---|---|
| The IT desk is not answering | See "The desk is down" |
| Last night's backup failed | Open the run it links to, then **Actions → Nightly backup → Run workflow** |
| The outage check has stopped running on time | Most likely its GitHub token expired: see the table below |

To try the first one: **Actions → Monitor → Run workflow** with the test box ticked,
then again without.

## Keys

Keys marked * were made on 1 or 2 January 2027 to last one year. **Replace them in
December 2027.**

| Key | Where it is kept | If it stops working |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` * | GitHub environment `production` | Deploys and rollbacks fail |
| `BACKUP_ACCESS_KEY_ID` and `BACKUP_SECRET_ACCESS_KEY` * | GitHub environments `production` and `backups`, a different pair in each | Deploys stop at the backup, or nightly backups fail |
| `GITHUB_TOKEN` * | Cloudflare Worker `aavisitdesk-monitor` | No outage check |
| `BACKUP_DB_PASSWORD` | GitHub environment `backups` | Nightly backups fail |
| `PRODUCTION_DB_PASSWORD` | GitHub environment `production`, password manager | Deploys fail |
| `STAGING_DB_PASSWORD` | GitHub environment `staging`, password manager | Staging's database is not updated |
| `SUPABASE_SERVICE_ROLE_KEY` | Cloudflare Workers `aavisitdesk` and `aavisitdesk-staging`, a different one in each | Adding people and auto-assign fail |
| `aavisitdesk build token` | Cloudflare → the Worker `aavisitdesk-staging` → Settings → Builds. It does not expire | Staging and branch previews stop updating |
| Backup private key | Password manager, and the owner's Mac | **No backup can ever be opened.** It cannot be made again |

How to make a new one:

- **`CLOUDFLARE_API_TOKEN`**: Cloudflare → My Profile → API Tokens. One permission:
  Account, Workers Scripts, Edit.
- **`BACKUP_…` keys**: Cloudflare → R2 → API Tokens → **User** API token. Object Read
  & Write, only the bucket `aavisitdesk-backups`.
- **`GITHUB_TOKEN`**: GitHub → Settings → Developer settings → Fine-grained tokens.
  Only this repository; Actions: Read and write. Then
  `npx wrangler secret put GITHUB_TOKEN --config monitor/wrangler.jsonc`.
- **`BACKUP_DB_PASSWORD`**: run `scripts/set-backup-login.sh`. It makes and stores it.
- **`aavisitdesk build token`**: Cloudflare → My Profile → API Tokens. Account: Workers
  Scripts, Edit, and Account Settings, Read. User: Memberships and User Details, Read.
  Cloudflare offers to make one by itself, but that one can also change the backups.
  Select it in the Worker's **Builds** settings, on both the Production and the
  Previews Base tab.
- **Database passwords**: Supabase → Project Settings → Database, then update the
  GitHub secret.
- **`SUPABASE_SERVICE_ROLE_KEY`**: Supabase → API keys → a new **secret** key. Then
  `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --env=""` for production, or
  `--env staging`. Afterwards move the date in `scripts/roll-back.sh`, since older
  versions keep the old key, and then delete the old key in Supabase.

Never paste a key into a chat, an issue or this repository.

## Every few months

- **Check that a backup restores**, with `scripts/check-backup.sh`.
- **Staging** is on Supabase's free plan and pauses after a quiet week. Press
  **Resume project** before merging, or the deploy stops at "Staging database".
- **GitHub switches scheduled jobs off** after 60 days without activity in the
  repository. That stops the nightly backup. Switch it back on under **Actions →
  Nightly backup**, and the same for **Monitor**.
- **Package warnings**: run `npm audit`, but never `npm audit fix --force`. Next,
  OpenNext and Wrangler have to be upgraded together.

## Things not to do

- Do not switch builds back on for the Worker `aavisitdesk` in Cloudflare, unless
  GitHub cannot deploy. Merges would go live without approval.
- Do not run `supabase config push`. It would replace production's settings with
  ones meant for a laptop.
- Do not deploy production from a laptop. The build picks up that laptop's keys.
- Do not turn Supabase's "Allow new users to sign up" on. Admins create accounts.
