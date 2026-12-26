-- Activation must be a consequence of the password actually changing, not of
-- an app route saying so — otherwise a session holding a temporary password
-- could simply call the activation endpoint and skip the change entirely.
--
-- Intent travels in auth user_metadata: the admin writes
-- must_change_password=true alongside the temporary password; the holder
-- writes false alongside their own. The trigger only fires on a real change to
-- encrypted_password, so flipping the metadata alone activates nothing.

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
    id, email, full_name, department_id, role, status,
    invited_by, invited_at, last_invite_sent_at,
    activated_at, password_set_at, must_change_password
  ) values (
    new.id,
    lower(new.email),
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    nullif(new.raw_user_meta_data ->> 'department_id', '')::uuid,
    coalesce(nullif(new.raw_user_meta_data ->> 'role', '')::public.user_role, 'user'),
    case when v_self_serve then 'active' else 'pending' end::public.user_status,
    nullif(new.raw_user_meta_data ->> 'invited_by', '')::uuid,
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

create or replace function public.handle_auth_user_password_set()
returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_temp boolean := coalesce((new.raw_user_meta_data ->> 'must_change_password')::boolean, false);
begin
  if v_temp then
    -- An admin just issued a temporary password: the account owes a change and
    -- must not count as activated.
    update public.profiles
       set status = case when status = 'disabled' then 'disabled' else 'pending' end::public.user_status,
           must_change_password = true,
           password_set_at = null,
           activated_at = null,
           updated_at = now()
     where id = new.id;
  else
    -- The holder chose this password themselves.
    update public.profiles
       set password_set_at          = coalesce(password_set_at, now()),
           must_change_password     = false,
           temp_password_expires_at = null,
           status = case when status = 'disabled' then 'disabled' else 'active' end::public.user_status,
           activated_at = coalesce(activated_at, now()),
           updated_at = now()
     where id = new.id;
  end if;
  return new;
end;
$$;
