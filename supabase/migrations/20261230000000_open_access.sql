-- "Free for now": until payments start, every signed-in viewer can watch as if they had
-- the plan named in site_settings.open_access_plan (empty = off, everyone needs a plan).
-- Nothing is given to accounts, so switching it off takes effect at once and nobody is
-- left holding a free month. Devices follow the same limit as the old welcome offer.

insert into public.site_settings (key, value) values ('open_access_plan', '')
on conflict (key) do nothing;

create or replace function public.open_access_plan()
returns text language sql stable security definer set search_path = public as $$
  select p.id from public.plans p
   where p.id <> 'free'
     and p.id = (select nullif(trim(value), '') from public.site_settings where key = 'open_access_plan');
$$;
grant execute on function public.open_access_plan() to anon, authenticated;

create or replace function public.current_plan()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.id
       from public.plans p
      where (auth.uid() is not null and p.id = public.open_access_plan())
         or exists (select 1 from public.subscriptions s
                     where s.user_id = auth.uid() and s.plan_id = p.id
                       and s.status in ('trialing', 'active', 'past_due')
                       and (s.current_period_end is null or s.current_period_end > now()))
      order by p.rank desc
      limit 1),
    'free');
$$;

-- Plan devices for people who paid (or were given a plan); the lower free limit for everyone else.
create or replace function public.user_device_limit(uid uuid)
returns integer language plpgsql stable security definer set search_path = public as $$
declare cp text; cp_rank int; lim int;
begin
  select p.id, p.rank, p.max_devices into cp, cp_rank, lim
    from public.plans p
   where p.id = 'free'
      or (uid is not null and p.id = public.open_access_plan())
      or exists (select 1 from public.subscriptions s
                  where s.user_id = uid and s.plan_id = p.id
                    and s.status in ('trialing', 'active', 'past_due')
                    and (s.current_period_end is null or s.current_period_end > now()))
   order by p.rank desc limit 1;
  if uid is not null and cp <> 'free'
     and not exists (select 1 from public.subscriptions s join public.plans p on p.id = s.plan_id
                      where s.user_id = uid and coalesce(s.provider_ref, '') not like 'promo-signup-%'
                        and s.status in ('trialing', 'active', 'past_due')
                        and (s.current_period_end is null or s.current_period_end > now())
                        and p.rank >= cp_rank)
  then
    lim := least(coalesce(lim, 1000), greatest(1, public.setting_int('signup_promo_devices', 2)));
  end if;
  return lim;
end $$;

create or replace function public.device_limit()
returns integer language sql stable security definer set search_path = public as $$
  select public.user_device_limit(auth.uid());
$$;
