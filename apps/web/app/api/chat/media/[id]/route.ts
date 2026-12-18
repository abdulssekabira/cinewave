import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { signedGet } from '@/lib/r2';

/** A chat poster or trailer: sends the viewer to the original file in storage. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isFinite(id)) return new NextResponse('Not found', { status: 404 });
  const sb = await createClient();
  const { data } = await sb.from('chat_messages').select('media_key, media, deleted_at').eq('id', id).maybeSingle();
  if (!data || data.deleted_at) return new NextResponse('Not found', { status: 404 });
  const i = Math.max(0, Number(req.nextUrl.searchParams.get('i') ?? 0) || 0);
  const items = (data.media ?? []) as { key: string; type: string; name?: string | null }[];
  const item = items[i] ?? (data.media_key ? { key: data.media_key, type: 'image' } : null);
  if (!item) return new NextResponse('Not found', { status: 404 });
  // files download with their own name; pictures, videos and voice play in place
  const url = await signedGet(item.key, 12 * 3600, item.type === 'file' ? item.name ?? undefined : undefined);
  return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'private, max-age=3600' } });
}
