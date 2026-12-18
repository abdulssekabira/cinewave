import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

/** GLE Chat: one public room for everyone. Shared by web and Android. */

export interface ChatMessage {
  id: number;
  user_id: string | null;
  author: string;
  badge: 'admin' | 'gold' | 'premium' | 'standard' | null;
  body: string;
  spoiler: boolean;
  created_at: string;
  deleted_at: string | null;
  /** Posters and trailers posted by GLE Movies (original quality). */
  media_key?: string | null;
  media_type?: 'image' | 'video' | 'audio' | 'file' | null;
  media_w?: number | null;
  media_h?: number | null;
  /** Several attachments (albums, files, voice notes). */
  media?: ChatMedia[] | null;
  reply_to?: number | null;
  reply_preview?: { author: string; text: string } | null;
  edited_at?: string | null;
  pinned_at?: string | null;
  reactions?: Record<string, number> | null;
  link_preview?: LinkPreview | null;
}

export interface ChatMedia {
  key: string;
  type: 'image' | 'video' | 'audio' | 'file';
  w?: number | null;
  h?: number | null;
  size?: number | null;
  name?: string | null;
  /** seconds (voice notes, videos) */
  duration?: number | null;
}

export interface LinkPreview { url: string; title?: string | null; description?: string | null; image?: string | null; site?: string | null }

export const CHAT_REACTIONS = ['👍', '❤️', '😂', '🔥', '😮', '😢', '🙏', '👏'] as const;

/** Attachments of a message (older messages kept one picture/video in media_key). */
export function chatItems(m: ChatMessage): ChatMedia[] {
  if (m.media?.length) return m.media;
  if (m.media_key && m.media_type) return [{ key: m.media_key, type: m.media_type, w: m.media_w, h: m.media_h }];
  return [];
}

/** First link in a text, for previews. */
export function firstLink(text: string): string | null {
  const m = /(https?:\/\/[^\s]+|www\.[^\s]+)/i.exec(text);
  if (!m) return null;
  const u = m[1].replace(/[),.!?]+$/, '');
  return u.startsWith('http') ? u : `https://${u}`;
}

/** Splits text into plain parts and links, so links can be tapped. */
export function linkParts(text: string): { text: string; href?: string }[] {
  const out: { text: string; href?: string }[] = [];
  const re = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[1].replace(/[),.!?]+$/, '');
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: raw, href: raw.startsWith('http') ? raw : `https://${raw}` });
    last = m.index + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const voiceClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Address of a chat picture or video (redirects to the stored original). */
export const chatMediaPath = (id: number, i = 0) => `/api/chat/media/${id}${i ? `?i=${i}` : ''}`;

export const CHAT_ROOM = 'general';
const COLS = 'id, user_id, author, badge, body, spoiler, created_at, deleted_at, media_key, media_type, media_w, media_h, media, reply_to, reply_preview, edited_at, pinned_at, reactions, link_preview';

export const CHAT_BADGE: Record<string, { label: string; bg: string; fg: string }> = {
  admin: { label: 'ADMIN', bg: '#e5192e', fg: '#fff' },
  gold: { label: 'GOLD', bg: '#d4a72c', fg: '#111' },
  premium: { label: 'PREMIUM', bg: '#7b5cff', fg: '#fff' },
  standard: { label: 'STANDARD', bg: '#2f6f9f', fg: '#fff' },
};

/** The latest messages, oldest first (ready to show top to bottom). */
export async function getChat(sb: SupabaseClient, limit = 80, beforeId?: number): Promise<ChatMessage[]> {
  let q = sb.from('chat_messages').select(COLS).eq('room', CHAT_ROOM).is('deleted_at', null)
    .order('id', { ascending: false }).limit(limit);
  if (beforeId) q = q.lt('id', beforeId);
  const { data } = await q;
  return ((data ?? []) as ChatMessage[]).reverse();
}

export async function sendChat(sb: SupabaseClient, body: string, spoiler = false): Promise<{ message?: ChatMessage; error?: string }> {
  const { data, error } = await sb.rpc('send_chat', { p_body: body, p_spoiler: spoiler });
  if (error) return { error: error.message.replace(/^.*?: /, '') || 'Could not send.' };
  return { message: data as ChatMessage };
}

