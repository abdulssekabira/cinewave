-- The invite-friends programme ended on 30 Dec 2026 (owner's request). With no rewards
-- left to earn, nothing is returned, so older app versions and pages hide or stop the offer.
-- Rewards already earned run until their end date.
create or replace function public.my_referrals_v2()
returns table(code text, joined integer, counted integer, needed integer, reward_days integer, rewards integer, max_rewards integer, standard_until timestamptz)
language sql stable security definer set search_path = public as $$
  select p.referral_code,
         (select count(*)::int from public.profiles f where f.referred_by = p.id),
         (select count(*)::int from public.profiles f where f.referred_by = p.id and f.referral_counted),
         greatest(1, public.setting_int('referral_needed', 2)),
         greatest(1, public.setting_int('referral_days', 30)),
         p.referrals_rewarded,
         greatest(0, public.setting_int('referral_max_rewards', 1)),
         (select max(s.current_period_end) from public.subscriptions s
           where s.user_id = p.id and s.provider = 'manual' and s.provider_ref like 'referral-%'
             and s.status = 'active' and s.current_period_end > now())
    from public.profiles p
   where p.id = auth.uid() and public.setting_int('referral_max_rewards', 1) > 0;
$$;
update public.site_settings set value = '0', updated_at = now() where key = 'referral_max_rewards';
