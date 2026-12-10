import { describe, expect, it } from "vitest";
import { cumulative, fromFirst, gaps, monthList, points, statusText, timeline, trend, waterCut, type WellAer } from "./model";

const aer: WellAer = {
  v: 1, hasData: true, m0: "2025-11", prodThrough: "2026-06", licence: "0510592",
  prod: { oil: [null, 10, 0, null, null, null, 30, 40], gas: [null, 1, 0, null, null, null, 2, 3], water: [null, 5, 0, null, null, null, 10, 20], hrs: [null, 700, 0, null, null, null, 720, 700] },
  lic: { issued: "2023-09-15", licensee: "STRATHCONA RESOURCES LTD." },
  well: { fluid: "CR-OIL", mode: "PUMP", statusDate: "2025-12-10", finished: "2023-11-17" },
  legs: [{ uwi: "02/04-21-037-01W4/0", fin: "2023-11-17", prod: true }, { uwi: "02/04-21-037-01W4/2", fin: "2025-11-29", prod: true }],
};
describe("well AER model", () => {
  it("builds month lists across a year end", () => { expect(monthList("2025-11", 3)).toEqual(["2025-11", "2025-12", "2026-01"]); });
  it("drops months before first production", () => { expect(fromFirst(points(aer))[0].m).toBe("2025-12"); });
  it("finds shut-in gaps between first and last volumes", () => { expect(gaps(points(aer), 3)).toEqual([{ from: 2, to: 5 }]); });
  it("computes water cut, trend and cumulative", () => {
    const pts = points(aer);
    expect(waterCut(pts[7])).toBeCloseTo(33.33, 1);
    expect(cumulative(pts, "oil").at(-1)).toBe(80);
    expect(trend(fromFirst(pts), "oil")).toBeNull(); // the 3 months before were shut in
    const flat = Array.from({ length: 6 }, (_, i) => ({ m: `2026-0${i + 1}`, oil: i < 3 ? 10 : 20, gas: 0, water: 0, hrs: 700 }));
    expect(trend(flat, "oil")).toBe(100);
  });
  it("describes the status in words", () => { expect(statusText(aer.well)).toBe("Crude oil · pumping"); expect(statusText(undefined)).toBe("Status not reported"); });
  it("tells the well story with re-entry and shut-in", () => {
    const t = timeline(aer).map((e) => e.title);
    expect(t[0]).toBe("Licence issued");
    expect(t).toContain("Re-entry drilled");
    expect(t).toContain("No volumes reported");
    expect(t.at(-1)).toBe("Latest volumes");
  });
});