/** Sends a message with optional reply, attachments and link preview. */
export async function sendChat2(
  sb: SupabaseClient,
  o: { body?: string; spoiler?: boolean; replyTo?: number | null; media?: ChatMedia[] | null; link?: LinkPreview | null },
): Promise<{ message?: ChatMessage; error?: string }> {
  const { data, error } = await sb.rpc('send_chat2', {
    p_body: o.body ?? '', p_spoiler: o.spoiler ?? false, p_reply_to: o.replyTo ?? null,
    p_media: o.media?.length ? o.media : null, p_link: o.link ?? null,
  });
  if (error) return { error: error.message.replace(/^.*?: /, '') || 'Could not send.' };
  return { message: data as ChatMessage };
}

export async function reactChat(sb: SupabaseClient, id: number, emoji: string | null) {
  const { data, error } = await sb.rpc('react_chat', { p_id: id, p_emoji: emoji });
  return error ? null : (data as Record<string, number>);
}

/** Which reaction this viewer gave, per message. */
export async function myReactions(sb: SupabaseClient, ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const { data } = await sb.from('chat_reactions').select('message_id, emoji').in('message_id', ids);
  return new Map(((data ?? []) as { message_id: number; emoji: string }[]).map((r) => [Number(r.message_id), r.emoji]));
}

export async function pinChat(sb: SupabaseClient, id: number, on: boolean) {
  const { error } = await sb.rpc('admin_chat_pin', { p_id: id, p_on: on });
  return error?.message ?? null;
}

export async function editChat(sb: SupabaseClient, id: number, body: string) {
  const { error } = await sb.rpc('edit_chat', { p_id: id, p_body: body });
  return error?.message ?? null;
}

export async function deleteOwnChat(sb: SupabaseClient, id: number) {
  const { error } = await sb.rpc('delete_own_chat', { p_id: id });
  return error?.message ?? null;
}

/** The pinned message, if any. */
export async function getPinned(sb: SupabaseClient): Promise<ChatMessage | null> {
  const { data } = await sb.from('chat_messages').select(COLS).eq('room', CHAT_ROOM).is('deleted_at', null)
    .not('pinned_at', 'is', null).order('pinned_at', { ascending: false }).limit(1).maybeSingle();
  return (data as ChatMessage | null) ?? null;
}

export async function reportChat(sb: SupabaseClient, id: number) {
  await sb.rpc('report_chat', { p_id: id });
}

export async function deleteChatMessage(sb: SupabaseClient, id: number) {
  const { error } = await sb.rpc('admin_chat_delete', { p_id: id });
  return error?.message ?? null;
}

export async function clearChat(sb: SupabaseClient): Promise<string | null> {
  const { error } = await sb.rpc('admin_chat_clear');
  return error?.message ?? null;
}

export async function banFromChat(sb: SupabaseClient, userId: string, days: number | null) {
  const { error } = await sb.rpc('admin_chat_ban', { p_user: userId, p_days: days });
  return error?.message ?? null;
}

export async function getChatNotify(sb: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await sb.from('profiles').select('chat_notify').eq('id', userId).maybeSingle();
  return Boolean((data as { chat_notify?: boolean } | null)?.chat_notify);
}

export async function setChatNotify(sb: SupabaseClient, on: boolean) {
  const { error } = await sb.rpc('set_chat_notify', { p_on: on });
  return error?.message ?? null;
}

/**
 * Live updates: new messages, deletions and "clear chat", plus how many
 * people have the chat open. Returns a function that stops listening.
 */
