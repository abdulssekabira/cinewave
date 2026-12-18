import type React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useEvent, useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Keyboard, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput,
  useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  banFromChat, CHAT_BADGE, CHAT_REACTIONS, chatColor, chatNameColor, chatItems, chatMediaPath, chatTime, clearChat, deleteChatMessage,
  deleteOwnChat, editChat, firstLink, getChat, getChatNotify, getChatPostViews, getPinned, linkParts, markChatSeenOnServer,
  myReactions, pinChat, reactChat, reportChat, sendChat2, setChatNotify, subscribeChat, voiceClock,
  type ChatMedia, type ChatMessage, type LinkPreview,
} from '@cinewave/shared';
import { Button } from '@/components/ui';
import { authHeaders, SITE } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { markChatSeen, setOnChat } from '@/lib/chatUnread';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CHAT_POST_SEEN } from '@/components/ChatPostPopup';
import { registerChatPush } from '@/lib/notify';
import { viewerId } from '@/lib/viewerId';
import { supabase } from '@/lib/supabase';
import { Audio, Clip, Docs, NEEDS_UPDATE, Picker } from '@/lib/chatNative';
import { uploadAdminFile, uploadVoiceNote } from '@/lib/chatUpload';
import { colors, F, radius } from '@/lib/theme';

const BLUE = '#8fc7ff';
const RED = '#e5192e';
const MAX_VOICE = 300;
type Pending = { id: string; name: string; pct: number; uri: string; image: boolean; item?: ChatMedia; failed?: string };
const sizeText = (b?: number | null) =>
  !b ? '' : b > 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b > 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const summary = (m: ChatMessage) => {
  if (m.body) return m.body;
  const t = chatItems(m)[0]?.type;
  return t === 'audio' ? '🎤 Voice message' : t === 'video' ? '🎬 Video' : t === 'file' ? '📎 File' : t ? '🖼 Photo' : '';
};

