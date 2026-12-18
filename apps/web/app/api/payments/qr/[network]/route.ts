import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { signedGet } from '@/lib/r2';

/** The merchant QR picture people scan to pay. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ network: string }> }) {
  const { network } = await params;
  if (network !== 'airtel' && network !== 'mtn') return new NextResponse('Not found', { status: 404 });
  const sb = await createClient();
  const { data } = await sb.from('site_settings').select('value').eq('key', `momo_${network}_qr_key`).maybeSingle();
  if (!data?.value) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(await signedGet(data.value, 6 * 3600), { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
