import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatPrice, MOMO_LABEL, type MomoNetwork } from '@cinewave/shared';
import { fmtDateTime, requireAdmin } from '@/lib/admin';
import { ReviewButtons } from './ReviewButtons';

export const dynamic = 'force-dynamic';

type Row = {
  id: string; created_at: string; user_id: string; email: string; username: string | null; plan_id: string; plan_name: string | null;
  amount: number; currency: string; network: MomoNetwork; txn: string; payer_phone: string | null; proof_key: string | null;
  status: 'pending' | 'completed' | 'failed'; reject_reason: string | null; reviewed_at: string | null; active_until: string | null;
};

const TABS = [
  { id: 'pending', label: 'To check' },
  { id: 'completed', label: 'Confirmed' },
  { id: 'failed', label: 'Rejected' },
  { id: 'all', label: 'All' },
];

export default async function AdminPayments({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) notFound();
  const { s } = await searchParams;
  const tab = TABS.some((t) => t.id === s) ? s! : 'pending';
  const [{ data, error }, { data: planRows }] = await Promise.all([
    sb.rpc('admin_momo_payments', { p_status: tab }),
    sb.from('plans').select('id, name, price_cents, currency').eq('active', true).gt('price_cents', 0).order('price_cents'),
  ]);
  const plans = ((planRows ?? []) as { id: string; name: string; price_cents: number; currency: string }[])
    .map((p) => ({ id: p.id, label: `${p.name} – ${formatPrice(p.price_cents, p.currency)}` }));
  const rows = (data ?? []) as Row[];

  return (
    <>
      <div className="a-head">
        <div>
          <h1>Mobile money payments</h1>
          <p className="a-muted" style={{ margin: '4px 0 0' }}>
            Customers get their plan straight away. For each payment, find the SMS on the merchant SIM with the <b>same transaction ID and amount</b>:
            <b> Confirm</b> sends their receipt, <b>Reject</b> takes the time back. Screenshots can be faked – trust the SMS.
          </p>
        </div>
        <Link href="/admin/plans#momo" className="btn btn-gray btn-small">Merchant code settings</Link>
      </div>
      <div className="a-row" style={{ gap: 8, margin: '14px 0' }}>
        {TABS.map((t) => (
          <Link key={t.id} href={`/admin/payments?s=${t.id}`} className={`btn btn-small ${tab === t.id ? 'btn-accent' : 'btn-gray'}`}>{t.label}</Link>
        ))}
      </div>
      {error && <div className="form-msg error">{error.message}</div>}
      {!rows.length ? (
        <p className="a-muted">{tab === 'pending' ? 'Nothing to check right now. 🎉' : 'No payments here yet.'}</p>
      ) : (
        <div className="momo-admin">
          {rows.map((r) => (
            <article key={r.id} className={`a-card momo-row ${r.status}`}>
              {r.proof_key ? (
                <a href={`/api/payments/proof/${r.id}`} target="_blank" rel="noreferrer" className="momo-thumb" title="Open screenshot">
                  <img src={`/api/payments/proof/${r.id}`} alt="Payment screenshot" loading="lazy" />
                </a>
              ) : <div className="momo-thumb" />}
              <div className="momo-info">
                <div className="a-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 17 }}>{formatPrice(r.amount, r.currency)}</b>
                  <span className="a-badge muted">{r.plan_name ?? r.plan_id}</span>
                  <span className="a-badge" style={{ background: r.network === 'mtn' ? '#ffcb05' : '#e40000', color: r.network === 'mtn' ? '#111' : '#fff' }}>{MOMO_LABEL[r.network]}</span>
                  <span className={`a-badge ${r.status === 'completed' ? 'ok' : r.status === 'pending' ? 'warn' : 'muted'}`}>
                    {r.status === 'completed' ? 'Confirmed' : r.status === 'pending' ? 'To check' : 'Rejected'}
                  </span>
                </div>
                <div className="momo-txn">Transaction ID: <b>{r.txn}</b></div>
                <div className="a-muted">
                  {r.username ? `@${r.username} · ` : ''}{r.email}{r.payer_phone ? ` · paid from ${r.payer_phone}` : ''}
                </div>
                <div className="a-muted" style={{ fontSize: 13 }}>
                  Sent {fmtDateTime(r.created_at)}
                  {r.status === 'pending' ? (r.active_until ? ` · plan already active until ${fmtDateTime(r.active_until)}` : ' · NOT active until you confirm') : ''}
                  {r.reviewed_at ? ` · checked ${fmtDateTime(r.reviewed_at)}` : ''}
                  {r.reject_reason ? ` · “${r.reject_reason}”` : ''}
                </div>
                {r.status === 'pending' && <ReviewButtons id={r.id} txn={r.txn} amount={formatPrice(r.amount, r.currency)} planId={r.plan_id} plans={plans} />}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