export default function Chat() {
  const { session } = useAuth();
  const uid = session?.user.id ?? null;
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [online, setOnline] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [admin, setAdmin] = useState(false);
  const [notify, setNotify] = useState(false);
  const [open, setOpen] = useState<{ m: ChatMessage; i: number } | null>(null);
  const [sheet, setSheet] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [pinned, setPinned] = useState<ChatMessage | null>(null);
  const [mine, setMine] = useState<Map<number, string>>(new Map());
  const [pending, setPending] = useState<Pending[]>([]);
  const [recording, setRecording] = useState(false);
  const [more, setMore] = useState(true);
  const list = useRef<FlatList<ChatMessage>>(null);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);

  // Keep the typing box above the keyboard. Some phones shrink the screen for
  // the keyboard and some don't, so only add the part the phone didn't.
  const { height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tabBar = useRef(70 + insets.bottom).current; // same as the tab bar in (tabs)/_layout
  const baseH = useRef(winH);
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => { if (!kb) baseH.current = winH; }, [kb, winH]);
  // The keyboard covers the tab bar too, so only the part above it needs lifting.
  const lift = kb ? Math.max(0, kb - Math.max(0, baseH.current - winH) - tabBar) : 0;

  const load = useCallback(async () => {
    const m = await getChat(supabase).catch(() => null);
    if (m) setMsgs((cur) => {
      // keep older pages already loaded
      if (!cur?.length || !m.length) return m;
      const first = m[0].id;
      return [...cur.filter((x) => x.id < first), ...m];
    });
    else setMsgs((cur) => cur ?? []);
    getPinned(supabase).then(setPinned).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    load();
    setOnChat(true); setFocused(true);
    return () => { setOnChat(false); setFocused(false); };
  }, [load]));
  // What's on screen while the Chat tab is open counts as read (clears the badge).
  const seenSent = useRef(0);
  useEffect(() => {
    const last = msgs?.[msgs.length - 1];
    if (focused && last) { markChatSeen(last.id); AsyncStorage.setItem(CHAT_POST_SEEN, String(last.id)).catch(() => {}); }
    if (focused && last && last.id > seenSent.current && !admin) {
      seenSent.current = last.id;
      viewerId(uid).then((v) => markChatSeenOnServer(supabase, v, last.id)).catch(() => {});
    }
  }, [msgs, focused, admin, uid]);

  // which reaction I gave on the messages on screen
  const asked = useRef(new Set<number>());
  useEffect(() => {
    if (!uid || !msgs) return;
    const ids = msgs.map((m) => m.id).filter((id) => !asked.current.has(id));
    if (!ids.length) return;
    ids.forEach((id) => asked.current.add(id));
    myReactions(supabase, ids).then((r) => setMine((cur) => new Map([...cur, ...r]))).catch(() => {});
  }, [msgs, uid]);

  // You (admin) see how many people have seen each of your posts.
  const [views, setViews] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    if (!admin || !focused) return;
    const load = () => getChatPostViews(supabase).then(setViews).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [admin, focused]);

  useEffect(() => subscribeChat(supabase, {
    presenceKey: uid ?? undefined,
    onMessage: (m) => setMsgs((xs) => (xs?.some((x) => x.id === m.id) ? xs : [...(xs ?? []), m].slice(-400))),
    onRemove: (id) => { setMsgs((xs) => xs?.filter((x) => x.id !== id) ?? xs); setPinned((p) => (p?.id === id ? null : p)); },
    onUpdate: (m) => {
      setMsgs((xs) => xs?.map((x) => (x.id === m.id ? { ...x, ...m } : x)) ?? xs);
      setPinned((p) => (m.pinned_at ? (!p || p.id === m.id || new Date(m.pinned_at) >= new Date(p.pinned_at ?? 0) ? m : p) : p?.id === m.id ? null : p));
    },
    onOnline: setOnline,
  }), [uid]);

  useEffect(() => {
    if (!uid) { setAdmin(false); setNotify(false); return; }
    supabase.rpc('has_role', { r: 'admin' }).then((r) => setAdmin(Boolean(r.data)));
    getChatNotify(supabase, uid).then((on) => {
      setNotify(on);
      if (on) registerChatPush().catch(() => {}); // keep this phone's token fresh
    }).catch(() => {});
  }, [uid]);

  const added = (m?: ChatMessage) => {
    if (m) setMsgs((xs) => (xs?.some((x) => x.id === m.id) ? xs : [...(xs ?? []), m]));
    authHeaders().then((h) => fetch(`${SITE}/api/chat/notify`, { method: 'POST', headers: h })).catch(() => {});
  };
  const uploading = pending.some((p) => !p.item && !p.failed);

  async function send() {
    if (busy || uploading) return;
    const body = text.trim();
    if (editing) {
      setBusy(true);
      const e = await editChat(supabase, editing.id, body);
      setBusy(false);
      if (e) return setErr(e.replace(/^.*?: /, ''));
      setMsgs((xs) => xs?.map((x) => (x.id === editing.id ? { ...x, body, edited_at: new Date().toISOString() } : x)) ?? xs);
      setEditing(null); setText('');
      return;
    }
    const items = pending.filter((p) => p.item).map((p) => p.item!);
    if (!body && !items.length) return;
    setBusy(true); setErr(null);
    let link: LinkPreview | null = null;
    const url = admin && !items.length ? firstLink(body) : null;
    if (url) {
      link = await authHeaders()
        .then((h) => fetch(`${SITE}/api/chat/link-preview?url=${encodeURIComponent(url)}`, { headers: h }))
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (link && !link.title && !link.image) link = null;
    }
    const r = await sendChat2(supabase, { body, spoiler, replyTo: replyTo?.id ?? null, media: items, link });
    setBusy(false);
    if (r.error) return setErr(r.error);
    added(r.message);
    setText(''); setSpoiler(false); setReplyTo(null); setPending([]);
  }

  async function sendVoice(uri: string, secs: number) {
    setRecording(false);
    setBusy(true); setErr(null);
    try {
      const item = await uploadVoiceNote(uri, secs);
      const r = await sendChat2(supabase, { media: [item], replyTo: replyTo?.id ?? null });
      if (r.error) throw new Error(r.error);
      added(r.message);
      setReplyTo(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not send the voice message.');
    } finally { setBusy(false); }
  }

  function startVoice() {
    if (!Audio) return Alert.alert('Voice messages', NEEDS_UPDATE);
    Keyboard.dismiss();
    setRecording(true);
  }

  // GLE Movies posts anything: several photos (album), videos, any file.
  function attach() {
    if (!Picker || !Docs) return Alert.alert('Posting files', NEEDS_UPDATE);
    Alert.alert('Post to GLE Chat', 'What do you want to post?', [
      { text: 'Photos & videos', onPress: pickMedia },
      { text: 'Any file', onPress: pickFiles },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }
  async function pickMedia() {
    const r = await Picker!.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: Math.max(1, 10 - pending.length), quality: 1, exif: false,
    }).catch(() => null);
    if (!r || r.canceled) return;
    r.assets.forEach((a) => queue({
      uri: a.uri, name: a.fileName ?? `${a.type === 'video' ? 'video' : 'photo'}-${Date.now()}.${a.type === 'video' ? 'mp4' : 'jpg'}`,
      type: a.mimeType ?? (a.type === 'video' ? 'video/mp4' : 'image/jpeg'), w: a.width, h: a.height, size: a.fileSize ?? null,
      duration: a.duration ? a.duration / 1000 : null,
    }));
  }
  async function pickFiles() {
    const r = await Docs!.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: '*/*' }).catch(() => null);
    if (!r || r.canceled) return;
    r.assets.slice(0, 10 - pending.length).forEach((a) => queue({ uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream', size: a.size ?? null }));
  }
  function queue(f: Parameters<typeof uploadAdminFile>[0]) {
    const id = Math.random().toString(36).slice(2);
    setPending((p) => [...p, { id, name: f.name, pct: 0, uri: f.uri, image: /^image\//.test(f.type) }]);
    uploadAdminFile(f, (pct) => setPending((p) => p.map((x) => (x.id === id ? { ...x, pct } : x))))
      .then((item) => setPending((p) => p.map((x) => (x.id === id ? { ...x, pct: 100, item } : x))))
      .catch((e) => setPending((p) => p.map((x) => (x.id === id ? { ...x, failed: e instanceof Error ? e.message : 'Failed' } : x))));
  }

  async function loadOlder() {
    const first = msgs?.[0]?.id;
    if (!first || !more) return;
    const older = await getChat(supabase, 80, first).catch(() => []);
    if (older.length < 80) setMore(false);
    if (older.length) setMsgs((xs) => [...older, ...(xs ?? [])]);
  }

  async function jumpTo(id: number) {
    let all = msgs ?? [];
    for (let n = 0; n < 5 && all.length && all[0].id > id && !all.some((x) => x.id === id); n++) {
      const older = await getChat(supabase, 80, all[0].id).catch(() => []);
      if (!older.length) break;
      all = [...older, ...all];
    }
    if (all !== msgs) setMsgs(all);
    const index = [...all].reverse().findIndex((x) => x.id === id);
    if (index < 0) return;
    setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 120);
  }

  async function toggleNotify() {
    const on = !notify;
    setNotify(on);
    const e = await setChatNotify(supabase, on);
    if (e) { setNotify(!on); return setErr(e); }
    if (on) {
      const why = await registerChatPush();
      if (why) Alert.alert('Chat notifications', why);
      else Alert.alert('Notifications on', 'You’ll get a notification when there are new messages (at most one every 15 minutes).');
    }
  }

  function clearAll() {
    Alert.alert('Clear chat?', 'This removes every message for everyone. It can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear chat', style: 'destructive', onPress: async () => { const e = await clearChat(supabase); if (e) setErr(e); else { setMsgs([]); setPinned(null); } } },
    ]);
  }

  async function react(m: ChatMessage, emoji: string) {
    setSheet(null);
    if (!uid) return;
    const next = mine.get(m.id) === emoji ? null : emoji;
    setMine((x) => { const n = new Map(x); if (next) n.set(m.id, next); else n.delete(m.id); return n; });
    const counts = await reactChat(supabase, m.id, next);
    if (counts) setMsgs((xs) => xs?.map((x) => (x.id === m.id ? { ...x, reactions: counts } : x)) ?? xs);
  }

  const remove = (id: number) => { setMsgs((xs) => xs?.filter((x) => x.id !== id) ?? xs); setPinned((p) => (p?.id === id ? null : p)); };

  function sheetActions(m: ChatMessage) {
    const me = m.user_id === uid;
    const a: { label: string; icon: keyof typeof Ionicons.glyphMap; danger?: boolean; run: () => void }[] = [];
    a.push({ label: 'Reply', icon: 'arrow-undo-outline', run: () => { setReplyTo(m); setEditing(null); setTimeout(() => input.current?.focus(), 200); } });
    if (m.body && Clip) a.push({ label: 'Copy text', icon: 'copy-outline', run: () => { Clip!.setStringAsync(m.body).catch(() => {}); } });
    if (admin && me) a.push({ label: 'Edit', icon: 'create-outline', run: () => { setEditing(m); setReplyTo(null); setText(m.body); setTimeout(() => input.current?.focus(), 200); } });
    if (admin) {
      a.push(pinned?.id === m.id
        ? { label: 'Unpin', icon: 'pin-outline', run: async () => { const e = await pinChat(supabase, m.id, false); if (e) setErr(e); else setPinned(null); } }
        : { label: 'Pin for everyone', icon: 'pin', run: async () => { const e = await pinChat(supabase, m.id, true); if (e) setErr(e); else setPinned({ ...m, pinned_at: new Date().toISOString() }); } });
    }
    if (me && !admin) a.push({ label: 'Delete', icon: 'trash-outline', danger: true, run: () => Alert.alert('Delete message?', 'It will be removed for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { const e = await deleteOwnChat(supabase, m.id); if (e) setErr(e); else remove(m.id); } },
    ]) });
    if (!me) a.push({ label: 'Report', icon: 'flag-outline', run: () => { reportChat(supabase, m.id); Alert.alert('Reported', 'Thanks, we’ll take a look.'); } });
    if (admin) a.push({ label: 'Delete message', icon: 'trash-outline', danger: true, run: async () => { const e = await deleteChatMessage(supabase, m.id); if (e) setErr(e); else remove(m.id); } });
    if (admin && !me && m.user_id) {
      a.push({ label: 'Mute 7 days', icon: 'volume-mute-outline', run: () => banFromChat(supabase, m.user_id!, 7) });
      a.push({ label: 'Ban from chat', icon: 'ban-outline', danger: true, run: () => banFromChat(supabase, m.user_id!, null) });
    }
    return a;
  }

  // the invisible copy of the time at the end leaves room for the real time in the corner (like Telegram)
  const renderText = (s: string, me: boolean, meta: string) => (
    <Text style={st.body}>
      {linkParts(s).map((p, i) => (p.href
        ? <Text key={i} style={[st.link, me && { color: '#fff' }]} onPress={() => Linking.openURL(p.href!).catch(() => {})}>{p.text}</Text>
        : <Text key={i}>{p.text}</Text>))}
      <Text style={st.metaSpace}>{'\u00a0\u00a0\u00a0'}{meta}</Text>
    </Text>
  );

  function renderMedia(m: ChatMessage, me: boolean) {
    const items = chatItems(m).map((it, i) => ({ it, i }));
    const visual = items.filter((x) => x.it.type === 'image' || x.it.type === 'video');
    const rest = items.filter((x) => x.it.type === 'audio' || x.it.type === 'file');
    const single = visual.length === 1;
    return (
      <>
        {visual.length > 0 && (
          <View style={[st.album, { width: 250 }]}>
            {visual.map(({ it, i }, n) => {
              const ratio = single && it.w && it.h ? Math.max(0.5, Math.min(2, it.w / it.h)) : single ? (it.type === 'video' ? 16 / 9 : 2 / 3) : 1;
              const wide = !single && visual.length === 3 && n === 0;
              const w = single || wide ? 250 : 123.5;
              return (
                <Pressable key={i} onPress={() => setOpen({ m, i })} onLongPress={() => uid && setSheet(m)} delayLongPress={350} style={{ width: w, aspectRatio: wide ? 2 : ratio }}>
                  {it.type === 'image' ? (
                    <Image source={{ uri: SITE + chatMediaPath(m.id, i) }} style={{ flex: 1 }} contentFit="cover" transition={150} recyclingKey={`${m.id}-${i}`} />
                  ) : (
                    <View style={st.videoTile}>
                      <Ionicons name="play-circle" size={single ? 56 : 40} color="#fff" />
                      {single && <Text style={st.videoText}>Play video</Text>}
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        )}
        {rest.map(({ it, i }) => (it.type === 'audio'
          ? <VoiceNote key={i} uri={SITE + chatMediaPath(m.id, i)} secs={it.duration ?? 0} me={me} seed={m.id * 31 + i} />
          : (
            <Pressable key={i} style={st.file} onPress={() => Linking.openURL(SITE + chatMediaPath(m.id, i)).catch(() => {})} onLongPress={() => uid && setSheet(m)}>
              <Ionicons name="document-text-outline" size={28} color="#fff" />
              <View style={{ flexShrink: 1 }}>
                <Text style={st.fileName} numberOfLines={1}>{it.name ?? 'File'}</Text>
                <Text style={st.fileSub}>{sizeText(it.size)} · Tap to download</Text>
              </View>
            </Pressable>
          )))}
      </>
    );
  }

  const rev = useMemo(() => (msgs ? [...msgs].reverse() : []), [msgs]);
  const near = (a?: ChatMessage, c?: ChatMessage) => Boolean(a && c && a.user_id === c.user_id && Math.abs(+new Date(c.created_at) - +new Date(a.created_at)) < 5 * 60_000);

  const render = ({ item: m, index }: { item: ChatMessage; index: number }) => {
    const me = m.user_id === uid;
    const b = m.badge ? CHAT_BADGE[m.badge] : null;
    const hidden = m.spoiler && !shown.has(m.id);
    const items = chatItems(m);
    const onlyVoice = items.length === 1 && items[0].type === 'audio' && !m.body;
    const visualOnly = items.length > 0 && !m.body && !onlyVoice && items.every((x) => x.type === 'image' || x.type === 'video');
    const reacts = Object.entries(m.reactions ?? {}).filter(([, n]) => n > 0);
    // the list is newest-first: the older neighbour is index + 1
    const first = !near(rev[index + 1], m);
    const last = !near(m, rev[index - 1]);
    const metaText = `${admin && m.badge === 'admin' ? `👁 ${views.get(m.id) ?? 0} · ` : ''}${m.edited_at ? 'edited ' : ''}${chatTime(m.created_at)}`;
    const metaColor = me ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.55)';
    return (
      <View style={[st.msg, me && st.me, first && { marginTop: 10 }]}>
        {!me && (last
          ? <View style={[st.av, { backgroundColor: m.badge === 'admin' ? RED : chatColor(m.author) }]}><Text style={st.avText}>{m.author[0]?.toUpperCase()}</Text></View>
          : <View style={{ width: 32 }} />)}
        <View style={[st.col, me && { alignItems: 'flex-end' }]}>
          <Pressable
            onPress={() => (hidden ? setShown((x) => new Set(x).add(m.id)) : uid && setSheet(m))}
            onLongPress={() => uid && setSheet(m)}
            delayLongPress={300}
            style={[
              st.bubble, me && st.bubbleMe,
              last && (me ? { borderBottomRightRadius: 4 } : { borderBottomLeftRadius: 4 }),
              items.length > 0 && !onlyVoice && st.bubbleMedia, hidden && st.spoiler,
            ]}
          >
            {!me && first && (
              <View style={[st.nameRow, items.length > 0 && !onlyVoice && { paddingHorizontal: 7, paddingTop: 3 }]}>
                <Text style={[st.name, { color: m.badge === 'admin' ? '#ff5a6a' : chatNameColor(m.author) }]}>{m.author}</Text>
                {b && <Text style={[st.badge, { backgroundColor: b.bg, color: b.fg }]}>{b.label}</Text>}
              </View>
            )}
            {m.reply_preview && (
              <Pressable onPress={() => m.reply_to && jumpTo(m.reply_to)} style={[st.quote, me && st.quoteMe]}>
                <Text style={[st.quoteName, me && { color: '#fff' }]} numberOfLines={1}>{m.reply_preview.author}</Text>
                <Text style={st.quoteText} numberOfLines={1}>{m.reply_preview.text}</Text>
              </Pressable>
            )}
            {hidden ? (
              <Text style={st.spoilerText}>⚠ Spoiler · tap to show</Text>
            ) : (
              <>
                {items.length > 0 && renderMedia(m, me)}
                {m.link_preview && (
                  <Pressable onPress={() => Linking.openURL(m.link_preview!.url).catch(() => {})} style={st.linkCard}>
                    {m.link_preview.image ? <Image source={{ uri: m.link_preview.image }} style={{ width: '100%', aspectRatio: 1.91 }} contentFit="cover" /> : null}
                    <View style={{ padding: 8, gap: 2 }}>
                      <Text style={st.linkSite}>{m.link_preview.site}</Text>
                      {m.link_preview.title ? <Text style={st.linkTitle} numberOfLines={2}>{m.link_preview.title}</Text> : null}
                      {m.link_preview.description ? <Text style={st.linkDesc} numberOfLines={3}>{m.link_preview.description}</Text> : null}
                    </View>
                  </Pressable>
                )}
                {m.body ? (
                  <View style={items.length > 0 ? { paddingHorizontal: 7, paddingBottom: 4, paddingTop: 2 } : undefined}>
                    {renderText(m.body, me, metaText)}
                    <Text style={[st.meta, { color: metaColor }, items.length > 0 && { right: 7, bottom: 4 }]}>{metaText}</Text>
                  </View>
                ) : null}
              </>
            )}
            {(!m.body || hidden) && (
              <Text style={[st.metaBlock, { color: metaColor }, visualOnly && !hidden && st.metaOver, items.length > 0 && !visualOnly && !onlyVoice && { marginRight: 7, marginBottom: 3 }]}>{metaText}</Text>
            )}
          </Pressable>
          {reacts.length > 0 && (
            <View style={[st.reacts, me && { justifyContent: 'flex-end' }]}>
              {reacts.map(([e, n]) => (
                <Pressable key={e} onPress={() => react(m, e)} disabled={!uid} style={[st.reactChip, mine.get(m.id) === e && st.reactOn]}>
                  <Text style={st.reactText}>{e} {n}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </View>
    );
  };

  const canSend = Boolean(text.trim() || pending.some((p) => p.item) || editing);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={st.head}>
        <View style={{ flex: 1 }}>
          <Text style={st.title}>GLE Chat</Text>
          <Text style={st.sub}>{online ? `● ${online} online` : 'Talk about movies with everyone'}</Text>
        </View>
        {uid && (
          <Pressable onPress={toggleNotify} style={st.headBtn} accessibilityLabel={notify ? 'Turn chat notifications off' : 'Turn chat notifications on'}>
            <Ionicons name={notify ? 'notifications' : 'notifications-off-outline'} size={21} color={notify ? colors.ok : colors.muted} />
          </Pressable>
        )}
        {admin && (
          <Pressable onPress={clearAll} style={st.headBtn} accessibilityLabel="Clear chat">
            <Ionicons name="trash-outline" size={20} color={colors.danger} />
          </Pressable>
        )}
      </View>
      <Text style={st.rules}>Be respectful · No links or phone numbers · 🙈 for spoilers · Hold a message to reply or react</Text>
      {pinned && (
        <Pressable onPress={() => jumpTo(pinned.id)} style={st.pinned}>
          <Ionicons name="pin" size={16} color={RED} />
          <View style={{ flex: 1 }}>
            <Text style={st.pinnedLabel}>Pinned message</Text>
            <Text style={st.pinnedText} numberOfLines={1}>{summary(pinned)}</Text>
          </View>
        </Pressable>
      )}

      <View style={{ flex: 1, paddingBottom: lift }}>
        {msgs === null ? (
          <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} />
        ) : (
          <FlatList
            ref={list}
            data={rev}
            inverted
            keyExtractor={(m) => String(m.id)}
            renderItem={render}
            extraData={[mine, shown, views, uid, admin]}
            contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 10, gap: 3 }}
            ListEmptyComponent={<Text style={st.empty}>No messages yet. Say hello 👋</Text>}
            keyboardShouldPersistTaps="handled"
            onEndReached={loadOlder}
            onEndReachedThreshold={0.4}
            onScrollToIndexFailed={(e) => {
              list.current?.scrollToOffset({ offset: e.averageItemLength * e.index, animated: false });
              setTimeout(() => list.current?.scrollToIndex({ index: e.index, viewPosition: 0.5, animated: true }), 250);
            }}
          />
        )}
        {err && <Pressable onPress={() => setErr(null)}><Text style={st.err}>{err}</Text></Pressable>}
        {uid ? (
          <View style={st.compose}>
            {(replyTo || editing) && (
              <View style={st.replyBar}>
                <Ionicons name={editing ? 'create-outline' : 'arrow-undo'} size={18} color={BLUE} />
                <View style={st.replyInner}>
                  <Text style={st.replyName} numberOfLines={1}>{editing ? 'Editing message' : `Reply to ${replyTo!.user_id === uid ? 'yourself' : replyTo!.author}`}</Text>
                  <Text style={st.replyText} numberOfLines={1}>{summary((editing ?? replyTo)!)}</Text>
                </View>
                <Pressable onPress={() => { setReplyTo(null); if (editing) { setEditing(null); setText(''); } }} hitSlop={10} accessibilityLabel="Cancel">
                  <Ionicons name="close" size={20} color={colors.muted} />
                </Pressable>
              </View>
            )}
            {pending.length > 0 && (
              <ScrollView horizontal style={st.tray} contentContainerStyle={{ gap: 6, paddingHorizontal: 12 }} keyboardShouldPersistTaps="handled">
                {pending.map((p) => (
                  <View key={p.id} style={[st.trayItem, p.failed && { borderColor: colors.danger, borderWidth: 2 }]}>
                    {p.image ? <Image source={{ uri: p.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <Text style={st.trayName} numberOfLines={3}>{p.name}</Text>}
                    {!p.item && <Text style={st.trayPct}>{p.failed ? 'Failed' : `${Math.round(p.pct)}%`}</Text>}
                    <Pressable onPress={() => setPending((x) => x.filter((y) => y.id !== p.id))} style={st.trayX} hitSlop={6} accessibilityLabel="Remove">
                      <Ionicons name="close" size={12} color="#fff" />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            )}
            {recording && Audio ? (
              <Recorder onDone={sendVoice} onCancel={(why) => { setRecording(false); if (why) setErr(why); }} />
            ) : (
              <View style={st.inputRow}>
                {admin && (
                  <Pressable onPress={attach} disabled={Boolean(editing)} style={st.icon} accessibilityLabel="Post photos, videos or files">
                    <Ionicons name="attach" size={22} color="#fff" />
                  </Pressable>
                )}
                <Pressable onPress={() => setSpoiler((x) => !x)} style={[st.icon, spoiler && { backgroundColor: '#5b4a1a' }]} accessibilityLabel="Mark as spoiler">
                  <Text style={{ fontSize: 17 }}>🙈</Text>
                </Pressable>
                <TextInput
                  ref={input}
                  value={text}
                  onChangeText={setText}
                  placeholder={editing ? 'Edit your message…' : spoiler ? 'Spoiler (hidden until tapped)…' : pending.length ? 'Add a caption…' : 'Message GLE Chat…'}
                  placeholderTextColor={colors.faint}
                  style={st.input}
                  maxLength={admin ? 4000 : 500}
                  multiline
                />
                {canSend ? (
                  <Pressable onPress={send} disabled={busy || uploading} style={[st.icon, st.send, (busy || uploading) && { opacity: 0.45 }]} accessibilityLabel={editing ? 'Save' : 'Send'}>
                    {busy ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name={editing ? 'checkmark' : 'send'} size={17} color="#fff" />}
                  </Pressable>
                ) : (
                  <Pressable onPress={startVoice} disabled={busy} style={[st.icon, st.send, busy && { opacity: 0.45 }]} accessibilityLabel="Record a voice message">
                    {busy ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="mic" size={20} color="#fff" />}
                  </Pressable>
                )}
              </View>
            )}
          </View>
        ) : (
          <View style={st.signin}>
            <Button label="Create free account to chat" onPress={() => router.push('/login?mode=signup')} />
            <Button label="I already have an account" variant="ghost" onPress={() => router.push('/login')} style={{ marginTop: 8 }} />
          </View>
        )}
      </View>

      <Modal visible={sheet !== null} transparent animationType="fade" onRequestClose={() => setSheet(null)}>
        <Pressable style={st.sheetBg} onPress={() => setSheet(null)}>
          {sheet && (
            <Pressable style={[st.sheet, { paddingBottom: 12 + insets.bottom }]} onPress={() => {}}>
              <Text style={st.sheetFrom} numberOfLines={2}>{sheet.author}: {sheet.spoiler && !shown.has(sheet.id) ? '(spoiler)' : summary(sheet)}</Text>
              <View style={st.emojiRow}>
                {CHAT_REACTIONS.map((r) => (
                  <Pressable key={r} onPress={() => react(sheet, r)} style={[st.emoji, mine.get(sheet.id) === r && st.reactOn]} accessibilityLabel={`React ${r}`}>
                    <Text style={{ fontSize: 24 }}>{r}</Text>
                  </Pressable>
                ))}
              </View>
              {sheetActions(sheet).map((a) => (
                <Pressable key={a.label} onPress={() => { setSheet(null); a.run(); }} style={st.sheetRow}>
                  <Ionicons name={a.icon} size={20} color={a.danger ? colors.danger : colors.text} />
                  <Text style={[st.sheetText, a.danger && { color: colors.danger }]}>{a.label}</Text>
                </Pressable>
              ))}
            </Pressable>
          )}
        </Pressable>
      </Modal>

      <Modal visible={open !== null} animationType="fade" onRequestClose={() => setOpen(null)} supportedOrientations={['portrait', 'landscape']}>
        {open && <MediaViewer m={open.m} start={open.i} onClose={() => setOpen(null)} />}
      </Modal>
    </SafeAreaView>
  );
}

/** Records a voice message (up to 5 minutes). Only shown on app builds that can record. */
function Recorder({ onDone, onCancel }: { onDone: (uri: string, secs: number) => void; onCancel: (why: string | null) => void }) {
  const A = Audio!;
  const rec = A.useAudioRecorder({ ...A.RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000 });
  const [secs, setSecs] = useState(0);
  const start = useRef(0);
  const done = useRef(false);
  const cb = useRef({ onDone, onCancel });
  cb.current = { onDone, onCancel };

  const finish = useRef(async (cancel: boolean) => {
    if (done.current) return;
    done.current = true;
    const s = start.current ? (Date.now() - start.current) / 1000 : 0;
    try { await rec.stop(); } catch { /* not started */ }
    A.setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    if (cancel || !rec.uri || s < 1) cb.current.onCancel(null);
    else cb.current.onDone(rec.uri, s);
  }).current;

  useEffect(() => {
    let t: ReturnType<typeof setInterval> | undefined;
    (async () => {
      const p = await A.requestRecordingPermissionsAsync();
      if (!p.granted) { done.current = true; return cb.current.onCancel('Allow the microphone for GLE Movies in your phone settings to send voice messages.'); }
      await A.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await rec.prepareToRecordAsync();
      if (done.current) return;
      rec.record();
      start.current = Date.now();
      t = setInterval(() => {
        const s = (Date.now() - start.current) / 1000;
        setSecs(s);
        if (s >= MAX_VOICE) finish(false);
      }, 250);
    })().catch(() => { done.current = true; cb.current.onCancel('Could not start recording.'); });
    return () => { if (t) clearInterval(t); if (!done.current) finish(true); };
  }, [A, rec, finish]);

  return (
    <View style={st.inputRow}>
      <Pressable onPress={() => finish(true)} style={st.icon} accessibilityLabel="Cancel recording">
        <Ionicons name="trash-outline" size={20} color={colors.danger} />
      </Pressable>
      <View style={st.recBox}>
        <View style={st.recDot} />
        <Text style={st.recText}>Recording {voiceClock(secs)}</Text>
        <Text style={st.recMax}>/ {voiceClock(MAX_VOICE)}</Text>
      </View>
      <Pressable onPress={() => finish(false)} style={[st.icon, st.send]} accessibilityLabel="Send voice message">
        <Ionicons name="send" size={17} color="#fff" />
      </Pressable>
    </View>
  );
}

/** Bar heights for a voice message (made from its id, so they stay the same). */
function bars(seed: number, n = 30) {
  let x = seed % 2147483647 || 7;
  return Array.from({ length: n }, (_, i) => {
    x = (x * 16807) % 2147483647;
    const edge = Math.min(1, (i + 1) / 5, (n - i) / 5);
    return Math.max(0.15, (0.25 + (x / 2147483647) * 0.75) * edge);
  });
}

function Wave({ seed, pct, me, onSeek }: { seed: number; pct: number; me: boolean; onSeek?: (p: number) => void }) {
  const [w, setW] = useState(1);
  const wave = useMemo(() => bars(seed), [seed]);
  return (
    <Pressable
      style={st.wave}
      onLayout={(e) => setW(e.nativeEvent.layout.width || 1)}
      onPress={(e) => onSeek?.(Math.max(0, Math.min(1, e.nativeEvent.locationX / w)))}
      disabled={!onSeek}
    >
      {wave.map((h, i) => (
        <View key={i} style={[st.bar, { height: `${Math.round(h * 100)}%` }, i / wave.length < pct && { backgroundColor: me ? '#fff' : '#ff5a6a' }]} />
      ))}
    </Pressable>
  );
}

/** A voice message. The player is only made when tapped, so long chats stay light. */
function VoiceNote({ uri, secs, me, seed }: { uri: string; secs: number; me: boolean; seed: number }) {
  const [on, setOn] = useState(false);
  if (on) return <VoicePlayer uri={uri} secs={secs} me={me} seed={seed} />;
  return (
    <View style={st.voice}>
      <Pressable onPress={() => setOn(true)} style={[st.voiceBtn, me && { backgroundColor: '#fff' }]} accessibilityLabel="Play voice message">
        <Ionicons name="play" size={22} color={me ? RED : '#fff'} style={{ marginLeft: 3 }} />
      </Pressable>
      <View style={st.voiceMain}>
        <Wave seed={seed} pct={0} me={me} />
        <Text style={st.voiceTime}>{voiceClock(secs)}</Text>
      </View>
    </View>
  );
}

let playingNow: VideoPlayer | null = null;
function VoicePlayer({ uri, secs, me, seed }: { uri: string; secs: number; me: boolean; seed: number }) {
  const player = useVideoPlayer(uri, (p) => { p.timeUpdateEventInterval = 0.2; p.play(); });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { currentTime } = useEvent(player, 'timeUpdate', { currentTime: 0, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });
  useEventListener(player, 'playingChange', ({ isPlaying: p }) => {
    if (p) { if (playingNow && playingNow !== player) { try { playingNow.pause(); } catch { /* released */ } } playingNow = player; }
  });
  useEventListener(player, 'playToEnd', () => { player.pause(); player.currentTime = 0; });
  const dur = player.duration > 0 ? player.duration : secs;
  return (
    <View style={st.voice}>
      <Pressable onPress={() => (isPlaying ? player.pause() : player.play())} style={[st.voiceBtn, me && { backgroundColor: '#fff' }]} accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
        <Ionicons name={isPlaying ? 'pause' : 'play'} size={22} color={me ? RED : '#fff'} style={isPlaying ? undefined : { marginLeft: 3 }} />
      </Pressable>
      <View style={st.voiceMain}>
        <Wave seed={seed} pct={dur ? currentTime / dur : 0} me={me} onSeek={(p) => { if (dur) { player.currentTime = p * dur; if (!isPlaying) player.play(); } }} />
        <Text style={st.voiceTime}>{voiceClock(isPlaying || currentTime ? currentTime : dur)}</Text>
      </View>
    </View>
  );
}

/** Full-screen pictures (swipe through an album) or a video, in original quality. */
function MediaViewer({ m, start, onClose }: { m: ChatMessage; start: number; onClose: () => void }) {
  const items = chatItems(m).map((it, i) => ({ it, i })).filter((x) => x.it.type === 'image' || x.it.type === 'video');
  const { width } = useWindowDimensions();
  const first = Math.max(0, items.findIndex((x) => x.i === start));
  const [page, setPage] = useState(first);
  const cur = items[page] ?? items[0];
  return (
    <View style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center' }}>
      {cur?.it.type === 'video' && items.length === 1 ? (
        <Trailer uri={SITE + chatMediaPath(m.id, cur.i)} />
      ) : (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: first * width, y: 0 }}
          onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {items.map(({ it, i }, n) => (
            <View key={i} style={{ width, flex: 1, justifyContent: 'center' }}>
              {it.type === 'video'
                ? (n === page ? <Trailer uri={SITE + chatMediaPath(m.id, i)} /> : <Ionicons name="play-circle" size={64} color="#fff" style={{ alignSelf: 'center' }} />)
                : <Image source={{ uri: SITE + chatMediaPath(m.id, i) }} style={{ flex: 1 }} contentFit="contain" />}
            </View>
          ))}
        </ScrollView>
      )}
      {items.length > 1 && <Text style={st.counter}>{page + 1} / {items.length}</Text>}
      {m.body ? <Text style={[st.body, { padding: 14, textAlign: 'center' }]} numberOfLines={6}>{m.body}</Text> : null}
      <Pressable onPress={onClose} style={st.close} accessibilityLabel="Close">
        <Ionicons name="close" size={26} color="#fff" />
      </Pressable>
    </View>
  );
}

function Trailer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => { p.play(); });
  return <VideoView player={player} style={{ width: '100%', aspectRatio: 16 / 9 }} nativeControls contentFit="contain" />;
}

const st = StyleSheet.create({
  album: { flexDirection: 'row', flexWrap: 'wrap', gap: 3, borderRadius: 10, overflow: 'hidden' },
  videoTile: { flex: 1, backgroundColor: '#111', alignItems: 'center', justifyContent: 'center' },
  videoText: { color: '#fff', fontFamily: F.semibold, fontSize: 13, marginTop: 4 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(0,0,0,.22)', borderRadius: 10, padding: 10, width: 250 },
  fileName: { color: '#fff', fontFamily: F.semibold, fontSize: 14 },
  fileSub: { color: 'rgba(255,255,255,.7)', fontFamily: F.regular, fontSize: 12 },
  close: { position: 'absolute', top: 44, right: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,.55)', alignItems: 'center', justifyContent: 'center' },
  counter: { position: 'absolute', top: 54, left: 20, color: '#fff', fontFamily: F.semibold, fontSize: 14 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, gap: 6 },
  title: { color: colors.text, fontFamily: F.bold, fontSize: 24 },
  sub: { color: colors.ok, fontFamily: F.medium, fontSize: 12, marginTop: 1 },
  headBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  rules: { color: colors.faint, fontFamily: F.regular, fontSize: 11.5, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  pinned: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line, borderLeftWidth: 3, borderLeftColor: RED, backgroundColor: colors.surface },
  pinnedLabel: { color: RED, fontFamily: F.bold, fontSize: 12 },
  pinnedText: { color: colors.text, fontFamily: F.regular, fontSize: 13 },
  empty: { color: colors.faint, fontFamily: F.regular, textAlign: 'center', marginTop: 40, transform: [{ scaleY: -1 }] },
  msg: { flexDirection: 'row', gap: 6, alignItems: 'flex-end' },
  me: { justifyContent: 'flex-end' },
  av: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avText: { color: '#fff', fontFamily: F.bold, fontSize: 13 },
  col: { maxWidth: '80%', flexShrink: 1, alignItems: 'flex-start' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 2 },
  name: { fontFamily: F.bold, fontSize: 13.5 },
  badge: { fontFamily: F.bold, fontSize: 9.5, paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 4, overflow: 'hidden' },
  time: { color: colors.faint, fontFamily: F.regular, fontSize: 11 },
  bubble: { backgroundColor: '#24242c', paddingHorizontal: 10, paddingTop: 6, paddingBottom: 6, borderRadius: 16, gap: 5 },
  bubbleMe: { backgroundColor: RED },
  bubbleMedia: { padding: 3 },
  meta: { position: 'absolute', right: 0, bottom: 0, fontFamily: F.regular, fontSize: 11 },
  metaSpace: { color: 'transparent', fontSize: 11 },
  metaBlock: { alignSelf: 'flex-end', fontFamily: F.regular, fontSize: 11, marginTop: -2 },
  metaOver: { position: 'absolute', right: 9, bottom: 9, marginTop: 0, backgroundColor: 'rgba(0,0,0,.55)', color: '#fff', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' },
  body: { color: '#fff', fontFamily: F.regular, fontSize: 15, lineHeight: 20.5 },
  link: { color: BLUE, textDecorationLine: 'underline' },
  quote: { borderLeftWidth: 3, borderLeftColor: BLUE, backgroundColor: 'rgba(255,255,255,.07)', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, maxWidth: 250 },
  quoteMe: { borderLeftColor: '#fff', backgroundColor: 'rgba(0,0,0,.18)' },
  quoteName: { color: BLUE, fontFamily: F.bold, fontSize: 12.5 },
  quoteText: { color: 'rgba(255,255,255,.85)', fontFamily: F.regular, fontSize: 13 },
  linkCard: { borderLeftWidth: 3, borderLeftColor: BLUE, backgroundColor: 'rgba(255,255,255,.06)', borderRadius: 6, overflow: 'hidden', width: 250 },
  linkSite: { color: BLUE, fontFamily: F.semibold, fontSize: 12 },
  linkTitle: { color: '#fff', fontFamily: F.bold, fontSize: 14 },
  linkDesc: { color: 'rgba(255,255,255,.8)', fontFamily: F.regular, fontSize: 13 },
  reacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  reactChip: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
  reactOn: { borderColor: RED, backgroundColor: 'rgba(229,25,46,.2)' },
  reactText: { color: colors.text, fontSize: 13 },
  spoiler: { backgroundColor: '#24242c', borderWidth: 1, borderStyle: 'dashed', borderColor: '#555', paddingHorizontal: 18, paddingVertical: 12 },
  spoilerText: { color: '#ddd', fontFamily: F.semibold, fontSize: 12.5 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 230, paddingRight: 4 },
  voiceBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: RED, alignItems: 'center', justifyContent: 'center' },
  voiceMain: { flex: 1, gap: 3 },
  wave: { height: 26, flexDirection: 'row', alignItems: 'center', gap: 2 },
  bar: { flex: 1, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.35)' },
  voiceTime: { color: 'rgba(255,255,255,.8)', fontFamily: F.medium, fontSize: 12 },
  err: { color: colors.danger, fontFamily: F.medium, fontSize: 13, paddingHorizontal: 16, paddingVertical: 6 },
  compose: { borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.bg },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8 },
  replyInner: { flex: 1, borderLeftWidth: 3, borderLeftColor: BLUE, paddingLeft: 8 },
  replyName: { color: BLUE, fontFamily: F.bold, fontSize: 13 },
  replyText: { color: colors.muted, fontFamily: F.regular, fontSize: 12.5 },
  tray: { paddingTop: 8, flexGrow: 0 },
  trayItem: { width: 64, height: 64, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  trayName: { color: colors.muted, fontSize: 10, padding: 4, textAlign: 'center' },
  trayPct: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,.65)', color: '#fff', fontSize: 11, textAlign: 'center', paddingVertical: 2 },
  trayX: { position: 'absolute', top: 3, right: 3, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,.7)', alignItems: 'center', justifyContent: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  input: { flex: 1, backgroundColor: colors.surface, color: colors.text, borderRadius: 22, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontFamily: F.regular, fontSize: 15, maxHeight: 140 },
  icon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  send: { backgroundColor: RED },
  recBox: { flex: 1, height: 42, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 21, backgroundColor: colors.surface },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  recText: { color: colors.text, fontFamily: F.semibold, fontSize: 15 },
  recMax: { color: colors.faint, fontFamily: F.regular, fontSize: 13 },
  signin: { padding: 16, borderTopWidth: 1, borderTopColor: colors.line },
  sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 14, paddingHorizontal: 12 },
  sheetFrom: { color: colors.muted, fontFamily: F.regular, fontSize: 13, paddingHorizontal: 6, marginBottom: 10 },
  emojiRow: { flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 10, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.line },
  emoji: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 8, paddingVertical: 13 },
  sheetText: { color: colors.text, fontFamily: F.medium, fontSize: 15.5 },
});