export function subscribeChat(
  sb: SupabaseClient,
  handlers: {
    onMessage: (m: ChatMessage) => void;
    onRemove: (id: number) => void;
    /** Edits, reactions and pins arrive as updates. */
    onUpdate?: (m: ChatMessage) => void;
    onOnline?: (n: number) => void;
    presenceKey?: string;
  },
): () => void {
  const ch: RealtimeChannel = sb.channel(`chat:${CHAT_ROOM}`, {
    config: { presence: { key: handlers.presenceKey ?? `v-${Math.random().toString(36).slice(2)}` } },
  });
  ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room=eq.${CHAT_ROOM}` }, (p) => {
    const m = p.new as ChatMessage;
    if (!m.deleted_at) handlers.onMessage(m);
  });
  ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `room=eq.${CHAT_ROOM}` }, (p) => {
    const m = p.new as ChatMessage;
    if (m.deleted_at) handlers.onRemove(m.id);
    else handlers.onUpdate?.(m);
  });
  if (handlers.onOnline) {
    ch.on('presence', { event: 'sync' }, () => handlers.onOnline!(Object.keys(ch.presenceState()).length));
  }
  ch.subscribe((status) => {
    if (status === 'SUBSCRIBED' && handlers.onOnline) ch.track({ at: Date.now() }).catch(() => {});
  });
  return () => { sb.removeChannel(ch); };
}

/** "9:07" today, "Mon 9:07" this week, else "12 Nov". */
export function chatTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return t;
  if (now.getTime() - d.getTime() < 6 * 864e5) return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${t}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Stable avatar colour per name. */
export function chatColor(name: string): string {
  const palette = ['#3a6ea5', '#6b8f3a', '#a5503a', '#7b5cff', '#2f9f8f', '#b0487a', '#c27c2c', '#5a6b8f'];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

/** Brighter colour of the same family, for names inside dark bubbles. */
export function chatNameColor(name: string): string {
  const palette = ['#6fb1ff', '#9fd06a', '#ff8f6f', '#b39dff', '#5fd8c4', '#ff7fb4', '#ffb35c', '#9fb2e0'];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

/**
 * Unread count for the Chat badge. `seenId` is the newest message this viewer
 * has already seen (kept on the device). With no `seenId` yet, counts the
 * last 24 hours so first-timers see there's activity.
 */
export async function countUnreadChat(sb: SupabaseClient, seenId: number | null, userId: string | null): Promise<number> {
  let q = sb.from('chat_messages').select('id', { count: 'exact', head: true }).eq('room', CHAT_ROOM).is('deleted_at', null);
  q = seenId ? q.gt('id', seenId) : q.gt('created_at', new Date(Date.now() - 864e5).toISOString());
  if (userId) q = q.neq('user_id', userId);
  const { count } = await q;
  return count ?? 0;
}

/** Newest message id (0 if the chat is empty). */
export async function latestChatId(sb: SupabaseClient): Promise<number> {
  const { data } = await sb.from('chat_messages').select('id').eq('room', CHAT_ROOM).order('id', { ascending: false }).limit(1).maybeSingle();
  return (data as { id?: number } | null)?.id ?? 0;
}

export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

/**
 * The newest post by GLE Movies (admin) in the chat from the last 3 days,
 * for the "New in GLE Chat" pop-up when people open the app or website.
 */
export async function latestAdminPost(sb: SupabaseClient): Promise<ChatMessage | null> {
  const { data } = await sb.from('chat_messages').select(COLS)
    .eq('room', CHAT_ROOM).eq('badge', 'admin').is('deleted_at', null)
    .gt('created_at', new Date(Date.now() - 3 * 864e5).toISOString())
    .order('id', { ascending: false }).limit(1).maybeSingle();
  const m = (data as ChatMessage | null) ?? null;
  // the pop-up shows a picture/video or text; voice notes and files stay in the chat
  return m && (m.body || m.media_key) ? m : null;
}

/** Records that this viewer has seen the chat up to message `lastId` (for "seen by" counts). */
export async function markChatSeenOnServer(sb: SupabaseClient, viewerId: string, lastId: number) {
  if (!lastId) return;
  await sb.rpc('mark_chat_seen', { p_viewer: viewerId, p_last_id: lastId });
}

/** Admin only: message id → how many different people have seen it. */
export async function getChatPostViews(sb: SupabaseClient): Promise<Map<number, number>> {
  const { data } = await sb.rpc('chat_post_views');
  return new Map(((data ?? []) as { message_id: number; viewers: number }[]).map((r) => [Number(r.message_id), Number(r.viewers)]));
}
