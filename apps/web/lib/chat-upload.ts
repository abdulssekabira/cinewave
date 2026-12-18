'use client';

import type { ChatMedia } from '@cinewave/shared';
import { finishChatMedia, signChatParts, startChatMedia } from '@/app/chat/media-actions';

/** Size of a picture or video, read from the file (so the chat can keep its shape). */
export function mediaSize(file: File): Promise<{ w: number | null; h: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const done = (w: number | null, h: number | null) => { URL.revokeObjectURL(url); resolve({ w, h }); };
    setTimeout(() => done(null, null), 15000);
    if (file.type.startsWith('image/')) {
      const i = new Image();
      i.onload = () => done(i.naturalWidth || null, i.naturalHeight || null);
      i.onerror = () => done(null, null);
      i.src = url;
    } else {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => done(v.videoWidth || null, v.videoHeight || null);
      v.onerror = () => done(null, null);
      v.src = url;
    }
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Uploads one original file in pieces (3 at a time, retried) and returns it ready to attach to a message. */
export async function uploadChatFile(file: File, onProgress: (pct: number) => void): Promise<ChatMedia> {
  const dims = file.type.startsWith('image/') || file.type.startsWith('video/') ? await mediaSize(file) : { w: null, h: null };
  const s = await startChatMedia({ name: file.name, size: file.size, type: file.type });
  if ('error' in s && s.error) throw new Error(s.error);
  const { key, uploadId, kind, partSize } = s as { key: string; uploadId: string; kind: ChatMedia['type']; partSize: number };

  const total = Math.max(1, Math.ceil(file.size / partSize));
  const queue = Array.from({ length: total }, (_, i) => i + 1);
  const etags: { n: number; etag: string }[] = [];
  const live = new Map<number, number>();
  let sent = 0;
  const report = () => onProgress(Math.min(99, ((sent + [...live.values()].reduce((a, b) => a + b, 0)) / Math.max(1, file.size)) * 100));

  const put = (url: string, blob: Blob, n: number) => new Promise<string>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.upload.onprogress = (e) => { live.set(n, e.loaded); report(); };
    x.onload = () => {
      const etag = x.getResponseHeader('ETag');
      if (x.status >= 200 && x.status < 300 && etag) resolve(etag); else reject(new Error(`HTTP ${x.status}`));
    };
    x.onerror = () => reject(new Error('network'));
    x.send(blob);
  });

  async function worker() {
    while (queue.length) {
      const n = queue.shift()!;
      const blob = file.slice((n - 1) * partSize, Math.min(file.size, n * partSize));
      for (let attempt = 1; ; attempt++) {
        try {
          const r = await signChatParts(key, uploadId, [n]);
          if (!r.urls) throw new Error(r.error ?? 'sign');
          const etag = await put(r.urls[0].url, blob, n);
          etags.push({ n, etag }); live.delete(n); sent += blob.size; report();
          break;
        } catch {
          live.delete(n);
          if (attempt >= 20) throw new Error('The connection kept failing. Try again.');
          await sleep(Math.min(20000, 2000 * attempt));
        }
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  const done = await finishChatMedia(key, uploadId, etags);
  if ('error' in done && done.error) throw new Error(done.error);
  onProgress(100);
  return { key, type: kind, w: dims.w, h: dims.h, size: file.size, name: file.name };
}

/** Voice note: uploads the recording to this person's voice folder. */
export async function uploadVoice(blob: Blob, seconds: number): Promise<ChatMedia> {
  const type = (blob.type || 'audio/webm').split(';')[0];
  const r = await fetch('/api/chat/voice-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type }) });
  const j = (await r.json().catch(() => ({}))) as { key?: string; url?: string; contentType?: string; error?: string };
  if (!r.ok || !j.url || !j.key) throw new Error(j.error ?? 'Could not send the voice message.');
  for (let attempt = 1; ; attempt++) {
    const up = await fetch(j.url, { method: 'PUT', body: blob, headers: { 'Content-Type': j.contentType ?? type } }).catch(() => null);
    if (up?.ok) break;
    if (attempt >= 4) throw new Error('Could not upload the voice message. Check your connection.');
    await sleep(1500 * attempt);
  }
  return { key: j.key, type: 'audio', size: blob.size, duration: Math.round(seconds) };
}
