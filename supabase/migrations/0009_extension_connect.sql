-- Hirelight 0009_extension_connect
-- One-click "Connect to Hirelight" from the browser extension, and Disconnect revoking the token.

-- ---------- where a token came from ----------
-- manual:  created on Settings → Browser extension and pasted into the extension
-- connect: created by the /connect-extension page when the user clicked Allow
alter table public.extension_tokens
  add column source text not null default 'manual' check (source in ('manual', 'connect'));
grant select (source) on public.extension_tokens to authenticated;

-- ---------- connect (signed-in user, own rows only) ----------
-- Like create_extension_token, but marks the token 'connect'. At the 5-token limit:
--   p_replace_oldest = false -> raises 'token_limit' (the page then asks the user)
--   p_replace_oldest = true  -> revokes the caller's OLDEST active 'connect' token, then
--                               creates the new one, in one transaction. Raises
--                               'token_limit' if every active token is a manual one
--                               (those are never revoked here).
create or replace function public.connect_extension_token(p_name text, p_hash text, p_prefix text, p_replace_oldest boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_max    integer;
  v_active integer;
  v_oldest uuid;
  v_id     uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select value::integer into v_max from public.app_config where key = 'extension_max_tokens';
  if v_max is null then raise exception 'extension_max_tokens is not configured'; end if;

  -- same lock as create_extension_token: the two can't race past the limit
  perform pg_advisory_xact_lock(hashtextextended('extension-tokens:' || v_uid::text, 0));

  select count(*) into v_active from public.extension_tokens
   where user_id = v_uid and revoked_at is null;

  if v_active >= v_max then
    if not coalesce(p_replace_oldest, false) then
      raise exception 'token_limit' using errcode = 'P0001';
    end if;
    select id into v_oldest from public.extension_tokens
     where user_id = v_uid and revoked_at is null and source = 'connect'
     order by created_at asc, id asc
     limit 1;
    if v_oldest is null then
      raise exception 'token_limit' using errcode = 'P0001';
    end if;
    update public.extension_tokens set revoked_at = now() where id = v_oldest;
  end if;

  insert into public.extension_tokens (user_id, name, token_hash, prefix, source)
  values (v_uid, btrim(p_name), p_hash, p_prefix, 'connect')
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.connect_extension_token(text, text, text, boolean) from public, anon;
grant execute on function public.connect_extension_token(text, text, text, boolean) to authenticated;

-- ---------- disconnect (service_role ONLY) ----------
-- Called by DELETE /api/extension/token: the extension proves it holds the token by sending
-- it, and only that one token is revoked. True if it was active, false otherwise.
create or replace function public.extension_revoke_token(p_token_hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  update public.extension_tokens set revoked_at = now()
   where token_hash = p_token_hash and revoked_at is null;
  return found;
end $$;

revoke all on function public.extension_revoke_token(text) from public, anon, authenticated;
grant execute on function public.extension_revoke_token(text) to service_role;
