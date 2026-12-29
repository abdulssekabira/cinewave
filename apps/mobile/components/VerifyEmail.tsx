import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/components/ui';
import { HelpLine } from '@/components/HelpLine';
import { friendlyError } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { colors, F, radius } from '@/lib/theme';

const WAIT = 60;

/** After signing up: type the code from the email, without leaving the app. */
export function VerifyEmail({ email, onDone, onChangeEmail, onSignIn }: {
  email: string;
  onDone: () => void;
  onChangeEmail: () => Promise<void>;
  onSignIn: () => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(WAIT);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  useEffect(() => {
    const t = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  async function run(job: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await job();
    } catch (e) {
      setMsg({ kind: 'error', text: friendlyError((e as Error)?.message) });
    } finally {
      setBusy(false);
    }
  }

  const verify = () => run(async () => {
    if (code.length < 6) return setMsg({ kind: 'error', text: 'Type the full code from the email.' });
    const { error } = await supabase.auth.verifyOtp({ type: 'email', email, token: code });
    if (!error) return onDone();
    if (error.status === 429) return setMsg({ kind: 'error', text: 'Too many tries. Wait a few minutes, then try again.' });
    if (error.code === 'otp_expired' || /expired|invalid/i.test(error.message)) {
      return setMsg({ kind: 'error', text: 'That code is wrong or has expired. Check the newest email, or tap “Send again”.' });
    }
    setMsg({ kind: 'error', text: friendlyError(error.message) });
  });

  const resend = () => run(async () => {
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    if (error) {
      return setMsg({ kind: 'error', text: error.status === 429 ? 'Please wait a little before asking for another email.' : friendlyError(error.message) });
    }
    setCode('');
    setLeft(WAIT);
    setMsg({ kind: 'ok', text: 'New email sent. Use the code in the newest one.' });
  });

  return (
    <KeyboardAvoidingView behavior="height" style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
        <Text style={s.brand}><Text style={{ color: colors.accent }}>GLE</Text> MOVIES</Text>
        <Text style={s.h1} accessibilityRole="header">Enter your code</Text>
        <Text style={s.sub}>We sent an email to <Text style={s.b}>{email}</Text>. Type the code from it here.</Text>
        {msg && (
          <Text style={[s.msg, { color: msg.kind === 'error' ? colors.danger : colors.ok }]} accessibilityLiveRegion="polite">{msg.text}</Text>
        )}
        <TextInput
          style={s.code}
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 8))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          placeholder="••••••"
          placeholderTextColor={colors.faint}
          accessibilityLabel="Code from the email"
          onSubmitEditing={verify}
        />
        <Button label={busy ? 'Please wait…' : 'Confirm and start watching'} onPress={verify} disabled={busy || code.length < 6} />
        {/@(gmail|googlemail)\.com$/i.test(email) && (
          <Button label="Open Gmail" icon="mail-outline" variant="ghost" style={{ marginTop: 12 }}
            onPress={() => { Linking.openURL('https://mail.google.com/').catch(() => {}); }} />
        )}
        <View style={s.tips}>
          <Text style={s.tip}>• Can’t see it? Look in <Text style={s.b}>Spam</Text> and <Text style={s.b}>Promotions</Text>, or search for “GLE Movies”.</Text>
          <Text style={s.tip}>• More than one email? Use the <Text style={s.b}>newest</Text> one.</Text>
          <Text style={s.tip}>• Only a red button in the email? Tap it, then <Text style={s.link} onPress={onSignIn}>sign in</Text>.</Text>
          <Text style={s.tip}>• Already had an account with this email? No code will come. <Text style={s.link} onPress={onSignIn}>Sign in</Text> instead.</Text>
        </View>
        <Button label={left > 0 ? `Send again in ${left}s` : 'Send again'} variant="ghost" onPress={resend} disabled={busy || left > 0} />
        <Pressable onPress={() => run(onChangeEmail)} accessibilityRole="button" style={{ marginTop: 20, marginBottom: 20 }} hitSlop={8}>
          <Text style={s.change}>Wrong email? <Text style={{ color: colors.accent, fontFamily: F.bold }}>Change it</Text></Text>
        </Pressable>
        <HelpLine title="Having trouble with the code?" topic="confirming my email" style={{ marginBottom: 24 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  wrap: { padding: 24, paddingTop: 12 },
  brand: { color: colors.text, fontFamily: F.extrabold, fontSize: 18, letterSpacing: 2, marginBottom: 28 },
  h1: { color: colors.text, fontFamily: F.bold, fontSize: 28 },
  sub: { color: colors.muted, fontFamily: F.regular, fontSize: 15, lineHeight: 22, marginTop: 6, marginBottom: 22 },
  b: { color: colors.text, fontFamily: F.semibold },
  msg: { marginBottom: 14, fontFamily: F.medium, fontSize: 14 },
  code: {
    height: 64, borderRadius: radius.md, backgroundColor: colors.raised, color: colors.text, marginBottom: 16,
    fontSize: 28, letterSpacing: 8, textAlign: 'center', fontFamily: F.bold,
  },
  tips: { gap: 8, marginVertical: 20 },
  tip: { color: colors.muted, fontFamily: F.regular, fontSize: 14, lineHeight: 20 },
  link: { color: colors.text, fontFamily: F.semibold, textDecorationLine: 'underline' },
  change: { color: colors.muted, fontFamily: F.regular, textAlign: 'center' },
});
