'use client';

import { useActionState, useState } from 'react';
import { sendReminderTo, type ReminderState } from '@/app/admin/users/actions';

/** "Send reminder" on one user who hasn't confirmed. Asks once more before sending. */
export function RemindOne({ id, ready }: { id: string; ready: boolean }) {
  const [state, send, sending] = useActionState<ReminderState, FormData>(sendReminderTo.bind(null, id), {});
  const [sure, setSure] = useState(false);
  if (state.message) return <small className="a-badge ok" role="status">{state.message}</small>;
  return (
    <div style={{ marginTop: 8 }}>
      {!sure ? (
        <button type="button" className="btn btn-accent btn-small" disabled={!ready} onClick={() => setSure(true)}>Send reminder</button>
      ) : (
        <div className="a-row">
          <form action={send}><button className="btn btn-accent btn-small" disabled={sending}>{sending ? 'Sending…' : 'Yes, send'}</button></form>
          {!sending && <button type="button" className="btn btn-gray btn-small" onClick={() => setSure(false)}>Cancel</button>}
        </div>
      )}
      {!ready && <small className="a-muted">Email key missing in the Cloudflare Worker settings</small>}
      {state.error && <small role="alert" style={{ color: 'var(--danger)' }}>{state.error}</small>}
    </div>
  );
}
