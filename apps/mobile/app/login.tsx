import AsyncStorage from '@react-native-async-storage/async-storage';
import { VerifyEmail } from '@/components/VerifyEmail';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/components/ui';
import { HelpLine } from '@/components/HelpLine';
import { checkEmail, signInWithIdentifier } from '@/lib/api';
import { getOpenPlan, getSignupPromo, type SignupPromo } from '@cinewave/shared';
import { supabase } from '@/lib/supabase';
import { colors, F, radius } from '@/lib/theme';

/** Waiting for the email code. Saved on the phone so it survives the trip to Gmail. */
type Pending = { email: string; username?: string; at: number };
const PENDING_KEY = 'gle:pending-signup';
const PENDING_MS = 24 * 60 * 60 * 1000;

export default function Login() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<'signin' | 'signup'>(params.mode === 'signup' ? 'signup' : 'signin');
  const [promo, setPromo] = useState<SignupPromo | null>(null);
  useEffect(() => { getSignupPromo(supabase).then(setPromo).catch(() => {}); }, []);
  const [open, setOpen] = useState(false);
  useEffect(() => { getOpenPlan(supabase).then((p) => setOpen(Boolean(p))).catch(() => {}); }, []);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [refCode, setRefCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const [pending, setPendingState] = useState<Pending | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(PENDING_KEY).then((v) => {
      const p = v ? (JSON.parse(v) as Pending) : null;
      if (p?.email && Date.now() - p.at < PENDING_MS) setPendingState(p);
    }).catch(() => {});
  }, []);

  function setPending(p: Pending | null) {
    setPendingState(p);
    (p ? AsyncStorage.setItem(PENDING_KEY, JSON.stringify(p)) : AsyncStorage.removeItem(PENDING_KEY)).catch(() => {});
  }

  /** Typed the wrong email: back to the form, with the username free to use again. */
  async function changeEmail() {
    if (pending?.username) {
      await supabase.rpc('release_unconfirmed_username', { e: pending.email, u: pending.username });
      setUsername(pending.username);
    }
    setPending(null);
    setMsg(null);
    setEmail('');
    setMode('signup');
  }

  async function submit() {
    setMsg(null);
    const uname = username.trim().toLowerCase();
    if (mode === 'signup' && !/^[a-z0-9_.]{3,20}$/.test(uname)) {
      return setMsg({ kind: 'error', text: 'Usernames are 3–20 characters: letters, numbers, dots or underscores (no spaces).' });
    }
    if (mode === 'signup' && password.length < 8) {
      return setMsg({ kind: 'error', text: 'Use at least 8 characters for your password.' });
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        const res = await signInWithIdentifier(email, password);
        if (res.verifyEmail) return setPending({ email: res.verifyEmail, at: Date.now() });
        if (res.error) return setMsg({ kind: 'error', text: res.error });
        router.back();
      } else {
        const emailIssue = await checkEmail(email);
        if (emailIssue) return setMsg({ kind: 'error', text: emailIssue });
        const { data: free } = await supabase.rpc('username_available', { u: uname });
        if (!free) return setMsg({ kind: 'error', text: `The username “${uname}” is taken. Try another one.` });
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: name.trim() || undefined, username: uname, ref: refCode || undefined } },
        });
        if (error) {
          if (/rate limit/i.test(error.message)) return setMsg({ kind: 'error', text: 'Too many sign-up emails in the last hour. Please try again later.' });
          return setMsg({ kind: 'error', text: error.message });
        }
        if (!data.session) return setPending({ email: email.trim(), username: uname, at: Date.now() });
        router.back();
      }
    } finally {
      setBusy(false);
    }
  }

  if (pending) {
    return (
      <VerifyEmail
        email={pending.email}
        onDone={() => { setPending(null); router.back(); }}
        onChangeEmail={changeEmail}
        onSignIn={() => { setPending(null); setMsg(null); setMode('signin'); setEmail(pending.email); }}
      />
    );
  }

  return (
    <KeyboardAvoidingView behavior="height" style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}><Text style={{ color: colors.accent }}>GLE</Text> MOVIES</Text>
        {/* New viewers kept missing the small "Create an account" link: make the choice obvious. */}
        <View style={styles.seg} accessibilityRole="tablist">
          {(['signup', 'signin'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => { setMode(m); setMsg(null); }}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m }}
              style={[styles.segBtn, mode === m && styles.segOn]}
            >
              <Text style={[styles.segText, mode === m && { color: '#fff' }]}>{m === 'signup' ? 'New? Create account' : 'I have an account'}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.h1}>{mode === 'signin' ? 'Welcome back' : 'Create your account'}</Text>
        <Text style={styles.sub}>
          {mode === 'signin' ? 'Sign in to sync your watchlist and progress.' : 'Free to join. Watch free films with ads.'}
        </Text>
        {mode === 'signup' && promo && (
          <View style={styles.promo}>
            <Text style={styles.promoTitle}>🎉 Welcome offer</Text>
            <Text style={styles.promoText}>
              Sign up today and get <Text style={{ color: '#f5c518', fontFamily: F.bold }}>{promo.days} days of {promo.planName}</Text> free on up to {promo.devices} devices. No payment needed.
            </Text>
          </View>
        )}
        {mode === 'signup' && !promo && open && (
          <View style={styles.promo}>
            <Text style={styles.promoTitle}>🎬 Free to watch for now</Text>
            <Text style={styles.promoText}>Create your account and start watching straight away. No payment needed.</Text>
          </View>
        )}
        {msg && (
          <Text style={[styles.msg, { color: msg.kind === 'error' ? colors.danger : colors.ok }]} accessibilityLiveRegion="polite">
            {msg.text}
          </Text>
        )}
        {mode === 'signup' && (
          <>
            <Text style={styles.label}>Name</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} autoComplete="name" placeholderTextColor={colors.faint} />
            <Text style={styles.label}>Username</Text>
            <TextInput
              style={styles.input}
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username-new"
              maxLength={20}
              placeholder="e.g. abdul_ug"
              placeholderTextColor={colors.faint}
            />
            <Text style={styles.label}>Invite code (optional)</Text>
            <TextInput
              style={styles.input}
              value={refCode}
              onChangeText={(v) => setRefCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="e.g. K7P2QX"
              placeholderTextColor={colors.faint}
            />
          </>
        )}
        <Text style={styles.label}>{mode === 'signin' ? 'Email or username' : 'Email'}</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={mode === 'signin' ? 'username' : 'email'}
          keyboardType={mode === 'signin' ? 'default' : 'email-address'}
          placeholderTextColor={colors.faint}
          placeholder={mode === 'signin' ? 'Email or username' : 'you@example.com'}
        />
        <Text style={styles.label}>Password</Text>
        <View style={styles.pwWrap}>
          <TextInput
            style={[styles.input, { paddingRight: 52 }]}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPw}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            onSubmitEditing={submit}
          />
          <Pressable
            onPress={() => setShowPw((v) => !v)}
            style={styles.eye}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={showPw ? 'Hide password' : 'Show password'}
          >
            <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={22} color={showPw ? colors.text : colors.faint} />
          </Pressable>
        </View>
        <Button
          label={busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          onPress={submit}
          disabled={busy}
          style={{ marginTop: 8 }}
        />
        <Pressable onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')} style={{ marginTop: 20 }}>
          <Text style={styles.switch}>
            {mode === 'signin' ? 'New here? ' : 'Have an account? '}
            <Text style={{ color: colors.accent, fontFamily: F.bold }}>{mode === 'signin' ? 'Create an account' : 'Sign in'}</Text>
          </Text>
        </Pressable>
      <HelpLine title={mode === 'signup' ? 'Having trouble signing up?' : 'Having trouble signing in?'} topic={mode === 'signup' ? 'signing up' : 'signing in'} style={{ marginBottom: 24 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  seg: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.md, padding: 4, marginBottom: 22, gap: 4 },
  segBtn: { flex: 1, paddingVertical: 12, borderRadius: radius.md - 2, alignItems: 'center' },
  segOn: { backgroundColor: colors.accent },
  segText: { color: colors.muted, fontFamily: F.bold, fontSize: 14 },
  promo: { borderRadius: 12, padding: 12, marginBottom: 14, backgroundColor: 'rgba(229,9,20,0.16)', borderWidth: 1, borderColor: 'rgba(245,197,24,0.45)' },
  promoTitle: { color: '#fff', fontFamily: F.bold, fontSize: 15, marginBottom: 2 },
  promoText: { color: '#eee', fontFamily: F.regular, fontSize: 13.5, lineHeight: 19 },
  pwWrap: { position: 'relative', justifyContent: 'center' },
  eye: { position: 'absolute', right: 6, top: 0, height: 52, width: 44, alignItems: 'center', justifyContent: 'center' },
  wrap: { padding: 24, paddingTop: 12 },
  brand: { color: colors.text, fontFamily: F.extrabold, fontSize: 18, letterSpacing: 2, marginBottom: 28 },
  h1: { color: colors.text, fontFamily: F.bold, fontSize: 28 },
  sub: { color: colors.muted, fontFamily: F.regular, fontSize: 14, marginTop: 6, marginBottom: 26 },
  msg: { marginBottom: 14, fontFamily: F.medium, fontSize: 14 },
  label: { color: colors.muted, fontFamily: F.semibold, fontSize: 13, marginBottom: 8 },
  input: {
    height: 52, borderRadius: radius.md, backgroundColor: colors.raised,
    color: colors.text, paddingHorizontal: 16, marginBottom: 18, fontSize: 15, fontFamily: F.medium,
  },
  switch: { color: colors.muted, fontFamily: F.regular, textAlign: 'center' },
});
