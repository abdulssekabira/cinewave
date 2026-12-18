import { NextResponse, type NextRequest } from 'next/server';
import { chatUser } from '@/lib/chat-auth';
import { signedGet } from '@/lib/r2';

/** The payment screenshot: for GLE Movies (admin) or the person who sent it. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, user } = await chatUser(req);
  if (!user) return new NextResponse('Sign in', { status: 401 });
  // RLS: people read their own payments, admins read all
  const { data } = await sb.from('payments').select('proof_key').eq('id', id).maybeSingle();
  if (!data?.proof_key) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(await signedGet(data.proof_key, 3600), { headers: { 'Cache-Control': 'private, max-age=600' } });
}
