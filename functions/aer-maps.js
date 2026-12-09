// AER maps on OpenStreetMap: wells drawn on real OSM raster tiles (https://tile.openstreetmap.org), with the styles, colours,
// labels, rings, legend and title Grok chooses, a scale bar, and the "© OpenStreetMap contributors" attribution that can't be
// turned off. Output is a PNG (resvg) that shows inline in the chat and can be embedded in a document.
// OSM tile policy: one identifying User-Agent, only the tiles the map needs (at most MAP_LIMITS.tiles), at most 2 requests
// at a time, every tile cached in our Storage (aer-cache/osm/...) honouring Cache-Control/Expires (7 days when absent), and
// conditional requests (If-None-Match / If-Modified-Since) once a cached tile expires.
import { esc, svgToPng, textWidth } from "./aer-files.js";

export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_USER_AGENT = "UniqEnergyAER/1.0 (+https://uniqenergy.com; well maps for UniqEnergy staff)";
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
export const MAP_LIMITS = Object.freeze({ tiles: 90, points: 300, layers: 8, minSize: 300, maxSize: 2400, minZoom: 2, maxZoom: 17, tileMinTtlMs: 7 * 86400e3, fetchConcurrency: 2, tileTimeoutMs: 15_000 });
const TILE = 256;

// ---------- Web Mercator ----------
export const lonToX = (lon, z) => ((lon + 180) / 360) * TILE * 2 ** z;
export const latToY = (lat, z) => { const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z; };
/** Metres per pixel at a latitude and zoom. */
export const metresPerPixel = (lat, z) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

// ---------- style values from Grok, made safe for SVG ----------
const COLOR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,24}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|hsla?\(\s*[\d.]+(deg)?\s*,\s*[\d.]+%\s*,\s*[\d.]+%\s*(,\s*[\d.]+%?\s*)?\))$/;
export const safeColor = (v, fallback) => (typeof v === "string" && COLOR.test(v.trim()) ? v.trim() : fallback);
const num = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };
export const SHAPES = ["circle", "square", "diamond", "triangle", "star", "pin", "cross"];
const shapeOf = (v, fallback = "circle") => (SHAPES.includes(String(v || "").toLowerCase()) ? String(v).toLowerCase() : fallback);
const PALETTE = ["#1f78b4", "#e6550d", "#31a354", "#756bb1", "#d6604d", "#636363", "#c51b8a", "#17becf"];

function marker(shape, x, y, size, fill, stroke, strokeWidth, opacity) {
  const r = size / 2;
  const common = `fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" fill-opacity="${opacity}"`;
  const f = (n) => n.toFixed(1);
  switch (shape) {
    case "square": return `<rect x="${f(x - r)}" y="${f(y - r)}" width="${f(size)}" height="${f(size)}" rx="${f(size * 0.12)}" ${common}/>`;
    case "diamond": return `<path d="M${f(x)} ${f(y - r * 1.25)} L${f(x + r * 1.25)} ${f(y)} L${f(x)} ${f(y + r * 1.25)} L${f(x - r * 1.25)} ${f(y)} Z" ${common}/>`;
    case "triangle": return `<path d="M${f(x)} ${f(y - r * 1.3)} L${f(x + r * 1.2)} ${f(y + r * 0.9)} L${f(x - r * 1.2)} ${f(y + r * 0.9)} Z" ${common} stroke-linejoin="round"/>`;
    case "cross": return `<path d="M${f(x - r)} ${f(y - r)} L${f(x + r)} ${f(y + r)} M${f(x + r)} ${f(y - r)} L${f(x - r)} ${f(y + r)}" stroke="${fill}" stroke-width="${f(Math.max(2, size / 4))}" stroke-linecap="round"/>`;
    case "star": {
      const pts = [];
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * 0.55 : r * 1.35; pts.push(`${f(x + rr * Math.cos(a))} ${f(y + rr * Math.sin(a))}`); }
      return `<path d="M${pts.join(" L")} Z" ${common} stroke-linejoin="round"/>`;
    }
    case "pin": return `<path d="M${f(x)} ${f(y)} C${f(x - r * 0.4)} ${f(y - r * 1.2)} ${f(x - r * 1.3)} ${f(y - r * 1.6)} ${f(x - r * 1.3)} ${f(y - r * 2.4)} A${f(r * 1.3)} ${f(r * 1.3)} 0 1 1 ${f(x + r * 1.3)} ${f(y - r * 2.4)} C${f(x + r * 1.3)} ${f(y - r * 1.6)} ${f(x + r * 0.4)} ${f(y - r * 1.2)} ${f(x)} ${f(y)} Z" ${common}/><circle cx="${f(x)}" cy="${f(y - r * 2.4)}" r="${f(r * 0.5)}" fill="${stroke}"/>`;
    default: return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" ${common}/>`;
  }
}

