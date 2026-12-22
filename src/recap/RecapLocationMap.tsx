import { useEffect, useMemo, useRef, useState } from "react";
import type { RecapBlock } from "./types";

type LocationMapBlock = Extract<RecapBlock, { type: "location_map" }>;

const TILE_SIZE = 256;
const BASE_W = 640;
const BASE_H = 290;

function lonToWorldX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

function latToWorldY(lat: number, zoom: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * Math.pow(2, zoom);
}

function metersPerPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

export default function RecapLocationMap({
  block,
  onChange,
}: {
  block: LocationMapBlock;
  onChange: (next: LocationMapBlock) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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

  const centerLat = Number.isFinite(block.centerLat) ? block.centerLat : block.targetWell?.lat ?? 55.82;
  const centerLng = Number.isFinite(block.centerLng) ? block.centerLng : block.targetWell?.lng ?? -115.63;
  const zoom = Math.max(5, Math.min(15, Math.round(block.zoom || 11)));
  const mapStyle = block.mapStyle === "satellite" ? "satellite" : "terrain";

  const centerWX = lonToWorldX(centerLng, zoom);
  const centerWY = latToWorldY(centerLat, zoom);

  const project = (lat: number, lng: number) => ({
    x: W / 2 + (lonToWorldX(lng, zoom) - centerWX),
    y: H / 2 + (latToWorldY(lat, zoom) - centerWY),
  });

  // Draw Esri static map tiles onto high-DPI canvas, with a clean topo fallback underneath
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Draw clean fallback topographic/satellite base first so PDF is never blank
    const drawFallback = () => {
      if (mapStyle === "satellite") {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, "#172a25");
        g.addColorStop(0.5, "#1d352e");
        g.addColorStop(1, "#142620");
        ctx.fillStyle = g;
      } else {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, "#dce8cc");
        g.addColorStop(0.5, "#e8efe0");
        g.addColorStop(1, "#d5e4c3");
        ctx.fillStyle = g;
      }
      ctx.fillRect(0, 0, W, H);

      // Subtle township/section grid lines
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
    const minTileX = Math.floor((centerWX - W / 2) / TILE_SIZE);
    const maxTileX = Math.floor((centerWX + W / 2) / TILE_SIZE);
    const minTileY = Math.floor((centerWY - H / 2) / TILE_SIZE);
    const maxTileY = Math.floor((centerWY + H / 2) / TILE_SIZE);
    const maxIndex = Math.pow(2, zoom);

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
          const dx = Math.round(W / 2 + tx * TILE_SIZE - centerWX);
          const dy = Math.round(H / 2 + ty * TILE_SIZE - centerWY);
          ctx.drawImage(img, dx, dy, TILE_SIZE, TILE_SIZE);
        };
        img.src = tileUrl(zoom, wrappedX, ty);
      }
    }

    return () => { cancelled = true; };
  }, [centerWX, centerWY, zoom, mapStyle, W, H]);

  const targetPos = block.targetWell ? project(block.targetWell.lat, block.targetWell.lng) : null;
  const offsetPositions = useMemo(
    () => (block.offsetWells || []).map((w) => ({ well: w, ...project(w.lat, w.lng) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [block.offsetWells, centerWX, centerWY, zoom, W, H]
  );

  // Compute crisp scale bar (1 km, 2 km, 5 km, 10 km, or 20 km)
  const mpp = metersPerPixel(centerLat, zoom);
  const targetKm = [1, 2, 5, 10, 20, 50].find((km) => (km * 1000) / mpp >= 42) || 5;
  const scalePx = Math.max(36, Math.min(110, Math.round((targetKm * 1000) / mpp)));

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
        <div className="rc-visual-empty">No well linked yet — ask Grok to plot a well or enter details</div>
      </div>
    );
  }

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

      <div className="rc-map-frame">
        <canvas ref={canvasRef} className="rc-map-canvas" style={{ width: "100%", height: "auto", aspectRatio: `${W} / ${H}` }} />

        {/* Crisp SVG pin + legend + north arrow overlay */}
        <svg className="rc-map-overlay" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={block.heading || "Well Location Map"}>
          {/* Offset wells */}
          {offsetPositions.map(({ well, x, y }, i) => {
            if (x < -20 || x > W + 20 || y < -20 || y > H + 20) return null;
            const lbl = well.uwi || well.name;
            const labelText = well.distanceKm != null ? `${lbl} (${well.distanceKm.toFixed(1)} km)` : lbl;
            const pillW = Math.min(165, Math.max(66, labelText.length * 5.6 + 14));
            const labelX = Math.max(6, Math.min(W - pillW - 6, x - pillW / 2));
            const labelY = y > 36 ? y - 24 : y + 12;
            return (
              <g key={i}>
                <circle cx={x} cy={y} r="6.5" fill="#2563eb" fillOpacity="0.22" />
                <circle cx={x} cy={y} r="4.2" fill="#2563eb" stroke="#ffffff" strokeWidth="1.6" />
                <rect x={labelX} y={labelY} width={pillW} height="16" rx="4" fill="rgba(255,255,255,0.92)" stroke="#cbd5e1" strokeWidth="0.8" />
                <text x={labelX + pillW / 2} y={labelY + 11} textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#1e293b">
                  {labelText.length > 26 ? labelText.slice(0, 25) + "…" : labelText}
                </text>
              </g>
            );
          })}

          {/* Target well */}
          {targetPos && block.targetWell && (
            <g>
              <circle cx={targetPos.x} cy={targetPos.y} r="13" fill="#0c9a78" fillOpacity="0.2" />
              <circle cx={targetPos.x} cy={targetPos.y} r="6" fill="#0c9a78" stroke="#ffffff" strokeWidth="2" />
              {(() => {
                const title = block.targetWell.name || "Target Well";
                const sub = block.targetWell.uwi || `${block.targetWell.lat.toFixed(4)}°, ${block.targetWell.lng.toFixed(4)}°`;
                const boxW = Math.min(200, Math.max(118, Math.max(title.length, sub.length) * 5.6 + 18));
                const bx = Math.max(8, Math.min(W - boxW - 8, targetPos.x + 12));
                const by = Math.max(8, Math.min(H - 40, targetPos.y - 20));
                return (
                  <g>
                    <rect x={bx} y={by} width={boxW} height="30" rx="5" fill="rgba(255,255,255,0.96)" stroke="#0c9a78" strokeWidth="1.3" />
                    <text x={bx + 8} y={by + 12} fontSize="9" fontWeight="700" fill="#0f766e">
                      {title.length > 28 ? title.slice(0, 27) + "…" : title}
                    </text>
                    <text x={bx + 8} y={by + 23.5} fontSize="8" fill="#475569">
                      {sub.length > 32 ? sub.slice(0, 31) + "…" : sub}
                    </text>
                  </g>
                );
              })()}
            </g>
          )}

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
            <text x={14 + scalePx} y="38.5" fontSize="7.6" fontWeight="600" fill="#334155">{targetKm} km</text>
          </g>
        </svg>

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
