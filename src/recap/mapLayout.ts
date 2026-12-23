/** Pure geometry for the Recap Location Map: tight auto-fit and non-overlapping label layout. */

export const TILE_SIZE = 256;

export function lonToWorldX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

export function latToWorldY(lat: number, zoom: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * Math.pow(2, zoom);
}

export function worldXToLon(x: number, zoom: number): number {
  return (x / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180;
}

export function worldYToLat(y: number, zoom: number): number {
  const n = Math.PI - 2 * Math.PI * (y / (TILE_SIZE * Math.pow(2, zoom)));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export const MIN_ZOOM = 3;
export const MAX_ZOOM = 18;

export interface LatLng { lat: number; lng: number }

/**
 * Tight auto-fit: chooses the (fractional) zoom and centre so all wells fill the
 * frame with just enough padding for their callout labels.
 */
export function fitWellsView(points: LatLng[], W: number, H: number, padX = 96, padY = 46): { centerLat: number; centerLng: number; zoom: number } {
  const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0));
  if (!pts.length) return { centerLat: 55.82, centerLng: -115.63, zoom: 10 };
  const xs = pts.map((p) => lonToWorldX(p.lng, 0));
  const ys = pts.map((p) => latToWorldY(p.lat, 0));
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const availW = Math.max(40, W - padX * 2);
  const availH = Math.max(40, H - padY * 2);
  let zoom: number;
  if (spanX < 1e-12 && spanY < 1e-12) {
    zoom = 14;
  } else {
    const zx = spanX > 1e-12 ? Math.log2(availW / spanX) : Infinity;
    const zy = spanY > 1e-12 ? Math.log2(availH / spanY) : Infinity;
    zoom = Math.min(zx, zy);
  }
  zoom = Math.max(MIN_ZOOM, Math.min(16, zoom));
  return { centerLat: worldYToLat(cy, 0), centerLng: worldXToLon(cx, 0), zoom: Math.round(zoom * 1000) / 1000 };
}

export interface Rect { x: number; y: number; w: number; h: number }

export interface LabelInput {
  key: string;
  /** Well dot position in map logical pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Dot radius (for leader line trimming and dot avoidance). */
  r: number;
  /** Manual offset of the label centre relative to the dot, in logical pixels. */
  manual?: { dx: number; dy: number } | null;
  hidden?: boolean;
}

export interface LabelPlacement {
  key: string;
  rect: Rect;
  hidden: boolean;
  manual: boolean;
}

export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

function rectHitsCircle(rect: Rect, cx: number, cy: number, r: number): boolean {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  return (nx - cx) ** 2 + (ny - cy) ** 2 < r * r;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Places labels so no two visible labels overlap and no label covers a well dot.
 * Labels fan outward from the cluster centre. Manually moved labels keep their spot.
 */
export function layoutLabels(labels: LabelInput[], W: number, H: number, obstacles: Rect[] = []): LabelPlacement[] {
  const dots = labels.map((l) => ({ x: l.x, y: l.y, r: l.r + 4 }));
  const visible = labels.filter((l) => !l.hidden);
  const cx = visible.length ? visible.reduce((s, l) => s + l.x, 0) / visible.length : W / 2;
  const cy = visible.length ? visible.reduce((s, l) => s + l.y, 0) / visible.length : H / 2;
  const placed: Rect[] = [];
  const out = new Map<string, LabelPlacement>();
  const margin = 4;

  const cost = (rect: Rect, self: LabelInput) => {
    let c = 0;
    if (rect.x < margin || rect.y < margin || rect.x + rect.w > W - margin || rect.y + rect.h > H - margin) c += 1000;
    for (const p of placed) if (rectsOverlap(rect, p, 3)) c += 500;
    for (const o of obstacles) if (rectsOverlap(rect, o, 2)) c += 300;
    for (const d of dots) if (rectHitsCircle(rect, d.x, d.y, d.r)) c += 400;
    // Prefer being close to its own dot.
    const rcx = rect.x + rect.w / 2, rcy = rect.y + rect.h / 2;
    c += Math.hypot(rcx - self.x, rcy - self.y) * 0.05;
    return c;
  };

  // Manual labels first so automatic ones avoid them.
  const manual = labels.filter((l) => !l.hidden && l.manual);
  const auto = labels.filter((l) => !l.hidden && !l.manual);
  for (const l of labels) if (l.hidden) out.set(l.key, { key: l.key, rect: { x: l.x, y: l.y, w: l.w, h: l.h }, hidden: true, manual: false });

  for (const l of manual) {
    const m = l.manual!;
    const rect = {
      x: clamp(l.x + m.dx - l.w / 2, 2, Math.max(2, W - l.w - 2)),
      y: clamp(l.y + m.dy - l.h / 2, 2, Math.max(2, H - l.h - 2)),
      w: l.w,
      h: l.h,
    };
    placed.push(rect);
    out.set(l.key, { key: l.key, rect, hidden: false, manual: true });
  }

  // Outermost wells first (they have the clearest outward direction), then the rest.
  const order = [...auto].sort((a, b) => Math.hypot(b.x - cx, b.y - cy) - Math.hypot(a.x - cx, a.y - cy));
  const angles = [0, -30, 30, -60, 60, -90, 90, -120, 120, -150, 150, 180].map((d) => (d * Math.PI) / 180);
  for (const l of order) {
    let base = Math.atan2(l.y - cy, l.x - cx);
    if (Math.hypot(l.x - cx, l.y - cy) < 2) base = -Math.PI / 2; // single well at centre: prefer above
    let best: { rect: Rect; c: number } | null = null;
    for (const dist of [14, 26, 40, 58, 80, 106, 136]) {
      for (const da of angles) {
        const a = base + da;
        const ux = Math.cos(a), uy = Math.sin(a);
        // Distance from dot to label edge along the direction, then to centre.
        const reach = dist + l.r + (Math.abs(ux) * l.w) / 2 + (Math.abs(uy) * l.h) / 2;
        const rect = { x: l.x + ux * reach - l.w / 2, y: l.y + uy * reach - l.h / 2, w: l.w, h: l.h };
        const c = cost(rect, l) + Math.abs(da) * 4;
        if (!best || c < best.c) best = { rect, c };
        if (c < 1 + dist * 0.05 + Math.abs(da) * 4 + 0.001 && c < 100) break;
      }
      if (best && best.c < 100) break;
    }
    const rect = best!.rect;
    placed.push(rect);
    out.set(l.key, { key: l.key, rect, hidden: false, manual: false });
  }
  return labels.map((l) => out.get(l.key)!);
}

/** Straight leader line from a dot's edge to the label rectangle edge (null if the dot is inside the label). */
export function leaderLine(dx: number, dy: number, r: number, rect: Rect): { x1: number; y1: number; x2: number; y2: number } | null {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const vx = cx - dx;
  const vy = cy - dy;
  const len = Math.hypot(vx, vy);
  if (len < 0.001) return null;
  const ux = vx / len, uy = vy / len;
  // Distance from rect centre to its boundary along -u.
  const tx = Math.abs(ux) > 1e-9 ? rect.w / 2 / Math.abs(ux) : Infinity;
  const ty = Math.abs(uy) > 1e-9 ? rect.h / 2 / Math.abs(uy) : Infinity;
  const t = Math.min(tx, ty);
  if (len <= t + r) return null;
  return { x1: dx + ux * (r + 1), y1: dy + uy * (r + 1), x2: cx - ux * t, y2: cy - uy * t };
}
