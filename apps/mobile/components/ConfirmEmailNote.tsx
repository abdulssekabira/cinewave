import { Linking, StyleSheet, Text, View } from 'react-native';
import { colors, F } from '@/lib/theme';

/** Before signing up: tells people a confirmation email is coming, with a small copy of how it looks. */
export function ConfirmEmailNote() {
  return (
    <View style={s.box} accessibilityRole="summary">
      <Text style={s.title}>📧 After signing up, check your email</Text>
      <Text style={s.text}>
        We’ll send you an email from <Text style={s.b}>GLE Movies</Text>. Open it and tap <Text style={s.b}>Confirm my email</Text>, then sign in.
        Can’t find it? Contact GLE Movies on the help line{' '}
        <Text style={[s.b, { textDecorationLine: 'underline' }]} onPress={() => Linking.openURL('tel:+256752084812').catch(() => {})}>+256 752 084 812</Text>.
      </Text>
      <View style={s.mail} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text style={s.subject}>Confirm your GLE Movies account</Text>
        <View style={s.from}>
          <View style={s.dot} />
          <Text style={s.fromText}>GLE Movies <Text style={{ color: '#666' }}>to me</Text></Text>
        </View>
        <View style={s.card}>
          <Text style={s.logo}><Text style={{ color: '#d63238' }}>GLE</Text> MOVIES</Text>
          <View style={s.inner}>
            <Text style={s.h}>Welcome to GLE Movies 🎬</Text>
            <Text style={s.t}>Thanks for signing up. Confirm your email address to start watching films…</Text>
            <View style={s.btnRow}>
              <View style={s.ring}><View style={s.btn}><Text style={s.btnText}>Confirm my email</Text></View></View>
              <Text style={s.tap}>👈 Tap this</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: '#15151b', borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 12, marginBottom: 14 },
  title: { color: '#fff', fontFamily: F.bold, fontSize: 15 },
  text: { color: colors.muted, fontFamily: F.regular, fontSize: 13.5, lineHeight: 19, marginTop: 4, marginBottom: 10 },
  b: { color: '#fff', fontFamily: F.semibold },
  mail: { backgroundColor: '#f1f4f9', borderRadius: 12, padding: 10 },
  subject: { color: '#1f1f1f', fontSize: 15, marginBottom: 6 },
  from: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  dot: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#c9cdd4' },
  fromText: { color: '#1f1f1f', fontSize: 12.5 },
  card: { backgroundColor: '#0b0b0d', borderRadius: 6, padding: 10 },
  logo: { color: '#fff', fontFamily: F.bold, fontSize: 19, letterSpacing: 0.3, marginBottom: 8 },
  inner: { backgroundColor: '#17171c', borderRadius: 10, padding: 10 },
  h: { color: '#fff', fontFamily: F.bold, fontSize: 14 },
  t: { color: '#aaa', fontFamily: F.regular, fontSize: 12, lineHeight: 16, marginTop: 4, marginBottom: 10 },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ring: { borderWidth: 3, borderColor: '#f5c518', borderRadius: 9, padding: 3 },
  btn: { backgroundColor: '#d63238', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  btnText: { color: '#fff', fontFamily: F.bold, fontSize: 12.5 },
  tap: { color: '#f5c518', fontFamily: F.bold, fontSize: 13 },
});
