import { doc, getDoc } from "firebase/firestore";
import { db } from "../core/firebase";
import type { StockSplit } from "./stockSplit";

/** Product Usage, On Rigs and Low stock by warehouse. Built by the box (usage_build.mjs) from the main wells and the v2 data, published as JSON text in views/{name}_p0.. with a small meta doc. No prices. */
export type Status = "order" | "soon" | "ok" | "over" | "unstocked" | "idle";
export type Urow = { stock?: StockSplit; stockKeys?: string[]; daily?: number; readQty?: number; key: string; name: string; pack: string; litre: boolean; container: string; uniquem: boolean; uniquemLabel: string; onHand: number; months: (number | null)[]; total: number; average: number; forecast30: number; forecast60: number; days: number | null; status: Status };
export type Places = { xpress: string; mim: string; rigs: string };
export type Pu = { places?: Places; generatedAt: string; months: string[]; partial: boolean; historyStart?: string; method: string; stockDate: string; summary: { reports: number; wells: number; lines: number; uniquem: number }; products: Urow[] };
export type Pack = { key: string; name: string; pack: string; litre: boolean; warehouses: number; wells: number; total: number; committed: number; available: number; inTransit: number; xpressNames: string[]; byWarehouse: { code: string; units: number; signedInStock?: number }[]; byWell: { id: string; name: string; rig: string; units: number }[] };
export type Prow = { key: string; name: string; pack: string; litre: boolean; delivered: number; transferredIn: number; returned: number; movedOut: number; counted: number; left: number | null };
export type Well = { id: string; name: string; rig: string; operator: string; paused: boolean; firstReport: string; lastReport: string; noReports: boolean; role: string; reason: string; includedIn: string; alongside: string[]; sentIn: number; productCount: number; counted: number; products: Prow[] };
export type Ix = { stockDate: string; stockAsOf: string; computedAt: string; summary: { warehouses: { units: number; committed: number; available: number; inTransit: number; productCount: number; warehouseCount: number }; wells: { units: number; delivered: number; transferredIn: number; returned: number; movedOut: number; productCount: number; wellCount: number; active: number; paused: number; groups: number; finished: number; noReports: number }; total: { units: number; productCount: number } }; products: Pack[]; wells: Well[]; unlinked: { name: string; pack: string; units: number }[] };
export type Lrow = { allPlaces?: number | null; wh: string; whName?: string; key: string; name: string; pack: string; container: string; uniquem: boolean; inStock: number; pulled6?: number; last6?: number; perMonth: number; cover: number | null; status: string };
export type Low = { from6: string; tickets: number; warehouses: { code: string; name: string }[]; rows: Lrow[]; mim: { collectedAt: string; rows: Lrow[] } };

export type Meta = { version: number; parts: number; updatedAt: string; stockDate: string; attention?: number; groups?: number };
export type LowData = Low & { stockDate: string };

async function chunked<T>(name: string, tries = 3): Promise<{ data: T; meta: Meta } | null> {
  if (import.meta.env.DEV) {
    const mock = (globalThis as { __UNIQ_PREVIEW_V2__?: Record<string, unknown> }).__UNIQ_PREVIEW_V2__?.[name];
    if (mock) return { data: mock as T, meta: { version: 1, parts: 1, updatedAt: "2026-12-18T12:00:00Z", stockDate: "2026-12-18" } };
  }
  for (let attempt = 0; attempt < tries; attempt++) {
    const metaSnap = await getDoc(doc(db, "inventoryBot", "v2", "views", name));
    if (!metaSnap.exists()) return null;
    const meta = metaSnap.data() as Meta;
    const parts = await Promise.all(Array.from({ length: meta.parts }, (_, i) => getDoc(doc(db, "inventoryBot", "v2", "views", name + "_p" + i))));
    // A rebuild can land between the reads: retry until every part belongs to the same version.
    if (parts.every((p) => p.exists() && (p.data() as { version: number }).version === meta.version)) {
      return { data: JSON.parse(parts.map((p) => (p.data() as { json: string }).json).join("")) as T, meta };
    }
  }
  throw new Error("The numbers were being refreshed. Try again in a moment.");
}
export const loadUsage = () => chunked<Pu>("usage");
export const loadOnRigs = () => chunked<Ix>("onRigs");
export const loadLowStock = () => chunked<LowData>("lowStock");
/** Inventory Count rows, matched on the server (MIM folded into products by name, typo and pack size). */
export type CountRow = { productId?: string; mimNegative?: boolean; imageKey?: string; mergedFrom?: string[]; key: string; name: string; pack: string; litre: boolean; xpress: number; mim: number; rigs: number; total: number; xpressNames: string[]; byWarehouse: { code: string; units: number; signedInStock?: number }[]; wellCount: number; byWell: { id: string; name: string; rig: string; units: number }[]; mimRows: { name: string; pack: string; qty: number }[]; how: string };
export type PackagingRow = { key: string; name: string; pack: string; xpress: number; mim: number; rigs: number; total: number; mimRows: { name: string; pack: string; qty: number }[] };
export type CountData = { places?: Places; packaging?: PackagingRow[]; stockDate: string; computedAt: string; mim: { collectedAt: string; warehouse: string }; stats: Record<string, number>; summary: { warehouseCount: number; rigGroups: number }; rows: CountRow[] };
export const loadInventoryCount = () => chunked<CountData>("inventoryCount");

/** Product names and each product's newest Xpress tickets, built by the box (v2_sync.mjs) into views/productCatalog. No prices. */
export type CatProduct = { id: string; name: string; unit: string; xpressNames: string[]; mimNames: string[]; appNames: string[] };
export type RecentTicket = { id: string; number: string; typeLabel: string; date: string; customer: string; warehouseCode: string; warehouseName: string; hasPdf: boolean; lines: { qty: number | null; unit: string }[] };
export type ProductCatalog = { generatedAt: string; products: CatProduct[]; recent: Record<string, { total: number; tickets: RecentTicket[] }> };
export const loadProductCatalog = () => chunked<ProductCatalog>("productCatalog");
/** One picture per merged product: every name the product goes by -> its image key (views/productImages, written with inventoryCount). */
export async function loadProductImages(): Promise<Record<string, string>> {
  const snap = await getDoc(doc(db, "inventoryBot", "v2", "views", "productImages"));
  return snap.exists() ? ((snap.data() as { map?: Record<string, string> }).map || {}) : {};
}

const TZ = "America/Edmonton";
export function fmtDate(value: string | null | undefined) {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return new Date(value.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
}