export function niceMetres(m) {
  const steps = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000, 250000, 500000];
  return steps.reduce((best, s) => (s <= m ? s : best), steps[0]);
}
const distLabel = (m) => (m >= 1000 ? `${+(m / 1000).toFixed(m % 1000 ? 1 : 0)} km` : `${m} m`);

/**
 * Plans a map: picks the zoom and pixel centre so every point fits (or the extent asked for), and lists the tiles needed.
 * points: [{ lat, lon, target? }]. Returns { z, cx, cy (world px of the map centre), x0, y0 (world px of the top-left), tiles: [{z,x,y,dx,dy}] }.
 */
export function planMap({ points, width, height, top = 0, padding = 70, zoom, centerOn = "target", extentKm }, limits = MAP_LIMITS) {
  const target = points.find((p) => p.target) || null;
  const center = centerOn === "target" && target ? target : null;
  const areaW = width - 2 * padding, areaH = height - top - 2 * padding;
  const fits = (z) => {
    const xs = points.map((p) => lonToX(p.lon, z)), ys = points.map((p) => latToY(p.lat, z));
    if (center) {
      const cx = lonToX(center.lon, z), cy = latToY(center.lat, z);
      return Math.max(...xs.map((x) => Math.abs(x - cx))) * 2 <= areaW && Math.max(...ys.map((y) => Math.abs(y - cy))) * 2 <= areaH;
    }
    return Math.max(...xs) - Math.min(...xs) <= areaW && Math.max(...ys) - Math.min(...ys) <= areaH;
  };
  let z;
  const ref = center || points[0];
  if (zoom != null && zoom !== "" && Number.isFinite(Number(zoom))) {
    // A zoom from Grok never cuts points off and never leaves them a speck: it is kept within two levels out of the tightest fit.
    let fit = points.length === 1 ? 16 : limits.maxZoom;
    while (fit > limits.minZoom && !fits(fit)) fit--;
    z = Math.max(fit - 2, Math.min(fit, Math.round(num(zoom, limits.minZoom, limits.maxZoom, fit))), limits.minZoom);
  } else if (Number(extentKm) > 0) {
    const half = Math.min(areaW, areaH) / 2;
    z = Math.floor(Math.log2((156543.03392 * Math.cos((ref.lat * Math.PI) / 180) * half) / (Number(extentKm) * 1000)));
    z = Math.max(limits.minZoom, Math.min(limits.maxZoom, z));
    while (z > limits.minZoom && !fits(z)) z--;
  } else {
    z = points.length === 1 ? 14 : limits.maxZoom;
    while (z > limits.minZoom && !fits(z)) z--;
    if (points.length > 1) z = Math.min(z, 16);
  }
  let cx, cy;
  if (center) { cx = lonToX(center.lon, z); cy = latToY(center.lat, z); }
  else {
    const xs = points.map((p) => lonToX(p.lon, z)), ys = points.map((p) => latToY(p.lat, z));
    cx = (Math.min(...xs) + Math.max(...xs)) / 2; cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  }
  const x0 = cx - width / 2, y0 = cy - top / 2 - height / 2;
  const n = 2 ** z;
  const tiles = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + height - 1) / TILE); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + width - 1) / TILE); tx++) tiles.push({ z, x: ((tx % n) + n) % n, y: ty, dx: tx * TILE - x0, dy: ty * TILE - y0 });
  }
  if (tiles.length > limits.tiles) throw new Error(`The map needs ${tiles.length} tiles; the limit is ${limits.tiles}. Use a smaller width and height.`);
  return { z, cx, cy, x0, y0, tiles };
}

