import { cookies } from 'next/headers';

/**
 * Someone who signed up but hasn't confirmed their email yet. Kept in a cookie so the
 * code screen survives the trip to Gmail, even if the phone reloads the tab.
 */
export type PendingSignup = { email: string; username?: string; name?: string };

const NAME = 'gle_verify';

export async function getPendingSignup(): Promise<PendingSignup | null> {
  try {
    const p = JSON.parse((await cookies()).get(NAME)?.value ?? '') as PendingSignup;
    return typeof p?.email === 'string' && p.email.includes('@') ? p : null;
  } catch {
    return null;
  }
}

export async function setPendingSignup(p: PendingSignup) {
  (await cookies()).set(NAME, JSON.stringify(p), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearPendingSignup() {
  (await cookies()).delete(NAME);
}
