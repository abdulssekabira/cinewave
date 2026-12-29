import type { SignupPromo } from '@cinewave/shared';
import { esc } from '@/lib/email';

export const REMINDER_SUBJECT = 'Finish setting up your GLE Movies account';
export const REMINDER_FROM = 'GLE Movies <no-reply@glemovies.com>';
const SITE = 'https://www.glemovies.com';

/** The one-time reminder to people who signed up but never confirmed their email. */
export function reminderHtml(name: string | null, promo: SignupPromo | null): string {
  // Names are typed by strangers: use them only when they look like a name.
  const n = (name ?? '').trim();
  const hi = n && n.length <= 40 && /^[\p{L}\p{M}' -]+$/u.test(n) ? `Hi ${esc(n)},` : 'Hi,';
  const p = (html: string, size = 15) => `<p style="margin:0 0 16px;font-size:${size}px;line-height:1.6;color:#333333;">${html}</p>`;
  return `<div style="max-width:520px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;">
${p(hi)}
${p('You created a GLE Movies account, but your email was never confirmed, so you couldn’t start watching. We’ve made that step easier: you now just type a short code.')}
<ol style="margin:0 0 20px;padding-left:22px;font-size:15px;line-height:1.7;color:#333333;">
<li>Tap the button below and sign in with your email and password.</li>
<li>We’ll email you a 6-digit code.</li>
<li>Type the code and start watching.</li>
</ol>
<p style="margin:0 0 22px;"><a href="${SITE}/login" style="display:inline-block;background:#e5192e;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 24px;border-radius:8px;">Finish my account</a></p>
${promo ? p(`Your ${promo.days} days of ${esc(promo.planName)} are free and start when you confirm. No payment needed.`) : ''}
${p('Forgot your password? Tap “Forgot password?” on the sign-in page. Can’t find the code? Check Spam, or call us on +256 752 084 812.')}
${p('If you didn’t sign up, ignore this email. We won’t send another reminder.', 13)}
${p(`GLE Movies<br><a href="${SITE}" style="color:#333333;">www.glemovies.com</a>`, 13)}
</div>`;
}
