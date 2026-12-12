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
  const kind = IMAGE.test(file.type) ? 'image' : VIDEO.test(file.type) ? 'video' : null;
  if (!kind) return { error: 'Choose a picture (JPG, PNG, WebP) or a video (MP4, MOV, WebM). MKV videos don’t play in browsers.' };
  if (kind === 'image' && file.size > 40 * 1024 ** 2) return { error: 'Pictures can be up to 40 MB.' };
  if (kind === 'video' && file.size > 4 * 1024 ** 3) return { error: 'Videos can be up to 4 GB.' };
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  try {
    await ensureCors(['https://www.glemovies.com', 'https://glemovies.com', ...(host ? [`https://${host}`] : [])]);
    const ext = (/\.([a-z0-9]{2,4})$/i.exec(file.name)?.[1] ?? (kind === 'image' ? 'jpg' : 'mp4')).toLowerCase();
    const key = `chat/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const uploadId = await createMultipart(key, file.type);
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

export async function finishChatMedia(
  key: string, uploadId: string, parts: { n: number; etag: string }[],
  meta: { kind: 'image' | 'video'; caption: string; w: number | null; h: number | null; size: number },
) {
  const { sb } = await requireAdmin();
  if (!/^chat\//.test(key)) return { error: 'bad file' };
  try {
    await completeMultipart(key, uploadId, parts);
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not finish the upload.' };
  }
  const { error } = await sb.rpc('send_chat_media', {
    p_key: key, p_type: meta.kind, p_caption: meta.caption, p_w: meta.w ?? 0, p_h: meta.h ?? 0, p_size: meta.size,
  });
  return error ? { error: error.message } : { ok: true };
}
