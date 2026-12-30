'use client';

import { useActionState } from 'react';
import { saveOpenAccess, type FormState } from '@/app/admin/plans/actions';

export function OpenAccessForm({ on }: { on: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveOpenAccess, {});
  return (
    <form action={action}>
      {state.error && <div className="form-msg error" role="alert">{state.error}</div>}
      {state.message && <div className="form-msg ok" role="status">{state.message}</div>}
      <label className="a-check" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <input type="checkbox" name="open_access" defaultChecked={on} /> <b>Everyone with an account can watch for free</b>
      </label>
      <p className="a-muted" style={{ margin: '4px 0 12px' }}>
        They get everything in Standard, on up to the number of devices set in the welcome offer below. When you start payments,
        untick this and save: from that moment, only people with a paid plan can watch paid films.
      </p>
      <button className="btn btn-accent btn-small" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
    </form>
  );
}
