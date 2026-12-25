'use client';

import { useEffect, useState } from 'react';
import { getProfile, getTodayHoliday, holidayEmoji, ugandaDay, type Holiday } from '@cinewave/shared';
import { browserClient } from '@/lib/supabase/browser';

function useHoliday() {
  const [h, setH] = useState<Holiday | null>(null);
  useEffect(() => { getTodayHoliday(browserClient()).then(setH).catch(() => {}); }, []);
  return h;
}

/** Festive banner for the home page on public holidays. */
export function HolidayBanner() {
  const h = useHoliday();
  if (!h) return null;
  return (
    <div className="holiday-banner" role="note">
      <span className="holiday-emoji" aria-hidden="true">{holidayEmoji(h.icon)}</span>
      <div>
        <b>{h.title}</b>
        <p>From all of us at GLE Movies: {h.message}</p>
      </div>
    </div>
  );
}

/** Greeting pop-up, shown once per holiday the first time someone opens the site. */
export function HolidayPopup() {
  const h = useHoliday();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const key = h ? `gle:holiday:${h.id}:${ugandaDay()}` : '';
  useEffect(() => {
    if (!h) return;
    try { if (localStorage.getItem(key)) return; } catch { /* private mode */ }
    setOpen(true);
    const sb = browserClient();
    sb.auth.getUser().then(async ({ data }: { data: { user: { id: string } | null } }) => {
      if (!data.user) return;
      const p = await getProfile(sb, data.user.id).catch(() => null);
      const n = (p?.display_name || '').trim().split(/\s+/)[0];
      if (n) setName(n.charAt(0).toUpperCase() + n.slice(1));
    }).catch(() => {});
  }, [h, key]);
  if (!h || !open) return null;
  const close = () => { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } setOpen(false); };
  return (
    <div className="popup-back holiday-back" role="dialog" aria-modal="true" aria-labelledby="holiday-h" onClick={close}>
      <div className={`holiday-card${h.image_url ? ' pic' : ''}`} onClick={(e) => e.stopPropagation()}
        style={h.image_url ? { backgroundImage: `url(${h.image_url})` } : undefined}>
        {!h.image_url && <div className="holiday-big" aria-hidden="true">{holidayEmoji(h.icon)}</div>}
        <h2 id="holiday-h">{h.title}</h2>
        {name && <p className="holiday-name">dear {name}</p>}
        <p className="holiday-msg">{h.message}</p>
        <p className="holiday-sign">— The GLE Movies team</p>
        <button className="btn btn-accent" onClick={close} autoFocus>Thank you</button>
      </div>
    </div>
  );
}
