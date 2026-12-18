'use server';

import { headers } from 'next/headers';
import { requireAdmin } from '@/lib/admin';
import { completeMultipart, createMultipart, ensureCors, PART_SIZE, r2Configured, signParts } from '@/lib/r2';

/** Posters and trailers for GLE Chat go straight from the phone to Cloudflare, untouched. */

const IMAGE = /^image\/(jpeg|png|webp|gif|avif)$/;
const VIDEO = /^video\/(mp4|webm|quicktime|x-m4v)$/;

export async function startChatMedia(file: { name: string; size: number; type: string }) {
  await requireAdmin();
  if (!r2Configured()) return { error: 'Cloudflare storage isn’t connected.' };
  // pictures and playable videos show in the chat; anything else is posted as a file to download
  const kind: 'image' | 'video' | 'audio' | 'file' = IMAGE.test(file.type) ? 'image' : VIDEO.test(file.type) ? 'video'
    : /^audio\//.test(file.type) ? 'audio' : 'file';
  if (file.size > 4 * 1024 ** 3) return { error: 'Files can be up to 4 GB each.' };
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  try {
    await ensureCors(['https://www.glemovies.com', 'https://glemovies.com', ...(host ? [`https://${host}`] : [])]);
    const ext = (/\.([a-z0-9]{1,5})$/i.exec(file.name)?.[1] ?? (kind === 'image' ? 'jpg' : kind === 'video' ? 'mp4' : 'bin')).toLowerCase();
    const key = `chat/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const uploadId = await createMultipart(key, file.type || 'application/octet-stream');
    return { key, uploadId, kind, partSize: PART_SIZE };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not start the upload.' };
  }
}

export async function signChatParts(key: string, uploadId: string, parts: number[]) {
  await requireAdmin();
  if (!/^chat\//.test(key)) return { error: 'bad file' };
  try { return { urls: await signParts(key, uploadId, parts) }; } catch (e) { return { error: e instanceof Error ? e.message : 'failed' }; }
}

/** Completes an upload; the chat message is then sent with send_chat2 (several files can share one message). */
export async function finishChatMedia(key: string, uploadId: string, parts: { n: number; etag: string }[]) {
  await requireAdmin();
  if (!/^chat\//.test(key)) return { error: 'bad file' };
  try {
    await completeMultipart(key, uploadId, parts);
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not finish the upload.' };
  }
}
