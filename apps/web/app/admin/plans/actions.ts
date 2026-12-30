'use server';

import { putObject } from '@/lib/r2';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { serverSecret } from '@/lib/server-secret';

export type FormState = { error?: string; message?: string };

const QUALITIES = ['480p', '720p', '1080p'];
const t = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

/** Whole shillings: "10,000" → 10000. Empty → null. */
function money(f: FormData, k: string, label: string): { value: number | null } | { error: string } {
  const raw = t(f, k).replace(/[,\s]/g, '').replace(/^UGX/i, '');
  if (!raw) return { value: null };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 10_000_000) return { error: `${label} must be a whole number of shillings.` };
  return { value: n };
}

export async function savePlan(_: FormState, form: FormData): Promise<FormState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only administrators can change plans.' };

  const id = t(form, 'id');
  const name = t(form, 'name');
  if (!name) return { error: 'Give the plan a name.' };

  const quality = t(form, 'max_quality');
  if (!QUALITIES.includes(quality)) return { error: 'Choose a video quality.' };
  const devRaw = t(form, 'max_devices');
  const devices = devRaw ? Number(devRaw) : null;
  if (devices !== null && (!Number.isInteger(devices) || devices < 1 || devices > 20)) {
    return { error: 'Devices allowed must be between 1 and 20, or empty for no limit.' };
  }

  const patch: Record<string, unknown> = {
    name,
    description: t(form, 'description') || null,
    features: t(form, 'features').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8),
    shows_ads: form.get('shows_ads') === 'on',
    max_quality: quality,
    max_devices: devices,
    downloads_allowed: form.get('downloads_allowed') === 'on',
  };

  if (id !== 'free') {
    const monthly = money(form, 'price', 'Price');
    const weekly = money(form, 'weekly_price', 'Weekly price');
    for (const m of [monthly, weekly]) if ('error' in m) return { error: m.error };
    const mVal = (monthly as { value: number | null }).value;
    const wVal = (weekly as { value: number | null }).value;
    if (!mVal && !wVal) return { error: 'Set at least a price or a weekly price.' };
    patch.price_cents = mVal ?? 0;
    const months = Number(t(form, 'period_months') || 1);
    if (![1, 2, 3, 6, 12].includes(months)) return { error: 'Choose how many months the price buys.' };
    patch.period_months = months;
    patch.weekly_price_cents = wVal || null;
    patch.active = form.get('active') === 'on';
  }

  const { error } = await sb.from('plans').update(patch).eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/admin/plans');
  revalidatePath('/plans');
  return { message: 'Saved. The Plans page shows the new details now.' };
}

/** The Android app link shown on glemovies.com/app. */
export async function saveAppSettings(_: FormState, form: FormData): Promise<FormState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only the owner can change this.' };
  const url = t(form, 'android_apk_url');
  if (url && !/^https:\/\/\S+$/i.test(url)) return { error: 'The download link must start with https://' };
  const version = t(form, 'android_version').slice(0, 20);

  // Expo's build links stop working after a few weeks, so keep our own copy of
  // the app in GLE storage and send viewers there (glemovies.com/app/download).
  let apkKey: string | null = null;
  const { data: prev } = await sb.from('site_settings').select('key, value').in('key', ['android_apk_url', 'android_apk_key']);
  const old = (k: string) => prev?.find((r) => r.key === k)?.value ?? null;
  if (url && url === old('android_apk_url') && old('android_apk_key')) {
    apkKey = old('android_apk_key');
  } else if (url) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) {
        return { error: res.status === 404 || res.status === 403
          ? 'That Expo link has expired or is wrong. Make a new build in Expo and paste its new link.'
          : `Couldn’t download the app from that link (${res.status}).` };
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength < 1_000_000) return { error: 'That link doesn’t look like the app file (too small). Paste the .apk link from the Expo build.' };
      apkKey = `app/GLE-Movies-${(version || 'latest').replace(/[^\w.-]/g, '')}-${Date.now()}.apk`;
      await putObject(apkKey, buf, 'application/vnd.android.package-archive');
    } catch (e) {
      return { error: `Couldn’t copy the app to GLE storage: ${e instanceof Error ? e.message : 'unknown error'}` };
    }
  }

  const rows = [
    { key: 'android_apk_url', value: url || null },
    { key: 'android_apk_key', value: apkKey },
    { key: 'android_version', value: version || null },
    { key: 'android_note', value: t(form, 'android_note').slice(0, 200) || null },
  ].map((r) => ({ ...r, updated_at: new Date().toISOString() }));
  const { error } = await sb.from('site_settings').upsert(rows, { onConflict: 'key' });
  if (error) return { error: error.message };
  revalidatePath('/app');
  revalidatePath('/admin/plans');
  return { message: apkKey ? 'Saved. The app is stored on GLE storage, so the download link keeps working.' : 'Saved.' };
}

/** Invite-friends reward: how many friends, how many days, how many times per account. */
export async function saveReferralSettings(_: FormState, form: FormData): Promise<FormState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only the owner can change this.' };
  const n = (k: string, min: number, max: number) => {
    const v = Number(t(form, k));
    return Number.isInteger(v) && v >= min && v <= max ? v : null;
  };
  const needed = n('referral_needed', 1, 50);
  const days = n('referral_days', 1, 365);
  const times = n('referral_max_rewards', 0, 100);
  if (needed === null || days === null || times === null) return { error: 'Use whole numbers: friends 1–50, days 1–365, times 0–100.' };
  const now = new Date().toISOString();
  const { error } = await sb.from('site_settings').upsert([
    { key: 'referral_needed', value: String(needed), updated_at: now },
    { key: 'referral_days', value: String(days), updated_at: now },
    { key: 'referral_max_rewards', value: String(times), updated_at: now },
    { key: 'referral_cap_days', value: String(Math.max(days, 90)), updated_at: now },
  ], { onConflict: 'key' });
  if (error) return { error: error.message };
  revalidatePath('/admin/plans');
  revalidatePath('/account');
  return { message: 'Saved. New sign-ups follow these rules.' };
}

