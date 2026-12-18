'use client';

import { useState, useTransition } from 'react';
import { reviewMomo } from './actions';

export function ReviewButtons({ id, txn, amount }: { id: string; txn: string; amount: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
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
    <div className="a-row" style={{ gap: 8, marginTop: 8 }}>
      <button type="button" className="btn btn-accent btn-small" disabled={pending} onClick={() => run(true)}>✓ Confirm – send receipt</button>
      <button type="button" className="btn btn-gray btn-small" disabled={pending} onClick={() => run(false)}>✕ Reject – take time back</button>
      {err && <span className="form-msg error" style={{ margin: 0 }}>{err}</span>}
    </div>
  );
}
