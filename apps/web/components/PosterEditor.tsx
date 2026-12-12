'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Write on a poster before posting it in the chat. Each text can be dragged
 * into place, resized and coloured, with an optional dark band behind it.
 * The result is drawn at the poster's full original size.
 */

type Layer = { id: number; text: string; x: number; y: number; size: number; color: string; band: boolean };

const COLORS = ['#ffffff', '#e5192e', '#ffd400', '#111111'];
const FONT = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif";

export function PosterEditor({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (f: File) => void }) {
  const [url] = useState(() => URL.createObjectURL(file));
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [layers, setLayers] = useState<Layer[]>([
    { id: 1, text: 'COMING SOON', x: 0.5, y: 0.12, size: 0.11, color: '#ffffff', band: true },
  ]);
  const [sel, setSel] = useState(1);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);

  useEffect(() => {
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = url;
    document.fonts?.load(`40px ${FONT}`).catch(() => {});
    return () => URL.revokeObjectURL(url);
  }, [url]);

  const cur = layers.find((l) => l.id === sel) ?? layers[0];
  const patch = (p: Partial<Layer>) => setLayers((ls) => ls.map((l) => (l.id === cur?.id ? { ...l, ...p } : l)));

  function down(e: React.PointerEvent, l: Layer) {
    const r = box.current!.getBoundingClientRect();
    drag.current = { id: l.id, dx: (e.clientX - r.left) / r.width - l.x, dy: (e.clientY - r.top) / r.height - l.y };
    setSel(l.id);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const r = box.current!.getBoundingClientRect();
    const x = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width - d.dx));
    const y = Math.min(0.98, Math.max(0.02, (e.clientY - r.top) / r.height - d.dy));
    setLayers((ls) => ls.map((l) => (l.id === d.id ? { ...l, x, y } : l)));
  }

  async function finish() {
    if (!img) return;
    setBusy(true);
    try {
      await document.fonts?.load(`100px ${FONT}`).catch(() => {});
      const W = img.naturalWidth, H = img.naturalHeight;
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0, W, H);
      for (const l of layers.filter((x) => x.text.trim())) {
        const px = Math.round(l.size * W);
        g.font = `${px}px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const lines = l.text.split('\n');
        const lh = px * 1.05;
        const top = l.y * H - ((lines.length - 1) * lh) / 2;
        if (l.band) {
          const w = Math.max(...lines.map((t) => g.measureText(t).width)) + px * 0.8;
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(l.x * W - w / 2, top - lh / 2 - px * 0.15, w, lines.length * lh + px * 0.3);
        }
        g.fillStyle = l.color;
        g.shadowColor = l.color === '#111111' ? 'transparent' : 'rgba(0,0,0,0.65)';
        g.shadowBlur = px * 0.12;
        lines.forEach((t, i) => g.fillText(t, l.x * W, top + i * lh));
        g.shadowBlur = 0;
      }
      const png = file.type === 'image/png';
      const blob: Blob | null = await new Promise((r) => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.95));
      if (!blob) throw new Error('Could not make the picture.');
      onDone(new File([blob], file.name.replace(/\.\w+$/, png ? '.png' : '.jpg'), { type: blob.type }));
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not make the picture.');
      setBusy(false);
    }
  }

  return (
    <div className="pe-back" role="dialog" aria-label="Write on the poster">
      <div className="pe">
        <div className="pe-stage" ref={box} onPointerMove={move} onPointerUp={() => { drag.current = null; }}>
          <img src={url} alt="Poster" draggable={false} />
          {img && layers.map((l) => (
            <div
              key={l.id}
              className={`pe-text${l.id === cur?.id ? ' on' : ''}`}
              onPointerDown={(e) => down(e, l)}
              style={{
                left: `${l.x * 100}%`, top: `${l.y * 100}%`, color: l.color, fontFamily: FONT,
                // size is a share of the poster's width, so the preview matches the final picture
                fontSize: `calc(${l.size} * var(--pe-w))`,
                background: l.band ? 'rgba(0,0,0,.6)' : 'transparent',
                textShadow: l.color === '#111111' ? 'none' : '0 0 .12em rgba(0,0,0,.65)',
              }}
            >
              {l.text || ' '}
            </div>
          ))}
        </div>

        {cur && (
          <div className="pe-tools">
            <textarea value={cur.text} onChange={(e) => patch({ text: e.target.value })} rows={2} placeholder="Write on the poster…" aria-label="Text" />
            <div className="pe-row">
              {COLORS.map((c) => (
                <button key={c} type="button" className={`pe-color${cur.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => patch({ color: c })} aria-label={`Colour ${c}`} />
              ))}
              <label className="pe-band"><input type="checkbox" checked={cur.band} onChange={(e) => patch({ band: e.target.checked })} /> Dark band</label>
            </div>
            <label className="pe-size">Size
              <input type="range" min={0.04} max={0.22} step={0.005} value={cur.size} onChange={(e) => patch({ size: Number(e.target.value) })} />
            </label>
            <div className="pe-row">
              <button type="button" className="btn btn-gray btn-small" onClick={() => {
                const id = Date.now();
                setLayers((ls) => [...ls, { id, text: 'NEW TEXT', x: 0.5, y: 0.88, size: 0.08, color: '#ffd400', band: false }]);
                setSel(id);
              }}>+ Add text</button>
              {layers.length > 0 && (
                <button type="button" className="btn btn-gray btn-small" onClick={() => {
                  setLayers((ls) => ls.filter((l) => l.id !== cur.id));
                  setSel(layers.find((l) => l.id !== cur.id)?.id ?? 0);
                }}>Remove this text</button>
              )}
            </div>
            <p className="a-muted" style={{ margin: 0, fontSize: 12.5 }}>Drag the words on the poster to move them.</p>
          </div>
        )}
        {!cur && (
          <div className="pe-tools">
            <button type="button" className="btn btn-gray btn-small" onClick={() => {
              const id = Date.now();
              setLayers([{ id, text: 'COMING SOON', x: 0.5, y: 0.12, size: 0.11, color: '#ffffff', band: true }]);
              setSel(id);
            }}>+ Add text</button>
          </div>
        )}

        <div className="pe-row pe-actions">
          <button type="button" className="btn btn-gray" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn btn-gray" onClick={() => onDone(file)} disabled={busy}>Post without text</button>
          <button type="button" className="btn btn-accent" onClick={finish} disabled={busy || !img}>{busy ? 'Preparing…' : 'Post'}</button>
        </div>
      </div>
    </div>
  );
}
