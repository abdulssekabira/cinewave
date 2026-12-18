import * as FS from 'expo-file-system/legacy';
import type { ChatMedia } from '@cinewave/shared';
import { authHeaders, SITE } from './api';

async function linkFor(path: 'voice-url' | 'upload-url', body: object) {
  const h = await authHeaders();
  const r = await fetch(`${SITE}/api/chat/${path}`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as { key?: string; url?: string; contentType?: string; error?: string };
  if (!r.ok || !j.key || !j.url) throw new Error(j.error ?? 'Could not start the upload.');
  return j as { key: string; url: string; contentType?: string };
}

/** Sends a file from the phone straight to storage (no size limit from the app). */
async function put(url: string, uri: string, type: string, onProgress?: (pct: number) => void) {
  for (let attempt = 1; ; attempt++) {
    try {
      const task = FS.createUploadTask(url, uri, {
        httpMethod: 'PUT',
        uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
        headers: { 'Content-Type': type },
      }, (p) => onProgress?.(p.totalBytesExpectedToSend ? (p.totalBytesSent / p.totalBytesExpectedToSend) * 100 : 0));
      const res = await task.uploadAsync();
      if (res && res.status >= 200 && res.status < 300) return;
      throw new Error(`HTTP ${res?.status}`);
    } catch (e) {
      if (attempt >= 3) throw new Error('Upload failed. Check your connection and try again.');
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

export async function uploadVoiceNote(uri: string, seconds: number): Promise<ChatMedia> {
  const type = /\.(3gp)$/i.test(uri) ? 'audio/3gpp' : /\.(aac)$/i.test(uri) ? 'audio/aac' : 'audio/mp4';
  const l = await linkFor('voice-url', { type });
  await put(l.url, uri, l.contentType ?? type);
  const info = await FS.getInfoAsync(uri).catch(() => null);
  return { key: l.key, type: 'audio', size: info && 'size' in info ? info.size ?? null : null, duration: Math.round(seconds) };
}

/** GLE Movies (admin) posting a picture, video or any file from the phone. */
export async function uploadAdminFile(
  f: { uri: string; name: string; type: string; w?: number | null; h?: number | null; size?: number | null; duration?: number | null },
  onProgress: (pct: number) => void,
): Promise<ChatMedia> {
  const l = await linkFor('upload-url', { name: f.name });
  await put(l.url, f.uri, f.type || 'application/octet-stream', onProgress);
  const kind: ChatMedia['type'] = /^image\//.test(f.type) ? 'image' : /^video\/(mp4|quicktime|webm)/.test(f.type) ? 'video' : /^audio\//.test(f.type) ? 'audio' : 'file';
  return { key: l.key, type: kind, w: f.w ?? null, h: f.h ?? null, size: f.size ?? null, name: f.name, duration: f.duration ? Math.round(f.duration) : null };
}
