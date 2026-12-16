import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { chatMediaPath, latestAdminPost, markChatSeenOnServer, type ChatMessage } from '@cinewave/shared';
import { viewerId } from '@/lib/viewerId';
import { Button } from '@/components/ui';
import { SITE } from '@/lib/config';
import { supabase } from '@/lib/supabase';
import { colors, F, radius } from '@/lib/theme';

export const CHAT_POST_SEEN = 'gle:chatPostSeen';

/** "New in GLE Chat": the latest poster, trailer or announcement, shown once when the app opens. */
export function ChatPostPopup() {
  const path = usePathname();
  const [post, setPost] = useState<ChatMessage | null>(null);
  const { width: winW, height: winH } = useWindowDimensions();
  const cardW = Math.min(440, winW - 40); // card width (20 px margin each side)

  const check = useCallback(async () => {
    if (path === '/chat') return;
    const p = await latestAdminPost(supabase).catch(() => null);
    if (!p) return;
    const seen = Number(await AsyncStorage.getItem(CHAT_POST_SEEN).catch(() => null)) || 0;
    if (p.id > seen) {
      setPost(p);
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id ?? null;
      const isAdmin = uid ? Boolean((await supabase.rpc('has_role', { r: 'admin' })).data) : false;
      if (!isAdmin) viewerId(uid).then((v) => markChatSeenOnServer(supabase, v, p.id)).catch(() => {});
    }
  }, [path]);

  useEffect(() => {
    const t = setTimeout(check, 1500);
    const a = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => { clearTimeout(t); a.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!post) return null;
  const close = () => { AsyncStorage.setItem(CHAT_POST_SEEN, String(post.id)).catch(() => {}); setPost(null); };
  const uri = SITE + chatMediaPath(post.id);
  const ratio = post.media_w && post.media_h ? Math.max(0.6, Math.min(1.9, post.media_w / post.media_h)) : 16 / 9;

  return (
    <Modal transparent visible animationType="fade" onRequestClose={close}>
      <Pressable style={s.back} onPress={close}>
        <Pressable style={s.card} onPress={() => {}}>
          {post.media_type === 'image' && (
            // Full card width, centred; tall posters are shown whole on black instead of shrinking to one side.
            <View style={{ width: '100%', height: Math.min(winH * 0.55, cardW / ratio), backgroundColor: '#000' }}>
              <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" contentPosition="center" />
            </View>
          )}
          {post.media_type === 'video' && (
            <Pressable onPress={() => { close(); router.push('/chat'); }} style={[s.video, { aspectRatio: ratio }]}>
              <Ionicons name="play-circle" size={60} color="#fff" />
              <Text style={s.videoText}>Watch the trailer</Text>
            </Pressable>
          )}
          <View style={{ padding: 16 }}>
            <Text style={s.eyebrow}>💬 New in GLE Chat</Text>
            <Text style={s.h}>{post.media_type === 'video' ? 'New trailer' : post.media_type === 'image' ? 'Coming soon' : 'From GLE Movies'}</Text>
            {post.body ? <Text style={s.body} numberOfLines={5}>{post.body}</Text> : null}
            <Button label="Open chat" icon="chatbubbles" onPress={() => { close(); router.push('/chat'); }} style={{ marginTop: 14 }} />
            <Button label="Later" variant="ghost" onPress={close} style={{ marginTop: 8 }} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,.75)', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: colors.surface, borderRadius: radius.md * 1.5, overflow: 'hidden', maxWidth: 440, width: '100%', alignSelf: 'center' },
  video: { width: '100%', backgroundColor: '#111', alignItems: 'center', justifyContent: 'center' },
  videoText: { color: '#fff', fontFamily: F.semibold, fontSize: 14, marginTop: 6 },
  eyebrow: { color: colors.accent, fontFamily: F.bold, fontSize: 12, letterSpacing: 0.4 },
  h: { color: colors.text, fontFamily: F.bold, fontSize: 20, marginTop: 4 },
  body: { color: colors.muted, fontFamily: F.regular, fontSize: 14.5, lineHeight: 20, marginTop: 6 },
});
