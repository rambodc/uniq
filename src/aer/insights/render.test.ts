import { describe, expect, it } from "vitest";
import { DEFAULT_UI, drilling, esc, formations, leadsTab, licences, mapTab, operators, overview, pinCard } from "./render";
import type { Insights } from "./types";

const op = { op: "ACME <b>OIL</b> LTD.", k: "acme", name: "Acme <b>", full: "Acme Oil Ltd.", ini: "AC", c: "#1ce7be", n: 4, hz: 3, depth: 3200, zones: [["MONTNEY FM", 3]] as [string, number][], areas: [["GRANDE PRAIRIE", 4]] as [string, number][], last2w: 1, prev: 2 };
const D = (customers: boolean): Insights => ({
  meta: { asof: "2026-12-08", spudAsof: "2026-12-08", spudFrom: "2026-12-01", win: ["2026-10-13", "2026-12-08"], prevWin: ["2026-08-18", "2026-10-12"], towerFrom: "2025-12-09", prodMonth: "2026-10", gaps: [["2026-11-02", "2026-11-23"]], builtAt: "2026-12-09T20:00:00Z", caveats: ["Operator badges are coloured initials, not company logos."] },
  ops: [{ ...op, cust: customers ? { s: "none" } : { s: "unknown" } }],
  zones: [{ z: "MONTNEY FM", n: 4, hz: 3, depth: 3200, ops: [["Acme", 4]], areas: [["GRANDE PRAIRIE", 4]], prev: 2 }],
  areas: [{ fc: "GRANDE PRAIRIE", n: 4, ops: [["Acme", 4]], zs: [["MONTNEY FM", 4]], prev: 2 }],
  weekly: [{ wk: "2026-11-30", n: 3, hz: 2, oil: 1, gas: 1, depth: 3000 }, { wk: "2026-12-07", n: 1, hz: 1, oil: 1, gas: 0, depth: 3100 }],
  month: [{ m: "2026-10", n: 2, hz: 2, depth: 3000, deep: 1, hzdepth: 3100 }, { m: "2026-11", n: 2, hz: 1, depth: 3300, deep: 1, hzdepth: 3400 }],
  zm: { "MONTNEY FM": { "2026-10": 2, "2026-11": 2 } }, prevTotal: 2, status: { FLOW: 10, PUMP: 5 }, prodMonth: [{ m: "2026-09", wells: 100 }, { m: "2026-10", wells: 101 }],
  pts: [{ d: "2026-12-07", lic: "0527593", op: "Acme <b>", k: "acme", z: "MONTNEY FM", dop: "HORIZONTAL", sub: "CRUDE OIL", depth: 3200, fc: "GRANDE PRAIRIE", dls: "04-10-039-09W5", lat: 55.1, lon: -118.8, cust: customers ? "none" : "unknown" }],
  twps: [], spw: [{ wk: "2026-11-30", n: 5, gap: false }, { wk: "2026-11-23", n: 0, gap: true }], contr: [{ c: "Precision Drilling Corporation", n: 3, rigs: 2 }],
  spuds: [{ d: "2026-12-07", name: "ACME 1", c: "Precision Drilling Corporation", rig: "145", op: "Acme <b>", z: "MONTNEY FM", depth: 3200, lat: 55, lon: -118 }],
  hasCustomers: customers, our: [],
});

describe("AER Insights render", () => {
  it("escapes data strings", () => {
    expect(esc(`<img src=x onerror="a">&'`)).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
    for (const html of [overview(D(true)), licences(D(true), DEFAULT_UI), operators(D(true), DEFAULT_UI), leadsTab(D(true)), drilling(D(true)), pinCard(D(true), D(true).pts[0])]) expect(html).not.toContain("<b>\"");
    expect(overview(D(true))).not.toContain("Acme <b>");
  });
  it("shows no prices and shows the spud gap", () => {
    const all = [overview(D(true)), licences(D(true), DEFAULT_UI), drilling(D(true)), formations(D(true)), mapTab(D(true), undefined, "", { win: 56, spuds: true, our: true, towers: true, pins: true, three: true, base: "voy" })].join("");
    expect(all).not.toMatch(/\$\s?\d/);
    expect(drilling(D(true))).toContain("Nov 2–29");
  });
  it("hides customer tags and leads without Wells access", () => {
    expect(leadsTab(D(false))).toContain("Wells mini app");
    expect(operators(D(false), DEFAULT_UI)).not.toContain("New lead");
    expect(operators(D(true), DEFAULT_UI)).toContain("New lead");
  });
});
