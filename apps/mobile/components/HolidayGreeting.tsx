import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageBackground } from 'expo-image';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { getProfile, getTodayHoliday, holidayEmoji, ugandaDay, type Holiday } from '@cinewave/shared';
import { Button } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { colors, F } from '@/lib/theme';

const GOLD = '#f3d27a';

function useHoliday() {
  const [h, setH] = useState<Holiday | null>(null);
  useEffect(() => { getTodayHoliday(supabase).then(setH).catch(() => {}); }, []);
  return h;
}

/** Festive banner on the Home screen on public holidays. */
export function HolidayBanner() {
  const h = useHoliday();
  if (!h) return null;
  return (
    <View style={s.banner} accessibilityRole="text">
      <Text style={s.bannerEmoji}>{holidayEmoji(h.icon)}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.bannerTitle}>{h.title}</Text>
        <Text style={s.bannerText}>From all of us at GLE Movies: {h.message}</Text>
      </View>
    </View>
  );
}

/** Greeting pop-up, once per holiday, the first time the app is opened that day. */
export function HolidayPopup() {
  const h = useHoliday();
  const { session } = useAuth();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const key = h ? `gle:holiday:${h.id}:${ugandaDay()}` : '';

  useEffect(() => {
    if (!h) return;
    AsyncStorage.getItem(key).then((v) => { if (!v) setOpen(true); }).catch(() => {});
  }, [h, key]);
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    getProfile(supabase, uid).then((p) => {
      const n = (p?.display_name || '').trim().split(/\s+/)[0];
      if (n) setName(n.charAt(0).toUpperCase() + n.slice(1));
    }).catch(() => {});
  }, [session?.user.id]);

  if (!h || !open) return null;
  const close = () => { AsyncStorage.setItem(key, '1').catch(() => {}); setOpen(false); };
  const cardW = Math.min(400, width * 0.9);
  const cardH = Math.min(cardW * 16 / 9, height * 0.86);

  const words = (
    <>
      {!h.image_url && <Text style={s.big}>{holidayEmoji(h.icon)}</Text>}
      <Text style={[s.title, h.image_url && s.titlePic]}>{h.title}</Text>
      {name && <Text style={s.name}>dear {name}</Text>}
      <Text style={s.msg}>{h.message}</Text>
      <Text style={s.sign}>— The GLE Movies team</Text>
    </>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <Pressable style={s.back} onPress={close}>
        <Pressable onPress={() => {}}>
          {h.image_url ? (
            <ImageBackground source={{ uri: h.image_url }} contentFit="cover" contentPosition="bottom" style={[s.card, s.cardPic, { width: cardW, height: cardH }]}>
              {words}
              <View style={{ flex: 1 }} />
              <Button label="Thank you" onPress={close} />
            </ImageBackground>
          ) : (
            <View style={[s.card, { width: cardW }]}>
              {words}
              <Button label="Thank you" onPress={close} style={{ marginTop: 18 }} />
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 10, marginBottom: 4, padding: 14, borderRadius: 14, backgroundColor: '#4a0a12', borderWidth: 1, borderColor: '#b88a2e' },
  bannerEmoji: { fontSize: 30 },
  bannerTitle: { color: GOLD, fontFamily: F.bold, fontSize: 16 },
  bannerText: { color: '#f1e9e9', fontFamily: F.regular, fontSize: 13, lineHeight: 18, marginTop: 2 },
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,.7)', alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: '#16161b', borderRadius: 18, borderWidth: 1, borderColor: '#b88a2e', paddingHorizontal: 22, paddingTop: 26, paddingBottom: 20, alignItems: 'center' },
  cardPic: { backgroundColor: '#000', borderColor: '#3a1a1a', overflow: 'hidden', paddingTop: 34 },
  big: { fontSize: 52 },
  title: { color: GOLD, fontFamily: F.bold, fontSize: 28, marginTop: 8, textAlign: 'center' },
  titlePic: { color: '#fff', fontSize: 34, marginTop: 0, textShadowColor: 'rgba(229,25,46,.7)', textShadowRadius: 14 },
  name: { color: GOLD, fontFamily: F.semibold, fontSize: 16, marginTop: 4 },
  msg: { color: '#e6e6ea', fontFamily: F.regular, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 12, maxWidth: 320 },
  sign: { color: colors.faint, fontFamily: F.regular, fontSize: 13, marginTop: 10 },
});
