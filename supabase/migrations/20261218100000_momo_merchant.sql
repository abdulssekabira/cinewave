-- =====================================================================
-- Mobile money merchant code (Airtel first, MTN later).
-- The viewer pays the merchant code on their phone, then sends a screenshot
-- and the transaction ID. They can watch for a short wait (default 90 min)
-- while GLE Movies checks the SMS on the merchant SIM and confirms or rejects.
-- Settings (site_settings, public): momo_<net>_on, momo_<net>_code,
-- momo_<net>_name, momo_<net>_qr_key, momo_<net>_steps, momo_wait_minutes.
-- The alert email is private (app_secrets kv:momo_alert_email).
-- =====================================================================

alter table public.payments
  add column if not exists network       text check (network in ('airtel', 'mtn')),
  add column if not exists payer_phone   text,
  add column if not exists proof_key     text,
  add column if not exists temp_sub_id   uuid references public.subscriptions on delete set null,
  add column if not exists reviewed_at   timestamptz,
  add column if not exists reviewed_by   uuid,
  add column if not exists reject_reason text,
  add column if not exists alerted_at    timestamptz;

-- one transaction ID can only be used once (rejected ones don't block)
create unique index if not exists payments_momo_txn on public.payments (network, upper(confirmation_code))
  where network is not null and status in ('pending', 'completed');
create index if not exists payments_momo_pending on public.payments (created_at desc) where network is not null and status = 'pending';

-- ---------------------------------------------------------------- submit
create or replace function public.submit_momo_payment(
  p_plan text, p_network text, p_txn text, p_phone text default null, p_proof text default null)
returns public.payments language plpgsql security definer set search_path = public as $$
declare
  uid  uuid := auth.uid();
  pl   public.plans;
  txn  text := upper(regexp_replace(coalesce(p_txn, ''), '[^A-Za-z0-9]', '', 'g'));
  ph   text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  wait int := greatest(0, least(24 * 60, public.setting_int('momo_wait_minutes', 90)));
  pay  public.payments;
  sub  public.subscriptions;
  lucky boolean;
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
  if exists (select 1 from public.payments where user_id = uid and network is not null and status = 'pending') then
    raise exception 'You already sent a payment that is waiting to be checked. We’ll confirm it soon.';
  end if;
  if exists (select 1 from public.payments where network = p_network and upper(confirmation_code) = txn and status in ('pending', 'completed')) then
    raise exception 'This transaction ID was already used.';
  end if;

  insert into public.payments (user_id, plan_id, period, months, amount, currency, merchant_ref, provider, status,
                               method, confirmation_code, network, payer_phone, proof_key)
  values (uid, pl.id, 'month', greatest(1, coalesce(pl.period_months, 1)), pl.price_cents, pl.currency,
          'GLE-M-' || to_char(now() at time zone 'Africa/Kampala', 'YYMMDD') || '-' ||
          upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
          'manual', 'pending', p_network || '_merchant', txn, p_network, ph, p_proof)
  returning * into pay;

  -- Watch while waiting, unless a payment of theirs was rejected lately (stops fake proofs).
  lucky := wait > 0
    and not exists (select 1 from public.payments where user_id = uid and network is not null and status = 'failed'
                     and created_at > now() - interval '30 days')
    and (select count(*) from public.payments where user_id = uid and network is not null
          and created_at > now() - interval '30 days') <= 5;
  if lucky then
    insert into public.subscriptions (user_id, plan_id, status, provider, provider_ref, current_period_end)
    values (uid, pl.id, 'active', 'manual', 'momo-wait-' || pay.id, now() + make_interval(mins => wait))
    returning * into sub;
    update public.payments set temp_sub_id = sub.id where id = pay.id returning * into pay;
  end if;

  -- bell notification for GLE Movies admins
  insert into public.notifications (user_id, kind, heading, body, link)
  select r.user_id, 'payment', 'New ' || case p_network when 'mtn' then 'MTN' else 'Airtel' end || ' payment to check',
         pl.name || ' · ' || pl.currency || ' ' || to_char(pl.price_cents, 'FM999,999,999') || ' · ID ' || txn, '/admin/payments'
    from public.user_roles r where r.role = 'admin';
  return pay;
end $$;

-- the server marks the email alert as sent once (for the payer's own payment)
create or replace function public.momo_mark_alerted(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.payments set alerted_at = now()
   where id = p_id and user_id = auth.uid() and network is not null and alerted_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- ---------------------------------------------------------------- review (admin)
create or replace function public.admin_review_momo(p_id uuid, p_ok boolean, p_reason text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  pay   public.payments;
  pl    public.plans;
  sub   public.subscriptions;
  span  interval;
  start timestamptz;
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  select * into pay from public.payments where id = p_id and network is not null for update;
  if not found then raise exception 'Payment not found.'; end if;
  if pay.status <> 'pending' then return pay.status; end if;
  select * into pl from public.plans where id = pay.plan_id;

  if not p_ok then
    update public.subscriptions set current_period_end = now(), status = 'canceled', updated_at = now()
     where id = pay.temp_sub_id and provider_ref like 'momo-wait-%';
    update public.payments set status = 'failed', reviewed_at = now(), reviewed_by = auth.uid(),
           reject_reason = nullif(btrim(coalesce(p_reason, '')), ''), updated_at = now() where id = pay.id;
    insert into public.notifications (user_id, kind, heading, body, link)
    values (pay.user_id, 'payment', 'We couldn’t confirm your payment',
            coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'We didn’t find this payment. Check the transaction ID or contact us.'), '/account');
    return 'failed';
  end if;

  span := make_interval(months => greatest(1, pay.months));
  -- Paid time is added on: after an earlier paid momo plan of the same kind, or after free promo time of that plan.
  select * into sub from public.subscriptions
   where user_id = pay.user_id and plan_id = pay.plan_id and provider_ref like 'momo-paid-%'
     and status = 'active' and current_period_end > now()
   order by current_period_end desc limit 1 for update;
  if found then
    update public.subscriptions set current_period_end = current_period_end + span, updated_at = now() where id = sub.id;
    update public.subscriptions set current_period_end = now(), status = 'canceled', updated_at = now()
     where id = pay.temp_sub_id and provider_ref like 'momo-wait-%';
  else
    start := greatest(now(), coalesce((select max(current_period_end) from public.subscriptions
                where user_id = pay.user_id and plan_id = pay.plan_id and provider_ref like 'promo-signup-%'
                  and status in ('trialing', 'active', 'past_due') and current_period_end > now()), now()));
    if pay.temp_sub_id is not null and exists (select 1 from public.subscriptions where id = pay.temp_sub_id) then
      update public.subscriptions set provider_ref = 'momo-paid-' || pay.id, status = 'active',
             current_period_end = start + span, updated_at = now()
       where id = pay.temp_sub_id returning * into sub;
    else
      insert into public.subscriptions (user_id, plan_id, status, provider, provider_ref, current_period_end)
      values (pay.user_id, pay.plan_id, 'active', 'manual', 'momo-paid-' || pay.id, start + span)
      returning * into sub;
    end if;
  end if;
  update public.payments set status = 'completed', subscription_id = sub.id, reviewed_at = now(), reviewed_by = auth.uid(),
         updated_at = now() where id = pay.id;
  insert into public.notifications (user_id, kind, heading, body, link)
  values (pay.user_id, 'payment', 'Payment confirmed 🎉',
          pl.name || ' is active until ' || to_char((select current_period_end from public.subscriptions where id = sub.id) at time zone 'Africa/Kampala', 'FMDD Mon YYYY') || '. Enjoy!', '/account');
  return 'completed';
end $$;

-- admin list with who paid
create or replace function public.admin_momo_payments(p_status text default 'pending')
returns table (id uuid, created_at timestamptz, user_id uuid, email text, username text, plan_id text, plan_name text,
               amount int, currency text, network text, txn text, payer_phone text, proof_key text, status text,
               reject_reason text, reviewed_at timestamptz, waiting_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  return query
  select p.id, p.created_at, p.user_id, u.email::text, pr.username, p.plan_id, pl.name, p.amount, p.currency::text, p.network,
         p.confirmation_code, p.payer_phone, p.proof_key, p.status, p.reject_reason, p.reviewed_at,
         (select s.current_period_end from public.subscriptions s where s.id = p.temp_sub_id and s.provider_ref like 'momo-wait-%')
    from public.payments p
    join auth.users u on u.id = p.user_id
    left join public.profiles pr on pr.id = p.user_id
    left join public.plans pl on pl.id = p.plan_id
   where p.network is not null
     and (p_status = 'all' or p.status = p_status)
   order by (p.status = 'pending') desc, p.created_at desc
   limit 300;
end $$;

create or replace function public.admin_momo_pending_count()
returns int language sql stable security definer set search_path = public as $$
  select case when public.has_role('admin') then (select count(*)::int from public.payments where network is not null and status = 'pending') else 0 end;
$$;

revoke execute on function public.submit_momo_payment(text, text, text, text, text), public.momo_mark_alerted(uuid),
  public.admin_review_momo(uuid, boolean, text), public.admin_momo_payments(text), public.admin_momo_pending_count() from public, anon;
grant execute on function public.submit_momo_payment(text, text, text, text, text), public.momo_mark_alerted(uuid),
  public.admin_review_momo(uuid, boolean, text), public.admin_momo_payments(text), public.admin_momo_pending_count() to authenticated;

-- Applied after as "momo_receipt_link": the "Payment confirmed" notification says
-- "Tap to see your receipt." and links to '/receipt/' || pay.id (instead of /account).
