import { NextResponse, type NextRequest } from 'next/server';
import { chatUser } from '@/lib/chat-auth';
import { presignPut, r2Configured } from '@/lib/r2';

const TYPES: Record<string, string> = {
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/3gpp': '3gp', 'audio/amr': 'amr',
};

/** Voice notes: anyone signed in gets a one-time upload link for their own voice folder. */
export async function POST(req: NextRequest) {
  const { user } = await chatUser(req);
  if (!user) return NextResponse.json({ error: 'Sign in to send voice messages.' }, { status: 401 });
  if (!r2Configured()) return NextResponse.json({ error: 'Storage isn’t set up.' }, { status: 500 });
  const { type } = (await req.json().catch(() => ({}))) as { type?: string };
  const base = String(type ?? '').split(';')[0].trim().toLowerCase();
  const ext = TYPES[base];
  if (!ext) return NextResponse.json({ error: 'This phone records in a format we can’t take.' }, { status: 400 });
  const key = `chat/voice/${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  return NextResponse.json({ key, url: await presignPut(key, 900), contentType: base });
}
