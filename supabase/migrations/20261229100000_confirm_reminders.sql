-- Admin → Users → "Send reminder": one email to people who signed up but never confirmed.
-- Each person is claimed before their email goes out, so nobody gets it twice.

create table if not exists public.confirm_reminders (
  user_id uuid primary key references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.confirm_reminders enable row level security;
revoke all on public.confirm_reminders from anon, authenticated;

create or replace function public.admin_reminder_list()
returns table (id uuid, email text, display_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  return query
    select u.id, u.email::text, p.display_name
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.confirm_reminders r on r.user_id = u.id
     where u.email_confirmed_at is null and u.email is not null
       and u.created_at < now() - interval '1 hour'
       and r.sent_at is null
     order by u.created_at desc;
end $$;

-- True only for the one caller who may send to this person now.
create or replace function public.admin_reminder_claim(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  insert into public.confirm_reminders as r (user_id)
  select u.id from auth.users u where u.id = p_id and u.email_confirmed_at is null
  on conflict (user_id) do update set claimed_at = now()
    where r.sent_at is null and r.claimed_at < now() - interval '10 minutes';
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- After sending: mark it sent, or free it so it can be tried again.
create or replace function public.admin_reminder_done(p_id uuid, ok boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  update public.confirm_reminders
     set sent_at = case when ok then now() end,
         claimed_at = case when ok then claimed_at else '-infinity'::timestamptz end
   where user_id = p_id and sent_at is null;
end $$;

revoke all on function public.admin_reminder_list() from public, anon;
revoke all on function public.admin_reminder_claim(uuid) from public, anon;
revoke all on function public.admin_reminder_done(uuid, boolean) from public, anon;
grant execute on function public.admin_reminder_list() to authenticated;
grant execute on function public.admin_reminder_claim(uuid) to authenticated;
grant execute on function public.admin_reminder_done(uuid, boolean) to authenticated;
