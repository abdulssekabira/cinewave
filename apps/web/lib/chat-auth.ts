import type { NextRequest } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { bearerClient } from '@/lib/supabase/bearer';

/** The signed-in person for a chat request: website cookie or app token. */
export async function chatUser(req: NextRequest) {
  const { sb, user } = req.headers.get('authorization') ? await bearerClient(req) : await getUser();
  const admin = user ? Boolean((await sb.rpc('has_role', { r: 'admin' })).data) : false;
  return { sb, user, admin };
}

export const extOf = (name: string, fallback: string) =>
  (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? fallback).toLowerCase();
