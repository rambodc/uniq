import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Spinner } from "../core/loaders";
import { cropSquare, type Crop, type Working } from "./avatar";

const MAX_ZOOM = 4;

/** Inline photo cropper (no overlay): drag to move, pinch / wheel / slider to zoom, round preview, Save and Cancel. */
export default function PhotoCropper({ work, saving, onSave, onCancel }: { work: Working; saving: boolean; onSave: (crop: Crop) => void; onCancel: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const previews = useRef<(HTMLCanvasElement | null)[]>([]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; zoom: number } | null>(null);
  const [crop, setCrop] = useState<Crop>({ cx: work.width / 2, cy: work.height / 2, zoom: 1 });
  const [side, setSide] = useState(320);

  useEffect(() => {
    const el = stage.current; if (!el) return;
    const watch = new ResizeObserver(() => setSide(Math.round(el.clientWidth)));
    watch.observe(el); setSide(Math.round(el.clientWidth));
    return () => watch.disconnect();
  }, []);

  const clamp = useCallback((c: Crop): Crop => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, c.zoom));
    const s = cropSquare(work.width, work.height, { ...c, zoom });
    return { zoom, cx: s.x + s.side / 2, cy: s.y + s.side / 2 };
  }, [work]);

  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = side * dpr; c.height = side * dpr;
    const ctx = c.getContext("2d"); if (!ctx) return;
    const s = cropSquare(work.width, work.height, crop);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(work.canvas, s.x, s.y, s.side, s.side, 0, 0, c.width, c.height);
    previews.current.forEach((p) => {
      const pc = p?.getContext("2d"); if (!p || !pc) return;
      pc.clearRect(0, 0, p.width, p.height); pc.imageSmoothingQuality = "high";
      pc.drawImage(work.canvas, s.x, s.y, s.side, s.side, 0, 0, p.width, p.height);
    });
  }, [crop, side, work]);

  const perPx = () => Math.min(work.width, work.height) / crop.zoom / side; // working-copy pixels per screen pixel

  function down(event: React.PointerEvent) {
    if (saving) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) { const [a, b] = [...pointers.current.values()]; gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: crop.zoom }; }
  }
  function move(event: React.PointerEvent) {
    const last = pointers.current.get(event.pointerId); if (!last || saving) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      const zoom = gesture.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / gesture.current.dist);
      setCrop((c) => clamp({ ...c, zoom }));
    } else if (pointers.current.size === 1) {
      const k = perPx();
      setCrop((c) => clamp({ ...c, cx: c.cx - (event.clientX - last.x) * k, cy: c.cy - (event.clientY - last.y) * k }));
    }
  }
  function up(event: React.PointerEvent) { pointers.current.delete(event.pointerId); if (pointers.current.size < 2) gesture.current = null; }
  function wheel(event: React.WheelEvent) { if (saving) return; setCrop((c) => clamp({ ...c, zoom: c.zoom * Math.exp(-event.deltaY * 0.0015) })); }
  const setZoom = (zoom: number) => setCrop((c) => clamp({ ...c, zoom }));

  return <div className="crp" aria-busy={saving}>
    <div className="crp-stage-col">
      <div ref={stage} className="crp-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel} role="group" aria-label="Photo crop area. Drag to move, pinch or use the slider to zoom.">
        <canvas ref={canvas} />
        <i className="crp-mask" aria-hidden="true" />
        <i className="crp-grid" aria-hidden="true" />
      </div>
      <div className="crp-zoom">
        <button type="button" aria-label="Zoom out" disabled={saving || crop.zoom <= 1} onClick={() => setZoom(crop.zoom - 0.25)}><Minus size={16} aria-hidden="true" /></button>
        <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom} disabled={saving} aria-label="Zoom" onChange={(event) => setZoom(Number(event.target.value))} />
        <button type="button" aria-label="Zoom in" disabled={saving || crop.zoom >= MAX_ZOOM} onClick={() => setZoom(crop.zoom + 0.25)}><Plus size={16} aria-hidden="true" /></button>
      </div>
    </div>
    <div className="crp-side">
      <h3>Crop your photo</h3>
      <p>Drag to move the photo. Pinch or use the slider to zoom. Your picture is shown as a circle.</p>
      <div className="crp-previews" aria-label="Preview">
        {[96, 56, 32].map((px, i) => <span key={px} className="crp-prev"><canvas ref={(el) => { previews.current[i] = el; }} width={px * 2} height={px * 2} style={{ width: px, height: px }} /><small>{px === 96 ? "Profile" : px === 56 ? "List" : "Top bar"}</small></span>)}
      </div>
      <div className="portal-row crp-actions">
        <button type="button" className="button-primary crp-save" disabled={saving} onClick={() => onSave(crop)}>{saving ? <><Spinner size={16} /> Saving…</> : "Save photo"}</button>
        <button type="button" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  </div>;
}
