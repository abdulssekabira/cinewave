/**
 * Sends an email through Resend when RESEND_API_KEY is set in the Cloudflare Worker settings.
 * Without the key nothing is sent (the admin bell still shows the alert).
 */
export async function sendEmail(to: string, subject: string, html: string, opts: { from?: string; idempotencyKey?: string } = {}): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(opts.idempotencyKey && { 'Idempotency-Key': opts.idempotencyKey }) },
      body: JSON.stringify({ from: opts.from || process.env.RESEND_FROM || 'GLE Movies <payments@glemovies.com>', to: [to], subject, html }),
    });
    if (!r.ok) console.error('email failed', r.status, await r.text().catch(() => ''));
    return r.ok;
  } catch (e) {
    console.error('email failed', e);
    return false;
  }
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
