import { NextResponse, type NextRequest } from 'next/server';
import { chatUser } from '@/lib/chat-auth';

/** Title, picture and description of a link GLE Movies posts (like Telegram's preview). */
export async function GET(req: NextRequest) {
  const { admin } = await chatUser(req);
  if (!admin) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const raw = req.nextUrl.searchParams.get('url') ?? '';
  let url: URL;
  try { url = new URL(raw); } catch { return NextResponse.json({ error: 'bad url' }, { status: 400 }); }
  if (!/^https?:$/.test(url.protocol)) return NextResponse.json({ error: 'bad url' }, { status: 400 });
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (GLE Movies link preview)', Accept: 'text/html' } });
    clearTimeout(t);
    const html = (await res.text()).slice(0, 400_000);
    const meta = (p: string) => {
      const m = new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']+)["']`, 'i').exec(html)
        ?? new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${p}["']`, 'i').exec(html);
      return m ? decode(m[1]) : null;
    };
    const title = meta('og:title') ?? meta('twitter:title') ?? (/<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]?.trim() ?? null);
    let image = meta('og:image') ?? meta('twitter:image');
    if (image) { try { image = new URL(image, res.url).toString(); } catch { image = null; } }
    return NextResponse.json({
      url: url.toString(),
      title: title ? decode(title).slice(0, 200) : null,
      description: (meta('og:description') ?? meta('description'))?.slice(0, 300) ?? null,
      image,
      site: meta('og:site_name') ?? url.hostname.replace(/^www\./, ''),
    });
  } catch {
    return NextResponse.json({ url: url.toString(), title: null, description: null, image: null, site: url.hostname.replace(/^www\./, '') });
  }
}

function decode(s: string) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
}
