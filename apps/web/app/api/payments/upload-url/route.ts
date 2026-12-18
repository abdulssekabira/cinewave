import { NextResponse, type NextRequest } from 'next/server';
import { chatUser } from '@/lib/chat-auth';
import { presignPut, r2Configured } from '@/lib/r2';

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };

/**
 * One-time upload link for a payment screenshot (anyone signed in, into their own folder)
 * or the merchant QR picture (admin).
 */
export async function POST(req: NextRequest) {
  const { user, admin } = await chatUser(req);
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!r2Configured()) return NextResponse.json({ error: 'Storage isn’t set up.' }, { status: 500 });
  const { type, kind, network } = (await req.json().catch(() => ({}))) as { type?: string; kind?: string; network?: string };
  const ext = EXT[String(type ?? '').toLowerCase()];
  if (!ext) return NextResponse.json({ error: 'Choose a picture (JPG, PNG or WebP).' }, { status: 400 });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let key: string;
  if (kind === 'qr') {
    if (!admin) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    if (network !== 'airtel' && network !== 'mtn') return NextResponse.json({ error: 'bad network' }, { status: 400 });
    key = `momo/qr/${network}-${stamp}.${ext}`;
  } else {
    key = `momo/${user.id}/${stamp}.${ext}`;
  }
  return NextResponse.json({ key, url: await presignPut(key, 900) });
}
