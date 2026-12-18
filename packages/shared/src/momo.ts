import type { SupabaseClient } from '@supabase/supabase-js';

/** Mobile money merchant code payments (Airtel now, MTN later). */
export type MomoNetwork = 'airtel' | 'mtn';
export const MOMO_NETWORKS: MomoNetwork[] = ['airtel', 'mtn'];
export const MOMO_LABEL: Record<MomoNetwork, string> = { airtel: 'Airtel Money', mtn: 'MTN MoMo' };
export const MOMO_COLOR: Record<MomoNetwork, { bg: string; fg: string }> = {
  airtel: { bg: '#e40000', fg: '#fff' },
  mtn: { bg: '#ffcb05', fg: '#111' },
};
export const MOMO_DEFAULT_STEPS: Record<MomoNetwork, string> = {
  airtel: 'Dial *185# (Airtel Money) or open the My Airtel app, choose to pay a merchant, enter the merchant code and the exact amount, then confirm with your PIN.',
  mtn: 'Dial *165# (MTN MoMo) or open the MoMo app, choose to pay a merchant, enter the merchant code and the exact amount, then confirm with your PIN.',
};

export interface MomoOption { network: MomoNetwork; code: string; name: string; steps: string; hasQr: boolean }
export interface MomoSettings { options: MomoOption[]; waitMinutes: number }

export async function getMomoSettings(sb: SupabaseClient): Promise<MomoSettings> {
  const { data } = await sb.from('site_settings').select('key, value').like('key', 'momo_%');
  const v = (k: string) => ((data ?? []) as { key: string; value: string | null }[]).find((r) => r.key === k)?.value ?? '';
  const options = MOMO_NETWORKS
    .filter((n) => v(`momo_${n}_on`) === 'true' && v(`momo_${n}_code`))
    .map((n) => ({ network: n, code: v(`momo_${n}_code`), name: v(`momo_${n}_name`), steps: v(`momo_${n}_steps`) || MOMO_DEFAULT_STEPS[n], hasQr: Boolean(v(`momo_${n}_qr_key`)) }));
  const wait = Number(v('momo_wait_minutes'));
  return { options, waitMinutes: Number.isFinite(wait) && v('momo_wait_minutes') !== '' ? wait : 90 };
}

export interface MomoPayment {
  id: string;
  plan_id: string;
  amount: number;
  currency: string;
  network: MomoNetwork;
  confirmation_code: string;
  status: 'pending' | 'completed' | 'failed';
  reject_reason: string | null;
  created_at: string;
}

/** This person's latest mobile money payment (to show its status). */
export async function myLatestMomo(sb: SupabaseClient): Promise<MomoPayment | null> {
  const { data } = await sb.from('payments')
    .select('id, plan_id, amount, currency, network, confirmation_code, status, reject_reason, created_at')
    .not('network', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return (data as MomoPayment | null) ?? null;
}

export const waitText = (min: number) => (min <= 120 ? `${min} minutes` : min % 60 === 0 ? `${min / 60} hours` : `${Math.floor(min / 60)} h ${min % 60} min`);