const BASEMAP_FILTERS = {
  standard: "",
  grayscale: '<feColorMatrix type="saturate" values="0"/>',
  muted: '<feColorMatrix type="saturate" values="0.3"/><feComponentTransfer><feFuncR type="linear" slope="0.75" intercept="0.22"/><feFuncG type="linear" slope="0.75" intercept="0.22"/><feFuncB type="linear" slope="0.75" intercept="0.22"/></feComponentTransfer>',
  dark: '<feColorMatrix type="matrix" values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"/><feColorMatrix type="hueRotate" values="180"/><feColorMatrix type="saturate" values="0.35"/><feComponentTransfer><feFuncR type="linear" slope="0.8" intercept="0.02"/><feFuncG type="linear" slope="0.8" intercept="0.03"/><feFuncB type="linear" slope="0.8" intercept="0.06"/></feComponentTransfer>',
};
export const BASEMAPS = Object.keys(BASEMAP_FILTERS);

/**
 * Builds the map SVG. spec (from render_map, already checked): { width, height, basemap, tint, title, subtitle, titleBar,
 * legend, legendPosition, northArrow, rings, connect, layers: [{ name, points: [{lat, lon, label, color?, size?, shape?}], style }] }.
 * tiles: [{ dx, dy, png }] (png null when a tile failed). Returns the SVG string.
 */
