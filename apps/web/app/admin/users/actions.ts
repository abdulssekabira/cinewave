'use server';

import { revalidatePath } from 'next/cache';
import { getSignupPromo } from '@cinewave/shared';
import { requireAdmin } from '@/lib/admin';
import { sendEmail } from '@/lib/email';
import { REMINDER_FROM, REMINDER_SUBJECT, reminderHtml } from '@/lib/reminder-email';

/** Give a user a free plan for N days (testers, partners, competition winners). */
export async function grantComplimentary(userId: string, form: FormData) {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return;
  const plan = String(form.get('plan'));
  const days = Number(form.get('days'));
  if (!['standard', 'premium', 'gold'].includes(plan) || ![7, 30, 90, 365].includes(days)) return;
  await sb.from('subscriptions').insert({
    user_id: userId,
    plan_id: plan,
    status: 'active',
    provider: 'manual',
    provider_ref: `comp-${userId}-${Date.now()}`,
    current_period_end: new Date(Date.now() + days * 864e5).toISOString(),
  });
  revalidatePath('/admin/users');
}

export async function endComplimentary(subscriptionId: string) {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return;
  await sb
    .from('subscriptions')
    .update({ status: 'canceled', current_period_end: new Date().toISOString() })
    .eq('id', subscriptionId)
    .eq('provider', 'manual');
  revalidatePath('/admin/users');
}

/**
 * Uploader (database role "editor"): can add films and series, upload videos,
 * and manage VJs, genres and home rows. Can't see users, plans, payments,
 * partners or change rights.
 */
export async function setUploader(userId: string, on: boolean) {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return;
  if (on) await sb.from('user_roles').upsert({ user_id: userId, role: 'editor' }, { onConflict: 'user_id,role', ignoreDuplicates: true });
  else await sb.from('user_roles').delete().eq('user_id', userId).eq('role', 'editor');
  revalidatePath('/admin/users');
}

export type ReminderState = { error?: string; message?: string };

/** Sends the reminder to the admin only, to see how it looks and where it lands. */
export async function sendReminderTest(): Promise<ReminderState> {
  const { sb, user, isAdmin } = await requireAdmin();
  if (!isAdmin || !user.email) return { error: 'Only administrators can do this.' };
  const { data: me } = await sb.from('profiles').select('display_name').eq('id', user.id).maybeSingle();
  const promo = await getSignupPromo(sb).catch(() => null);
  const ok = await sendEmail(user.email, REMINDER_SUBJECT, reminderHtml(me?.display_name ?? null, promo), { from: REMINDER_FROM });
  return ok ? { message: `Test sent to ${user.email}. Check whether it is in Inbox or Spam.` } : { error: 'The test could not be sent. Check the email key in the Cloudflare Worker settings.' };
}

/** Sends the reminder to everyone who never confirmed and hasn't had it yet. */
export async function sendReminders(): Promise<ReminderState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only administrators can do this.' };
  const { data, error } = await sb.rpc('admin_reminder_list');
  if (error) return { error: error.message };
  const promo = await getSignupPromo(sb).catch(() => null);
  let sent = 0;
  let failed = 0;
  for (const u of (data ?? []) as { id: string; email: string; display_name: string | null }[]) {
    const { data: mine } = await sb.rpc('admin_reminder_claim', { p_id: u.id });
    if (!mine) continue;
    const ok = await sendEmail(u.email, REMINDER_SUBJECT, reminderHtml(u.display_name, promo), {
      from: REMINDER_FROM, idempotencyKey: `confirm-reminder-${u.id}`,
    });
    await sb.rpc('admin_reminder_done', { p_id: u.id, ok });
    if (ok) sent++; else failed++;
    // Something is wrong with sending itself: stop instead of failing for everyone.
    if (failed >= 3 && sent === 0) break;
    await new Promise((r) => setTimeout(r, 600));
  }
  revalidatePath('/admin/users');
  if (failed) return { error: `${sent} sent, ${failed} failed. Those who failed stay on the list, so you can try again.` };
  return { message: `Done: ${sent} ${sent === 1 ? 'reminder' : 'reminders'} sent.` };
}

/** Sends the reminder to one person, from the button on their row. Once per person, like the button for everyone. */
export async function sendReminderTo(userId: string): Promise<ReminderState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only administrators can do this.' };
  const { data, error } = await sb.rpc('admin_unconfirmed');
  if (error) return { error: error.message };
  const u = ((data ?? []) as { id: string; email: string; display_name: string | null }[]).find((x) => x.id === userId);
  if (!u) return { message: 'Already confirmed' };
  const { data: mine } = await sb.rpc('admin_reminder_claim', { p_id: u.id });
  if (!mine) return { error: 'Already reminded, or being sent right now.' };
  const promo = await getSignupPromo(sb).catch(() => null);
  const ok = await sendEmail(u.email, REMINDER_SUBJECT, reminderHtml(u.display_name, promo), {
    from: REMINDER_FROM, idempotencyKey: `confirm-reminder-${u.id}`,
  });
  await sb.rpc('admin_reminder_done', { p_id: u.id, ok });
  revalidatePath('/admin/users');
  return ok ? { message: 'Reminder sent' } : { error: 'Could not be sent. Try again.' };
}
