import { describe, expect, it } from "vitest";
import { fitWellsView, layoutLabels, leaderLine, lonToWorldX, rectsOverlap, latToWorldY, type LabelInput } from "./mapLayout";

const lat0 = 54.9123, lng0 = -118.4567;
const kmLat = 1 / 111, kmLng = 1 / (111 * Math.cos((lat0 * Math.PI) / 180));
const cluster = [
  { lat: lat0, lng: lng0 },
  { lat: lat0 + 0.9 * kmLat, lng: lng0 - 1.7 * kmLng },
  { lat: lat0 + 1.3 * kmLat, lng: lng0 - 1.9 * kmLng },
  { lat: lat0 + 1.6 * kmLat, lng: lng0 - 2.3 * kmLng },
  { lat: lat0 - 1.1 * kmLat, lng: lng0 + 1.4 * kmLng },
];

describe("fitWellsView", () => {
  it("zooms a tight 1-4 km cluster in so it fills the frame", () => {
    const W = 640, H = 290;
    const v = fitWellsView(cluster, W, H);
    const xs = cluster.map((p) => lonToWorldX(p.lng, v.zoom));
    const ys = cluster.map((p) => latToWorldY(p.lat, v.zoom));
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    // Cluster spans most of the usable frame (but leaves room for labels).
    expect(Math.max(spanX / W, spanY / H)).toBeGreaterThan(0.5);
    expect(spanX).toBeLessThanOrEqual(W - 192 + 1);
    expect(spanY).toBeLessThanOrEqual(H - 92 + 1);
    // Old default zoom 11 showed ~20 km across; the tight fit is well zoomed in.
    expect(v.zoom).toBeGreaterThan(12);
  });

  it("centres on the cluster", () => {
    const v = fitWellsView(cluster, 640, 290);
    const lats = cluster.map((p) => p.lat);
    expect(v.centerLat).toBeGreaterThan(Math.min(...lats) - 0.001);
    expect(v.centerLat).toBeLessThan(Math.max(...lats) + 0.001);
  });

  it("uses a sensible zoom for a single well and handles no wells", () => {
    expect(fitWellsView([{ lat: lat0, lng: lng0 }], 640, 290).zoom).toBe(14);
    expect(fitWellsView([], 640, 290).zoom).toBe(10);
  });
});

describe("layoutLabels", () => {
  const mk = (key: string, x: number, y: number, extra: Partial<LabelInput> = {}): LabelInput => ({ key, x, y, w: 120, h: 16, r: 5, ...extra });

  it("fans labels of a tight cluster so none overlap and none cover a dot", () => {
    const labels = [mk("t", 320, 150, { w: 150, h: 30, r: 7 }), mk("a", 290, 130), mk("b", 282, 122), mk("c", 272, 114), mk("d", 350, 175)];
    const placed = layoutLabels(labels, 640, 290);
    const vis = placed.filter((p) => !p.hidden);
    expect(vis).toHaveLength(5);
    for (let i = 0; i < vis.length; i++) {
      for (let j = i + 1; j < vis.length; j++) expect(rectsOverlap(vis[i].rect, vis[j].rect)).toBe(false);
      for (const l of labels) {
        const r = vis[i].rect;
        const nx = Math.max(r.x, Math.min(l.x, r.x + r.w));
        const ny = Math.max(r.y, Math.min(l.y, r.y + r.h));
        expect((nx - l.x) ** 2 + (ny - l.y) ** 2).toBeGreaterThanOrEqual(l.r * l.r);
      }
      const r = vis[i].rect;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(640);
      expect(r.y + r.h).toBeLessThanOrEqual(290);
    }
  });

  it("keeps manually moved labels at their offset and skips hidden ones", () => {
    const labels = [mk("a", 300, 150, { manual: { dx: 80, dy: -40 } }), mk("b", 330, 160, { hidden: true }), mk("c", 310, 140)];
    const placed = layoutLabels(labels, 640, 290);
    const a = placed.find((p) => p.key === "a")!;
    expect(a.rect.x + a.rect.w / 2).toBeCloseTo(380);
    expect(a.rect.y + a.rect.h / 2).toBeCloseTo(110);
    expect(placed.find((p) => p.key === "b")!.hidden).toBe(true);
    const c = placed.find((p) => p.key === "c")!;
    expect(rectsOverlap(a.rect, c.rect)).toBe(false);
  });
});

describe("leaderLine", () => {
  it("runs from the dot edge to the label edge", () => {
    const line = leaderLine(100, 100, 5, { x: 150, y: 92, w: 60, h: 16 })!;
    expect(line).not.toBeNull();
    expect(line.x1).toBeGreaterThan(100);
    expect(line.x2).toBeCloseTo(150);
  });

  it("returns null when the label sits on the dot", () => {
    expect(leaderLine(100, 100, 5, { x: 80, y: 92, w: 60, h: 16 })).toBeNull();
  });
});