export function osmMapSvg(spec, plan, tiles) {
  const { width: W, height: H } = spec;
  const dark = spec.basemap === "dark";
  const ink = dark ? "#e8edf3" : "#1d2433";
  const panel = dark ? "rgba(20,26,36,0.88)" : "rgba(255,255,255,0.92)";
  const panelStroke = dark ? "#3a4556" : "#c9d0da";
  const px = (p) => ({ x: lonToX(p.lon, plan.z) - plan.x0, y: latToY(p.lat, plan.z) - plan.y0 });
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`];
  const filter = BASEMAP_FILTERS[spec.basemap] || "";
  out.push("<defs>");
  if (filter) out.push(`<filter id="base" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">${filter}</filter>`);
  const halos = new Set();
  for (const l of spec.layers) if (l.style.labelStyle === "halo") halos.add(l.style.labelHalo);
  [...halos].forEach((c, i) => out.push(`<filter id="halo${i}" x="-10%" y="-40%" width="120%" height="180%"><feMorphology in="SourceAlpha" operator="dilate" radius="2.2" result="d"/><feFlood flood-color="${c}"/><feComposite in2="d" operator="in" result="h"/><feMerge><feMergeNode in="h"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`));
  out.push("</defs>");
  out.push(`<rect width="${W}" height="${H}" fill="${dark ? "#1b2330" : "#e9edf1"}"/>`);
  out.push(`<g${filter ? ' filter="url(#base)"' : ""}>`);
  for (const t of tiles) if (t.png) out.push(`<image x="${t.dx.toFixed(1)}" y="${t.dy.toFixed(1)}" width="${TILE}" height="${TILE}" xlink:href="data:image/png;base64,${t.png.toString("base64")}"/>`);
  out.push("</g>");
  if (spec.tint) out.push(`<rect width="${W}" height="${H}" fill="${spec.tint.color}" fill-opacity="${spec.tint.opacity}"/>`);
  const failed = tiles.filter((t) => !t.png).length;
  // reserved areas (title bar, legend, scale bar, attribution) labels avoid
  const reserved = [];
  const top = spec.titleBar ? spec.titleBar.height : 0;
  if (top) reserved.push({ x0: 0, y0: 0, x1: W, y1: top });
  const attrSize = Math.max(12, Math.round(W / 110));
  const attrW = textWidth(OSM_ATTRIBUTION, attrSize) + 16, attrH = attrSize + 10;
  reserved.push({ x0: W - attrW, y0: H - attrH, x1: W, y1: H });
  const target = spec.layers.flatMap((l) => l.points.map((p) => ({ ...p, style: l.style }))).find((p) => p.style.target);
  const tp = target ? px(target) : null;
  const mpp = metresPerPixel(target?.lat ?? spec.layers[0].points[0].lat, plan.z);
  // rings around the target
  if (tp) for (const km of spec.rings.km) {
    const r = (km * 1000) / mpp;
    out.push(`<circle cx="${tp.x.toFixed(1)}" cy="${tp.y.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="${spec.rings.color}" stroke-width="${spec.rings.width}" stroke-dasharray="${spec.rings.dashed ? "8 6" : "none"}" stroke-opacity="0.9"/>`);
    out.push(`<text x="${(tp.x + r * 0.7071 + 4).toFixed(1)}" y="${(tp.y - r * 0.7071 - 4).toFixed(1)}" font-size="${Math.round(attrSize * 1.05)}" fill="${spec.rings.color}" font-weight="bold">${esc(distLabel(Math.round(km * 1000)))}</text>`);
  }
  // lines from the target
  if (tp && spec.connect) for (const l of spec.layers) if (!l.style.target) for (const p of l.points) { const q = px(p); out.push(`<line x1="${tp.x.toFixed(1)}" y1="${tp.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}" stroke="${spec.connect.color}" stroke-width="${spec.connect.width}" stroke-opacity="0.8"${spec.connect.dashed ? ' stroke-dasharray="6 5"' : ""}/>`); }
  // markers: targets last so they sit on top
  const all = [];
  for (const l of [...spec.layers].sort((a, b) => Number(a.style.target) - Number(b.style.target))) for (const p of l.points) all.push({ p, s: l.style, ...px(p) });
  const boxes = all.map((m) => { const r = (m.p.size || m.s.size) / 2 + 2; return { x0: m.x - r, y0: m.y - r, x1: m.x + r, y1: m.y + r }; });
  for (const m of all) out.push(marker(m.p.shape || m.s.shape, m.x, m.y, m.p.size || m.s.size, m.p.color || m.s.color, m.s.outline, m.s.outlineWidth, m.s.opacity));
  // labels: greedy placement around each marker, avoiding markers, other labels and reserved areas
  const hit = (b) => [...boxes, ...reserved].some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
  const labels = [];
  for (const m of [...all].sort((a, b) => Number(b.s.target) - Number(a.s.target))) {
    if (!m.s.labels || !m.p.label) continue;
    const size = m.s.labelSize, bold = m.s.target || m.s.labelBold;
    const raw = String(m.p.label), text = raw.length > 60 ? `${raw.slice(0, 58).trimEnd()}…` : raw;
    const w = textWidth(text, size, bold) + (m.s.labelStyle === "box" ? 12 : 4), h = size + (m.s.labelStyle === "box" ? 9 : 4);
    const r = (m.p.size || m.s.size) / 2 + 4;
    const offs = [[r, -h - 2], [r, 2], [-w - r, -h - 2], [-w - r, 2], [-w / 2, -h - r - 2], [-w / 2, r + 2], [r + 10, -h - 16], [-w - r - 10, 16], [r + 18, 18], [-w - r - 18, -h - 22]];
    let pick = null;
    for (const [dx, dy] of offs) { const b = { x0: m.x + dx, y0: m.y + dy, x1: m.x + dx + w, y1: m.y + dy + h }; if (b.x0 >= 2 && b.x1 <= W - 2 && b.y0 >= top + 2 && b.y1 <= H - 2 && !hit(b)) { pick = b; break; } }
    if (!pick) { if (!m.s.target && labels.length > 40) continue; const b = { x0: Math.min(Math.max(m.x + r, 2), W - w - 2), y0: Math.min(Math.max(m.y - h - 2, top + 2), H - h - 2) }; pick = { ...b, x1: b.x0 + w, y1: b.y0 + h }; }
    boxes.push(pick); labels.push({ m, text, b: pick, size, bold });
  }
  for (const l of labels) {
    const nx = Math.max(l.b.x0, Math.min(l.m.x, l.b.x1)), ny = Math.max(l.b.y0, Math.min(l.m.y, l.b.y1));
    if (Math.hypot(nx - l.m.x, ny - l.m.y) > (l.m.p.size || l.m.s.size) / 2 + 8) out.push(`<line x1="${l.m.x.toFixed(1)}" y1="${l.m.y.toFixed(1)}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="${l.m.s.labelColor}" stroke-opacity="0.6" stroke-width="1"/>`);
  }
  const haloIds = [...halos];
  for (const l of labels) {
    const s = l.m.s;
    if (s.labelStyle === "box") {
      out.push(`<rect x="${l.b.x0.toFixed(1)}" y="${l.b.y0.toFixed(1)}" width="${(l.b.x1 - l.b.x0).toFixed(1)}" height="${(l.b.y1 - l.b.y0).toFixed(1)}" rx="4" fill="${s.labelBackground}" fill-opacity="0.92" stroke="${s.target ? s.color : s.labelBorder}"/>`);
      out.push(`<text x="${(l.b.x0 + 6).toFixed(1)}" y="${(l.b.y0 + l.size + 2).toFixed(1)}" font-size="${l.size}" fill="${s.labelColor}"${l.bold ? ' font-weight="bold"' : ""}>${esc(l.text)}</text>`);
    } else {
      const t = `<text x="${(l.b.x0 + 2).toFixed(1)}" y="${(l.b.y0 + l.size).toFixed(1)}" font-size="${l.size}" fill="${s.labelColor}"${l.bold ? ' font-weight="bold"' : ""}>${esc(l.text)}</text>`;
      out.push(s.labelStyle === "halo" ? `<g filter="url(#halo${haloIds.indexOf(s.labelHalo)})">${t}</g>` : t);
    }
  }
  // title bar
  if (spec.titleBar) {
    const tb = spec.titleBar;
    out.push(`<rect x="0" y="0" width="${W}" height="${tb.height}" fill="${tb.background}" fill-opacity="${tb.opacity}"/>`);
    out.push(`<text x="24" y="${spec.subtitle ? tb.titleSize + 14 : tb.height / 2 + tb.titleSize * 0.36}" font-size="${tb.titleSize}" font-weight="bold" fill="${tb.color}">${esc(spec.title)}</text>`);
    if (spec.subtitle) out.push(`<text x="24" y="${tb.titleSize + 14 + tb.subtitleSize + 8}" font-size="${tb.subtitleSize}" fill="${tb.color}" fill-opacity="0.85">${esc(spec.subtitle)}</text>`);
  }
  // legend
  const legendItems = spec.layers.filter((l) => l.name).map((l) => l.style.legend ? l : null).filter(Boolean);
  if (spec.legend && legendItems.length) {
    const fs = Math.max(13, Math.round(W / 95)), rowH = fs + 12;
    const lw = Math.max(...legendItems.map((l) => textWidth(l.name, fs))) + 56, lh = legendItems.length * rowH + 16;
    const pos = spec.legendPosition;
    const lx = pos.endsWith("left") ? 16 : W - lw - 16, ly = pos.startsWith("top") ? top + 16 : H - lh - (pos.endsWith("right") ? attrH + 10 : 64);
    out.push(`<rect x="${lx}" y="${ly}" width="${lw.toFixed(1)}" height="${lh}" rx="8" fill="${panel}" stroke="${panelStroke}"/>`);
    legendItems.forEach((l, i) => {
      const y = ly + 8 + i * rowH + rowH / 2;
      out.push(marker(l.style.shape, lx + 22, y, Math.min(18, l.style.size), l.style.color, l.style.outline, Math.min(2, l.style.outlineWidth), l.style.opacity));
      out.push(`<text x="${lx + 42}" y="${(y + fs * 0.36).toFixed(1)}" font-size="${fs}" fill="${ink}">${esc(l.name)}</text>`);
    });
  }
  // scale bar (bottom left)
  const barM = niceMetres(mpp * W * 0.18), barPx = barM / mpp;
  const sx = 20, sy = H - 30, ss = Math.max(12, Math.round(W / 105));
  out.push(`<rect x="${sx - 8}" y="${sy - ss - 14}" width="${(barPx + 16 + textWidth(distLabel(barM), ss) + 10).toFixed(1)}" height="${ss + 30}" rx="6" fill="${panel}" stroke="${panelStroke}"/>`);
  out.push(`<rect x="${sx}" y="${sy}" width="${(barPx / 2).toFixed(1)}" height="7" fill="${ink}"/><rect x="${(sx + barPx / 2).toFixed(1)}" y="${sy}" width="${(barPx / 2).toFixed(1)}" height="7" fill="${dark ? "#1b2330" : "#ffffff"}" stroke="${ink}"/>`);
  out.push(`<text x="${sx}" y="${sy - 6}" font-size="${ss}" fill="${ink}">0</text><text x="${(sx + barPx + 6).toFixed(1)}" y="${sy + 7}" font-size="${ss}" fill="${ink}">${esc(distLabel(barM))}</text>`);
  // north arrow
  if (spec.northArrow) {
    const legendTopRight = spec.legend && legendItems.length && spec.legendPosition === "top-right";
    const nx = legendTopRight ? 38 : W - 34, ny = top + 18;
    out.push(`<circle cx="${nx}" cy="${ny + 20}" r="22" fill="${panel}" stroke="${panelStroke}"/><path d="M ${nx} ${ny + 4} l 9 24 l -9 -6 l -9 6 z" fill="${ink}"/><text x="${nx}" y="${ny + 39}" font-size="10" font-weight="bold" text-anchor="middle" fill="${ink}">N</text>`);
  }
  if (failed) out.push(`<text x="${W / 2}" y="${top + 24}" font-size="14" text-anchor="middle" fill="${ink}">${failed} map tile${failed > 1 ? "s" : ""} could not be loaded</text>`);
  // attribution: always drawn, bottom right, on top of everything
  out.push(`<rect x="${(W - attrW).toFixed(1)}" y="${(H - attrH).toFixed(1)}" width="${attrW.toFixed(1)}" height="${attrH}" fill="${dark ? "rgba(20,26,36,0.85)" : "rgba(255,255,255,0.85)"}"/>`);
  out.push(`<text x="${(W - attrW + 8).toFixed(1)}" y="${(H - 6).toFixed(1)}" font-size="${attrSize}" fill="${ink}">${esc(OSM_ATTRIBUTION)}</text>`);
  out.push("</svg>");
  return out.join("");
}

