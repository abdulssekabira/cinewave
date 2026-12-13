'use client';

/** Signed-in: the account. Otherwise a random id kept in this browser (for "seen by" counts). */
export function viewerId(userId: string | null): string {
  if (userId) return userId;
  try {
    let v = localStorage.getItem('gle:vid');
    if (!v) { v = `v-${crypto.randomUUID()}`; localStorage.setItem('gle:vid', v); }
    return v;
  } catch { return `v-${Math.random().toString(36).slice(2)}`; }
}
