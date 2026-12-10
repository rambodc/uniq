// Pure numbers for the Products / Inventory tabs, from the well's own copy (reports' per-report inventory + products group).
// Nothing is invented: a missing value stays null / is left out.
import { listOf, num, packOf, type Pack } from "../reports/model";
type Doc = Record<string, unknown>;
type DocMap = Record<string, Doc>;
const obj = (v: unknown): Doc => (v && typeof v === "object" ? (v as Doc) : {});

export type Line = { name: string; unit: string; used: number; received: number; returned: number; remaining: number; pack: Pack };
export type Rep = { id: string; n: number; day: string; section: string; lines: Line[]; used: number; received: number; returned: number; stock: number | null };
export type Prod = { name: string; unit: string; pack: Pack; initial: number; received: number; returned: number; used: number; left: number; first: string; last: string; reports: number; perRep: number[] };
export type Model = { reps: Rep[]; prods: Prod[]; sections: string[]; days: number };

const isoDay = (v: unknown) => { const s = String(v || ""); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ""; };

export function buildModel(reports: DocMap | null, inv: Record<string, DocMap> | null, products: DocMap | null): Model {
  const reps: Rep[] = Object.entries(reports || {}).map(([id, r]) => {
    const part = obj((inv || {})[id]);
    const lines: Line[] = listOf(obj(part.used).lines).map((l) => ({ name: String(l.productname || "Product"), unit: String(l.unit || ""), used: num(l.used) || 0, received: num(l.unitReceived) || 0, returned: num(l.unitReturned) || 0, remaining: num(l.remaining) || 0, pack: packOf(String(l.unit || "")) }));
    const rem = listOf(obj(part.remainingInventoryAfterReport).lines);
    const stock = rem.length ? rem.reduce((a, l) => a + (num(l.remaining) || 0), 0) : lines.length ? lines.reduce((a, l) => a + l.remaining, 0) : null;
    const sum = (k: "used" | "received" | "returned") => lines.reduce((a, l) => a + l[k], 0);
    return { id, n: num(r.reportNumber) || 0, day: isoDay(r.reportDay || r.date), section: String(r.holeSectionType || ""), lines, used: sum("used"), received: sum("received"), returned: sum("returned"), stock };
  }).sort((a, b) => a.day.localeCompare(b.day) || a.n - b.n);
  const prods: Prod[] = Object.values(products || {}).map((p) => {
    const name = String(p.name || ""), unit = String(p.unit || "");
    return { name, unit, pack: packOf(unit), initial: num(p.initialQty) || 0, received: num(p.totalReceived) || 0, returned: num(p.totalReturned) || 0, used: num(p.totalUsed) || 0, left: num(p.remainingAtEnd) || 0,
      first: String(p.firstUsedDate || ""), last: String(p.lastUsedDate || ""), reports: num(p.reportsUsedIn) || 0, perRep: reps.map((r) => r.lines.filter((l) => l.name === name && l.unit === unit).reduce((a, l) => a + l.used, 0)) };
  }).sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
  const sections = [...new Set(reps.map((r) => r.section).filter(Boolean))];
  return { reps, prods, sections, days: new Set(reps.filter((r) => r.used > 0).map((r) => r.day)).size };
}
export const key = (n: string, u: string) => `${n}|${u}`;

// ---- pricing (only the collapsed Cost & pricing section uses these) ----
export type Price = { name: string; unit: string; price: number };
export type Priced = Prod & { unitPrice: number | null; cost: number | null; why: "ok" | "no price in list" | "pack size differs" };
/** Cost = packs used x list price, only when the product is in the price list AND the pack size is the same. Otherwise left unpriced. */
export function priceProds(prods: Prod[], list: Price[]): Priced[] {
  const by = new Map<string, Price[]>();
  for (const p of list) by.set(p.name.toLowerCase(), [...(by.get(p.name.toLowerCase()) || []), p]);
  return prods.map((p) => {
    const cand = by.get(p.name.toLowerCase());
    if (!cand) return { ...p, unitPrice: null, cost: null, why: "no price in list" as const };
    const hit = cand.find((c) => c.unit.replace(/\s/g, "").toLowerCase() === p.unit.replace(/\s/g, "").toLowerCase());
    if (!hit || !(hit.price > 0)) return { ...p, unitPrice: null, cost: null, why: "pack size differs" as const };
    return { ...p, unitPrice: hit.price, cost: hit.price * p.used, why: "ok" as const };
  });
}
