'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { chatMediaPath, latestAdminPost, markChatSeenOnServer, type ChatMessage } from '@cinewave/shared';
import { browserClient } from '@/lib/supabase/browser';
import { viewerId } from '@/lib/viewer-id';

const KEY = 'gle:chatPostSeen';
const seen = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
const markSeen = (id: number) => { try { localStorage.setItem(KEY, String(id)); } catch { /* private mode */ } };

/** "New in GLE Chat": shows the latest poster, trailer or announcement once, when someone opens the site. */
export function ChatPostPopup() {
  const path = usePathname();
  const [post, setPost] = useState<ChatMessage | null>(null);

  useEffect(() => {
    if (path === '/chat' || path.startsWith('/watch') || path.startsWith('/admin') || path.startsWith('/login')) return;
    let alive = true;
    const t = setTimeout(async () => {
      const p = await latestAdminPost(browserClient()).catch(() => null);
      if (!alive || !p || p.id <= seen()) return;
      if (document.querySelector('.popup-back')) return; // a new-episode pop-up is already open
      setPost(p);
      const sb = browserClient();
      const { data } = await sb.auth.getUser();
      if (!(await sb.rpc('has_role', { r: 'admin' })).data) markChatSeenOnServer(sb, viewerId(data.user?.id ?? null), p.id).catch(() => {});
    }, 1500);
    return () => { alive = false; clearTimeout(t); };
  }, [path]);

  if (!post) return null;
  const close = () => { markSeen(post.id); setPost(null); };
  return (
    <div className="popup-back" role="dialog" aria-modal="true" aria-labelledby="chatpop-h" onClick={close}>
      <div className="popup" onClick={(e) => e.stopPropagation()}>
        {post.media_type === 'image' && <img src={chatMediaPath(post.id)} alt="" className="popup-img popup-poster" />}
        {post.media_type === 'video' && (
          <video src={chatMediaPath(post.id)} className="popup-img" controls playsInline preload="metadata" />
        )}
        <div className="popup-body">
          <p className="popup-eyebrow">💬 New in GLE Chat</p>
          <h2 id="chatpop-h">{post.media_type === 'video' ? 'New trailer' : post.media_type === 'image' ? 'Coming soon' : 'From GLE Movies'}</h2>
          {post.body && <p style={{ whiteSpace: 'pre-wrap' }}>{post.body}</p>}
          <div className="a-row" style={{ marginTop: 14 }}>
            <Link href="/chat" className="btn btn-accent" onClick={close}>Open chat</Link>
            <button type="button" className="btn btn-gray" onClick={close}>Later</button>
          </div>
        </div>
      </div>
    </div>
  );
}
