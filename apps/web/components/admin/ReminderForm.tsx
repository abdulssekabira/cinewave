'use client';

import { useActionState, useEffect, useState } from 'react';
import { sendReminders, sendReminderTest, type ReminderState } from '@/app/admin/users/actions';

/** Reminder email to people who signed up but never confirmed. */
export function ReminderForm({ count, subject, html, ready }: { count: number; subject: string; html: string; ready: boolean }) {
  const [test, runTest, testing] = useActionState<ReminderState, FormData>(sendReminderTest, {});
  const [all, runAll, sending] = useActionState<ReminderState, FormData>(sendReminders, {});
  const [sure, setSure] = useState(false);
  useEffect(() => { setSure(false); }, [all]);
  const people = `${count} ${count === 1 ? 'person' : 'people'}`;

  return (
    <section className="a-card" style={{ marginBottom: 22 }}>
      <h2 style={{ marginTop: 0 }}>Remind people who didn’t confirm</h2>
      <p className="a-muted">
        {count > 0
          ? <><b>{people}</b> signed up but never confirmed their email. Each person gets this reminder only once.</>
          : 'Nobody is waiting for a reminder.'}
      </p>
      {!ready && <div className="form-msg error">Emails can’t be sent yet: RESEND_API_KEY is missing in the Cloudflare Worker settings. Add it.</div>}
      {[test, all].map((s, i) => (
        <div key={i} aria-live="polite">
          {s.error && <div className="form-msg error">{s.error}</div>}
          {s.message && <div className="form-msg ok">{s.message}</div>}
        </div>
      ))}
      <details style={{ marginBottom: 14 }}>
        <summary style={{ cursor: 'pointer' }}>See the email</summary>
        <p className="a-muted" style={{ margin: '10px 0' }}>Subject: <b>{subject}</b></p>
        <iframe title="Reminder email" sandbox="" srcDoc={html} style={{ width: '100%', height: 480, border: 0, borderRadius: 8, background: '#fff' }} />
      </details>
      <div className="a-row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <form action={runTest}>
          <button className="btn btn-gray btn-small" disabled={!ready || testing || sending}>{testing ? 'Sending…' : 'Send a test to me'}</button>
        </form>
        {count > 0 && !sure && (
          <button type="button" className="btn btn-accent btn-small" disabled={!ready || sending} onClick={() => setSure(true)}>Send reminder to {people}</button>
        )}
        {count > 0 && sure && (
          <>
            <form action={runAll}>
              <button className="btn btn-accent btn-small" disabled={sending}>{sending ? 'Sending… keep this page open' : `Yes, email ${people} now`}</button>
            </form>
            {!sending && <button type="button" className="btn btn-gray btn-small" onClick={() => setSure(false)}>Cancel</button>}
          </>
        )}
      </div>
    </section>
  );
}
