import type { Metadata } from 'next';
import { requireStaff } from '@/lib/admin';
import { AdminNav } from '@/components/admin/AdminNav';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { sb, user, isAdmin } = await requireStaff();
  const pending = isAdmin ? Number((await sb.rpc('admin_momo_pending_count')).data ?? 0) : 0;
  return (
    <div className="admin">
      <aside className="admin-side">
        <div className="admin-brand">
          {isAdmin ? 'Admin' : 'Upload films'}
          <span>{isAdmin ? 'Administrator' : 'Uploader'} · {user.email}</span>
        </div>
        <AdminNav isAdmin={isAdmin} pendingPayments={pending} />
      </aside>
      <div className="admin-main">{children}</div>
    </div>
  );
}
