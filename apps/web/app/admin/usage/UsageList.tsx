'use client';

import Link from 'next/link';
import { useMemo, useState, useTransition } from 'react';
import { removeTitle } from '../titles/actions';

export type UsageRow = {
  id: string; title: string; slug: string; kind: string; poster_url: string | null; status: string; created_at: string;
  size_bytes: number; files: number; viewers_all: number; viewers_30d: number; downloads_all: number; last_watched: string | null;
};

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const ago = (iso: string | null) => {
  if (!iso) return 'Never';
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  return d === 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`;
};

type Show = 'never' | 'idle30' | 'few' | 'all';

export function UsageList({ rows }: { rows: UsageRow[] }) {
  const [show, setShow] = useState<Show>('never');
  const [includeNew, setIncludeNew] = useState(false);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const list = useMemo(() => {
    const old = (r: UsageRow) => includeNew || Date.now() - new Date(r.created_at).getTime() > 14 * 864e5;
    return rows
      .filter((r) => !gone.has(r.id) && old(r))
      .filter((r) => show === 'all' ? true
        : show === 'never' ? Number(r.viewers_all) === 0
        : show === 'idle30' ? Number(r.viewers_30d) === 0
        : Number(r.viewers_all) <= 2)
      .sort((a, b) => Number(a.viewers_30d) - Number(b.viewers_30d) || Number(a.viewers_all) - Number(b.viewers_all) || Number(b.size_bytes) - Number(a.size_bytes));
  }, [rows, show, includeNew, gone]);

  const total = list.reduce((n, r) => n + Number(r.size_bytes), 0);

  function del(r: UsageRow) {
    if (!confirm(`Delete “${r.title}” and its ${r.files} video file${r.files === 1 ? '' : 's'} (${gb(Number(r.size_bytes))})? This can’t be undone.`)) return;
    start(async () => {
      const res = await removeTitle(r.id);
      if (res.error) setMsg(res.error);
      else { setGone((s) => new Set(s).add(r.id)); setMsg(`Deleted “${r.title}”. Freed ${gb(Number(r.size_bytes))}.`); }
    });
  }

  return (
    <>
      <div className="a-filters">
        <select className="select" value={show} onChange={(e) => setShow(e.target.value as Show)} aria-label="Show">
          <option value="never">Never watched</option>
          <option value="idle30">Not watched in the last 30 days</option>
          <option value="few">Watched by 2 people or fewer</option>
          <option value="all">All films (least watched first)</option>
        </select>
        <label className="a-muted" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" checked={includeNew} onChange={(e) => setIncludeNew(e.target.checked)} /> Include films added in the last 14 days
        </label>
      </div>
      <p style={{ margin: '6px 0 12px' }}><b>{list.length}</b> titles · <b>{gb(total)}</b> of storage</p>
      {msg && <div className="form-msg ok" role="status" onClick={() => setMsg(null)}>{msg}</div>}

      <div className="a-table-wrap">
        <table className="a-table">
          <thead><tr><th>Film</th><th>Viewers (30 days / ever)</th><th>Last watched</th><th>Storage</th><th /></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/admin/titles/${r.id}`} className="a-film">
                    <span className="a-thumb">{r.poster_url && <img src={r.poster_url} alt="" loading="lazy" />}</span>
                    <span>
                      <b>{r.title}</b>
                      <small>{[r.kind === 'series' ? 'Series' : 'Movie', r.status !== 'published' ? r.status : null, `added ${ago(r.created_at).toLowerCase()}`].filter(Boolean).join(' · ')}</small>
                    </span>
                  </Link>
                </td>
                <td><b>{r.viewers_30d}</b> / {r.viewers_all}{Number(r.downloads_all) > 0 && <small className="a-muted"> · {r.downloads_all} downloaded</small>}</td>
                <td className="a-muted">{ago(r.last_watched)}</td>
                <td>{Number(r.size_bytes) ? gb(Number(r.size_bytes)) : '—'}</td>
                <td><button type="button" className="btn btn-gray btn-small" disabled={pending} onClick={() => del(r)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length && <p className="a-muted">Nothing here — every film in this list is being watched.</p>}
    </>
  );
}
