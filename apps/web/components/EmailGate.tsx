'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { changeAccountEmail } from '@/app/checkout/actions';
import { PasswordInput } from './PasswordInput';

const KEY = 'gle:email-ok';

/** Before paying: is the account's email right? A paid account with a mistyped email can't reset its password. */
export function EmailGate({ email, canChange, children }: { email: string; canChange: boolean; children: ReactNode }) {
  const router = useRouter();
  const [current, setCurrent] = useState(email);
  const [ok, setOk] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Asked once per email on each device.
  useEffect(() => {
    try { if (localStorage.getItem(KEY) === email) setOk(true); } catch { /* private browsing */ }
  }, [email]);

  function confirm(e: string) {
    setOk(true);
    setEditing(false);
    try { localStorage.setItem(KEY, e); } catch { /* private browsing */ }
  }

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy) return;
    const f = new FormData(ev.currentTarget);
    setErr(null);
    setBusy(true);
    try {
      const r = await changeAccountEmail(String(f.get('email') ?? ''), String(f.get('password') ?? ''));
      if (r.error || !r.email) return setErr(r.error ?? 'Could not change it. Try again.');
      setCurrent(r.email);
      confirm(r.email);
      router.refresh();
    } catch {
      setErr('Could not change it. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (ok && !editing) {
    return (
      <>
        <p style={{ color: 'var(--text-muted)', fontSize: 14, overflowWrap: 'anywhere' }}>
          Account email: <b>{current}</b>{' '}
          {canChange && <button type="button" onClick={() => setEditing(true)} style={{ background: 'none', border: 0, padding: 4, color: 'inherit', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>Change</button>}
        </p>
        {children}
      </>
    );
  }

  if (editing) {
    return (
      <form className="panel" onSubmit={save}>
        <h2>Change your email</h2>
        {err && <div className="form-msg error" role="alert">{err}</div>}
        <div className="field">
          <label htmlFor="eg-email">Correct email</label>
          <input id="eg-email" name="email" type="email" className="input" defaultValue={current} required autoComplete="email" />
        </div>
        <div className="field">
          <label htmlFor="eg-pw">Your GLE Movies password</label>
          <PasswordInput id="eg-pw" name="password" required autoComplete="current-password" />
        </div>
        <button className="btn btn-accent" style={{ width: '100%' }} disabled={busy}>{busy ? 'Saving…' : 'Save email'}</button>
        <button type="button" className="btn btn-gray" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={() => { setErr(null); setEditing(false); }}>Cancel</button>
      </form>
    );
  }

  return (
    <section className="panel">
      <h2>Is this your email?</h2>
      <p style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px', overflowWrap: 'anywhere' }}>{current}</p>
      <p style={{ color: 'var(--text-muted)', fontSize: 14, margin: '0 0 16px' }}>
        Your plan is saved on this account. If you forget your password, we send the reset link to this email.
      </p>
      <button type="button" className="btn btn-accent" style={{ width: '100%' }} onClick={() => confirm(current)}>Yes, continue to pay</button>
      {canChange && <button type="button" className="btn btn-gray" style={{ width: '100%', marginTop: 10 }} onClick={() => setEditing(true)}>No, change it</button>}
    </section>
  );
}