/** Free for now: everyone signed in can watch until payments start. */
export async function saveOpenAccess(_: FormState, form: FormData): Promise<FormState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only the owner can change this.' };
  const on = form.get('open_access') === 'on';
  const { error } = await sb.from('site_settings')
    .upsert({ key: 'open_access_plan', value: on ? 'standard' : '', updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) return { error: error.message };
  revalidatePath('/', 'layout');
  return { message: on ? 'Saved. Everyone signed in can watch for free.' : 'Saved. Viewers now need to pay for a plan to watch.' };
}

/** Welcome promotion: a free plan for every new account. */
export async function savePromoSettings(_: FormState, form: FormData): Promise<FormState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only the owner can change this.' };
  const on = form.get('signup_promo_on') === 'on';
  const plan = t(form, 'signup_promo_plan');
  const days = Number(t(form, 'signup_promo_days'));
  if (!Number.isInteger(days) || days < 1 || days > 365) return { error: 'Days must be a whole number from 1 to 365.' };
  const devices = Number(t(form, 'signup_promo_devices'));
  if (!Number.isInteger(devices) || devices < 1 || devices > 20) return { error: 'Devices must be a whole number from 1 to 20.' };
  const { data: p } = await sb.from('plans').select('id').eq('id', plan).maybeSingle();
  if (!p || plan === 'free') return { error: 'Choose a paid plan.' };
  const now = new Date().toISOString();
  const { error } = await sb.from('site_settings').upsert([
    { key: 'signup_promo_on', value: on ? '1' : '0', updated_at: now },
    { key: 'signup_promo_plan', value: plan, updated_at: now },
    { key: 'signup_promo_days', value: String(days), updated_at: now },
    { key: 'signup_promo_devices', value: String(devices), updated_at: now },
  ], { onConflict: 'key' });
  if (error) return { error: error.message };
  revalidatePath('/admin/plans');
  revalidatePath('/login');
  return { message: on ? `Saved. Every new account gets ${days} days free on up to ${devices} devices.` : 'Saved. The welcome offer is off.' };
}

/** Business contact details shown on the Terms, Privacy, Refunds, Copyright and Contact pages. */
export async function saveContactSettings(_: FormState, form: FormData): Promise<FormState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only the owner can change this.' };
  const email = t(form, 'contact_email').slice(0, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'That email address doesn’t look right.' };
  const now = new Date().toISOString();
  const { error } = await sb.from('site_settings').upsert([
    { key: 'contact_email', value: email || null, updated_at: now },
    { key: 'contact_phone', value: t(form, 'contact_phone').slice(0, 40) || null, updated_at: now },
    { key: 'contact_whatsapp', value: t(form, 'contact_whatsapp').slice(0, 40) || null, updated_at: now },
  ], { onConflict: 'key' });
  if (error) return { error: error.message };
  for (const path of ['/terms', '/privacy', '/refunds', '/copyright', '/contact', '/admin/plans']) revalidatePath(path);
  return { message: 'Saved. The policy and contact pages now show these details.' };
}

/** Mobile money merchant codes (Airtel, MTN), their QR pictures, the wait time and the alert email. */
export async function saveMomoSettings(_: FormState, form: FormData): Promise<FormState> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only the owner can change this.' };
  const now = new Date().toISOString();
  const rows: { key: string; value: string | null; updated_at: string }[] = [];
  for (const n of ['airtel', 'mtn'] as const) {
    const on = form.get(`${n}_on`) === 'on';
    const code = t(form, `${n}_code`).replace(/\s+/g, '').slice(0, 30);
    if (on && !code) return { error: `Type the ${n === 'mtn' ? 'MTN' : 'Airtel'} merchant code, or switch it off.` };
    if (code && !/^[A-Za-z0-9*#-]{3,30}$/.test(code)) return { error: 'The merchant code should be numbers (and letters) only.' };
    const qr = t(form, `${n}_qr_key`);
    if (qr && !new RegExp(`^momo/qr/${n}-[A-Za-z0-9._-]+$`).test(qr)) return { error: 'Upload the QR picture again.' };
    rows.push(
      { key: `momo_${n}_on`, value: on ? 'true' : 'false', updated_at: now },
      { key: `momo_${n}_code`, value: code || null, updated_at: now },
      { key: `momo_${n}_name`, value: t(form, `${n}_name`).slice(0, 80) || null, updated_at: now },
      { key: `momo_${n}_steps`, value: t(form, `${n}_steps`).slice(0, 600) || null, updated_at: now },
    );
    if (form.get(`${n}_qr_remove`) === 'on') rows.push({ key: `momo_${n}_qr_key`, value: null, updated_at: now });
    else if (qr) rows.push({ key: `momo_${n}_qr_key`, value: qr, updated_at: now });
  }
  rows.push({ key: 'momo_instant', value: form.get('instant') === 'on' ? 'true' : 'false', updated_at: now });
  const { error } = await sb.from('site_settings').upsert(rows, { onConflict: 'key' });
  if (error) return { error: error.message };

  const email = t(form, 'alert_email').slice(0, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'The alert email doesn’t look right.' };
  const secret = serverSecret();
  if (secret) {
    const { error: e2 } = await sb.rpc('server_kv_set', { s: secret, k: 'momo_alert_email', v: email });
    if (e2) return { error: e2.message };
  }
  revalidatePath('/admin/plans');
  revalidatePath('/plans');
  return { message: 'Saved. People now see these payment options when they choose a plan.' };
}
