-- Mobile money: the plan starts in full the moment the viewer sends the payment details
-- (days count from the purchase). GLE Movies checks quietly afterwards; a confirm only
-- issues the receipt, a reject takes the time back and tells the viewer.
-- Setting momo_instant ('false' = wait for the check). Repeat offenders (a rejected
-- payment in the last 30 days, or many tries) are never activated before the check.

alter table public.payments add column if not exists grant_kind text check (grant_kind in ('new', 'extend'));

create or replace function public.submit_momo_payment(
  p_plan text, p_network text, p_txn text, p_phone text default null, p_proof text default null)
returns public.payments language plpgsql security definer set search_path = public as $$
declare
  uid  uuid := auth.uid();
  pl   public.plans;
  txn  text := upper(regexp_replace(coalesce(p_txn, ''), '[^A-Za-z0-9]', '', 'g'));
  ph   text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  pay  public.payments;
  sub  public.subscriptions;
  span interval;
  start timestamptz;
  trusted boolean;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if p_network not in ('airtel', 'mtn') then raise exception 'Choose Airtel or MTN.'; end if;
  if coalesce((select value from public.site_settings where key = 'momo_' || p_network || '_on'), '') <> 'true'
     or coalesce((select value from public.site_settings where key = 'momo_' || p_network || '_code'), '') = '' then
    raise exception '% payments are not open yet.', case p_network when 'mtn' then 'MTN' else 'Airtel' end;
  end if;
  select * into pl from public.plans where id = p_plan and active and id <> 'free' and price_cents > 0;
  if not found then raise exception 'This plan is not available.'; end if;
  if char_length(txn) < 6 or char_length(txn) > 40 then
    raise exception 'Type the transaction ID from the payment SMS (for example 123456789012).';
  end if;
  if ph is not null and ph !~ '^\+?[0-9]{9,15}$' then raise exception 'Check the phone number you paid with.'; end if;
  if coalesce(p_proof, '') !~ ('^momo/' || uid::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Add a screenshot of the payment.';
  end if;
  if (select count(*) from public.payments where user_id = uid and network is not null and status = 'pending') >= 2 then
    raise exception 'We’re still processing your last payment. Please try again a bit later.';
  end if;
  if exists (select 1 from public.payments where network = p_network and upper(confirmation_code) = txn and status in ('pending', 'completed')) then
    raise exception 'This transaction ID was already used.';
  end if;

  span := make_interval(months => greatest(1, coalesce(pl.period_months, 1)));
  insert into public.payments (user_id, plan_id, period, months, amount, currency, merchant_ref, provider, status,
                               method, confirmation_code, network, payer_phone, proof_key)
  values (uid, pl.id, 'month', greatest(1, coalesce(pl.period_months, 1)), pl.price_cents, pl.currency,
          'GLE-M-' || to_char(now() at time zone 'Africa/Kampala', 'YYMMDD') || '-' ||
          upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
          'manual', 'pending', p_network || '_merchant', txn, p_network, ph, p_proof)
  returning * into pay;

  trusted := coalesce((select value from public.site_settings where key = 'momo_instant'), 'true') <> 'false'
    and not exists (select 1 from public.payments where user_id = uid and network is not null and status = 'failed'
                     and created_at > now() - interval '30 days')
    and (select count(*) from public.payments where user_id = uid and network is not null
          and created_at > now() - interval '30 days') <= 6;
  if trusted then
    pay := public.momo_grant(pay, span);
  end if;

  insert into public.notifications (user_id, kind, heading, body, link)
  select r.user_id, 'payment', 'New ' || case p_network when 'mtn' then 'MTN' else 'Airtel' end || ' payment to check',
         pl.name || ' · ' || pl.currency || ' ' || to_char(pl.price_cents, 'FM999,999,999') || ' · ID ' || txn
           || case when trusted then ' · already active' else ' · NOT active until you confirm' end, '/admin/payments'
    from public.user_roles r where r.role = 'admin';
  return pay;
end $$;

-- Gives the bought time: added on after the same plan's paid or free welcome time, else from now.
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
    start := greatest(now(), coalesce((select max(current_period_end) from public.subscriptions
                where user_id = pay.user_id and plan_id = pay.plan_id and provider_ref like 'promo-signup-%'
                  and status in ('trialing', 'active', 'past_due') and current_period_end > now()), now()));
    insert into public.subscriptions (user_id, plan_id, status, provider, provider_ref, current_period_end)
    values (pay.user_id, pay.plan_id, 'active', 'manual', 'momo-paid-' || pay.id, start + span)
    returning * into sub;
    update public.payments set temp_sub_id = sub.id, grant_kind = 'new' where id = pay.id returning * into pay;
  end if;
  return pay;
end $$;
revoke execute on function public.momo_grant(public.payments, interval) from public, anon, authenticated;

create or replace function public.admin_review_momo(p_id uuid, p_ok boolean, p_reason text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  pay  public.payments;
  pl   public.plans;
  span interval;
  ends timestamptz;
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  select * into pay from public.payments where id = p_id and network is not null for update;
  if not found then raise exception 'Payment not found.'; end if;
  if pay.status <> 'pending' then return pay.status; end if;
  select * into pl from public.plans where id = pay.plan_id;
  span := make_interval(months => greatest(1, pay.months));

  if not p_ok then
    -- take back the time that was given
    if pay.grant_kind = 'extend' then
      update public.subscriptions set current_period_end = greatest(now(), current_period_end - span), updated_at = now()
       where id = pay.temp_sub_id;
    elsif pay.temp_sub_id is not null then
      update public.subscriptions set current_period_end = now(), status = 'canceled', updated_at = now()
       where id = pay.temp_sub_id and provider_ref like 'momo-%';
    end if;
    update public.payments set status = 'failed', reviewed_at = now(), reviewed_by = auth.uid(),
           reject_reason = nullif(btrim(coalesce(p_reason, '')), ''), updated_at = now() where id = pay.id;
    insert into public.notifications (user_id, kind, heading, body, link)
    values (pay.user_id, 'payment', 'We couldn’t confirm your payment',
            coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'We didn’t receive this payment. Check the transaction ID or contact us.'), '/account');
    return 'failed';
  end if;

  if pay.temp_sub_id is null then
    pay := public.momo_grant(pay, span);   -- wasn't activated before the check
  end if;
  update public.payments set status = 'completed', subscription_id = pay.temp_sub_id, reviewed_at = now(), reviewed_by = auth.uid(),
         updated_at = now() where id = pay.id;
  select current_period_end into ends from public.subscriptions where id = pay.temp_sub_id;
  insert into public.notifications (user_id, kind, heading, body, link)
  values (pay.user_id, 'payment', 'Your receipt is ready 🧾',
          pl.name || ' is active until ' || to_char(ends at time zone 'Africa/Kampala', 'FMDD Mon YYYY') || '. Tap to see your receipt.',
          '/receipt/' || pay.id);
  return 'completed';
end $$;

drop function if exists public.admin_momo_payments(text);
create function public.admin_momo_payments(p_status text default 'pending')
returns table (id uuid, created_at timestamptz, user_id uuid, email text, username text, plan_id text, plan_name text,
               amount int, currency text, network text, txn text, payer_phone text, proof_key text, status text,
               reject_reason text, reviewed_at timestamptz, active_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  return query
  select p.id, p.created_at, p.user_id, u.email::text, pr.username, p.plan_id, pl.name, p.amount, p.currency::text, p.network,
         p.confirmation_code, p.payer_phone, p.proof_key, p.status, p.reject_reason, p.reviewed_at,
         (select s.current_period_end from public.subscriptions s where s.id = p.temp_sub_id and s.status = 'active')
    from public.payments p
    join auth.users u on u.id = p.user_id
    left join public.profiles pr on pr.id = p.user_id
    left join public.plans pl on pl.id = p.plan_id
   where p.network is not null
     and (p_status = 'all' or p.status = p_status)
   order by (p.status = 'pending') desc, p.created_at desc
   limit 300;
end $$;
revoke execute on function public.admin_momo_payments(text) from public, anon;
grant execute on function public.admin_momo_payments(text) to authenticated;
