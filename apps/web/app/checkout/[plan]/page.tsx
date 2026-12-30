import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { formatPrice, getMomoSettings, getOpenPlan, periodLabel, type Plan } from '@cinewave/shared';
import { getUser } from '@/lib/supabase/server';
import { pesapalSandbox } from '@/lib/pesapal';
import { CheckoutForm } from '@/components/CheckoutForm';
import { EmailGate } from '@/components/EmailGate';
import { MomoPay } from '@/components/MomoPay';

export const metadata: Metadata = { title: 'Checkout' };

type Props = { params: Promise<{ plan: string }>; searchParams: Promise<{ period?: string }> };

export default async function Checkout({ params, searchParams }: Props) {
  const { plan: id } = await params;
  const { period } = await searchParams;
  const { sb, user } = await getUser();
  if (!user) redirect(`/login?next=/checkout/${id}`);
  const { data } = await sb.from('plans').select('*').eq('id', id).eq('active', true).maybeSingle();
  const plan = data as Plan | null;
  if (!plan || plan.id === 'free') notFound();

  const options = [
    plan.weekly_price_cents ? { value: 'week', label: '1 week', price: formatPrice(plan.weekly_price_cents, plan.currency) } : null,
    plan.price_cents ? { value: 'month', label: (plan.period_months ?? 1) === 12 ? '1 year' : (plan.period_months ?? 1) === 1 ? '1 month' : periodLabel(plan.period_months), price: formatPrice(plan.price_cents, plan.currency) } : null,
  ].filter(Boolean) as { value: string; label: string; price: string }[];
  if (!options.length) notFound();

  // Nobody should pay by mistake for something that is free right now.
  const freeNow = (await getOpenPlan(sb).catch(() => null)) === plan.id;
  const momo = await getMomoSettings(sb);
  const monthLabel = (plan.period_months ?? 1) === 12 ? '1 year' : (plan.period_months ?? 1) === 1 ? '1 month' : periodLabel(plan.period_months);
  const sandbox = pesapalSandbox();
  const staff = Boolean((await sb.rpc('is_staff')).data);

  if (momo.options.length && plan.price_cents) {
    return (
      <div className="page" style={{ maxWidth: 560 }}>
        <Link href="/plans" className="btn btn-gray btn-small" style={{ marginBottom: 20 }}>← Plans</Link>
        <h1 className="page-title">{plan.name}</h1>
        <p style={{ color: 'var(--text-muted)', marginTop: -6 }}>
          {formatPrice(plan.price_cents, plan.currency)} for {monthLabel}{plan.max_devices ? ` · up to ${plan.max_devices} devices` : ''}
        </p>
        {freeNow && <div className="form-msg ok" role="note">{plan.name} is free for now. You don’t need to pay yet.</div>}
        <EmailGate key={user.email} email={user.email ?? ''} canChange={!staff}>
          <MomoPay
            planId={plan.id}
            planName={plan.name}
            price={formatPrice(plan.price_cents, plan.currency)}
            options={momo.options}
          />
          {!sandbox && (
            <details style={{ marginTop: 24 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-muted)' }}>Other ways to pay (card, Pesapal)</summary>
              <CheckoutForm planId={plan.id} options={options} initial={options[options.length - 1].value} email={user.email ?? ''} />
            </details>
          )}
        </EmailGate>
        <p style={{ color: 'var(--text-faint)', fontSize: 13, marginTop: 20 }}>
          Your plan does not renew automatically. Buy more time whenever you like and it’s added on.
        </p>
      </div>
    );
  }

  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <Link href="/plans" className="btn btn-gray btn-small" style={{ marginBottom: 20 }}>← Plans</Link>
      <h1 className="page-title">{plan.name}</h1>
      {sandbox && (
        <div className="form-msg" style={{ background: 'rgba(255,182,72,.12)', color: '#ffb648' }}>
          <b>Test mode:</b> payments go to Pesapal’s test system. No real money is charged.
        </div>
      )}
      <EmailGate key={user.email} email={user.email ?? ''} canChange={!staff}>
        <CheckoutForm
          planId={plan.id}
          options={options}
          initial={options.some((o) => o.value === period) ? period! : options[options.length - 1].value}
          email={user.email ?? ''}
        />
      </EmailGate>
      <p style={{ color: 'var(--text-faint)', fontSize: 13, marginTop: 20 }}>
        You’ll pay on Pesapal’s secure page with <b>MTN Mobile Money</b>, <b>Airtel Money</b> or <b>Visa/Mastercard</b>.
        Your plan starts as soon as the payment is confirmed. It does not renew automatically: buy more time whenever you like and it’s added on.
      </p>
    </div>
  );
}
