-- Fixing a mistyped email from the payment page. Supabase's own email change also asks the
-- OLD mailbox to agree, which is impossible when the old address was a typo, so this asks for
-- the account password instead. Only the website's server can call it (server secret), wrong
-- passwords are limited to 5 an hour and changes to 3 a day. Staff can't use it.
create or replace function public.change_my_email(s text, p_email text, p_password text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  me auth.users;
  e text := lower(trim(p_email));
begin
  if not public.server_secret_ok(s) then raise exception 'forbidden'; end if;
  if auth.uid() is null then return 'sign_in'; end if;
  if public.is_staff() then return 'staff'; end if;
  -- The lock makes parallel tries wait their turn, so the limits below can't be raced.
  select * into me from auth.users where id = auth.uid() for update;
  if not found then return 'sign_in'; end if;
  if e is null or length(e) > 254 or e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$' then return 'invalid'; end if;
  if e = lower(me.email) then return 'same'; end if;
  if (select count(*) from public.audit_log where actor = me.id and entity = 'account_email' and action = 'wrong_password' and at > now() - interval '1 hour') >= 5
     or (select count(*) from public.audit_log where actor = me.id and entity = 'account_email' and action = 'changed' and at > now() - interval '1 day') >= 3
  then return 'too_many'; end if;
  if coalesce(me.encrypted_password, '') = ''
     or extensions.crypt(p_password, me.encrypted_password) is distinct from me.encrypted_password then
    insert into public.audit_log (actor, action, entity, entity_id) values (me.id, 'wrong_password', 'account_email', me.id::text);
    return 'wrong_password';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = e and u.id <> me.id) then return 'taken'; end if;

  -- Reset links already sent to the old address stop working too.
  update auth.users set email = e, recovery_token = '', recovery_sent_at = null, updated_at = now() where id = me.id;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', e), updated_at = now()
   where user_id = me.id and provider = 'email';
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values (me.id, 'changed', 'account_email', me.id::text, jsonb_build_object('from', me.email, 'to', e));
  return 'ok';
exception when unique_violation then return 'taken';
end $$;
revoke all on function public.change_my_email(text, text, text) from public, anon;
grant execute on function public.change_my_email(text, text, text) to authenticated;
