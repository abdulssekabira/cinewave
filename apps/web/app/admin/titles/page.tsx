import Link from 'next/link';
import { PLAN_LABEL } from '@cinewave/shared';
import { availability, requireStaff, type AdminTitle, type RightsRow } from '@/lib/admin';
import { allowDownloadsEverywhere } from './actions';
import { FilmList, type FilmRow } from './FilmList';

type Props = { searchParams: Promise<{ q?: string; status?: string; vj?: string; kind?: string; deleted?: string; downloads?: string }> };

export default async function AdminTitles({ searchParams }: Props) {
  const { sb, isAdmin } = await requireStaff();
  const sp = await searchParams;
  // Every film, newest upload first; searching and filtering happen instantly on the phone.
  const [{ data }, { data: rightsData }, { data: vjData }] = await Promise.all([
    sb.from('titles')
      .select('id, slug, title, status, required_plan, poster_url, release_year, is_featured, updated_at, created_at, kind, vj_id')
      .order('created_at', { ascending: false }),
    sb.from('rights').select('*'),
    sb.from('vjs').select('id, name').order('sort_order', { ascending: true }),
  ]);

  const titles = (data ?? []) as (AdminTitle & { created_at: string; kind: 'movie' | 'series'; vj_id: string | null })[];
  const rights = (rightsData ?? []) as RightsRow[];
  const vjs = (vjData ?? []) as { id: string; name: string }[];
  const vjName = new Map(vjs.map((v) => [v.id, v.name]));

  const rows: FilmRow[] = titles.map((t) => {
    const av = availability(t, rights.filter((r) => r.title_id === t.id));
    return {
      id: t.id, slug: t.slug, title: t.title, status: t.status, poster: t.poster_url,
      year: t.release_year, featured: t.is_featured, kind: t.kind ?? 'movie',
      vjId: t.vj_id, vj: t.vj_id ? vjName.get(t.vj_id) ?? null : null,
      plan: PLAN_LABEL[t.required_plan], added: t.created_at, avLabel: av.label, avTone: av.tone,
    };
  });

  return (
    <>
      <div className="a-head">
        <h1>Films</h1>
        <div className="a-row">
          {isAdmin && (
            <form action={allowDownloadsEverywhere}>
              <button className="btn btn-gray btn-small" title="Turn on offline downloads for every film and series">Allow downloads on all</button>
            </form>
          )}
          <Link href="/admin/titles/new" className="btn btn-accent btn-small">+ Add film</Link>
        </div>
      </div>

      {sp.deleted && <div className="form-msg ok" role="status">Film deleted.</div>}
      {sp.downloads && <div className="form-msg ok" role="status">Offline downloads are now allowed on every film and series.</div>}

      <FilmList rows={rows} vjs={vjs} initial={{ q: sp.q ?? '', status: sp.status ?? '', vj: sp.vj ?? '', kind: sp.kind ?? '' }} />
    </>
  );
}
