'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { MOMO_COLOR, MOMO_LABEL, waitText, type MomoOption, type MomoPayment } from '@cinewave/shared';
import { submitMomo } from '@/app/checkout/actions';
import { uploadPicture } from '@/lib/momo-upload';

type Props = {
  planId: string;
  planName: string;
  price: string;
  options: MomoOption[];
  waitMinutes: number;
  pending: MomoPayment | null;
};

export function MomoPay({ planId, planName, price, options, waitMinutes, pending }: Props) {
  const [net, setNet] = useState(options[0]?.network);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [txn, setTxn] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ waitingUntil: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pasteHelp, setPasteHelp] = useState(false);
  const txnRef = useRef<HTMLInputElement>(null);

  async function paste() {
    setPasteHelp(false);
    try {
      const t = await navigator.clipboard.readText();
      if (t.trim()) { setTxn(pickTxn(t)); return; }
    } catch { /* not allowed */ }
    setPasteHelp(true);
    txnRef.current?.focus();
  }
  const opt = options.find((o) => o.network === net) ?? options[0];
  if (!opt) return null;

  if (pending && !done) {
    return (
      <div className="momo-box">
        <h2>⏳ Your payment is being checked</h2>
        <p>
          We got your {MOMO_LABEL[pending.network]} payment (ID <b>{pending.confirmation_code}</b>). GLE Movies is checking it and will
          switch on your plan soon. You’ll see a notification when it’s done.
        </p>
        <Link href="/" className="btn btn-accent">Keep watching</Link>
      </div>
    );
  }
  if (done) {
    return (
      <div className="momo-box ok">
        <h2>✅ Thanks! Your payment details were sent</h2>
        {done.waitingUntil ? (
          <p>
            You can <b>watch {planName} now</b> while we confirm it (until{' '}
            {new Date(done.waitingUntil).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}). Once it’s confirmed, your full plan starts and your digital receipt appears in your Account.
          </p>
        ) : (
          <p>We’ll switch on {planName} as soon as the payment is confirmed. You’ll get a notification and your digital receipt.</p>
        )}
        <Link href="/" className="btn btn-accent">Start watching</Link>
      </div>
    );
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErr(null);
    if (!file) return setErr('Add a screenshot of the payment message.');
    if (txn.replace(/[^A-Za-z0-9]/g, '').length < 6) return setErr('Type the transaction ID from the payment SMS.');
    setBusy(true);
    try {
      const key = await uploadPicture(file, 'proof');
      const r = await submitMomo({ plan: planId, network: opt.network, txn, phone, proofKey: key });
      if (r.error) setErr(r.error);
      else setDone({ waitingUntil: r.waitingUntil ?? null });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Could not send. Try again.');
    } finally { setBusy(false); }
  }

  const c = MOMO_COLOR[opt.network];
  return (
    <div className="momo">
      {options.length > 1 && (
        <div className="momo-tabs" role="tablist">
          {options.map((o) => (
            <button key={o.network} type="button" role="tab" aria-selected={o.network === opt.network}
              className={o.network === opt.network ? 'on' : ''} onClick={() => setNet(o.network)}
              style={o.network === opt.network ? { background: MOMO_COLOR[o.network].bg, color: MOMO_COLOR[o.network].fg } : undefined}>
              {MOMO_LABEL[o.network]}
            </button>
          ))}
        </div>
      )}

      <div className="momo-step">
        <span className="momo-n">1</span>
        <div>
          <h2>Pay {price} with {MOMO_LABEL[opt.network]}</h2>
          <div className="momo-code" style={{ borderColor: c.bg }}>
            <small>Merchant code</small>
            <b>{opt.code}</b>
            <button type="button" className="btn btn-gray btn-small" onClick={() => { navigator.clipboard?.writeText(opt.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
              {copied ? 'Copied ✓' : 'Copy'}
            </button>
          </div>
          {opt.name && <p className="momo-name">Name shown when paying: <b>{opt.name}</b>. Check it before you enter your PIN.</p>}
          <p className="momo-steps">{opt.steps}</p>
          {opt.hasQr && (
            <figure className="momo-qr">
              <img src={`/api/payments/qr/${opt.network}`} alt={`${MOMO_LABEL[opt.network]} merchant QR code`} />
              <figcaption>Or scan this QR code in the {opt.network === 'mtn' ? 'MoMo' : 'My Airtel'} app.</figcaption>
            </figure>
          )}
        </div>
      </div>

      <form className="momo-step" onSubmit={send}>
        <span className="momo-n">2</span>
        <div>
          <h2>Share your payment details</h2>
          <p className="momo-steps">Add a screenshot of the payment and the transaction ID for quick activation and a digital receipt.</p>
          <label className="momo-shot">
            <input type="file" accept="image/*" hidden onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (preview) URL.revokeObjectURL(preview);
              setPreview(f ? URL.createObjectURL(f) : null);
            }} />
            {preview ? <img src={preview} alt="Your screenshot" /> : <span>📷 Tap to add a screenshot of the payment</span>}
          </label>
          <div className="a-field">
            <label htmlFor="momo-txn">Transaction ID (type or paste it from the SMS)</label>
            <div className="momo-paste">
              <input
                id="momo-txn"
                ref={txnRef}
                className="input"
                value={txn}
                onChange={(e) => setTxn(e.target.value)}
                onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); setTxn(pickTxn(t)); } }}
                onBlur={() => setTxn((v) => pickTxn(v))}
                placeholder="e.g. 123456789012"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                required
              />
              <button type="button" className="btn btn-gray btn-small" onClick={paste}>Paste</button>
            </div>
            {pasteHelp && <small className="a-muted">Your browser didn’t allow it – press and hold in the box, then tap Paste.</small>}
          </div>
          <div className="a-field">
            <label htmlFor="momo-ph">Phone number you paid with (optional)</label>
            <input id="momo-ph" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07…" inputMode="tel" />
          </div>
          {err && <div className="form-msg error" role="alert">{err}</div>}
          <button className="btn btn-accent" disabled={busy} style={{ width: '100%' }}>{busy ? 'Sending…' : 'Activate my plan'}</button>
          {waitMinutes > 0 && <p className="momo-note">You can start watching straight away for up to {waitText(waitMinutes)} while we confirm your payment.</p>}
        </div>
      </form>
    </div>
  );
}

/**
 * Keeps just the transaction ID when someone pastes a whole SMS line
 * ("TID: MP231218.1234.A12345 …" → "MP231218.1234.A12345").
 */
function pickTxn(raw: string): string {
  const text = raw.trim();
  if (!/\s/.test(text)) return text;
  const after = /(?:TID|Txn\s*ID|Trans(?:action)?\s*ID|ID)\s*[:#.-]?\s*([A-Za-z0-9][A-Za-z0-9.-]{5,})/i.exec(text);
  if (after) return after[1].replace(/[.-]+$/, '');
  const words = text.split(/\s+/).map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')).filter((w) => w.length >= 6 && /\d/.test(w));
  return words.sort((a, b) => b.length - a.length)[0] ?? text;
}
