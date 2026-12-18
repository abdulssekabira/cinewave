-- "Paid a different amount": GLE Movies switches a mobile money payment to the plan the
-- money really covers. The old time is taken back, the right plan is given (counted from
-- the purchase), the payment is confirmed with a receipt for that plan, and the viewer is told.
-- momo_grant now counts new time from the moment of purchase.

create or replace function public.momo_grant(pay public.payments, span interval)
returns public.payments language plpgsql security definer set search_path = public as $$
declare sub public.subscriptions; start timestamptz;
begin
  select * into sub from public.subscriptions
   where user_id = pay.user_id and plan_id = pay.plan_id and provider_ref like 'momo-paid-%'
     and status = 'active' and current_period_end > now()
   order by current_period_end desc limit 1 for update;
  if found then
    update public.subscriptions set current_period_end = current_period_end + span, updated_at = now() where id = sub.id;
    update public.payments set temp_sub_id = sub.id, grant_kind = 'extend' where id = pay.id returning * into pay;
  else
    start := greatest(pay.created_at, coalesce((select max(current_period_end) from public.subscriptions
                where user_id = pay.user_id and plan_id = pay.plan_id and provider_ref like 'promo-signup-%'
                  and status in ('trialing', 'active', 'past_due') and current_period_end > now()), pay.created_at));
    insert into public.subscriptions (user_id, plan_id, status, provider, provider_ref, current_period_end)
    values (pay.user_id, pay.plan_id, 'active', 'manual', 'momo-paid-' || pay.id, start + span)
    returning * into sub;
    update public.payments set temp_sub_id = sub.id, grant_kind = 'new' where id = pay.id returning * into pay;
  end if;
  return pay;
end $$;
revoke execute on function public.momo_grant(public.payments, interval) from public, anon, authenticated;

create or replace function public.admin_adjust_momo(p_id uuid, p_plan text)
returns text language plpgsql security definer set search_path = public as $$
declare
  pay   public.payments;
  oldpl public.plans;
  pl    public.plans;
  ends  timestamptz;
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  select * into pay from public.payments where id = p_id and network is not null for update;
  if not found then raise exception 'Payment not found.'; end if;
  if pay.status <> 'pending' then raise exception 'This payment was already checked.'; end if;
  select * into pl from public.plans where id = p_plan and id <> 'free' and price_cents > 0;
  if not found then raise exception 'Choose a paid plan.'; end if;
  select * into oldpl from public.plans where id = pay.plan_id;

  -- take back what was given for the plan they picked
  if pay.grant_kind = 'extend' then
    update public.subscriptions set current_period_end = greatest(now(), current_period_end - make_interval(months => greatest(1, pay.months))),
           updated_at = now() where id = pay.temp_sub_id;
  elsif pay.temp_sub_id is not null then
    update public.subscriptions set current_period_end = now(), status = 'canceled', updated_at = now()
     where id = pay.temp_sub_id and provider_ref like 'momo-%';
  end if;

  update public.payments set plan_id = pl.id, amount = pl.price_cents, currency = pl.currency,
         months = greatest(1, coalesce(pl.period_months, 1)), temp_sub_id = null, grant_kind = null, updated_at = now()
   where id = pay.id returning * into pay;
  pay := public.momo_grant(pay, make_interval(months => greatest(1, pay.months)));
  update public.payments set status = 'completed', subscription_id = pay.temp_sub_id, reviewed_at = now(), reviewed_by = auth.uid(),
         reject_reason = 'Paid for ' || pl.name || ' (chose ' || coalesce(oldpl.name, '?') || ')', updated_at = now()
   where id = pay.id;
  select current_period_end into ends from public.subscriptions where id = pay.temp_sub_id;

  insert into public.notifications (user_id, kind, heading, body, link)
  values (pay.user_id, 'payment', 'We activated ' || pl.name || ' for you',
          'You paid ' || pl.currency || ' ' || to_char(pl.price_cents, 'FM999,999,999') || ', which is the ' || pl.name || ' price, so '
          || pl.name || ' is active until ' || to_char(ends at time zone 'Africa/Kampala', 'FMDD Mon YYYY') || '.'
          || case when oldpl.id is not null and oldpl.id <> pl.id then ' To get ' || oldpl.name || ', pay the full ' || oldpl.name || ' price.' else '' end
          || ' Tap to see your receipt.',
          '/receipt/' || pay.id);
  return 'completed';
end $$;
revoke execute on function public.admin_adjust_momo(uuid, text) from public, anon;
grant execute on function public.admin_adjust_momo(uuid, text) to authenticated;
