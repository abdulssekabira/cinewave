'use client';

import { useState, useTransition } from 'react';
import { adjustMomo, reviewMomo } from './actions';

export function ReviewButtons({ id, txn, amount, planId, plans }: {
  id: string; txn: string; amount: string; planId: string; plans: { id: string; label: string }[];
}) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const [pick, setPick] = useState(plans.find((p) => p.id !== planId)?.id ?? '');
  const adjust = () => {
    const label = plans.find((p) => p.id === pick)?.label;
    if (!pick || !confirm(`Give them ${label} instead, counted from when they paid, and send that receipt?`)) return;
    setErr(null);
    start(async () => { const res = await adjustMomo(id, pick); if (res.error) setErr(res.error); });
  };
  const run = (ok: boolean) => {
    let reason: string | undefined;
    if (ok) {
      if (!confirm(`Did you find the SMS for ${amount} with transaction ID ${txn}?\n\nConfirm only if the money really arrived. They’ll get their receipt.`)) return;
    } else {
      const r = prompt('Why are you rejecting it? (the person sees this)', 'We didn’t receive this payment. Check the transaction ID.');
      if (r === null) return;
      reason = r;
    }
    setErr(null);
    start(async () => {
      const res = await reviewMomo(id, ok, reason);
      if (res.error) setErr(res.error);
    });
  };
  return (
    <div className="a-row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
      <button type="button" className="btn btn-accent btn-small" disabled={pending} onClick={() => run(true)}>✓ Confirm – send receipt</button>
      <button type="button" className="btn btn-gray btn-small" disabled={pending} onClick={() => setOther((x) => !x)}>≠ Paid a different amount</button>
      <button type="button" className="btn btn-gray btn-small" disabled={pending} onClick={() => run(false)}>✕ Reject – take time back</button>
      {other && (
        <div className="a-row" style={{ gap: 8, width: '100%', flexWrap: 'wrap' }}>
          <span className="a-muted">They really paid for:</span>
          <select className="input" style={{ width: 'auto' }} value={pick} onChange={(e) => setPick(e.target.value)}>
            {plans.filter((p) => p.id !== planId).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <button type="button" className="btn btn-accent btn-small" disabled={pending || !pick} onClick={adjust}>Give this plan + receipt</button>
        </div>
      )}
      {err && <span className="form-msg error" style={{ margin: 0 }}>{err}</span>}
    </div>
  );
}
