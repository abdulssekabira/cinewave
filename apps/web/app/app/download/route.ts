import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { signedGet } from '@/lib/r2';

export const dynamic = 'force-dynamic';

/** glemovies.com/app/download: always the current Android app, from GLE storage. */
export async function GET() {
  const sb = await createClient();
  const { data } = await sb.from('site_settings').select('key, value').in('key', ['android_apk_key', 'android_apk_url', 'android_version']);
  const get = (k: string) => data?.find((r) => r.key === k)?.value?.trim() || null;
  const key = get('android_apk_key');
  const version = get('android_version');
  if (key) {
    const url = await signedGet(key, 3600, `GLE-Movies${version ? `-${version}` : ''}.apk`);
    return NextResponse.redirect(url, 302);
  }
  const fallback = get('android_apk_url');
  return NextResponse.redirect(fallback ?? new URL('/app', 'https://www.glemovies.com'), 302);
}
