'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  banFromChat, CHAT_BADGE, CHAT_REACTIONS, chatColor, chatNameColor, chatItems, chatMediaPath, chatTime, clearChat, deleteChatMessage,
  deleteOwnChat, editChat, firstLink, getChat, getChatPostViews, getPinned, linkParts, markChatSeenOnServer, myReactions,
  pinChat, reactChat, reportChat, sendChat2, setChatNotify, subscribeChat, voiceClock,
  type ChatMedia, type ChatMessage, type LinkPreview,
} from '@cinewave/shared';
import { browserClient } from '@/lib/supabase/browser';
import { markChatSeen } from '@/lib/chat-unread';
import { uploadChatFile, uploadVoice } from '@/lib/chat-upload';
import { viewerId } from '@/lib/viewer-id';
import { PosterEditor } from './PosterEditor';
import { setWebChatNotify } from './ChatNotifier';

type Props = { initial: ChatMessage[]; userId: string | null; isAdmin: boolean; notify: boolean };
type Pending = { id: string; name: string; pct: number; item?: ChatMedia; preview?: string; failed?: string };

const MAX_VOICE = 300;
const sizeText = (b?: number | null) =>
  !b ? '' : b > 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b > 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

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
  const [full, setFull] = useState<{ id: number; i: number; alt: string } | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [pinned, setPinned] = useState<ChatMessage | null>(null);
  const [mine, setMine] = useState<Map<number, string>>(new Map());
  const [pending, setPending] = useState<Pending[]>([]);
  const [poster, setPoster] = useState<File | null>(null);
  const [rec, setRec] = useState<{ secs: number } | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const maxLen = isAdmin ? 4000 : 500;
  const menuMsg = menu !== null ? msgs.find((x) => x.id === menu) ?? null : null;

  // ---------------------------------------------------------------- layout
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

  // grow the typing box with its text (up to a few lines)
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(160, el.scrollHeight)}px`;
  }, [text]);

  // ---------------------------------------------------------------- live
  useEffect(() => subscribeChat(sb, {
    presenceKey: userId ?? undefined,
    onMessage: (m) => setMsgs((xs) => (xs.some((x) => x.id === m.id) ? xs : [...xs, m].slice(-400))),
    onRemove: (id) => {
      setMsgs((xs) => xs.filter((x) => x.id !== id));
      setPinned((p) => (p?.id === id ? null : p));
    },
    onUpdate: (m) => {
      setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
      setPinned((p) => (m.pinned_at ? (!p || p.id === m.id || new Date(m.pinned_at) >= new Date(p.pinned_at ?? 0) ? m : p) : p?.id === m.id ? null : p));
    },
    onOnline: setOnline,
  }), [sb, userId]);

  useEffect(() => { getPinned(sb).then(setPinned).catch(() => {}); }, [sb]);

  // which reaction I gave on the messages on screen
  const askedReactions = useRef(new Set<number>());
  useEffect(() => {
    if (!userId) return;
    const ids = msgs.map((m) => m.id).filter((id) => !askedReactions.current.has(id));
    if (!ids.length) return;
    ids.forEach((id) => askedReactions.current.add(id));
    myReactions(sb, ids).then((r) => setMine((cur) => new Map([...cur, ...r]))).catch(() => {});
  }, [msgs, sb, userId]);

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

  async function jumpTo(id: number) {
    let el = document.getElementById(`m${id}`);
    if (!el) {
      // load earlier messages until we reach it (a few pages at most)
      let first = msgs[0]?.id;
      let all = msgs;
      for (let n = 0; n < 5 && first && first > id; n++) {
        const more = await getChat(sb, 80, first);
        if (!more.length) break;
        all = [...more, ...all];
        first = more[0].id;
      }
      stick.current = false;
      setMsgs(all);
      await new Promise((r) => setTimeout(r, 50));
      el = document.getElementById(`m${id}`);
    }
    if (!el) return;
    stick.current = false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlash(id);
    setTimeout(() => setFlash(null), 1600);
  }

  // ---------------------------------------------------------------- admin attachments
  // GLE Movies can post any files: several pictures become an album, videos play,
  // other files download. A single picture opens the poster editor first.
  function pick(files: FileList | null) {
    if (!files?.length) return;
    const arr = [...files].slice(0, 10 - pending.length);
    if (arr.length === 1 && arr[0].type.startsWith('image/') && arr[0].type !== 'image/gif' && !pending.length) {
      setPoster(arr[0]);
      return;
    }
    arr.forEach(attach);
  }

  function attach(file: File) {
    const id = Math.random().toString(36).slice(2);
    const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
    setPending((p) => [...p, { id, name: file.name, pct: 0, preview }]);
    uploadChatFile(file, (pct) => setPending((p) => p.map((x) => (x.id === id ? { ...x, pct } : x))))
      .then((item) => setPending((p) => p.map((x) => (x.id === id ? { ...x, pct: 100, item } : x))))
      .catch((e) => setPending((p) => p.map((x) => (x.id === id ? { ...x, failed: e instanceof Error ? e.message : 'Upload failed' } : x))));
  }

  const uploading = pending.some((p) => !p.item && !p.failed);

  // ---------------------------------------------------------------- sending
  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || uploading) return;
    const body = text.trim();
    const items = pending.filter((p) => p.item).map((p) => p.item!);
    if (editing) {
      setBusy(true);
      const er = await editChat(sb, editing.id, body);
      setBusy(false);
      if (er) return setErr(er.replace(/^.*?: /, ''));
      setMsgs((xs) => xs.map((x) => (x.id === editing.id ? { ...x, body, edited_at: new Date().toISOString() } : x)));
      setEditing(null); setText('');
      return;
    }
    if (!body && !items.length) return;
    setBusy(true); setErr(null);
    let link: LinkPreview | null = null;
    const url = isAdmin && !items.length ? firstLink(body) : null;
    if (url) {
      link = await fetch(`/api/chat/link-preview?url=${encodeURIComponent(url)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (link && !link.title && !link.image) link = null;
    }
    const r = await sendChat2(sb, { body, spoiler, replyTo: replyTo?.id ?? null, media: items, link });
    setBusy(false);
    if (r.error) return setErr(r.error);
    stick.current = true;
    if (r.message) setMsgs((xs) => (xs.some((x) => x.id === r.message!.id) ? xs : [...xs, r.message!]));
    pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
    setText(''); setSpoiler(false); setReplyTo(null); setPending([]);
    fetch('/api/chat/notify', { method: 'POST' }).catch(() => {});
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends on computers; on phones the Enter key makes a new line
    if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(); }
    if (e.key === 'Escape') { setReplyTo(null); if (editing) { setEditing(null); setText(''); } }
  }

  // ---------------------------------------------------------------- voice notes
  const recorder = useRef<{ mr: MediaRecorder; chunks: Blob[]; start: number; timer: ReturnType<typeof setInterval>; cancel: boolean } | null>(null);

  async function startVoice() {
    if (rec || busy) return;
    setErr(null);
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return setErr('This browser can’t record voice. Try Chrome, or the GLE Movies app.');
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return setErr('Allow the microphone for glemovies.com to send voice messages.');
    }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t));
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    const state = { mr, chunks: [] as Blob[], start: Date.now(), timer: 0 as unknown as ReturnType<typeof setInterval>, cancel: false };
    mr.ondataavailable = (ev) => { if (ev.data.size) state.chunks.push(ev.data); };
    mr.onstop = async () => {
      clearInterval(state.timer);
      stream.getTracks().forEach((t) => t.stop());
      recorder.current = null;
      setRec(null);
      const secs = (Date.now() - state.start) / 1000;
      if (state.cancel || secs < 1) return;
      const blob = new Blob(state.chunks, { type: (mr.mimeType || type || 'audio/webm').split(';')[0] });
      setBusy(true);
      try {
        const item = await uploadVoice(blob, secs);
        const r = await sendChat2(sb, { media: [item], replyTo: replyTo?.id ?? null });
        if (r.error) throw new Error(r.error);
        stick.current = true;
        if (r.message) setMsgs((xs) => (xs.some((x) => x.id === r.message!.id) ? xs : [...xs, r.message!]));
        setReplyTo(null);
        fetch('/api/chat/notify', { method: 'POST' }).catch(() => {});
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Could not send the voice message.');
      } finally { setBusy(false); }
    };
    state.timer = setInterval(() => {
      const secs = (Date.now() - state.start) / 1000;
      setRec({ secs });
      if (secs >= MAX_VOICE) mr.stop();
    }, 250);
    recorder.current = state;
    mr.start(1000);
    setRec({ secs: 0 });
  }
  const stopVoice = (cancel: boolean) => {
    const r = recorder.current;
    if (!r) return;
    r.cancel = cancel;
    if (r.mr.state !== 'inactive') r.mr.stop();
  };
  useEffect(() => () => stopVoice(true), []);

  // ---------------------------------------------------------------- other actions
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
    if (e) setErr(e); else { setMsgs([]); setPinned(null); }
  }

  async function react(m: ChatMessage, emoji: string) {
    setMenu(null);
    if (!userId) return;
    const cur = mine.get(m.id);
    const next = cur === emoji ? null : emoji;
    setMine((x) => { const n = new Map(x); if (next) n.set(m.id, next); else n.delete(m.id); return n; });
    const counts = await reactChat(sb, m.id, next);
    if (counts) setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, reactions: counts } : x)));
  }

  async function act(m: ChatMessage, what: 'reply' | 'copy' | 'edit' | 'pin' | 'unpin' | 'mydelete' | 'report' | 'delete' | 'ban1' | 'ban7' | 'banall') {
    setMenu(null);
    if (what === 'reply') { setReplyTo(m); setEditing(null); boxRef.current?.focus(); return; }
    if (what === 'copy') { navigator.clipboard?.writeText(m.body).catch(() => {}); return; }
    if (what === 'edit') { setEditing(m); setReplyTo(null); setText(m.body); boxRef.current?.focus(); return; }
    if (what === 'pin' || what === 'unpin') {
      const e = await pinChat(sb, m.id, what === 'pin');
      if (e) setErr(e); else setPinned(what === 'pin' ? { ...m, pinned_at: new Date().toISOString() } : null);
      return;
    }
    if (what === 'mydelete') {
      if (!confirm('Delete this message for everyone?')) return;
      const e = await deleteOwnChat(sb, m.id);
      if (e) setErr(e); else setMsgs((xs) => xs.filter((x) => x.id !== m.id));
      return;
    }
    if (what === 'report') { await reportChat(sb, m.id); return alert('Thanks — the message was reported.'); }
    if (what === 'delete') {
      const e = await deleteChatMessage(sb, m.id);
      if (e) setErr(e); else { setMsgs((xs) => xs.filter((x) => x.id !== m.id)); if (pinned?.id === m.id) setPinned(null); }
      return;
    }
    if (!m.user_id) return;
    const days = what === 'ban1' ? 1 : what === 'ban7' ? 7 : null;
    if (!confirm(`Stop ${m.author} from chatting ${days ? `for ${days} day${days > 1 ? 's' : ''}` : 'for good'}?`)) return;
    const e = await banFromChat(sb, m.user_id, days);
    if (e) setErr(e);
  }

  // ---------------------------------------------------------------- render
  // plain functions (not components) so videos and voice notes don't restart when a new message arrives
  const renderText = (s: string) => (
    <>{linkParts(s).map((p, i) => (p.href ? <a key={i} href={p.href} target="_blank" rel="noreferrer noopener">{p.text}</a> : <span key={i}>{p.text}</span>))}</>
  );

  function renderMedia(m: ChatMessage) {
    const items = chatItems(m);
    const visual = items.map((it, i) => ({ it, i })).filter((x) => x.it.type === 'image' || x.it.type === 'video');
    const rest = items.map((it, i) => ({ it, i })).filter((x) => x.it.type === 'audio' || x.it.type === 'file');
    return (
      <>
        {visual.length > 0 && (
          <div className={`chat-album n${Math.min(visual.length, 4)}`}>
            {visual.map(({ it, i }) => (it.type === 'video' ? (
              <video
                key={i}
                src={chatMediaPath(m.id, i)}
                controls
                playsInline
                preload="metadata"
                style={visual.length === 1 && it.w && it.h ? { aspectRatio: `${it.w} / ${it.h}` } : undefined}
              />
            ) : (
              <button key={i} type="button" className="chat-pic" onClick={() => setFull({ id: m.id, i, alt: m.body || 'Poster' })} aria-label="Open picture">
                <img src={chatMediaPath(m.id, i)} alt={m.body || 'Poster'} loading="lazy" width={it.w ?? undefined} height={it.h ?? undefined} />
              </button>
            )))}
          </div>
        )}
        {rest.map(({ it, i }) => (it.type === 'audio' ? (
          <VoiceNote key={i} src={chatMediaPath(m.id, i)} secs={it.duration ?? 0} seed={m.id * 31 + i} />
        ) : (
          <a key={i} className="chat-file" href={chatMediaPath(m.id, i)} target="_blank" rel="noreferrer">
            <span className="chat-file-ic">📄</span>
            <span className="chat-file-t"><b>{it.name ?? 'File'}</b><small>{sizeText(it.size)} · Download</small></span>
          </a>
        )))}
      </>
    );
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
      <div className="chat-rules">📌 Be respectful · No links or phone numbers · Use 🙈 for spoilers · 🎤 Voice messages welcome</div>
      {pinned && (
        <div className="chat-pinned">
          <button type="button" className="chat-pinned-main" onClick={() => jumpTo(pinned.id)}>
            <span className="chat-pinned-label">📌 Pinned message</span>
            <span className="chat-pinned-text">{pinned.body || (chatItems(pinned)[0]?.type === 'video' ? '🎬 Video' : chatItems(pinned)[0]?.type === 'audio' ? '🎤 Voice message' : chatItems(pinned).length ? '🖼 Photo' : '')}</span>
          </button>
          {isAdmin && <button type="button" className="chat-pinned-x" aria-label="Unpin" onClick={() => act(pinned, 'unpin')}>✕</button>}
        </div>
      )}

      <div className="chat-list" ref={list} onScroll={onScroll} aria-live="polite" onClick={() => menu !== null && setMenu(null)}>
        {older && <button type="button" className="chat-older" onClick={loadOlder}>Load earlier messages</button>}
        {!msgs.length && <p className="chat-empty">No messages yet. Say hello 👋</p>}
        {msgs.map((m, idx) => {
          const me = m.user_id === userId;
          const b = m.badge ? CHAT_BADGE[m.badge] : null;
          const hidden = m.spoiler && !shown.has(m.id);
          const items = chatItems(m);
          const onlyVoice = items.length === 1 && items[0].type === 'audio' && !m.body;
          const visualOnly = items.length > 0 && !m.body && !onlyVoice && items.every((x) => x.type === 'image' || x.type === 'video');
          const reacts = Object.entries(m.reactions ?? {}).filter(([, n]) => n > 0);
          // messages from the same person close together are grouped, like Telegram
          const prev = msgs[idx - 1];
          const next = msgs[idx + 1];
          const near = (a?: ChatMessage, c?: ChatMessage) => Boolean(a && c && a.user_id === c.user_id && Math.abs(+new Date(c.created_at) - +new Date(a.created_at)) < 5 * 60_000);
          const first = !near(prev, m);
          const last = !near(m, next);
          const meta = (
            <span className={`chat-meta${visualOnly ? ' over' : ''}`}>
              {isAdmin && m.badge === 'admin' && <span title="People who have seen this">👁 {views.get(m.id) ?? 0} · </span>}
              {m.edited_at ? 'edited ' : ''}{chatTime(m.created_at)}
            </span>
          );
          return (
            <div key={m.id} id={`m${m.id}`} className={`chat-msg${me ? ' me' : ''}${first ? ' first' : ''}${last ? ' last' : ''}${flash === m.id ? ' flash' : ''}`}>
              {!me && (last
                ? <div className="chat-av" style={{ background: m.badge === 'admin' ? 'var(--accent)' : chatColor(m.author) }}>{m.author[0]?.toUpperCase()}</div>
                : <div className="chat-av ghost" />)}
              <div className="chat-col">
                <div
                  className={`chat-bubble${items.length && !onlyVoice ? ' has-media' : ''}${visualOnly ? ' media-only' : ''}${onlyVoice ? ' voice-only' : ''}${hidden ? ' spoiler' : ''}`}
                  onClick={(e) => { if (!userId || (e.target as HTMLElement).closest('a,button,video,audio,input,.chat-voice')) return; e.stopPropagation(); setMenu(m.id); }}
                  onContextMenu={(e) => { if (!userId) return; e.preventDefault(); setMenu(m.id); }}
                >
                  {!me && first && (
                    <div className="chat-name" style={{ color: m.badge === 'admin' ? '#ff5a6a' : chatNameColor(m.author) }}>
                      {m.author}
                      {b && <span className="chat-badge" style={{ background: b.bg, color: b.fg }}>{b.label}</span>}
                    </div>
                  )}
                  {m.reply_preview && (
                    <button type="button" className="chat-quote" onClick={() => m.reply_to && jumpTo(m.reply_to)}>
                      <b>{m.reply_preview.author}</b>
                      <span>{m.reply_preview.text}</span>
                    </button>
                  )}
                  {hidden ? (
                    <button type="button" className="chat-spoiler" onClick={() => setShown((x) => new Set(x).add(m.id))}>⚠ Spoiler · tap to show</button>
                  ) : (
                    <>
                      {items.length > 0 && renderMedia(m)}
                      {m.link_preview && (
                        <a className="chat-link" href={m.link_preview.url} target="_blank" rel="noreferrer noopener">
                          {m.link_preview.image && <img src={m.link_preview.image} alt="" loading="lazy" />}
                          <span>
                            <small>{m.link_preview.site}</small>
                            {m.link_preview.title && <b>{m.link_preview.title}</b>}
                            {m.link_preview.description && <em>{m.link_preview.description}</em>}
                          </span>
                        </a>
                      )}
                      {m.body ? <div className="chat-text">{renderText(m.body)}{meta}</div> : meta}
                    </>
                  )}
                  {hidden && meta}
                </div>
                {reacts.length > 0 && (
                  <div className="chat-reacts">
                    {reacts.map(([e, n]) => (
                      <button key={e} type="button" className={mine.get(m.id) === e ? 'on' : ''} onClick={() => react(m, e)} disabled={!userId}>{e} {n}</button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {menuMsg && (() => {
        const m = menuMsg;
        const me = m.user_id === userId;
        return (
          <div className="chat-sheet-bg" onClick={() => setMenu(null)} role="dialog" aria-label="Message options">
            <div className="chat-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="chat-sheet-from">{me ? 'You' : m.author}: {m.spoiler && !shown.has(m.id) ? '(spoiler)' : (m.body || '🖼 Attachment').slice(0, 120)}</div>
              <div className="chat-react-row">
                {CHAT_REACTIONS.map((r) => (
                  <button key={r} type="button" className={mine.get(m.id) === r ? 'on' : ''} onClick={() => react(m, r)} aria-label={`React ${r}`}>{r}</button>
                ))}
              </div>
              <button type="button" onClick={() => act(m, 'reply')}>↩&nbsp; Reply</button>
              {m.body && <button type="button" onClick={() => act(m, 'copy')}>📋&nbsp; Copy text</button>}
              {isAdmin && me && <button type="button" onClick={() => act(m, 'edit')}>✏️&nbsp; Edit</button>}
              {isAdmin && (pinned?.id === m.id
                ? <button type="button" onClick={() => act(m, 'unpin')}>📌&nbsp; Unpin</button>
                : <button type="button" onClick={() => act(m, 'pin')}>📌&nbsp; Pin for everyone</button>)}
              {me && !isAdmin && <button type="button" className="danger" onClick={() => act(m, 'mydelete')}>🗑&nbsp; Delete</button>}
              {!me && <button type="button" onClick={() => act(m, 'report')}>⚑&nbsp; Report</button>}
              {isAdmin && <button type="button" className="danger" onClick={() => act(m, 'delete')}>🗑&nbsp; Delete message</button>}
              {isAdmin && !me && m.user_id && (
                <>
                  <button type="button" onClick={() => act(m, 'ban1')}>🔇&nbsp; Mute 1 day</button>
                  <button type="button" onClick={() => act(m, 'ban7')}>🔇&nbsp; Mute 7 days</button>
                  <button type="button" className="danger" onClick={() => act(m, 'banall')}>⛔&nbsp; Ban from chat</button>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {poster && (
        <PosterEditor file={poster} onCancel={() => setPoster(null)} onDone={(f) => { setPoster(null); attach(f); }} />
      )}
      {full && (
        <div className="chat-lightbox" onClick={() => setFull(null)} role="dialog" aria-label="Picture">
          <img src={chatMediaPath(full.id, full.i)} alt={full.alt} />
          <div className="chat-lightbox-bar" onClick={(e) => e.stopPropagation()}>
            <a href={chatMediaPath(full.id, full.i)} target="_blank" rel="noreferrer" className="btn btn-gray btn-small">Open original</a>
            <button type="button" className="btn btn-gray btn-small" onClick={() => setFull(null)}>Close</button>
          </div>
        </div>
      )}
      {err && <div className="form-msg error chat-err" role="alert" onClick={() => setErr(null)}>{err}</div>}

      {userId ? (
        <div className="chat-compose">
          {(replyTo || editing) && (
            <div className="chat-replybar">
              <span>
                <b>{editing ? '✏️ Editing message' : `↩ Replying to ${replyTo!.user_id === userId ? 'yourself' : replyTo!.author}`}</b>
                <small>{(editing ?? replyTo)!.body || '🖼 Attachment'}</small>
              </span>
              <button type="button" aria-label="Cancel" onClick={() => { setReplyTo(null); if (editing) { setEditing(null); setText(''); } }}>✕</button>
            </div>
          )}
          {pending.length > 0 && (
            <div className="chat-tray">
              {pending.map((p) => (
                <div key={p.id} className={`chat-tray-item${p.failed ? ' bad' : ''}`} title={p.failed ?? p.name}>
                  {p.preview ? <img src={p.preview} alt="" /> : <span className="chat-tray-name">{p.name}</span>}
                  {!p.item && !p.failed && <span className="chat-tray-pct">{Math.round(p.pct)}%</span>}
                  {p.failed && <span className="chat-tray-pct">Failed</span>}
                  <button type="button" aria-label="Remove" onClick={() => { if (p.preview) URL.revokeObjectURL(p.preview); setPending((x) => x.filter((y) => y.id !== p.id)); }}>✕</button>
                </div>
              ))}
              {pending.length < 10 && <button type="button" className="chat-tray-add" onClick={() => fileRef.current?.click()}>＋</button>}
            </div>
          )}
          {rec ? (
            <div className="chat-input recording">
              <button type="button" className="chat-icon" onClick={() => stopVoice(true)} aria-label="Cancel recording">🗑</button>
              <div className="chat-rec"><span className="chat-rec-dot" /> Recording {voiceClock(rec.secs)} <small>/ {voiceClock(MAX_VOICE)}</small></div>
              <button type="button" className="chat-icon send" onClick={() => stopVoice(false)} aria-label="Send voice message">➤</button>
            </div>
          ) : (
            <form className="chat-input" onSubmit={send}>
              {isAdmin && (
                <>
                  <input ref={fileRef} type="file" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
                  <button type="button" className="chat-icon" onClick={() => fileRef.current?.click()} disabled={Boolean(editing)} title="Post photos, videos or files" aria-label="Attach">📎</button>
                </>
              )}
              <button type="button" className={`chat-icon${spoiler ? ' on' : ''}`} onClick={() => setSpoiler((s) => !s)} title="Mark as spoiler" aria-pressed={spoiler}>🙈</button>
              <textarea
                ref={boxRef}
                rows={1}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKey}
                maxLength={maxLen}
                placeholder={editing ? 'Edit your message…' : spoiler ? 'Spoiler message (hidden until tapped)…' : pending.length ? 'Add a caption…' : 'Message GLE Chat…'}
                aria-label="Message"
              />
              {text.trim() || pending.length || editing ? (
                <button className="chat-icon send" disabled={busy || uploading} aria-label={editing ? 'Save' : 'Send'}>{editing ? '✓' : '➤'}</button>
              ) : (
                <button type="button" className="chat-icon mic" onClick={startVoice} disabled={busy} title="Record a voice message" aria-label="Record a voice message">🎤</button>
              )}
            </form>
          )}
        </div>
      ) : (
        <div className="chat-signin">
          <Link href="/login?mode=signup&next=/chat" className="btn btn-accent">Create free account to chat</Link>
          <Link href="/login?next=/chat">Sign in</Link>
        </div>
      )}
    </div>
  );
}

/** Bar heights for a voice message (made from its id, so they stay the same). */
function bars(seed: number, n = 32) {
  let x = seed % 2147483647 || 7;
  return Array.from({ length: n }, (_, i) => {
    x = (x * 16807) % 2147483647;
    const r = x / 2147483647;
    const edge = Math.min(1, (i + 1) / 5, (n - i) / 5);
    return Math.max(0.15, (0.25 + r * 0.75) * edge);
  });
}

/** Voice message player (Telegram style): round play button, waveform, time. */
function VoiceNote({ src, secs, seed }: { src: string; secs: number; seed: number }) {
  const a = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(secs);
  const wave = bars(seed);
  const pct = dur ? Math.min(1, t / dur) : 0;
  const toggle = () => {
    const el = a.current;
    if (!el) return;
    if (el.paused) {
      document.querySelectorAll('audio').forEach((x) => { if (x !== el) x.pause(); });
      el.play().catch(() => {});
    } else el.pause();
  };
  return (
    <div className="chat-voice">
      <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play voice message'}>{playing ? '❚❚' : '▶'}</button>
      <div className="chat-voice-main">
        <div
          className="chat-wave"
          onClick={(e) => {
            const el = a.current;
            if (!el || !dur) return;
            const r = e.currentTarget.getBoundingClientRect();
            el.currentTime = ((e.clientX - r.left) / r.width) * dur;
            if (el.paused) toggle();
          }}
        >
          {wave.map((h, i) => <span key={i} className={i / wave.length < pct ? 'on' : ''} style={{ height: `${Math.round(h * 100)}%` }} />)}
        </div>
        <small>{voiceClock(playing || t ? t : dur)}</small>
      </div>
      <audio
        ref={a}
        src={src}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setT(0); }}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDur(d); }}
      />
    </div>
  );
}
