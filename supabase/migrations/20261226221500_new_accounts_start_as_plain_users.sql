-- A new account starts as a plain user, with no department and nobody named as
-- its inviter. What it should be is decided afterwards by whoever created it:
-- the app already writes role, department and inviter to `profiles` with the
-- service key straight after creating an account, where the usual rules on who
-- may change them apply.
--
-- Until now the first values were copied from the account's user metadata.
-- That is a place for things people say about themselves, like their name, not
-- for what they are allowed to do.
--
-- must_change_password is still read from there: all it can do is hold an
-- account back.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_temp boolean := coalesce((new.raw_user_meta_data ->> 'must_change_password')::boolean, false);
  -- Created directly by an operator with a password already set, and not
  -- carrying a temporary-password marker.
  v_self_serve boolean := new.invited_at is null
                          and new.email_confirmed_at is not null
                          and not v_temp;
begin
  insert into public.profiles (
    id, email, full_name, role, status,
    invited_at, last_invite_sent_at,
    activated_at, password_set_at, must_change_password
  ) values (
    new.id,
    lower(new.email),
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    'user',
    case when v_self_serve then 'active' else 'pending' end::public.user_status,
    coalesce(new.invited_at, now()),
    coalesce(new.invited_at, now()),
    case when v_self_serve then now() else null end,
    case when v_self_serve then now() else null end,
    v_temp
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
