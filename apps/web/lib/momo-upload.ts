'use client';

/** Makes a screenshot smaller (max 1600 px, JPEG) so it uploads fast on mobile data. */
async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== 'function') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 900_000) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return out ?? file;
  } catch { return file; }
}

/** Uploads a payment screenshot (or, for admins, a merchant QR) and returns its storage key. */
export async function uploadPicture(file: File, kind: 'proof' | 'qr', network?: string): Promise<string> {
  const blob = kind === 'proof' ? await shrink(file) : file;
  const type = blob.type || file.type || 'image/jpeg';
  const r = await fetch('/api/payments/upload-url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, kind, network }),
  });
  const j = (await r.json().catch(() => ({}))) as { key?: string; url?: string; error?: string };
  if (!r.ok || !j.key || !j.url) throw new Error(j.error ?? 'Could not upload the picture.');
  for (let attempt = 1; ; attempt++) {
    const up = await fetch(j.url, { method: 'PUT', body: blob, headers: { 'Content-Type': type } }).catch(() => null);
    if (up?.ok) return j.key;
    if (attempt >= 3) throw new Error('Could not upload the picture. Check your connection and try again.');
    await new Promise((res) => setTimeout(res, 1500 * attempt));
  }
}
