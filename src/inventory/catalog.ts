import { useEffect, useState } from "react";
import { loadProductCatalog } from "./usageData";
import { pickPallet, type Pick } from "./packaging";

export type Product = import("./usageData").CatProduct;
export type Recent = import("./usageData").ProductCatalog["recent"];

export const nameKey = (s: string) => (s || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");
const fullKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export type Catalog = { ready: boolean; products: Product[]; recent: Recent; byId: Map<string, Product>; byName: Map<string, Product> };
const empty: Catalog = { ready: false, products: [], recent: {}, byId: new Map(), byName: new Map() };
let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;
export function loadCatalog(): Promise<Catalog> {
  if (cache) return Promise.resolve(cache);
  return (pending ||= loadProductCatalog().then((res) => {
    const c: Catalog = { ready: true, products: res?.data.products || [], recent: res?.data.recent || {}, byId: new Map(), byName: new Map() };
    for (const p of c.products) {
      c.byId.set(p.id, p);
      for (const n of [p.name, ...(p.xpressNames || []), ...(p.mimNames || []), ...(p.appNames || [])]) { c.byName.set(fullKey(n), p); }
    }
    return (cache = c);
  }).catch(() => { pending = null; return { ...empty, ready: true }; }));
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

