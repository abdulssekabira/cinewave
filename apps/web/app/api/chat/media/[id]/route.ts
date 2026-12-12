import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { signedGet } from '@/lib/r2';

/** A chat poster or trailer: sends the viewer to the original file in storage. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isFinite(id)) return new NextResponse('Not found', { status: 404 });
  const sb = await createClient();
  const { data } = await sb.from('chat_messages').select('media_key, deleted_at').eq('id', id).maybeSingle();
  if (!data?.media_key || data.deleted_at) return new NextResponse('Not found', { status: 404 });
  const url = await signedGet(data.media_key, 12 * 3600);
  return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'private, max-age=3600' } });
}
