import type { Metadata } from 'next';
import { requireAdmin } from '@/lib/admin';
import { UsageList, type UsageRow } from './UsageList';

export const metadata: Metadata = { title: 'Unwatched' };

export default async function UsagePage() {
  const { sb } = await requireAdmin();
  const { data, error } = await sb.rpc('admin_title_usage');
  const rows = (data ?? []) as UsageRow[];
  return (
    <>
      <h1 className="a-title">Unwatched films</h1>
      <p className="a-muted" style={{ marginTop: -6 }}>
        Films and series nobody (or hardly anybody) watches, with the storage they use. A “viewer” is a different person
        who watched more than a minute. Films added in the last 14 days are hidden by default — give them time.
        Cloudflare storage costs about $1.50 a month per 100 GB.
      </p>
      {error ? <div className="form-msg error">{error.message}</div> : <UsageList rows={rows} />}
    </>
  );
}
