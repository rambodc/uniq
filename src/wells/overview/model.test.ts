import { describe, expect, it } from "vitest";
import { buildModel, exaggerate, legColor } from "./model";

const rep = (n: number, md: number, inc: number, section = "Main") => ({ reportNumber: n, reportDay: `2026-01-${String(n).padStart(2, "0")}`, holeSectionType: section, drilling: { drillinginfo: { depthMD: md, inclination: inc, azimuth: 90 } } });
const none = { products: null, documents: null, safety: null, notes: null };

describe("overview model", () => {
  it("splits a tracked two-leg well and branches leg 2 from its kickoff", () => {
    const reports = { a: rep(1, 600, 0, "Surface"), b: rep(2, 1500, 60), c: rep(3, 2800, 90), d: rep(4, 3000, 90), e: rep(5, 2200, 90), f: rep(6, 2500, 90) };
    const tracking = { volumeTracking: { numberOfLegs: 2, hg_LegStart: [0, 1600, 1800], hg_LegEnd: [0, 3000, 2500] } };
    const m = buildModel({ name: "T" }, { ...none, reports, tracking });
    expect(m.legs).toHaveLength(2);
    expect(m.legs[0].end).toBe(3000); expect(m.legs[1].start).toBe(1800); expect(m.legs[1].end).toBe(2500);
    expect(m.reports.filter((r) => r.leg === 1).map((r) => r.n)).toEqual([5, 6]);
    expect(m.legs[1].color).not.toBe(m.legs[0].color);
    expect(m.legs[1].path[0].md).toBe(1800);
  });
  it("keeps a single-leg well as one leg and never invents a depth", () => {
    const m = buildModel({ name: "S" }, { ...none, reports: { a: rep(1, 500, 0, "Surface"), b: rep(2, 2000, 85) }, tracking: null });
    expect(m.legs).toHaveLength(1);
    expect(m.legs[0].end).toBe(2000);
    expect(buildModel(null, { ...none, reports: null, tracking: null }).totalDepth).toBeNull();
  });
  it("exaggerates only below the target top and keeps order", () => {
    expect(exaggerate(100, 10, 500)).toBe(100);
    expect(exaggerate(510, 10, 500)).toBe(600);
    expect(exaggerate(520, 5, 500)).toBeGreaterThan(exaggerate(510, 5, 500));
    expect(new Set(Array.from({ length: 12 }, (_, i) => legColor(i))).size).toBe(12);
  });
});
