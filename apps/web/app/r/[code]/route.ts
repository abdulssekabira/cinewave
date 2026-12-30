import { NextResponse, type NextRequest } from 'next/server';

/** Old invite links people already shared: invites have ended, so just open sign-up. */
export function GET(req: NextRequest) {
  return NextResponse.redirect(new URL('/login?mode=signup', req.nextUrl.origin));
}
