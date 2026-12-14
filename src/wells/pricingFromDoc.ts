import type { DocumentData } from "firebase/firestore";
import type { WellPricing } from "../core/api";
import type { Expanded } from "./onedoc";

/** Prices live INSIDE the well doc (one read): products.price, report.costs, price on every inventory line, services money fields,
 *  root.pricelist, and the Cost Summary PDFs as document entries with money: true. This rebuilds the WellPricing view the
 *  Pricing tabs use, from the well that is already in memory. null = this well has no prices in its doc (nothing is shown). */
const MONEY = /price|cost|invoice|^gst$|^pst$|^hst$|sale|amount|pricelist|accounting|discount/i;
type Doc = DocumentData;
const moneyOf = (o: Doc | null | undefined): Record<string, number | string | null> =>
  Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => MONEY.test(k) && (v == null || typeof v !== "object"))) as Record<string, number | string | null>;
const lines = (d: Doc | undefined): Doc[] => (Array.isArray(d?.lines) ? (d?.lines as Doc[]) : Object.values((d?.value || {}) as object)).filter((x) => x && typeof x === "object") as Doc[];
const priceOf = (v: unknown) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export function pricingFromWell(packed: Expanded | null | undefined): WellPricing | null {
  if (!packed || packed.root.pricingVersion == null) return null;
  const products: WellPricing["products"] = {};
  const take = (name: unknown, unit: unknown, price: unknown, from: string) => {
    const p = priceOf(price);
    if (!name || p == null || !(p > 0)) return;
    products[name + "|" + (unit ?? "")] = { name: String(name), unit: String(unit ?? ""), price: Math.round(p * 100) / 100, from };
  };
  const reports: WellPricing["reports"] = {};
  for (const rid of Object.keys(packed.reports).sort()) {
    const r = packed.reports[rid]; const inv = packed.inventory[rid] || {};
    const P: WellPricing["reports"][string] = {};
    if (r.costs && typeof r.costs === "object") P.costs = r.costs as Record<string, number | string | null>;
    if (r.services && typeof r.services === "object") { const m = moneyOf(r.services); if (Object.keys(m).length) P.services = m; }
    if (Array.isArray(r.otherServices)) { const o = Object.fromEntries((r.otherServices as Doc[]).map((x) => [String(x.key), moneyOf(x)])); if (Object.keys(o).length) P.otherServices = o; }
    for (const part of ["initials", "used", "remainingInventoryAfterReport"]) for (const l of lines(inv[part])) take(l.productname, l.unit, l.price, rid);
    for (const side of ["received", "returned"]) for (const t of lines(inv[side])) for (const x of Object.values((t[side + "detail"] || {}) as Record<string, Doc>)) if (x && typeof x === "object") take(x.productname, x.unit, x.price, rid);
    if (lines(inv.used).length) P.used = lines(inv.used).map((l) => [String(l.productname ?? ""), String(l.unit ?? ""), priceOf(l.price)] as [string, string, number | null]);
    if (Object.keys(P).length) reports[rid] = P;
  }
  for (const l of lines(packed.groups.inventory?.remainingAtEnd)) take(l.productname, l.unit, l.price, "wellEnd");
  const pdfs = Object.values(packed.groups.documents || {}).flatMap((page) => (Array.isArray((page as Doc).entries) ? ((page as Doc).entries as Doc[]) : [])).filter((e) => e.money);
  return {
    wellId: String(packed.root.id ?? ""), pricelist: typeof packed.root.pricelist === "string" ? packed.root.pricelist : null, builtAt: null,
    products, reports, moneyDocs: pdfs.map((e) => ({ source: e.source, key: e.key, name: e.name, date: e.date, year: e.year ?? null, month: e.month ?? null, day: e.day ?? null, hour: e.hour ?? null, min: e.min ?? null, submitted_epoc: e.submitted_epoc ?? null, pdfUrl: e.pdfUrl, ref: e.ref })),
  };
}
