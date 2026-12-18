import { NextResponse, type NextRequest } from 'next/server';
import { chatUser, extOf } from '@/lib/chat-auth';
import { presignPut, r2Configured } from '@/lib/r2';

/** GLE Movies (admin) posting from the app: a one-time link to upload one file as it is. */
export async function POST(req: NextRequest) {
  const { admin } = await chatUser(req);
  if (!admin) return NextResponse.json({ error: 'Only GLE Movies can post files.' }, { status: 403 });
  if (!r2Configured()) return NextResponse.json({ error: 'Storage isn’t set up.' }, { status: 500 });
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  const key = `chat/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extOf(String(name ?? ''), 'bin')}`;
  return NextResponse.json({ key, url: await presignPut(key, 6 * 3600) });
}
