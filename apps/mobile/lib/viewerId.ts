import AsyncStorage from '@react-native-async-storage/async-storage';

/** Signed-in: the account. Otherwise a random id kept on this phone (for "seen by" counts). */
let cached: string | null = null;
export async function viewerId(userId: string | null): Promise<string> {
  if (userId) return userId;
  if (cached) return cached;
  let v = await AsyncStorage.getItem('gle:vid').catch(() => null);
  if (!v) { v = `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; AsyncStorage.setItem('gle:vid', v).catch(() => {}); }
  cached = v;
  return v;
}
