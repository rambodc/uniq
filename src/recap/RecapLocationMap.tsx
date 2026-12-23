import { useEffect, useMemo, useRef, useState } from "react";
import type { RecapBlock } from "./types";
import {
  TILE_SIZE,
  MIN_ZOOM,
  MAX_ZOOM,
  fitWellsView,
  latToWorldY,
  layoutLabels,
  leaderLine,
  lonToWorldX,
  worldXToLon,
  worldYToLat,
  type LabelInput,
  type Rect,
} from "./mapLayout";

type LocationMapBlock = Extract<RecapBlock, { type: "location_map" }>;

const BASE_W = 640;
const BASE_H = 290;

function metersPerPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

export const TARGET_KEY = "target";
export const offsetKey = (i: number, w: { uwi?: string; name: string }) => `offset:${i}:${w.uwi || w.name}`;

export default function RecapLocationMap({
  block,
  onChange,
}: {
  block: LocationMapBlock;
  onChange: (next: LocationMapBlock) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  // Logical drawing size follows the rendered frame so Full/Half width and S/M/L height never distort the map.
  const [dims, setDims] = useState({ w: BASE_W, h: BASE_H });
  const W = dims.w;
  const H = dims.h;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (!cw || !ch) return;
      const w = BASE_W;
      const h = Math.max(120, Math.round((BASE_W * ch) / cw));
      setDims((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  const wells = useMemo(() => {
    const list: { key: string; lat: number; lng: number }[] = [];
    const t = block.targetWell;
    if (t && Number.isFinite(t.lat) && Number.isFinite(t.lng) && (t.lat !== 0 || t.lng !== 0)) list.push({ key: TARGET_KEY, lat: t.lat, lng: t.lng });
    (block.offsetWells || []).forEach((w, i) => {
      if (Number.isFinite(w.lat) && Number.isFinite(w.lng)) list.push({ key: offsetKey(i, w), lat: w.lat, lng: w.lng });
    });
    return list;
  }, [block.targetWell, block.offsetWells]);

  const autoView = useMemo(() => fitWellsView(wells.length ? wells : [{ lat: block.centerLat, lng: block.centerLng }], W, H), [wells, W, H, block.centerLat, block.centerLng]);

  // Live view while panning/zooming (committed to the block on release).
  const [liveView, setLiveView] = useState<{ centerLat: number; centerLng: number; zoom: number } | null>(null);
  const custom = block.viewCustom === true && Number.isFinite(block.centerLat) && Number.isFinite(block.centerLng);
  const savedView = custom
    ? { centerLat: block.centerLat, centerLng: block.centerLng, zoom: clampZoom(Number(block.zoom) || autoView.zoom) }
    : autoView;
  const view = liveView ?? savedView;
  const centerLat = view.centerLat;
  const centerLng = view.centerLng;
  const zoom = view.zoom;
  const mapStyle = block.mapStyle === "satellite" ? "satellite" : "terrain";

  const centerWX = lonToWorldX(centerLng, zoom);
  const centerWY = latToWorldY(centerLat, zoom);

  const project = (lat: number, lng: number) => ({
    x: W / 2 + (lonToWorldX(lng, zoom) - centerWX),
    y: H / 2 + (latToWorldY(lat, zoom) - centerWY),
  });

  // Draw Esri map tiles (integer tile zoom, scaled for fractional view zoom) onto a high-DPI canvas.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const drawFallback = () => {
      const g = ctx.createLinearGradient(0, 0, W, H);
      if (mapStyle === "satellite") {
        g.addColorStop(0, "#172a25");
        g.addColorStop(0.5, "#1d352e");
        g.addColorStop(1, "#142620");
      } else {
        g.addColorStop(0, "#dce8cc");
        g.addColorStop(0.5, "#e8efe0");
        g.addColorStop(1, "#d5e4c3");
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = mapStyle === "satellite" ? "rgba(255,255,255,0.08)" : "rgba(71,85,105,0.14)";
      ctx.lineWidth = 0.8;
      for (let x = 40; x < W; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 32; y < H; y += 56) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
    };

    drawFallback();

    let cancelled = false;
    const tileZ = Math.max(1, Math.min(19, Math.round(zoom)));
    const tileScale = Math.pow(2, zoom - tileZ); // size of one tile in view pixels
    const tileSpan = TILE_SIZE * tileScale;
    const minTileX = Math.floor((centerWX - W / 2) / tileSpan);
    const maxTileX = Math.floor((centerWX + W / 2) / tileSpan);
    const minTileY = Math.floor((centerWY - H / 2) / tileSpan);
    const maxTileY = Math.floor((centerWY + H / 2) / tileSpan);
    const maxIndex = Math.pow(2, tileZ);

    const tileUrl = (z: number, x: number, y: number) =>
      mapStyle === "satellite"
        ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
        : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;

    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty >= maxIndex) continue;
        const wrappedX = ((tx % maxIndex) + maxIndex) % maxIndex;
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          if (cancelled) return;
          const dx = W / 2 + tx * tileSpan - centerWX;
          const dy = H / 2 + ty * tileSpan - centerWY;
          ctx.drawImage(img, dx, dy, tileSpan + 0.5, tileSpan + 0.5);
        };
        img.src = tileUrl(tileZ, wrappedX, ty);
      }
    }

    return () => { cancelled = true; };
  }, [centerWX, centerWY, zoom, mapStyle, W, H]);

  const blockRef = useRef(block);
  useEffect(() => { blockRef.current = block; }, [block]);

  const commitView = (v: { centerLat: number; centerLng: number; zoom: number }) => {
    onChange({ ...blockRef.current, centerLat: v.centerLat, centerLng: v.centerLng, zoom: Math.round(v.zoom * 1000) / 1000, viewCustom: true });
    setLiveView(null);
  };

  const zoomBy = (delta: number) => {
    const next = { ...view, zoom: clampZoom(Math.round((view.zoom + delta) * 4) / 4) };
    commitView(next);
  };

  const resetFit = () => {
    const b = { ...blockRef.current };
    delete b.viewCustom;
    onChange({ ...b, centerLat: autoView.centerLat, centerLng: autoView.centerLng, zoom: autoView.zoom });
    setLiveView(null);
  };

  // Ctrl/⌘ + wheel zooms (plain wheel keeps scrolling the page).
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const b = blockRef.current;
      const base = b.viewCustom ? clampZoom(Number(b.zoom) || autoView.zoom) : autoView.zoom;
      const next = clampZoom(base + (e.deltaY < 0 ? 0.25 : -0.25));
      onChange({ ...b, centerLat: b.viewCustom ? b.centerLat : autoView.centerLat, centerLng: b.viewCustom ? b.centerLng : autoView.centerLng, zoom: next, viewCustom: true });
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [autoView, onChange]);

  /** Screen px → logical map px factor. */
  const logicalPerScreen = () => {
    const frame = frameRef.current;
    const w = frame?.getBoundingClientRect().width || W;
    return W / w;
  };

  // ---- Map panning ----
  const panRef = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const onFramePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".rc-no-print, [data-label-key], [data-dot-key]")) return;
    panRef.current = { x: e.clientX, y: e.clientY, cx: centerWX, cy: centerWY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onFramePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    if (!p) return;
    const k = logicalPerScreen();
    const dx = (e.clientX - p.x) * k;
    const dy = (e.clientY - p.y) * k;
    if (!p.moved && Math.hypot(dx, dy) < 2) return;
    p.moved = true;
    setLiveView({ centerLng: worldXToLon(p.cx - dx, zoom), centerLat: worldYToLat(p.cy - dy, zoom), zoom });
  };
  const onFramePointerUp = () => {
    const p = panRef.current;
    panRef.current = null;
    if (p?.moved && liveView) commitView(liveView);
    else setLiveView(null);
  };

  // ---- Labels ----
  const hidden = useMemo(() => new Set(block.hiddenLabels || []), [block.hiddenLabels]);
  const offsets = block.labelOffsets || {};
  const [dragLabel, setDragLabel] = useState<{ key: string; dx: number; dy: number } | null>(null);
  const labelDragRef = useRef<{ key: string; sx: number; sy: number; dx: number; dy: number; moved: boolean } | null>(null);

  const targetPos = block.targetWell && wells.some((w) => w.key === TARGET_KEY) ? project(block.targetWell.lat, block.targetWell.lng) : null;

  type LabelSpec = LabelInput & { lines: { text: string; bold?: boolean; color: string; size: number }[]; stroke: string; target: boolean };
  const labelSpecs: LabelSpec[] = [];
  if (targetPos && block.targetWell) {
    const title = block.targetWell.name || "Target Well";
    const sub = block.targetWell.uwi || `${block.targetWell.lat.toFixed(4)}°, ${block.targetWell.lng.toFixed(4)}°`;
    const t1 = title.length > 28 ? title.slice(0, 27) + "…" : title;
    const t2 = sub.length > 32 ? sub.slice(0, 31) + "…" : sub;
    const boxW = Math.min(230, Math.max(118, Math.max(t1.length * 5.9, t2.length * 5.3) + 20));
    labelSpecs.push({
      key: TARGET_KEY, x: targetPos.x, y: targetPos.y, w: boxW, h: 30, r: 6, target: true, stroke: "#0c9a78",
      lines: [{ text: t1, bold: true, color: "#0f766e", size: 9 }, { text: t2, color: "#475569", size: 8 }],
      manual: offsets[TARGET_KEY] || null, hidden: hidden.has(TARGET_KEY),
    });
  }
  (block.offsetWells || []).forEach((well, i) => {
    if (!Number.isFinite(well.lat) || !Number.isFinite(well.lng)) return;
    const key = offsetKey(i, well);
    const pos = project(well.lat, well.lng);
    const lbl = well.uwi || well.name;
    const raw = well.distanceKm != null ? `${lbl} (${well.distanceKm.toFixed(1)} km)` : lbl;
    const text = raw.length > 36 ? raw.slice(0, 35) + "…" : raw;
    const pillW = Math.min(210, Math.max(66, Math.ceil(text.length * 5.35) + 16));
    labelSpecs.push({
      key, x: pos.x, y: pos.y, w: pillW, h: 16, r: 4.2, target: false, stroke: "#cbd5e1",
      lines: [{ text, bold: true, color: "#1e293b", size: 8.5 }],
      manual: (dragLabel?.key === key ? { dx: dragLabel.dx, dy: dragLabel.dy } : offsets[key]) || null,
      hidden: hidden.has(key),
    });
  });
  if (dragLabel && dragLabel.key === TARGET_KEY) {
    const t = labelSpecs.find((l) => l.key === TARGET_KEY);
    if (t) t.manual = { dx: dragLabel.dx, dy: dragLabel.dy };
  }

  const legendBox: Rect = { x: 10, y: H - 54, w: 132, h: 44 };
  const northBox: Rect = { x: W - 40, y: 10, w: 28, h: 28 };
  const placements = layoutLabels(labelSpecs, W, H, [legendBox, northBox]);
  const placementByKey = new Map(placements.map((p) => [p.key, p]));

  const onLabelPointerDown = (key: string) => (e: React.PointerEvent<SVGGElement>) => {
    if (e.button !== 0) return;
    if ((e.target as Element).closest("[data-hide-label]")) return;
    e.stopPropagation();
    const m = offsets[key];
    const spec = labelSpecs.find((l) => l.key === key)!;
    const pl = placementByKey.get(key)!;
    const start = m || { dx: pl.rect.x + pl.rect.w / 2 - spec.x, dy: pl.rect.y + pl.rect.h / 2 - spec.y };
    labelDragRef.current = { key, sx: e.clientX, sy: e.clientY, dx: start.dx, dy: start.dy, moved: false };
    (e.currentTarget as SVGGElement).setPointerCapture?.(e.pointerId);
  };
  const onLabelPointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const d = labelDragRef.current;
    if (!d) return;
    e.stopPropagation();
    const k = logicalPerScreen();
    const dx = (e.clientX - d.sx) * k;
    const dy = (e.clientY - d.sy) * k;
    if (!d.moved && Math.hypot(dx, dy) < 2) return;
    d.moved = true;
    setDragLabel({ key: d.key, dx: d.dx + dx, dy: d.dy + dy });
  };
  const onLabelPointerUp = (e: React.PointerEvent<SVGGElement>) => {
    const d = labelDragRef.current;
    labelDragRef.current = null;
    if (!d) return;
    e.stopPropagation();
    if (d.moved && dragLabel && dragLabel.key === d.key) {
      const b = blockRef.current;
      onChange({ ...b, labelOffsets: { ...(b.labelOffsets || {}), [d.key]: { dx: Math.round(dragLabel.dx * 10) / 10, dy: Math.round(dragLabel.dy * 10) / 10 } } });
    }
    setDragLabel(null);
  };

  const hideLabel = (key: string) => {
    const b = blockRef.current;
    const list = new Set(b.hiddenLabels || []);
    list.add(key);
    onChange({ ...b, hiddenLabels: [...list] });
  };
  const showLabel = (key: string) => {
    const b = blockRef.current;
    onChange({ ...b, hiddenLabels: (b.hiddenLabels || []).filter((k) => k !== key) });
  };
  const showAllLabels = () => onChange({ ...blockRef.current, hiddenLabels: [] });
  const resetLabels = () => {
    const b = { ...blockRef.current };
    delete b.labelOffsets;
    onChange(b);
  };
  const movedCount = Object.keys(offsets).length;
  const hiddenCount = (block.hiddenLabels || []).filter((k) => labelSpecs.some((l) => l.key === k)).length;

  // Crisp scale bar (1 km, 2 km, 5 km, 10 km, or 20 km)
  const mpp = metersPerPixel(centerLat, zoom);
  const targetKm = [0.25, 0.5, 1, 2, 5, 10, 20, 50].find((km) => (km * 1000) / mpp >= 42) || 5;
  const scalePx = Math.max(36, Math.min(110, Math.round((targetKm * 1000) / mpp)));
  const scaleLabel = targetKm < 1 ? `${targetKm * 1000} m` : `${targetKm} km`;

  const hasCoords =
    Boolean(block.targetWell && Number.isFinite(block.targetWell.lat) && Number.isFinite(block.targetWell.lng) && (block.targetWell.lat !== 0 || block.targetWell.lng !== 0)) ||
    (block.offsetWells || []).length > 0 ||
    (Number.isFinite(block.centerLat) && Number.isFinite(block.centerLng) && (block.centerLat !== 0 || block.centerLng !== 0));
  if (!hasCoords) {
    return (
      <div className="rc-map-wrap">
        <div className="rc-visual-head">
          <div
            className="rc-block-heading rc-editable"
            contentEditable
            suppressContentEditableWarning
            onBlur={(e) => onChange({ ...block, heading: e.currentTarget.textContent?.trim() || "Well Location Map" })}
          >
            {block.heading || "Well Location Map"}
          </div>
        </div>
        <div className="rc-visual-empty">No well linked yet — ask UniqBot to plot a well or enter details</div>
      </div>
    );
  }

  const onDot = (key: string) => hidden.has(key);

  return (
    <div className="rc-map-wrap">
      <div className="rc-visual-head">
        <div
          className="rc-block-heading rc-editable"
          contentEditable
          suppressContentEditableWarning
          onBlur={(e) => onChange({ ...block, heading: e.currentTarget.textContent?.trim() || "Well Location Map" })}
        >
          {block.heading || "Well Location Map"}
        </div>
        {block.caption && <span className="rc-visual-sub">{block.caption}</span>}
      </div>

      <div
        className="rc-map-frame rc-map-interactive"
        ref={frameRef}
        onPointerDown={onFramePointerDown}
        onPointerMove={onFramePointerMove}
        onPointerUp={onFramePointerUp}
        onPointerCancel={onFramePointerUp}
      >
        <canvas ref={canvasRef} className="rc-map-canvas" style={{ width: "100%", height: "auto", aspectRatio: `${W} / ${H}` }} />

        <svg className="rc-map-overlay" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={block.heading || "Well Location Map"}>
          {/* Leader lines */}
          {labelSpecs.map((l) => {
            const pl = placementByKey.get(l.key);
            if (!pl || pl.hidden) return null;
            const line = leaderLine(l.x, l.y, l.r, pl.rect);
            if (!line) return null;
            return <line key={`lead_${l.key}`} className="rc-map-leader" x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke={l.target ? "#0f766e" : "#334155"} strokeWidth="1.35" strokeLinecap="round" opacity="0.85" />;
          })}

          {/* Offset well dots */}
          {(block.offsetWells || []).map((well, i) => {
            if (!Number.isFinite(well.lat) || !Number.isFinite(well.lng)) return null;
            const key = offsetKey(i, well);
            const { x, y } = project(well.lat, well.lng);
            if (x < -20 || x > W + 20 || y < -20 || y > H + 20) return null;
            const restorable = onDot(key);
            return (
              <g
                key={key}
                data-dot-key={key}
                className={restorable ? "rc-map-dot is-restorable" : "rc-map-dot"}
                onClick={restorable ? (e) => { e.stopPropagation(); showLabel(key); } : undefined}
              >
                {restorable && <title>Click to show this well{"'"}s label</title>}
                <circle cx={x} cy={y} r="9" fill="transparent" />
                <circle cx={x} cy={y} r="6.5" fill="#2563eb" fillOpacity="0.22" />
                <circle cx={x} cy={y} r="4.2" fill="#2563eb" stroke="#ffffff" strokeWidth="1.6" />
              </g>
            );
          })}

          {/* Target well dot */}
          {targetPos && (
            <g
              data-dot-key={TARGET_KEY}
              className={hidden.has(TARGET_KEY) ? "rc-map-dot is-restorable" : "rc-map-dot"}
              onClick={hidden.has(TARGET_KEY) ? (e) => { e.stopPropagation(); showLabel(TARGET_KEY); } : undefined}
            >
              <circle cx={targetPos.x} cy={targetPos.y} r="13" fill="#0c9a78" fillOpacity="0.2" />
              <circle cx={targetPos.x} cy={targetPos.y} r="6" fill="#0c9a78" stroke="#ffffff" strokeWidth="2" />
            </g>
          )}

          {/* Label pills */}
          {labelSpecs.map((l) => {
            const pl = placementByKey.get(l.key);
            if (!pl || pl.hidden) return null;
            const { x, y, w, h } = pl.rect;
            return (
              <g
                key={`lbl_${l.key}`}
                data-label-key={l.key}
                className={`rc-map-label${dragLabel?.key === l.key ? " is-dragging" : ""}`}
                onPointerDown={onLabelPointerDown(l.key)}
                onPointerMove={onLabelPointerMove}
                onPointerUp={onLabelPointerUp}
                onPointerCancel={onLabelPointerUp}
              >
                <rect x={x} y={y} width={w} height={h} rx={l.target ? 5 : 4} fill={l.target ? "rgba(255,255,255,0.96)" : "rgba(255,255,255,0.92)"} stroke={l.stroke} strokeWidth={l.target ? 1.3 : 0.8} />
                {l.lines.map((ln, li) => (
                  <text
                    key={li}
                    x={l.target ? x + 8 : x + w / 2}
                    y={l.target ? y + (li === 0 ? 12 : 23.5) : y + 11}
                    textAnchor={l.target ? "start" : "middle"}
                    fontSize={ln.size}
                    fontWeight={ln.bold ? (l.target ? 700 : 600) : 400}
                    fill={ln.color}
                  >
                    {ln.text}
                  </text>
                ))}
                {/* Editor-only hide button, shown on label hover */}
                <g className="rc-map-label-hide rc-no-print" data-hide-label={l.key} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); hideLabel(l.key); }}>
                  <title>Hide this label</title>
                  <circle cx={x + w - 1} cy={y + 1} r="6" fill="#ffffff" stroke="#94a3b8" strokeWidth="0.8" />
                  <text x={x + w - 1} y={y + 3.6} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#475569">×</text>
                </g>
              </g>
            );
          })}

          {/* North arrow */}
          <g transform={`translate(${W - 26}, 24)`}>
            <circle cx="0" cy="0" r="13" fill="rgba(255,255,255,0.92)" stroke="#cbd5e1" strokeWidth="0.9" />
            <polygon points="0,-8 -3.5,2 0,0 3.5,2" fill="#0f172a" />
            <text x="0" y="9.5" textAnchor="middle" fontSize="6.8" fontWeight="700" fill="#0f172a">N</text>
          </g>

          {/* Legend & scale bar */}
          <g transform={`translate(10, ${H - 54})`}>
            <rect x="0" y="0" width="132" height="44" rx="5" fill="rgba(255,255,255,0.92)" stroke="#cbd5e1" strokeWidth="0.8" />
            <circle cx="11" cy="11" r="3.6" fill="#0c9a78" />
            <text x="19" y="14" fontSize="8.2" fontWeight="600" fill="#0f172a">Target Well</text>
            <circle cx="11" cy="23" r="3.4" fill="#2563eb" />
            <text x="19" y="26" fontSize="8.2" fill="#334155">Offset Wells ({block.offsetWells?.length || 0})</text>
            <line x1="8" y1="36" x2={8 + scalePx} y2="36" stroke="#0f172a" strokeWidth="1.6" />
            <line x1="8" y1="33" x2="8" y2="39" stroke="#0f172a" strokeWidth="1.2" />
            <line x1={8 + scalePx} y1="33" x2={8 + scalePx} y2="39" stroke="#0f172a" strokeWidth="1.2" />
            <text x={14 + scalePx} y="38.5" fontSize="7.6" fontWeight="600" fill="#334155">{scaleLabel}</text>
          </g>
        </svg>

        {/* Editor-only floating controls */}
        <div className="rc-map-tools rc-no-print" role="toolbar" aria-label="Map controls">
          <button type="button" onClick={() => zoomBy(0.5)} title="Zoom in" aria-label="Zoom in">+</button>
          <button type="button" onClick={() => zoomBy(-0.5)} title="Zoom out" aria-label="Zoom out">−</button>
          <button type="button" className="is-text" onClick={resetFit} title="Fit all wells" aria-label="Fit all wells">Fit</button>
          {movedCount > 0 && (
            <button type="button" className="is-text" onClick={resetLabels} title="Put moved labels back to automatic positions">Reset labels</button>
          )}
          {hiddenCount > 0 && (
            <button type="button" className="is-text" onClick={showAllLabels} title="Show hidden labels">Show {hiddenCount} hidden</button>
          )}
        </div>

        {/* Editor-only Satellite | Terrain toggle */}
        <div className="rc-map-toggle rc-no-print" role="group" aria-label="Map style">
          <span className="rc-map-toggle-hint">editor only</span>
          <button
            type="button"
            className={mapStyle === "satellite" ? "is-active" : ""}
            onClick={() => onChange({ ...block, mapStyle: "satellite" })}
          >
            Satellite
          </button>
          <button
            type="button"
            className={mapStyle === "terrain" ? "is-active" : ""}
            onClick={() => onChange({ ...block, mapStyle: "terrain" })}
          >
            Terrain
          </button>
        </div>
      </div>
    </div>
  );
}
