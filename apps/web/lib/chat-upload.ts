'use client';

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

/** Uploads the original file in pieces (3 at a time, retried), then posts it to the chat. */
export async function postChatMedia(file: File, caption: string, onProgress: (pct: number) => void) {
  const dims = await mediaSize(file);
  const s = await startChatMedia({ name: file.name, size: file.size, type: file.type });
  if ('error' in s && s.error) throw new Error(s.error);
  const { key, uploadId, kind, partSize } = s as { key: string; uploadId: string; kind: 'image' | 'video'; partSize: number };

  const total = Math.max(1, Math.ceil(file.size / partSize));
  const queue = Array.from({ length: total }, (_, i) => i + 1);
  const etags: { n: number; etag: string }[] = [];
  const live = new Map<number, number>();
  let sent = 0;
  const report = () => onProgress(Math.min(99, ((sent + [...live.values()].reduce((a, b) => a + b, 0)) / file.size) * 100));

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
  const done = await finishChatMedia(key, uploadId, etags, { kind, caption, w: dims.w, h: dims.h, size: file.size });
  if ('error' in done && done.error) throw new Error(done.error);
  onProgress(100);
}
