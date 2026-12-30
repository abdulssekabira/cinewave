import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { daysLeft, formatPrice, getActiveSubscription, getOpenPlan, getPlans, getProfile, periodShort, PLAN_LABEL } from '@cinewave/shared';
import { Button, ErrorState, Loading, ScreenTitle, type IconName } from '@/components/ui';
import { HelpLine } from '@/components/HelpLine';
import { useAuth } from '@/lib/auth';
import { PLAY_STORE } from '@/lib/store';
import { removeAllDownloads } from '@/lib/downloads';
import { supabase } from '@/lib/supabase';
import { SITE } from '@/lib/api';
import { colors, F, radius } from '@/lib/theme';
import { useAsync } from '@/lib/useAsync';

function MenuItem({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.item, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={20} color={colors.muted} />
      <Text style={styles.itemText}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.faint} />
    </Pressable>
  );
}

export default function Profile() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const { data, error, loading, reload } = useAsync(async () => {
    const plans = await getPlans(supabase);
    if (!uid) return { plans, sub: null, open: null, name: null, username: null as string | null };
    const [sub, profile, uname, open] = await Promise.all([
      getActiveSubscription(supabase),
      getProfile(supabase, uid),
      supabase.from('profiles').select('username').eq('id', uid).maybeSingle(),
      getOpenPlan(supabase).catch(() => null),
    ]);
    return { plans, sub, open, name: profile?.display_name ?? null, username: (uname.data?.username as string | null) ?? null };
  }, [uid]);

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState message={error ?? 'Unknown error'} onRetry={reload} />;

  const current = data.sub?.plan_id ?? data.open ?? 'free';

  function confirmDelete() {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your GLE Movies account and everything linked to it: watchlist, progress, reviews, comments, downloads and any plan time left. It can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete forever',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Are you sure?', 'Your account will be deleted now.', [
              { text: 'Keep my account', style: 'cancel' },
              {
                text: 'Yes, delete it',
                style: 'destructive',
                onPress: async () => {
                  const { data: err, error: e } = await supabase.rpc('delete_my_account');
                  if (e || err) return Alert.alert('Couldn’t delete', (err as string | null) ?? 'Check your connection and try again.');
                  await removeAllDownloads().catch(() => {});
                  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
                  Alert.alert('Account deleted', 'Your account and data have been removed.');
                  router.replace('/');
                },
              },
            ]),
        },
      ],
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScreenTitle title="Profile" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}>
        {session ? (
          <View style={styles.card}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{(data.name ?? session.user.email ?? '?')[0]?.toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{data.name ?? 'GLE Movies member'}</Text>
              <Text style={styles.email}>{data.username ? `@${data.username} · ` : ''}{session.user.email}</Text>
              {data.sub?.current_period_end && (() => {
                const d = daysLeft(data.sub.current_period_end) ?? 0;
                return (
                  <>
                    <Text style={[styles.daysLeft, d <= 3 && { color: '#e5192e' }]}>
                      {d === 0 ? 'Ends today' : `${d} ${d === 1 ? 'day' : 'days'} left`}
                    </Text>
                    <Text style={styles.email}>
                      {PLAN_LABEL[current]} until {new Date(data.sub.current_period_end).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </Text>
                  </>
                );
              })()}
            </View>
            <View style={styles.planPill}><Text style={styles.planPillText}>{PLAN_LABEL[current]}</Text></View>
          </View>
        ) : (
          <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch' }]}>
            <Text style={styles.name}>Welcome to GLE Movies</Text>
            <Text style={[styles.email, { marginBottom: 14 }]}>New here? Create your free account to start watching.</Text>
            <Button label="Create free account" onPress={() => router.push('/login?mode=signup')} />
            <Button label="I already have an account" variant="ghost" onPress={() => router.push('/login')} style={{ marginTop: 10 }} />
          </View>
        )}

        {!PLAY_STORE && <Text style={styles.h2}>Plans</Text>}
        {!PLAY_STORE && data.plans.map((p) => (
          <Pressable
            key={p.id}
            onPress={() => p.price_cents && Linking.openURL(`${SITE}/checkout/${p.id}`).catch(() => {})}
            disabled={!p.price_cents}
            style={[styles.plan, current === p.id && { borderColor: colors.accent }]}
            accessibilityLabel={p.price_cents ? `Pay for ${p.name}` : p.name}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.planName}>{p.name}</Text>
              <Text style={styles.planText}>
                {p.shows_ads ? 'With ads' : 'No ads'} · {p.max_quality}
                {p.downloads_allowed ? ' · Downloads' : ''}
              </Text>
              {p.max_devices ? <Text style={styles.planText}>Up to {p.max_devices}{'\u00a0'}devices</Text> : null}
              {p.weekly_price_cents ? (
                <Text style={styles.planText}>or {formatPrice(p.weekly_price_cents, p.currency)} / week</Text>
              ) : null}
            </View>
            <Text style={styles.price}>
              {formatPrice(p.price_cents, p.currency)}
              {p.price_cents ? <Text style={styles.per}> {periodShort(p.period_months)}</Text> : null}
              {p.price_cents ? <Text style={styles.per}>{'\n'}Pay ›</Text> : null}
            </Text>
          </Pressable>
        ))}
        <Text style={styles.h2}>Help & contact</Text>
        <HelpLine title={PLAY_STORE ? 'Questions or trouble signing in? Talk to us.' : 'Questions, payments or trouble signing in? Talk to us.'} style={{ marginTop: 4, alignItems: 'flex-start' }} />

        {!PLAY_STORE && (
          <Text style={styles.note}>
            Tap a plan to pay with mobile money on glemovies.com (sign in there with the same account). Your plan then works here straight away.
          </Text>
        )}

        {session && (
          <View style={styles.menu}>
            <MenuItem icon="gift-outline" label="Invite friends · get Standard free" onPress={() => router.push('/invite')} />
            <MenuItem icon="phone-portrait-outline" label="Devices" onPress={() => router.push('/devices')} />
            <MenuItem icon="time-outline" label="Watchlist" onPress={() => router.push('/watchlist')} />
            <MenuItem icon="search-outline" label="Browse films" onPress={() => router.push('/search')} />
            <MenuItem
              icon="log-out-outline"
              label="Sign out"
              onPress={() =>
                Alert.alert('Sign out?', 'Downloads on this phone will be deleted.', [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Sign out',
                    style: 'destructive',
                    onPress: async () => {
                      await supabase.auth.signOut({ scope: 'local' });
                      router.replace('/');
                    },
                  },
                ])
              }
            />
            <MenuItem icon="trash-outline" label="Delete account" onPress={confirmDelete} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  daysLeft: { color: colors.ok, fontFamily: F.bold, fontSize: 15, marginTop: 4 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18,
    backgroundColor: colors.raised, borderRadius: radius.lg, marginBottom: 26,
  },
  avatar: {
    width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accent,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontFamily: F.bold, fontSize: 20 },
  name: { color: colors.text, fontFamily: F.bold, fontSize: 16 },
  email: { color: colors.muted, fontFamily: F.regular, fontSize: 13, marginTop: 2 },
  planPill: { backgroundColor: 'rgba(255,122,47,0.14)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  planPillText: { color: colors.accent, fontFamily: F.bold, fontSize: 11 },
  h2: { color: colors.text, fontFamily: F.bold, fontSize: 17, marginBottom: 12 },
  plan: {
    flexDirection: 'row', alignItems: 'center', padding: 16, marginBottom: 10,
    backgroundColor: colors.raised, borderRadius: radius.md, borderWidth: 1.5, borderColor: 'transparent',
  },
  planName: { color: colors.text, fontFamily: F.bold, fontSize: 15 },
  planText: { color: colors.muted, fontFamily: F.regular, fontSize: 12, marginTop: 2 },
  price: { color: colors.text, fontFamily: F.extrabold, fontSize: 17 },
  per: { color: colors.muted, fontFamily: F.medium, fontSize: 12 },
  note: { color: colors.faint, fontFamily: F.regular, fontSize: 12, marginTop: 4, marginBottom: 24 },
  menu: { backgroundColor: colors.raised, borderRadius: radius.md, overflow: 'hidden' },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line,
  },
  itemText: { flex: 1, color: colors.text, fontFamily: F.medium, fontSize: 15 },
});
