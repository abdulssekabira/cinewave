'use client';

import { useActionState, useState } from 'react';
import { MOMO_DEFAULT_STEPS, MOMO_LABEL, type MomoNetwork } from '@cinewave/shared';
import { saveMomoSettings, type FormState } from '@/app/admin/plans/actions';
import { uploadPicture } from '@/lib/momo-upload';

type Net = { on: boolean; code: string; name: string; steps: string; hasQr: boolean };

export function MomoForm({ airtel, mtn, instant, alertEmail }: { airtel: Net; mtn: Net; instant: boolean; alertEmail: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveMomoSettings, {});
  return (
    <form action={action}>
      {state.error && <div className="form-msg error" role="alert">{state.error}</div>}
      {state.message && <div className="form-msg ok" role="status">{state.message}</div>}
      <NetFields n="airtel" v={airtel} />
      <NetFields n="mtn" v={mtn} />
      <div className="a-grid3">
        <div className="a-field">
          <label className="a-check" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" name="instant" defaultChecked={instant} />
            <span>Activate plans straight away<br /><small className="a-muted">Customers never see “pending”. Reject takes the time back.</small></span>
          </label>
        </div>
        <div className="a-field" style={{ gridColumn: 'span 2' }}>
          <label htmlFor="mm-mail">Send payment alerts to (private)</label>
          <input id="mm-mail" name="alert_email" type="email" className="input" defaultValue={alertEmail} placeholder="you@gmail.com" />
        </div>
      </div>
      <button className="btn btn-accent btn-small" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
    </form>
  );
}

function NetFields({ n, v }: { n: MomoNetwork; v: Net }) {
  const [qrKey, setQrKey] = useState('');
  const [preview, setPreview] = useState<string | null>(v.hasQr ? `/api/payments/qr/${n}` : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <fieldset className="a-card" style={{ margin: '0 0 14px', padding: 14 }}>
      <legend style={{ fontWeight: 700, padding: '0 6px' }}>{MOMO_LABEL[n]}</legend>
      <label className="a-check" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
        <input type="checkbox" name={`${n}_on`} defaultChecked={v.on} /> Take {MOMO_LABEL[n]} payments
      </label>
      <div className="a-grid3">
        <div className="a-field">
          <label htmlFor={`${n}-code`}>Merchant code</label>
          <input id={`${n}-code`} name={`${n}_code`} className="input" defaultValue={v.code} inputMode="numeric" />
        </div>
        <div className="a-field" style={{ gridColumn: 'span 2' }}>
          <label htmlFor={`${n}-name`}>Name people see when paying</label>
          <input id={`${n}-name`} name={`${n}_name`} className="input" defaultValue={v.name} placeholder="e.g. AS FITNESS TECHNOLOGIES" />
        </div>
      </div>
      <div className="a-field">
        <label htmlFor={`${n}-steps`}>How to pay (shown to people)</label>
        <textarea id={`${n}-steps`} name={`${n}_steps`} className="input" rows={3} defaultValue={v.steps} placeholder={MOMO_DEFAULT_STEPS[n]} />
      </div>
      <div className="a-field">
        <label>Merchant QR picture</label>
        <div className="a-row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {preview && <img src={preview} alt="QR" style={{ width: 90, height: 90, objectFit: 'contain', background: '#fff', borderRadius: 8 }} />}
          <label className="btn btn-gray btn-small" style={{ cursor: 'pointer' }}>
            {busy ? 'Uploading…' : preview ? 'Change QR' : 'Upload QR'}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setErr(null); setBusy(true);
              try {
                setQrKey(await uploadPicture(f, 'qr', n));
                setPreview(URL.createObjectURL(f));
              } catch (x) { setErr(x instanceof Error ? x.message : 'Upload failed'); } finally { setBusy(false); }
            }} />
          </label>
          {v.hasQr && <label className="a-muted" style={{ display: 'flex', gap: 6 }}><input type="checkbox" name={`${n}_qr_remove`} /> Remove QR</label>}
          {qrKey && <span className="a-muted">New QR ready – press Save</span>}
          {err && <span className="form-msg error" style={{ margin: 0 }}>{err}</span>}
        </div>
        <input type="hidden" name={`${n}_qr_key`} value={qrKey} />
      </div>
    </fieldset>
  );
}
