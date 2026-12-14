import { describe, expect, it } from "vitest";
import { pricingFromWell } from "./pricingFromDoc";
import type { Expanded } from "./onedoc";

const packed = (root: Record<string, unknown>): Expanded => ({
  root: { id: "w1", ...root },
  reports: { r1: { costs: { dailyTotalCost: 100, totalDailyCosts: 100 }, services: { price: 750, description: "x" }, otherServices: [{ key: "k1", price: 5, description: "y" }] } },
  inventory: { r1: { used: { part: "used", lines: [{ productname: "Barite", unit: "40 kg", price: 32.5 }, { productname: "Sand", unit: "1 unit" }] } } },
  groups: {
    inventory: { remainingAtEnd: { lines: [{ productname: "Zan", unit: "25 kg", price: 345 }] } },
    documents: { "page-000": { entries: [{ source: "pdfs", key: "a", name: "Report" }, { source: "tickets", key: "b", name: "CostSummaryTicket", date: "2026-12-13", pdfUrl: "u", money: true }] } },
  },
});

describe("prices inside the well doc", () => {
  it("rebuilds the pricing view from the doc in memory", () => {
    const p = pricingFromWell(packed({ pricingVersion: "indoc-1.0.0", pricelist: "Baytex" }))!;
    expect(p.pricelist).toBe("Baytex");
    expect(p.products["Barite|40 kg"].price).toBe(32.5);
    expect(p.products["Zan|25 kg"].price).toBe(345);
    expect(p.products["Sand|1 unit"]).toBeUndefined(); // no price, never invented
    expect(p.reports.r1.costs?.dailyTotalCost).toBe(100);
    expect(p.reports.r1.services).toEqual({ price: 750 });
    expect(p.reports.r1.otherServices?.k1).toEqual({ price: 5 });
    expect(p.reports.r1.used?.[1][2]).toBeNull();
    expect(p.moneyDocs.map((d) => d.key)).toEqual(["b"]);
  });
  it("shows nothing for a well without prices in its doc", () => {
    expect(pricingFromWell(packed({}))).toBeNull();
    expect(pricingFromWell(null)).toBeNull();
  });
});