/** Normalises render_map arguments (style values only; the points come from SQL). Throws Error with a reason Grok can fix. */
export function mapSpec(args, layersData, limits = MAP_LIMITS) {
  const width = Math.round(num(args.width, limits.minSize, limits.maxSize, 1400)), height = Math.round(num(args.height, limits.minSize, limits.maxSize, 1000));
  const basemap = BASEMAPS.includes(String(args.basemap || "").toLowerCase()) ? String(args.basemap).toLowerCase() : "standard";
  const dark = basemap === "dark";
  const title = String(args.title || "").replace(/\s+/g, " ").trim().slice(0, 100), subtitle = String(args.subtitle || "").replace(/\s+/g, " ").trim().slice(0, 160);
  const tbIn = args.title_bar || {};
  const titleSize = Math.round(num(tbIn.title_size, 14, 60, Math.max(20, Math.round(width / 52))));
  const subtitleSize = Math.round(num(tbIn.subtitle_size, 11, 36, Math.round(titleSize * 0.6)));
  const titleBar = title ? { background: safeColor(tbIn.background, dark ? "#121821" : "#ffffff"), color: safeColor(tbIn.color, dark ? "#ffffff" : "#1d2433"), opacity: num(tbIn.opacity, 0, 1, 0.94), titleSize, subtitleSize, height: Math.round(titleSize + 30 + (subtitle ? subtitleSize + 10 : 0)) } : null;
  const t = args.tint && safeColor(args.tint.color, null) ? { color: safeColor(args.tint.color), opacity: num(args.tint.opacity, 0, 0.7, 0.15) } : null;
  const ringsIn = args.rings || {};
  const rings = { km: (Array.isArray(ringsIn.km) ? ringsIn.km : Array.isArray(args.rings_km) ? args.rings_km : []).map(Number).filter((k) => k > 0 && k <= 500).slice(0, 6), color: safeColor(ringsIn.color, dark ? "#9ad1ff" : "#5a3fc0"), width: num(ringsIn.width, 0.5, 6, 2), dashed: ringsIn.dashed !== false };
  const connect = args.connect_to_target ? { color: safeColor(args.connect_to_target.color, dark ? "#cfd8e3" : "#56606f"), width: num(args.connect_to_target.width, 0.5, 6, 1.5), dashed: args.connect_to_target.dashed !== false } : null;
  const layers = layersData.map(({ layer: l, points }, i) => {
    const target = l.role === "target";
    const color = safeColor(l.color, target ? "#d7263d" : PALETTE[i % PALETTE.length]);
    const style = {
      target, color, outline: safeColor(l.outline, dark ? "#0d1117" : "#ffffff"), outlineWidth: num(l.outline_width, 0, 8, target ? 3 : 2), opacity: num(l.opacity, 0.1, 1, 1),
      size: num(l.size, 10, 60, target ? 24 : 14), shape: shapeOf(l.shape, target ? "star" : "circle"), labels: l.labels !== false, labelSize: Math.round(num(l.label_size, 9, 32, Math.max(13, Math.round(width / 100)))),
      labelColor: safeColor(l.label_color, dark ? "#f2f5f9" : "#1d2433"), labelStyle: ["halo", "box", "plain"].includes(l.label_style) ? l.label_style : "box", labelHalo: safeColor(l.label_halo, dark ? "#0d1117" : "#ffffff"),
      labelBackground: safeColor(l.label_background, dark ? "#141a24" : "#ffffff"), labelBorder: safeColor(l.label_border, dark ? "#3a4556" : "#c9d0da"), labelBold: l.label_bold === true, legend: l.legend !== false,
    };
    return { name: String(l.name || (target ? "Target well" : "")).slice(0, 60), style, points };
  });
  const legendPosition = ["top-left", "top-right", "bottom-left", "bottom-right"].includes(args.legend_position) ? args.legend_position : "top-left";
  return { width, height, basemap, tint: t, title, subtitle, titleBar, rings, connect, layers, legend: args.legend !== false, legendPosition, northArrow: args.north_arrow !== false, zoom: args.zoom, centerOn: args.center_on === "fit" ? "fit" : "target", extentKm: args.extent_km, padding: Math.round(num(args.padding, 20, 400, 80)) };
}

