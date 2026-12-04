import { Platform } from 'react-native';
import { supabase } from './supabase';

import { SITE } from './config';

/** The GLE Movies website, which issues stream links and handles username sign-in. */
export { SITE };

export const UA = `GLE Movies app on ${Platform.OS === 'android' ? 'Android' : Platform.OS} (okhttp)`;

export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export type PlayInfo = {
  title: { id: string; slug: string; title: string; kind: 'movie' | 'series'; vj_name?: string | null; maturity_rating?: string | null };
  can_play: boolean;
  reason: string;
  required_plan: string | null;
  src: string | null;
  start_at: number;
  start_at_updated: string | null;
  episode: {
    id: string;
    label: string;
    name: string | null;
    next: { id: string; label: string; name: string | null } | null;
  } | null;
};

/** Asks the website whether this viewer may play, and for a short-lived stream link. */
export async function getPlayInfo(slug: string, part?: string | null): Promise<PlayInfo> {
  const q = new URLSearchParams({ slug });
  if (part) q.set('part', part);
  const res = await fetch(`${SITE}/api/app/play?${q}`, { headers: { ...(await authHeaders()), 'User-Agent': UA } });
  if (!res.ok) throw new Error(res.status === 404 ? 'This title is not available.' : 'Could not reach GLE Movies. Check your connection.');
  return res.json();
}

/** Signs in with a username or an email. */
export async function signInWithIdentifier(identifier: string, password: string): Promise<string | null> {
  const id = identifier.trim();
  if (id.includes('@')) {
    const { error } = await supabase.auth.signInWithPassword({ email: id, password });
    if (!error) return null;
    if (/confirm/i.test(error.message)) return 'Please confirm your email first. Check your inbox for the GLE Movies email.';
    return 'Incorrect username/email or password.';
  }
  try {
    const res = await fetch(`${SITE}/api/app/sign-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ identifier: id, password }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; access_token?: string; refresh_token?: string };
    if (!res.ok || !body.access_token || !body.refresh_token) return body.error ?? 'Incorrect username/email or password.';
    const { error } = await supabase.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
    return error ? 'Could not sign in. Try again.' : null;
  } catch {
    return 'Could not reach GLE Movies. Check your connection.';
  }
}

/** Turns raw network errors (e.g. "java.net.SocketException: Connection reset") into plain words. */
export function friendlyError(message: string | undefined | null): string {
  const m = message ?? '';
  if (/fetch failed|network request failed|socket|connection (reset|refused|closed)|timed? ?out|unable to resolve host|ECONN|ENOTFOUND|SSL|handshake/i.test(m)) {
    return 'Can’t reach GLE Movies right now. Check your internet, or switch between Wi-Fi and mobile data, then try again.';
  }
  return m || 'Something went wrong. Try again.';
}
