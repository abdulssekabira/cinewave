'use client';

import { useActionState, useEffect, useState } from 'react';
import { changeSignupEmail, resendCode, verifyCode, type AuthState } from '@/app/login/actions';

const WAIT = 60;

/** After signing up: type the code from the email, without leaving the site. */
export function VerifyEmailForm({ email, next }: { email: string; next: string }) {
  const [state, verify, verifying] = useActionState<AuthState, FormData>(verifyCode, {});
  const [sent, resend, sending] = useActionState<AuthState, FormData>(resendCode, {});
  const [code, setCode] = useState('');
  const [left, setLeft] = useState(WAIT);

  // One email a minute: count down after the first email and after every new one.
  useEffect(() => { if (sent.message) { setLeft(WAIT); setCode(''); } }, [sent]);
  useEffect(() => {
    const t = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  const gmail = /@(gmail|googlemail)\.com$/i.test(email);

  return (
    <div className="auth-card">
      <h1>Enter your code</h1>
      <p>We sent an email to <strong className="verify-email">{email}</strong>. Type the code from it here.</p>
      {state.error && <div className="form-msg error" role="alert">{state.error}</div>}
      {sent.error && <div className="form-msg error" role="alert">{sent.error}</div>}
      {sent.message && <div className="form-msg ok" role="status">{sent.message}</div>}
      <form action={verify}>
        <input type="hidden" name="next" value={next} />
        <div className="field">
          <label htmlFor="code">Code from the email</label>
          <input
            id="code" name="code" className="input verify-code" required inputMode="numeric" autoComplete="one-time-code"
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="••••••"
          />
        </div>
        <button className="btn btn-accent" style={{ width: '100%' }} disabled={verifying || code.length < 6}>
          {verifying ? 'Checking…' : 'Confirm and start watching'}
        </button>
      </form>
      {gmail && (
        <a className="btn btn-gray verify-gmail" href="https://mail.google.com/" target="_blank" rel="noreferrer">Open Gmail</a>
      )}
      <ul className="verify-tips">
        <li>Can’t see it? Look in <strong>Spam</strong> and <strong>Promotions</strong>, or search for “GLE Movies”.</li>
        <li>More than one email? Use the <strong>newest</strong> one.</li>
        <li>Only a red button in the email? Tap it, then <a href="/login">sign in</a>.</li>
        <li>Already had an account with this email? No code will come. <a href="/login">Sign in</a> instead.</li>
      </ul>
      <div className="verify-actions">
        <form action={resend}>
          <button className="btn btn-gray btn-small" disabled={sending || left > 0}>
            {sending ? 'Sending…' : left > 0 ? `Send again in ${left}s` : 'Send again'}
          </button>
        </form>
        <form action={changeSignupEmail}>
          <input type="hidden" name="next" value={next} />
          <button className="btn btn-gray btn-small">Wrong email? Change it</button>
        </form>
      </div>
      <div className="auth-switch">Need help? Call <a href="tel:+256752084812">+256 752 084 812</a></div>
    </div>
  );
}
