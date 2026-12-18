import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { formatPrice, MOMO_LABEL, periodLabel, type MomoNetwork } from '@cinewave/shared';
import { getUser } from '@/lib/supabase/server';
import { ADDRESS, BRAND, COMPANY, getContact } from '@/lib/site';
import { TZ } from '@/lib/admin';
import { PrintButton } from './PrintButton';

export const metadata: Metadata = { title: 'Receipt', robots: { index: false } };

const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ });

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, user } = await getUser();
  if (!user) redirect(`/login?next=/receipt/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // people see their own payments; GLE Movies (admin) sees all
  const { data: p } = await sb.from('payments')
    .select('id, user_id, plan_id, months, amount, currency, merchant_ref, network, method, confirmation_code, payer_phone, status, created_at, reviewed_at, subscription_id')
    .eq('id', id).maybeSingle();
  if (!p || p.status !== 'completed') notFound();
  const [{ data: plan }, { data: prof }, { data: sub }, contact] = await Promise.all([
    sb.from('plans').select('name, max_devices').eq('id', p.plan_id).maybeSingle(),
    sb.from('profiles').select('display_name, username').eq('id', p.user_id).maybeSingle(),
    p.subscription_id ? sb.from('subscriptions').select('current_period_end').eq('id', p.subscription_id).maybeSingle() : Promise.resolve({ data: null }),
    getContact(),
  ]);
  const months = Math.max(1, p.months ?? 1);
  const length = months === 12 ? '1 year' : months === 1 ? '1 month' : periodLabel(months);
  const method = p.network ? MOMO_LABEL[p.network as MomoNetwork] : p.method ?? 'Online payment';
  const customer = prof?.display_name || (prof?.username ? `@${prof.username}` : '');
  const email = p.user_id === user.id ? user.email : null;

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="receipt-tools">
        <Link href="/account" className="btn btn-gray btn-small">← Account</Link>
        <PrintButton />
      </div>
      <article className="receipt">
        <header className="receipt-head">
          <div>
            <div className="receipt-brand">GLE<span>MOVIES</span></div>
            <small>{COMPANY}<br />{ADDRESS}{contact.email ? <><br />{contact.email}</> : null}{contact.phone ? <> · {contact.phone}</> : null}</small>
          </div>
          <div className="receipt-paid">PAID</div>
        </header>
        <h1>Payment receipt</h1>
        <dl className="receipt-kv">
          <dt>Receipt number</dt><dd><b>{p.merchant_ref}</b></dd>
          <dt>Date paid</dt><dd>{fmt(p.created_at)}</dd>
          {p.reviewed_at && <><dt>Confirmed</dt><dd>{fmt(p.reviewed_at)}</dd></>}
          <dt>Customer</dt><dd>{customer}{email ? <><br /><small>{email}</small></> : null}</dd>
          <dt>Paid with</dt><dd>{method}{p.payer_phone ? ` · ${p.payer_phone}` : ''}</dd>
          {p.confirmation_code && <><dt>Transaction ID</dt><dd>{p.confirmation_code}</dd></>}
        </dl>
        <table className="receipt-items">
          <thead><tr><th>Item</th><th>Amount</th></tr></thead>
          <tbody>
            <tr>
              <td>
                {BRAND} {plan?.name ?? p.plan_id} plan – {length}
                {plan?.max_devices ? <small> · up to {plan.max_devices} devices</small> : null}
                {sub?.current_period_end ? <small><br />Active until {new Date(sub.current_period_end).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })}</small> : null}
              </td>
              <td>{formatPrice(p.amount, p.currency)}</td>
            </tr>
          </tbody>
          <tfoot><tr><th>Total paid</th><th>{formatPrice(p.amount, p.currency)}</th></tr></tfoot>
        </table>
        <p className="receipt-foot">Thank you for supporting {BRAND}. Plans don’t renew automatically. Keep this receipt for your records.</p>
      </article>
    </div>
  );
}