/** Points of one layer from query rows: lat, lon (required), label, and optional per-row color, size, shape, approx. */
export function layerPoints(data, labelColumn, max) {
  const idx = (n) => data.columns.findIndex((c) => c.toLowerCase() === String(n).toLowerCase());
  const lat = idx("lat"), lon = idx("lon");
  if (lat < 0 || lon < 0) throw new Error(`A map layer SELECT needs lat and lon columns (it has ${data.columns.join(", ")}).`);
  const label = idx(labelColumn || "label"), color = idx("color"), size = idx("size"), shape = idx("shape"), approx = idx("approx");
  return data.rows.map((r) => ({
    lat: Number(r[lat]), lon: Number(r[lon]),
    label: label >= 0 && r[label] != null ? `${approx >= 0 && (r[approx] === true || r[approx] === "true") ? "≈ " : ""}${String(r[label]).slice(0, 60)}` : "",
    ...(color >= 0 && safeColor(r[color], null) ? { color: safeColor(r[color]) } : {}),
    ...(size >= 0 && Number(r[size]) > 0 ? { size: num(r[size], 10, 60, 14) } : {}),
    ...(shape >= 0 && SHAPES.includes(String(r[shape])) ? { shape: String(r[shape]) } : {}),
  })).filter((p) => r0(p)).slice(0, max);
}
const r0 = (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180 && !(p.lat === 0 && p.lon === 0);

/** Renders the map PNG. getTile(z, x, y) -> Buffer | null. Returns { png, zoom, tiles, failedTiles, points }. */
export async function renderOsmMap(spec, getTile, limits = MAP_LIMITS) {
  const points = spec.layers.flatMap((l) => l.points.map((p) => ({ ...p, target: l.style.target })));
  if (!points.length) throw new Error("The map has no points with lat and lon.");
  const plan = planMap({ points, width: spec.width, height: spec.height, top: spec.titleBar?.height || 0, padding: spec.padding, zoom: spec.zoom, centerOn: spec.centerOn, extentKm: spec.extentKm }, limits);
  const tiles = [];
  let next = 0;
  const worker = async () => { while (next < plan.tiles.length) { const t = plan.tiles[next++]; let png = null; try { png = await getTile(t.z, t.x, t.y); } catch { png = null; } tiles.push({ ...t, png }); } };
  await Promise.all(Array.from({ length: limits.fetchConcurrency }, worker));
  const failedTiles = tiles.filter((t) => !t.png).length;
  if (failedTiles === tiles.length && tiles.length) throw new Error("OpenStreetMap tiles could not be loaded right now.");
  const svg = osmMapSvg(spec, plan, tiles);
  return { png: svgToPng(svg, spec.width), zoom: plan.z, tiles: tiles.length, failedTiles, points: points.length };
}

// ---------- tile cache (our Storage) ----------
const maxAge = (headers, now) => {
  const cc = String(headers.get?.("cache-control") || "");
  const m = /max-age=(\d+)/i.exec(cc);
  if (m) return now + Number(m[1]) * 1000;
  const exp = Date.parse(String(headers.get?.("expires") || ""));
  return Number.isFinite(exp) ? exp : now + MAP_LIMITS.tileMinTtlMs;
};
/**
 * OSM tiles with a Storage cache. bucket: a firebase-admin Storage bucket (or a fake with file(path).{exists,download,save,
 * getMetadata,setMetadata}). Keeps a small in-memory cache too. Returns getTile(z, x, y) -> Buffer.
 */
export function makeTileSource({ bucket, fetchImpl = globalThis.fetch, now = Date.now, prefix = "aer-cache/osm", memory = new Map(), memoryMax = 400 }) {
  const remember = (key, buf) => { memory.set(key, buf); if (memory.size > memoryMax) memory.delete(memory.keys().next().value); return buf; };
  return async function getTile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    if (memory.has(key)) return memory.get(key);
    const file = bucket.file(`${prefix}/${key}.png`);
    let cached = null, meta = {};
    try {
      const [exists] = await file.exists();
      if (exists) { [meta] = await file.getMetadata(); cached = meta; }
    } catch { cached = null; }
    const m = cached?.metadata || {};
    if (cached && Number(m.expiresAt) > now()) { const [buf] = await file.download(); return remember(key, buf); }
    const headers = { "User-Agent": OSM_USER_AGENT, Accept: "image/png" };
    if (m.etag) headers["If-None-Match"] = m.etag;
    if (m.lastModified) headers["If-Modified-Since"] = m.lastModified;
    const url = OSM_TILE_URL.replace("{z}", z).replace("{x}", x).replace("{y}", y);
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(MAP_LIMITS.tileTimeoutMs) });
    if (res.status === 304 && cached) {
      const [buf] = await file.download();
      await file.setMetadata({ metadata: { ...m, expiresAt: String(maxAge(res.headers, now())) } }).catch(() => {});
      return remember(key, buf);
    }
    if (!res.ok) {
      if (cached) { const [buf] = await file.download(); return remember(key, buf); }
      throw new Error(`tile ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf[0] !== 0x89 || buf[1] !== 0x50) throw new Error("not a PNG tile");
    const metadata = { expiresAt: String(maxAge(res.headers, now())), ...(res.headers.get("etag") ? { etag: res.headers.get("etag") } : {}), ...(res.headers.get("last-modified") ? { lastModified: res.headers.get("last-modified") } : {}), source: "tile.openstreetmap.org" };
    await file.save(buf, { contentType: "image/png", resumable: false, metadata: { metadata } }).catch(() => {});
    return remember(key, buf);
  };
}
