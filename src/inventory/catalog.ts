import { useEffect, useState } from "react";
import { loadInventoryCount, loadProductCatalog, loadProductImages } from "./usageData";
import { applyChoice, KIND_LABEL, packKind, pickPallet, type Pick } from "./packaging";
import { samePack } from "./packSelect";
import { photoChoices, usePhotoChoices } from "./photoChoices";

export type Product = import("./usageData").CatProduct;
export type Recent = import("./usageData").ProductCatalog["recent"];

export const nameKey = (s: string) => (s || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");
export const fullKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Same rule as the box (lib/invXpress.js looseName): drop case, spaces, punctuation, sizes ("19 L", "19 Liters", "19LTR") and package words. */
const LOOSE_SIZE = /\b\d+(?:\.\d+)?\s*(?:kg|kgs|g|lb|lbs|l|lt|ltr|litre|liter|litres|liters|ml|m3)\b|\b\d+(?:\.\d+)?\s*l(?=pails?\b)/g;
const LOOSE_NOISE = /\b(?:pails?|drums?|totes?|bags?|sacks?|jugs?|buckets?)\b/g;
export const looseName = (raw: string) => (raw || "").toLowerCase().replace(/\(([^)]*)\)/g, (_m, inner: string) => (/[a-z]{3,}/.test(inner.replace(LOOSE_SIZE, " ").replace(LOOSE_NOISE, " ")) ? " " + inner + " " : " ")).replace(LOOSE_SIZE, " ").replace(LOOSE_NOISE, " ").replace(/[^a-z0-9]+/g, "");
const PACKAGING = /\bempty\s+(drums?|totes?|pails?|bags?)\b|\bpallets?\b|\bmsds\b|\bsds\s+books?\b/i;

export type Catalog = { ready: boolean; products: Product[]; recent: Recent; byId: Map<string, Product>; byName: Map<string, Product>; byLoose: Map<string, Product | null>; images: Map<string, string>; countNames: Map<string, CountHit>; countKeys: Set<string>; countRows: (CountHit & { pack: string })[] };
/** A product row of Inventory Count: its page address (product id, else n- + cleaned count name) and its picture key. */
export type CountHit = { page: string; imageKey?: string; name: string };
const empty: Catalog = { ready: false, products: [], recent: {}, byId: new Map(), byName: new Map(), byLoose: new Map(), images: new Map(), countNames: new Map(), countKeys: new Set(), countRows: [] };
let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;
export function loadCatalog(): Promise<Catalog> {
  if (cache) return Promise.resolve(cache);
  return (pending ||= Promise.all([loadProductCatalog(), loadProductImages().catch(() => ({})), loadInventoryCount().catch(() => null)]).then(([res, images, count]) => {
    const c: Catalog = { ready: true, products: res?.data.products || [], recent: res?.data.recent || {}, byId: new Map(), byName: new Map(), byLoose: new Map(), images: new Map(Object.entries(images)), countNames: new Map(), countKeys: new Set(), countRows: [] };
    for (const p of c.products) {
      c.byId.set(p.id, p);
      for (const n of [p.name, ...(p.xpressNames || []), ...(p.mimNames || []), ...(p.appNames || [])]) {
        c.byName.set(fullKey(n), p);
        const lk = looseName(n); if (lk.length < 4 || PACKAGING.test(n)) continue;
        const had = c.byLoose.get(lk); if (had === undefined) c.byLoose.set(lk, p); else if (had && had.id !== p.id) c.byLoose.set(lk, null);
      }
    }
    // Inventory Count rows know every Xpress and MIM name of a product, even when the product is not in the product list.
    // Used so every tab links to the same product page (Dec 16, 2026).
    for (const r of count?.data.rows || []) {
      const page = r.productId || "n-" + (nameKey(r.name) || fullKey(r.name));
      c.countKeys.add(page);
      c.countRows.push({ page, imageKey: r.imageKey, name: r.name, pack: r.pack });
      for (const n of [r.name, ...(r.xpressNames || []), ...(r.mimRows || []).map((m) => m.name)]) {
        const k = fullKey(n); if (!k) continue;
        if (!c.countNames.has(k)) c.countNames.set(k, { page, imageKey: r.imageKey, name: r.name });
      }
    }
    return (cache = c);
  }).catch(() => { pending = null; return { ...empty, ready: true, countNames: new Map(), countKeys: new Set(), countRows: [] }; }));
}
export function useCatalog(): Catalog {
  const [c, set] = useState<Catalog>(cache || empty);
  usePhotoChoices(); // re-render when a saved picture changes
  useEffect(() => { let live = true; loadCatalog().then((x) => live && set(x)); return () => { live = false; }; }, []);
  return c;
}
/** The product a stock row belongs to, by any of its names. */
export const productFor = (c: Catalog, name: string): Product | undefined => c.byName.get(fullKey(name)) || (PACKAGING.test(name) ? undefined : c.byLoose.get(looseName(name)) || undefined);
/** The picture key of a product: the merged product's key from the box (views/productImages), else its product id, else its loose name.
 *  So Xpress, MIM, rigs, Usage, Count and the product page all show the same picture for the same product. */
