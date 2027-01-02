-- A login for the nightly backup, which runs without anyone approving it.
--
-- It can read everything, and change nothing of ours: a backup needs every row,
-- so it passes Row Level Security, but the main password, which could also
-- delete those rows, stays behind an approval.
--
-- It is made without a password and cannot be used until one is set, outside
-- the repository. Roles belong to the whole server, hence "if not exists".
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'backup_reader') then
    create role backup_reader nologin;
  end if;
end;
$$;

alter role backup_reader with bypassrls connection limit 3;
alter role backup_reader set default_transaction_read_only = on;
-- Table by table does not work: Supabase's own auth and storage tables cannot
-- be granted by us, and a backup without the accounts is no backup.
grant pg_read_all_data to backup_reader;

comment on role backup_reader is 'Nightly backup. Reads everything, changes nothing.';
