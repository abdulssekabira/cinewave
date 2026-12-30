import { NextResponse, type NextRequest } from 'next/server';
import { checkSignupEmail } from '@/lib/email-check';

/** The app asks this before creating an account. Says only whether the address looks usable, never whether it has an account. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === 'string' ? body.email.slice(0, 254) : '';
  return NextResponse.json({ problem: await checkSignupEmail(email) });
}
