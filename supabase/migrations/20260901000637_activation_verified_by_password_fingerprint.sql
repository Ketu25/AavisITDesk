-- The previous design carried intent in auth user_metadata, but GoTrue does
-- not apply `password` and `data` in one row update: the password write lands
-- first and fires the trigger, and the metadata write follows milliseconds
-- later. The trigger therefore always read stale intent.
--
-- Intent is now irrelevant. Activation is granted only when the stored
-- password hash differs from the one recorded when the temporary password was
-- issued — proof that the holder actually replaced it. A session cannot fake
-- that by calling an endpoint.

alter table public.profiles
  add column if not exists temp_password_fingerprint text;

comment on column public.profiles.temp_password_fingerprint is
  'Digest of the password hash at the moment a temporary password was issued. '
  'Activation requires the current hash to differ from this.';

-- Records the temporary-password state together with a fingerprint of the
-- hash that was just written. Service role only.
create or replace function public.stamp_temp_password(
  p_user_id  uuid,
  p_expires  timestamptz
)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hash text;
begin
  select encrypted_password into v_hash from auth.users where id = p_user_id;

  update public.profiles
     set status                    = case when status = 'disabled' then 'disabled' else 'pending' end::public.user_status,
         must_change_password      = true,
         password_set_at           = null,
         activated_at              = null,
         temp_password_expires_at  = p_expires,
         temp_password_fingerprint = md5(coalesce(v_hash, '')),
         last_invite_sent_at       = now(),
         updated_at                = now()
   where id = p_user_id;
end;
$$;

revoke all on function public.stamp_temp_password(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.stamp_temp_password(uuid, timestamptz) to service_role;

-- Called by the holder's own session after they set a new password. Refuses
-- unless the hash has genuinely changed.
create or replace function public.complete_activation()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_profile public.profiles%rowtype;
  v_hash    text;
begin
  select * into v_profile from public.profiles where id = auth.uid();

  if not found then
    raise exception 'You are not signed in.' using errcode = '42501';
  end if;
  if v_profile.status = 'disabled' then
    raise exception 'This account is disabled.' using errcode = '42501';
  end if;

  if not v_profile.must_change_password then
    return jsonb_build_object('status', v_profile.status, 'changed', false);
  end if;

  if v_profile.temp_password_expires_at is not null
     and v_profile.temp_password_expires_at < now() then
    raise exception 'That temporary password has expired. Ask IT to issue a new one.'
      using errcode = '42501';
  end if;

  select encrypted_password into v_hash from auth.users where id = auth.uid();

  if v_profile.temp_password_fingerprint is not null
     and md5(coalesce(v_hash, '')) = v_profile.temp_password_fingerprint then
    raise exception 'Set a new password before continuing.' using errcode = '42501';
  end if;

  update public.profiles
     set status                    = 'active',
         must_change_password      = false,
         password_set_at           = coalesce(password_set_at, now()),
         activated_at              = coalesce(activated_at, now()),
         temp_password_expires_at  = null,
         temp_password_fingerprint = null,
         updated_at                = now()
   where id = auth.uid();

  return jsonb_build_object('status', 'active', 'changed', true);
end;
$$;

revoke all on function public.complete_activation() from public, anon;
grant execute on function public.complete_activation() to authenticated;

-- The password-change trigger no longer decides activation for accounts on a
-- temporary password; it only keeps ordinary resets tidy.
create or replace function public.handle_auth_user_password_set()
returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.profiles
     set password_set_at = coalesce(password_set_at, now()),
         status = case when status = 'disabled' then 'disabled' else 'active' end::public.user_status,
         activated_at = coalesce(activated_at, now()),
         updated_at = now()
   where id = new.id
     and not must_change_password;
  return new;
end;
$$;
