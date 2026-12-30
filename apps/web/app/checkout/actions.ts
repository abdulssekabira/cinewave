'use server';

import { periodLabel } from '@cinewave/shared';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getUser } from '@/lib/supabase/server';
import { pesapalSandbox, startCheckout } from '@/lib/pesapal';
import { revalidatePath } from 'next/cache';
import { serverSecret } from '@/lib/server-secret';
import { esc, sendEmail } from '@/lib/email';
import { checkSignupEmail } from '@/lib/email-check';

export type CheckoutState = { error?: string };

async function origin() {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export async function checkout(_: CheckoutState, form: FormData): Promise<CheckoutState> {
  const { sb, user } = await getUser();
  if (!user) redirect('/login?next=/plans');

  const plan = String(form.get('plan') ?? '');
  const period = String(form.get('period') ?? '');
  const phone = String(form.get('phone') ?? '').replace(/[^\d+]/g, '');
  if (period !== 'week' && period !== 'month') return { error: 'Choose weekly or monthly.' };
  if (phone && !/^\+?\d{9,15}$/.test(phone)) return { error: 'Check the phone number (e.g. 0772 123456).' };

  const { data: pay, error } = await sb.rpc('create_payment', { p_plan: plan, p_period: period, p_sandbox: pesapalSandbox() });
  if (error || !pay) return { error: error?.message?.replace(/^.*?: /, '') ?? 'Could not start the payment.' };

  const { data: p } = await sb.from('plans').select('name').eq('id', plan).maybeSingle();
  const { data: prof } = await sb.from('profiles').select('display_name').eq('id', user.id).maybeSingle();

  let url: string;
  try {
    url = await startCheckout(sb, await origin(), {
      merchant_ref: pay.merchant_ref,
      amount: pay.amount,
      currency: pay.currency,
      description: `GLE Movies ${p?.name ?? plan} – ${period === 'week' ? '1 week' : (pay.months ?? 1) === 1 ? '1 month' : periodLabel(pay.months) === 'year' ? '1 year' : periodLabel(pay.months)}`,
    }, {
      email: user.email!,
      phone: phone ? (phone.startsWith('0') ? `+256${phone.slice(1)}` : phone) : undefined,
      name: prof?.display_name ?? undefined,
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not reach the payment service. Try again.' };
  }
  redirect(url);
}

// ------------------------------------------------------------ account email check before paying

const EMAIL_ERRORS: Record<string, string> = {
  sign_in: 'Sign in first.',
  staff: 'Staff accounts can’t change their email here.',
  invalid: 'That email doesn’t look right. Check it and try again.',
  too_many: 'Too many tries. Wait an hour, or contact us for help.',
  wrong_password: 'That password is wrong. Try again, or contact us if you forgot it.',
  taken: 'Another GLE Movies account already uses that email.',
};

/** Fixes a mistyped account email. The password proves it's the owner; no code is needed. */
export async function changeAccountEmail(newEmail: string, password: string): Promise<{ error?: string; email?: string }> {
  const { sb, user } = await getUser();
  if (!user) return { error: 'Sign in first.' };
  const email = String(newEmail).trim().toLowerCase();
  if (email === user.email?.toLowerCase()) return { email };
  const issue = await checkSignupEmail(email);
  if (issue) return { error: issue };
  const s = serverSecret();
  if (!s) return { error: 'Could not change it right now. Please contact us.' };
  const { data, error } = await sb.rpc('change_my_email', { s, p_email: email, p_password: String(password) });
  if (error || data !== 'ok') return { error: EMAIL_ERRORS[String(data)] ?? 'Could not change it. Try again.' };

  // Tell the old address, without showing the new one: it may belong to a stranger.
  if (user.email) {
    await sendEmail(user.email, 'Your GLE Movies email was changed', `
      <div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#333">
        <p>The email on a GLE Movies account that used this address was just changed.</p>
        <p>If you did this, there’s nothing to do. If you didn’t, contact us on <b>+256 752 084 812</b>.</p>
        <p>GLE Movies<br>www.glemovies.com</p>
      </div>`, { from: 'GLE Movies <no-reply@glemovies.com>' });
  }
  revalidatePath('/account');
  return { email };
}

// ------------------------------------------------------------ mobile money merchant code

export type MomoResult = { error?: string; ok?: boolean; activeUntil?: string | null };

/** The viewer paid the merchant code and sends the screenshot (already uploaded) and transaction ID. */
export async function submitMomo(input: { plan: string; network: string; txn: string; phone: string; proofKey: string }): Promise<MomoResult> {
  const { sb, user } = await getUser();
  if (!user) return { error: 'Sign in first.' };
  const { data: pay, error } = await sb.rpc('submit_momo_payment', {
    p_plan: input.plan, p_network: input.network, p_txn: input.txn, p_phone: input.phone || null, p_proof: input.proofKey,
  });
  if (error || !pay) return { error: error?.message?.replace(/^.*?: /, '') ?? 'Could not send. Try again.' };

  // email alert to GLE Movies (once)
  try {
    const { data: fresh } = await sb.rpc('momo_mark_alerted', { p_id: pay.id });
    const secret = serverSecret();
    if (fresh && secret) {
      const { data: to } = await sb.rpc('server_kv_get', { s: secret, k: 'momo_alert_email' });
      const [{ data: p }, { data: prof }] = await Promise.all([
        sb.from('plans').select('name').eq('id', input.plan).maybeSingle(),
        sb.from('profiles').select('username, display_name').eq('id', user.id).maybeSingle(),
      ]);
      const net = input.network === 'mtn' ? 'MTN' : 'Airtel';
      const amount = `${pay.currency} ${Number(pay.amount).toLocaleString('en-US')}`;
      const site = await origin();
      if (to) {
        await sendEmail(String(to), `New ${net} payment: ${p?.name ?? input.plan} · ${amount}`, `
          <div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">
            <h2 style="margin:0 0 10px">New ${net} payment to check</h2>
            <p>${pay.temp_sub_id ? 'The plan is <b>already active</b> for the customer. Reject it if the money didn’t arrive.' : 'The plan is <b>not active yet</b> (this account had a rejected payment). It starts when you confirm.'}</p>
            <p><b>${esc(p?.name ?? input.plan)}</b> · ${esc(amount)}</p>
            <p>Transaction ID: <b>${esc(pay.confirmation_code)}</b><br>
            Paid from: ${esc(pay.payer_phone ?? 'not given')}<br>
            Account: ${esc(prof?.username ?? prof?.display_name ?? '')} (${esc(user.email ?? '')})</p>
            <p>Check the SMS on the merchant SIM for this transaction ID and amount, then confirm or reject:</p>
            <p><a href="${site}/admin/payments" style="background:#e5192e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open payments</a></p>
          </div>`);
      }
    }
  } catch { /* the bell notification still shows it */ }

  revalidatePath('/account');
  let activeUntil: string | null = null;
  if (pay.temp_sub_id) {
    const { data: s } = await sb.from('subscriptions').select('current_period_end').eq('id', pay.temp_sub_id).maybeSingle();
    activeUntil = s?.current_period_end ?? null;
  }
  return { ok: true, activeUntil };
}
