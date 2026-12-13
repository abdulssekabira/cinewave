'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

export type FilmRow = {
  id: string; slug: string; title: string; status: string; poster: string | null;
  year: number | null; featured: boolean; kind: 'movie' | 'series';
  vjId: string | null; vj: string | null; plan: string; added: string; avLabel: string; avTone: string;
};

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
// Sounds-alike spelling (insidious / incidious, fast / farst): drop vowels and double letters, c→s/k
const sound = (s: string) => norm(s).replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/ph/g, 'f').replace(/[aeiouhwy]/g, '').replace(/(.)\1+/g, '$1');

/** How well a film matches what's typed (0 = no match). */
function score(row: FilmRow, q: string) {
  const t = norm(row.title);
  const n = norm(q);
  if (!n) return 1;
  if (t.startsWith(n)) return 100;
  if (t.split(' ').some((w) => w.startsWith(n))) return 80;
  if (t.includes(n)) return 60;
  const words = n.split(' ');
  if (words.every((w) => t.includes(w))) return 50;
  if (row.vj && norm(row.vj).includes(n)) return 40;
  if (String(row.year ?? '') === n) return 35;
  const s = sound(q);
  if (s.length >= 3 && sound(row.title).includes(s)) return 30;
  return 0;
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function FilmList({ rows, vjs, initial }: { rows: FilmRow[]; vjs: { id: string; name: string }[]; initial: { q: string; status: string; vj: string; kind: string } }) {
  const router = useRouter();
  const [q, setQ] = useState(initial.q);
  const [status, setStatus] = useState(initial.status);
  const [vj, setVj] = useState(initial.vj);
  const [kind, setKind] = useState(initial.kind);
  const [focus, setFocus] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLInputElement>(null);

  // Keep the filters in the address, so Back from a film returns to the same list.
  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams();
      if (q.trim()) p.set('q', q.trim());
      if (status) p.set('status', status);
      if (vj) p.set('vj', vj);
      if (kind) p.set('kind', kind);
      const s = p.toString();
      router.replace(`/admin/titles${s ? `?${s}` : ''}`, { scroll: false });
    }, 400);
    return () => clearTimeout(t);
  }, [q, status, vj, kind, router]);

  const filtered = useMemo(() => {
    const list = rows.filter((r) =>
      (!status || r.status === status) && (!kind || r.kind === kind) && (!vj || (vj === 'none' ? !r.vjId : r.vjId === vj)));
    if (!q.trim()) return list; // newest upload first
    return list.map((r) => ({ r, s: score(r, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.r);
  }, [rows, q, status, vj, kind]);

  const suggestions = q.trim() ? filtered.slice(0, 6) : [];

  return (
    <>
      <div className="a-filters fl-filters">
        <div className="fl-search">
          <input
            ref={box}
            className="input"
            type="search"
            placeholder="Search films, VJ or year…"
            value={q}
            onChange={(e) => { setQ(e.target.value); setHi(0); }}
            onFocus={() => setFocus(true)}
            onBlur={() => setTimeout(() => setFocus(false), 150)}
            onKeyDown={(e) => {
              if (!suggestions.length) return;
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(suggestions.length - 1, h + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
              if (e.key === 'Enter') { e.preventDefault(); router.push(`/admin/titles/${suggestions[hi].id}`); }
            }}
            aria-label="Search films"
            aria-autocomplete="list"
            autoComplete="off"
          />
          {focus && suggestions.length > 0 && (
            <ul className="fl-suggest" role="listbox">
              {suggestions.map((s, i) => (
                <li key={s.id} role="option" aria-selected={i === hi}>
                  <Link href={`/admin/titles/${s.id}`} className={i === hi ? 'on' : ''} onMouseEnter={() => setHi(i)}>
                    <span className="fl-sthumb">{s.poster && <img src={s.poster} alt="" />}</span>
                    <span>
                      <b>{s.title}</b>
                      <small>{[s.kind === 'series' ? 'Series' : 'Movie', s.vj, s.year].filter(Boolean).join(' · ')}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Movies or series">
          <option value="">Movies & series</option>
          <option value="movie">Movies</option>
          <option value="series">Series</option>
        </select>
        <select className="select" value={vj} onChange={(e) => setVj(e.target.value)} aria-label="VJ">
          <option value="">All VJs</option>
          {vjs.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          <option value="none">No VJ</option>
        </select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
        {(q || status || vj || kind) && (
          <button type="button" className="btn btn-gray btn-small" onClick={() => { setQ(''); setStatus(''); setVj(''); setKind(''); }}>Clear</button>
        )}
      </div>
      <p className="a-muted" style={{ margin: '4px 0 10px' }}>
        {filtered.length} of {rows.length} {q.trim() ? 'matching' : '· newest upload first'}
      </p>

      {filtered.length === 0 ? (
        <div className="empty"><h2>Nothing found</h2><p>Try fewer letters, or clear the filters.</p></div>
      ) : (
        <div className="a-table-wrap">
          <table className="a-table">
            <thead>
              <tr><th>Film</th><th>Visible to viewers</th><th>Plan</th><th>Added</th></tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/admin/titles/${t.id}`} className="a-film">
                      <span className="a-thumb">{t.poster && <img src={t.poster} alt="" loading="lazy" />}</span>
                      <span>
                        <b>{t.title}</b>
                        <small>{[t.kind === 'series' ? 'Series' : null, t.vj, t.year, t.featured && '★ Featured'].filter(Boolean).join(' · ') || '—'}</small>
                      </span>
                    </Link>
                  </td>
                  <td><span className={`a-badge ${t.avTone}`}>{t.avLabel}</span></td>
                  <td>{t.plan}</td>
                  <td className="a-muted">{day(t.added)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
