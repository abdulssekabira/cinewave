'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  banFromChat, CHAT_BADGE, chatColor, chatMediaPath, chatTime, clearChat, deleteChatMessage, getChat, reportChat,
  sendChat, setChatNotify, subscribeChat, type ChatMessage, getChatPostViews, markChatSeenOnServer,
} from '@cinewave/shared';
import { browserClient } from '@/lib/supabase/browser';
import { markChatSeen } from '@/lib/chat-unread';
import { postChatMedia } from '@/lib/chat-upload';
import { viewerId } from '@/lib/viewer-id';
import { PosterEditor } from './PosterEditor';
import { setWebChatNotify } from './ChatNotifier';

type Props = { initial: ChatMessage[]; userId: string | null; isAdmin: boolean; notify: boolean };

export function ChatRoom({ initial, userId, isAdmin, notify: notifyInit }: Props) {
  const sb = browserClient();
  const [msgs, setMsgs] = useState<ChatMessage[]>(initial);
  const [online, setOnline] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState<number | null>(null);
  const [notify, setNotify] = useState(notifyInit);
  const [older, setOlder] = useState(initial.length >= 80);
  const [upload, setUpload] = useState<{ name: string; pct: number } | null>(null);
  const [full, setFull] = useState<ChatMessage | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [editing, setEditing] = useState<File | null>(null);

  // GLE Movies posts a poster or trailer (original quality); the text box is the caption.
  // Pictures open the poster editor first so you can write on them.
  function pick(file: File | undefined) {
    if (!file || upload) return;
    if (file.type.startsWith('image/') && file.type !== 'image/gif') setEditing(file);
    else attach(file);
  }

  async function attach(file: File | undefined) {
    if (!file || upload) return;
    setErr(null);
    setUpload({ name: file.name, pct: 0 });
    try {
      await postChatMedia(file, text.trim(), (pct) => setUpload({ name: file.name, pct }));
      setText(''); stick.current = true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUpload(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }
  const list = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // Phone keyboards cover the bottom of the page: size the chat to the part
  // of the screen that's still visible, so the typing box stays in view.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const el = page.current;
      if (!el) return;
      const covered = window.innerHeight - vv.height;
      if (covered > 80) {
        el.style.height = `${vv.height + vv.offsetTop}px`;
        el.classList.add('typing');
        window.scrollTo(0, 0);
        const l = list.current;
        if (l && stick.current) l.scrollTop = l.scrollHeight;
      } else { el.style.height = ''; el.classList.remove('typing'); }
    };
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);

  useEffect(() => subscribeChat(sb, {
    presenceKey: userId ?? undefined,
    onMessage: (m) => setMsgs((xs) => (xs.some((x) => x.id === m.id) ? xs : [...xs, m].slice(-400))),
    onRemove: (id) => setMsgs((xs) => xs.filter((x) => x.id !== id)),
    onOnline: setOnline,
  }), [sb, userId]);

  // Everything shown here counts as read (clears the menu badge).
  const seenSent = useRef(0);
  useEffect(() => {
    const last = msgs[msgs.length - 1];
    if (last) { markChatSeen(last.id); try { localStorage.setItem('gle:chatPostSeen', String(last.id)); } catch { /* private mode */ } }
    if (last && last.id > seenSent.current && !isAdmin) {
      seenSent.current = last.id;
      markChatSeenOnServer(sb, viewerId(userId), last.id).catch(() => {});
    }
  }, [msgs, isAdmin, sb, userId]);

  // You (admin) see how many people have seen each of your posts.
  const [views, setViews] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    if (!isAdmin) return;
    const load = () => getChatPostViews(sb).then(setViews).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [isAdmin, sb]);

  // Stay at the bottom unless the viewer scrolled up to read older messages.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);
  const onScroll = () => {
    const el = list.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true); setErr(null);
    const r = await sendChat(sb, text, spoiler);
    setBusy(false);
    if (r.error) return setErr(r.error);
    stick.current = true;
    if (r.message) setMsgs((xs) => (xs.some((x) => x.id === r.message!.id) ? xs : [...xs, r.message!]));
    setText(''); setSpoiler(false);
    fetch('/api/chat/notify', { method: 'POST' }).catch(() => {});
  }

  async function loadOlder() {
    const first = msgs[0]?.id;
    if (!first) return;
    const more = await getChat(sb, 80, first);
    stick.current = false;
    setMsgs((xs) => [...more, ...xs]);
    setOlder(more.length >= 80);
  }

  async function toggleNotify() {
    const on = !notify;
    if (on && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission().catch(() => 'denied');
      if (p !== 'granted') return setErr('Your browser blocked notifications. Allow them for glemovies.com in the browser settings, then try again.');
    }
    setNotify(on);
    setWebChatNotify(on);
    const e = await setChatNotify(sb, on);
    if (e) { setNotify(!on); setWebChatNotify(!on); setErr(e); }
  }

  async function clearAll() {
    if (!confirm('Clear the whole chat for everyone? This can’t be undone.')) return;
    const e = await clearChat(sb);
    if (e) setErr(e); else setMsgs([]);
  }

  async function act(m: ChatMessage, what: 'report' | 'delete' | 'ban1' | 'ban7' | 'banall') {
    setMenu(null);
    if (what === 'report') { await reportChat(sb, m.id); return alert('Thanks — the message was reported.'); }
    if (what === 'delete') { const e = await deleteChatMessage(sb, m.id); if (e) setErr(e); else setMsgs((xs) => xs.filter((x) => x.id !== m.id)); return; }
    if (!m.user_id) return;
    const days = what === 'ban1' ? 1 : what === 'ban7' ? 7 : null;
    if (!confirm(`Stop ${m.author} from chatting ${days ? `for ${days} day${days > 1 ? 's' : ''}` : 'for good'}?`)) return;
    const e = await banFromChat(sb, m.user_id, days);
    if (e) setErr(e);
  }

  return (
    <div className="chat-page" ref={page}>
      <div className="chat-head">
        <div>
          <h1>GLE Chat</h1>
          <p>Talk about movies and series with everyone.{online ? <span className="chat-online">{online} online</span> : null}</p>
        </div>
        <div className="chat-tools">
          {userId && (
            <button type="button" className={`chat-pill${notify ? ' on' : ''}`} onClick={toggleNotify} aria-pressed={notify}>
              {notify ? '🔔 Notifications on' : '🔕 Notifications off'}
            </button>
          )}
          {isAdmin && <button type="button" className="chat-pill danger" onClick={clearAll}>Clear chat</button>}
        </div>
      </div>
      <div className="chat-rules">📌 Be respectful · No links or phone numbers · Use 🙈 for spoilers · Long-press or ⋯ to report</div>

      <div className="chat-list" ref={list} onScroll={onScroll} aria-live="polite">
        {older && <button type="button" className="chat-older" onClick={loadOlder}>Load earlier messages</button>}
        {!msgs.length && <p className="chat-empty">No messages yet. Say hello 👋</p>}
        {msgs.map((m) => {
          const mine = m.user_id === userId;
          const b = m.badge ? CHAT_BADGE[m.badge] : null;
          const hidden = m.spoiler && !shown.has(m.id);
          return (
            <div key={m.id} className={`chat-msg${mine ? ' me' : ''}`}>
              <div className="chat-av" style={{ background: m.badge === 'admin' ? 'var(--accent)' : chatColor(m.author) }}>{m.author[0]?.toUpperCase()}</div>
              <div className="chat-col">
                <div className="chat-name">
                  {mine ? 'You' : m.author}
                  {b && <span className="chat-badge" style={{ background: b.bg, color: b.fg }}>{b.label}</span>}
                  <small>{chatTime(m.created_at)}</small>
                  {isAdmin && m.badge === 'admin' && <small className="chat-views" title="Different people who have seen this">👁 {views.get(m.id) ?? 0}</small>}
                </div>
                <div className="chat-bubble-row">
                  {m.media_key ? (
                    <div className="chat-media">
                      {m.media_type === 'video' ? (
                        <video
                          src={chatMediaPath(m.id)}
                          controls
                          playsInline
                          preload="metadata"
                          style={m.media_w && m.media_h ? { aspectRatio: `${m.media_w} / ${m.media_h}` } : undefined}
                        />
                      ) : (
                        <button type="button" className="chat-pic" onClick={() => setFull(m)} aria-label="Open picture">
                          <img
                            src={chatMediaPath(m.id)}
                            alt={m.body || 'Poster'}
                            loading="lazy"
                            width={m.media_w ?? undefined}
                            height={m.media_h ?? undefined}
                          />
                        </button>
                      )}
                      {m.body && <div className="chat-caption">{m.body}</div>}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={`chat-bubble${hidden ? ' spoiler' : ''}`}
                      onClick={() => hidden && setShown((s) => new Set(s).add(m.id))}
                      tabIndex={hidden ? 0 : -1}
                    >
                      {hidden ? '⚠ Spoiler · tap to show' : m.body}
                    </button>
                  )}
                  {userId && (!mine || isAdmin) && (
                    <span className="chat-more">
                      <button type="button" aria-label="Message options" onClick={() => setMenu(menu === m.id ? null : m.id)}>⋯</button>
                      {menu === m.id && (
                        <span className="chat-menu" role="menu">
                          {!mine && <button type="button" onClick={() => act(m, 'report')}>Report</button>}
                          {isAdmin && <button type="button" onClick={() => act(m, 'delete')}>Delete message</button>}
                          {isAdmin && !mine && m.user_id && (
                            <>
                              <button type="button" onClick={() => act(m, 'ban1')}>Mute 1 day</button>
                              <button type="button" onClick={() => act(m, 'ban7')}>Mute 7 days</button>
                              <button type="button" onClick={() => act(m, 'banall')}>Ban from chat</button>
                            </>
                          )}
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {upload && (
        <div className="chat-uploading" role="status">
          Posting {upload.name} · {Math.round(upload.pct)}%
          <span className="chat-up-bar"><span style={{ width: `${upload.pct}%` }} /></span>
        </div>
      )}
      {editing && (
        <PosterEditor
          file={editing}
          onCancel={() => setEditing(null)}
          onDone={(f) => { setEditing(null); attach(f); }}
        />
      )}
      {full && (
        <div className="chat-lightbox" onClick={() => setFull(null)} role="dialog" aria-label="Picture">
          <img src={chatMediaPath(full.id)} alt={full.body || 'Poster'} />
          <div className="chat-lightbox-bar" onClick={(e) => e.stopPropagation()}>
            <a href={chatMediaPath(full.id)} target="_blank" rel="noreferrer" className="btn btn-gray btn-small">Open original</a>
            <button type="button" className="btn btn-gray btn-small" onClick={() => setFull(null)}>Close</button>
          </div>
        </div>
      )}
      {err && <div className="form-msg error chat-err" role="alert" onClick={() => setErr(null)}>{err}</div>}
      {userId ? (
        <form className="chat-input" onSubmit={send}>
          {isAdmin && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
                hidden
                onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
              />
              <button type="button" className="chat-icon" onClick={() => fileRef.current?.click()} disabled={Boolean(upload)} title="Post a poster or trailer" aria-label="Post a poster or trailer">📎</button>
            </>
          )}
          <button type="button" className={`chat-icon${spoiler ? ' on' : ''}`} onClick={() => setSpoiler((s) => !s)} title="Mark as spoiler" aria-pressed={spoiler}>🙈</button>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            placeholder={spoiler ? 'Spoiler message (hidden until tapped)…' : isAdmin ? 'Message, or a caption then 📎…' : 'Message GLE Chat…'}
            aria-label="Message"
          />
          <button className="chat-icon send" disabled={busy || !text.trim()} aria-label="Send">➤</button>
        </form>
      ) : (
        <div className="chat-signin">
          <Link href="/login?mode=signup&next=/chat" className="btn btn-accent">Create free account to chat</Link>
          <Link href="/login?next=/chat">Sign in</Link>
        </div>
      )}
    </div>
  );
}
