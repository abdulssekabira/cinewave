-- Admin → Users: who hasn't confirmed their email, and when they were reminded (for the button on each user).
create or replace function public.admin_unconfirmed()
returns table (id uuid, email text, display_name text, reminded_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  return query
    select u.id, u.email::text, p.display_name, r.sent_at
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.confirm_reminders r on r.user_id = u.id
     where u.email_confirmed_at is null and u.email is not null;
end $$;
revoke all on function public.admin_unconfirmed() from public, anon;
grant execute on function public.admin_unconfirmed() to authenticated;
