'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';

export async function reviewMomo(id: string, ok: boolean, reason?: string): Promise<{ error?: string; status?: string }> {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: 'Only the owner can do this.' };
  const { data, error } = await sb.rpc('admin_review_momo', { p_id: id, p_ok: ok, p_reason: reason ?? null });
  if (error) return { error: error.message };
  revalidatePath('/admin/payments');
  revalidatePath('/admin', 'layout');
  return { status: String(data) };
}