export const imageKeyFor = (c: Catalog, name: string) => c.images.get(fullKey(name)) || productFor(c, name)?.id || looseName(name) || nameKey(name) || name;
/** Address of a product page: the product id when we know it, else the cleaned name. */
const packKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9.]+/g, "");
/** A shortened list name (Low stock's MIM rows drop the size at the end: "CAL CHLORIDE TOTES" for "CAL CHLORIDE TOTES 1000KG")
 *  -> the one Inventory Count row with the same picture key and pack size, or the one row whose name starts with it. Only when exactly one row fits. */
function shortNameHit(c: Catalog, name: string, pack?: string): CountHit | undefined {
  if (!pack || PACKAGING.test(name)) return undefined;
  const pk = packKey(pack);
  const same = c.countRows.filter((r) => packKey(r.pack) === pk || samePack(r.pack, pack || ""));
  const img = imageKeyFor(c, name);
  const byImg = same.filter((r) => !!r.imageKey && r.imageKey === img);
  if (byImg.length === 1) return byImg[0];
  const fk = fullKey(name);
  const byPrefix = fk.length >= 4 ? same.filter((r) => fullKey(r.name).startsWith(fk)) : [];
  if (byPrefix.length === 1) return byPrefix[0];
  return undefined;
}
export const productKey = (c: Catalog, name: string, pack?: string) => productFor(c, name)?.id || c.countNames.get(fullKey(name))?.page || shortNameHit(c, name, pack)?.page || ownPage(c, name);
/** Page for a name that is not a known product. The cleaned name drops brackets, so "Soltex (Free Pilot Trial)" would land on
 *  the Soltex page; when the cleaned name belongs to a different product, the full name (brackets kept) is used instead. */
function ownPage(c: Catalog, name: string): string {
  const nk = nameKey(name), fk = fullKey(name);
  if (nk && fk && nk !== fk) {
    const owners = c.countRows.filter((r) => (nameKey(r.name) || fullKey(r.name)) === nk).map((r) => fullKey(r.name));
    if (owners.length && !owners.includes(fk)) return "n-" + fk;
  }
  return "n-" + (nk || fk);
}
/** Packaging (empty pails, pallets, MSDS books) has no product page. "40/PALLET" product names are products. */
export const isPackagingName = (name: string) => /^(empty\s+(drums?|totes?|pails?|bags?)\b|pallets?\b(?!\s*recycling)|msds\b|sds\s+books?\b)/i.test((name || "").trim());
/** The picture key of a product page address, so a page opened by an Xpress or MIM alias uses the same saved picture as the tabs. */
export const imageKeyOfPage = (c: Catalog, pageKey: string) => { for (const h of c.countNames.values()) if (h.page === pageKey && h.imageKey) return h.imageKey; return undefined; };
/** Address of a product page from a list row. The row's own name and pack size travel along (?row=&pack=) so the product page
 *  can preselect the pack tab he tapped (Dec 16, 2026: tapping a tote opened the drum tab). */
export const productHref = (c: Catalog, name: string, pack?: string, src?: "xpress" | "mim") => "/inventory-bot/product/" + encodeURIComponent(productKey(c, name, pack)) + "?row=" + encodeURIComponent(name) + (pack ? "&pack=" + encodeURIComponent(pack) : "") + (src ? "&src=" + src : "");
/** The pallet picture for one stock row. */
export const palletFor = (c: Catalog, name: string, unit: string): Pick => {
  const p = productFor(c, name);
  const auto = pickPallet(imageKeyFor(c, name), name, (unit || "").trim() ? unit : p?.unit || "");
  if (auto.kind === "icon") return auto;
  // A picture saved by an Inventory user wins over the automatic one (same picture on every tab).
  const saved = photoChoices().get(imageKeyFor(c, name));
  return saved ? applyChoice(auto, saved.picture, saved.whole === true) : auto;
};


/** Words for a product's package type ("Pails", "IBC totes", "Drums", "Sacks" …), so a search like "unicide tote" finds the tote. */
export const packWords = (name: string, pack?: string) => { const k = packKind(name, pack || ""); return k === "icon" ? "" : KIND_LABEL[k] + " " + k; };
