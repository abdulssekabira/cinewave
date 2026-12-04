'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { ADULT_WARNING } from '@cinewave/shared';

/**
 * 18+ titles: before the player appears, the viewer confirms they're an adult.
 * Asked once per title per visit (so moving between episodes doesn't ask again).
 */
export function AdultGate({ slug, title, backdrop, children }: { slug: string; title: string; backdrop?: string | null; children: ReactNode }) {
  const key = `gle:18ok:${slug}`;
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    try { setOk(sessionStorage.getItem(key) === '1'); } catch { setOk(false); }
  }, [key]);

  if (ok) return <>{children}</>;
  if (ok === null) return <div className="adult-gate" aria-busy="true" />;
  return (
    <div className="adult-gate" style={backdrop ? { backgroundImage: `linear-gradient(rgba(0,0,0,.78), rgba(0,0,0,.88)), url(${backdrop})` } : undefined}>
      <div className="adult-box" role="dialog" aria-labelledby="adult-h" aria-describedby="adult-p">
        <div className="adult-badge">18+</div>
        <h2 id="adult-h">{title} is for adults only</h2>
        <p id="adult-p">{ADULT_WARNING}</p>
        <p className="adult-q">Are you 18 or older and happy to continue?</p>
        <div className="adult-actions">
          <button
            type="button"
            className="btn btn-accent"
            onClick={() => { try { sessionStorage.setItem(key, '1'); } catch { /* private mode */ } setOk(true); }}
          >
            Yes, I’m 18+ · Continue
          </button>
          <Link href={`/title/${slug}`} className="btn btn-gray">No, go back</Link>
        </div>
      </div>
    </div>
  );
}
