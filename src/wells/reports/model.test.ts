import { describe, expect, it } from "vitest";
import { activityKind, calm, casingProgram, packOf, parseRecs, pumps, rowsOf, summaryDays, targetsOf, usedProducts } from "./model";

const rep = (n: number, extra: Record<string, unknown> = {}) => ({ reportNumber: n, reportDay: `2026-10-0${n}`, holeSectionType: "Main", drilling: { drillinginfo: { activity: "Drilling", depthMD: 100 * n } }, ...extra });

describe("reports model", () => {
  it("builds sorted rows and leaves missing values empty (never 0)", () => {
    const rows = rowsOf({ b: rep(2, { mudProperties: { waterbasedunweighted: { density: 1010, funnelViscosity: 40, time: "08:00" } } }), a: rep(1) }, { b: { used: { lines: [{ productname: "Gel", used: 3 }, { productname: "Soda", used: 0 }] } } });
    expect(rows.map((r) => r.n)).toEqual([1, 2]);
    expect(rows[0].density).toBeNull(); expect(rows[0].productsUsed).toBeNull();
    expect(rows[1].density).toBe(1010); expect(rows[1].productsUsed).toBe(1);
  });
  it("maps activities to icon kinds", () => {
    expect(activityKind("Drilling ahead")).toBe("Drilling");
    expect(activityKind("Tripping out")).toBe("Tripping");
    expect(activityKind("Running casing")).toBe("Running Casing");
  });
  it("reads targets and recommendation groups from free text", () => {
    const text = "Maintain viscosity at 45 s/L\nWater loss 8-10 cc's\nAdd 100 m3's of surface volume.\nPRODUCTS (as needed):\n- ADD GEL\n** CALL WHEN DENSITY REACHES 1080 **";
    const t = targetsOf(text);
    expect(t).toEqual({ visc: 45, waterloss: [8, 10], densityAlert: 1080, surfaceVolume: 100 });
    const r = parseRecs(text);
    expect(r.alerts).toHaveLength(1);
    expect(r.groups.find((g) => g.title === "PRODUCTS")?.items).toEqual(["ADD GEL"]);
    expect(calm("ADD GEL TO PH 9")).toBe("Add gel to pH 9");
  });
  it("splits the summary by day", () => {
    expect(summaryDays("Oct-1\nDrilled to 500 m. Mixed gel\nOct-2\nTripped")).toEqual([{ day: "Oct-1", lines: ["Drilled to 500 m", "Mixed gel"] }, { day: "Oct-2", lines: ["Tripped"] }]);
  });
  it("never shows money in summaries or recommendations", () => {
    expect(summaryDays("Oct-1\nDrilled to 500 m\nTotal Cost $101,164.14")).toEqual([{ day: "Oct-1", lines: ["Drilled to 500 m"] }]);
    expect(parseRecs("- Add gel\n- Daily cost 400").groups[0].items).toEqual(["Add gel"]);
  });
  it("keeps casing from earlier reports and marks where it came from", () => {
    const now = { casing: { ca1: { casingType: "Intermediate", casingOutsideDia: 177.8, casingSetAt: 1500 } } };
    const old = { casing: { ca1: { casingType: "Surface", casingOutsideDia: 244.5, casingSetAt: 600 } } };
    const c = casingProgram(now, [{ n: 1, raw: old }, { n: 3, raw: now }], 3);
    expect(c.map((x) => [x.type, x.onReport, x.from])).toEqual([["Surface", false, 1], ["Intermediate", true, 3]]);
  });
  it("lists only used products and pumps that have data, with no prices", () => {
    expect(usedProducts({ used: { lines: [{ productname: "Gel", unit: "22.7 kg", used: 4, remaining: 10, price: 30 }, { productname: "X", used: 0 }] } })).toEqual([{ name: "Gel", unit: "22.7 kg", used: 4, remaining: 10, pack: "sack" }]);
    expect(packOf("20 L")).toBe("pail"); expect(packOf("1 L")).toBe("litre");
    expect(pumps({ drilling: { pump: { duplexTriplex: "Triplex", liner: 152, strokePerMin: 88 } } }).map((p) => p.name)).toEqual(["Pump 1"]);
  });
});
