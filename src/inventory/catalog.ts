import { useEffect, useState } from "react";
import { previewActive } from "../auth/preview";
import { pickPallet, type Pick } from "./packaging";

/** Mockup only: while the preview runs, these read JSON copies of inventoryBot/v2 (read-only snapshots) from /__invbot/.
 *  Live, the product page needs the product list and a product's tickets published the same way as the other views. */
export async function fixture<T>(name: string): Promise<T | null> {
  if (!previewActive()) return null;
  const r = await fetch("/__invbot/" + name + ".json");
  return r.ok ? ((await r.json()) as T) : null;
}

export type Product = { id: string; name: string; unit: string; xpressNames: string[]; mimNames: string[]; appNames: string[] };
export type MiniTicket = { id: string; number: string; type: string; typeLabel: string; date: string; customer: string; warehouseCode: string; warehouseName: string; lsd: string; rig: string; hasPdf: boolean; lines: { name: string; description: string; qty: number | null; unit: string; productId: string }[] };

export const nameKey = (s: string) => (s || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");
const fullKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export type Catalog = { products: Product[]; byId: Map<string, Product>; byName: Map<string, Product> };
const empty: Catalog = { products: [], byId: new Map(), byName: new Map() };
let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;
export function loadCatalog(): Promise<Catalog> {
  if (cache) return Promise.resolve(cache);
  return (pending ||= fixture<Product[]>("products").then((list) => {
    const c: Catalog = { products: list || [], byId: new Map(), byName: new Map() };
    for (const p of c.products) {
      c.byId.set(p.id, p);
      for (const n of [p.name, ...(p.xpressNames || []), ...(p.mimNames || []), ...(p.appNames || [])]) { c.byName.set(fullKey(n), p); }
    }
    return (cache = c);
  }));
}
export function useCatalog(): Catalog {
  const [c, set] = useState<Catalog>(cache || empty);
  useEffect(() => { let live = true; loadCatalog().then((x) => live && set(x)); return () => { live = false; }; }, []);
  return c;
}
/** The product a stock row belongs to, by any of its names. */
export const productFor = (c: Catalog, name: string): Product | undefined => c.byName.get(fullKey(name));
/** Address of a product page: the product id when we know it, else the cleaned name. */
export const productKey = (c: Catalog, name: string) => productFor(c, name)?.id || "n-" + (nameKey(name) || fullKey(name));
export const productHref = (c: Catalog, name: string) => "/inventory-bot/product/" + encodeURIComponent(productKey(c, name));
/** The pallet picture for one stock row. */
export const palletFor = (c: Catalog, name: string, unit: string): Pick => { const p = productFor(c, name); return pickPallet(p?.id || nameKey(name) || name, name, (unit || "").trim() ? unit : p?.unit || ""); };

export async function loadProductTickets(): Promise<MiniTicket[]> { return (await fixture<MiniTicket[]>("tickets")) || []; }
