import { doc, getDoc } from "firebase/firestore";
import { db } from "../core/firebase";
import { fixture } from "./catalog";

/** Product Usage, On Rigs and Low stock by warehouse. Built by the box (usage_build.mjs) from the main wells and the v2 data, published as JSON text in views/{name}_p0.. with a small meta doc. No prices. */
export type Status = "order" | "soon" | "ok" | "over" | "unstocked" | "idle";
export type Urow = { key: string; name: string; pack: string; litre: boolean; container: string; uniquem: boolean; uniquemLabel: string; onHand: number; months: (number | null)[]; total: number; average: number; forecast30: number; forecast60: number; days: number | null; status: Status };
export type Pu = { generatedAt: string; months: string[]; partial: boolean; historyStart?: string; method: string; stockDate: string; summary: { reports: number; wells: number; lines: number; uniquem: number }; products: Urow[] };
export type Pack = { key: string; name: string; pack: string; litre: boolean; warehouses: number; wells: number; total: number; committed: number; available: number; inTransit: number; xpressNames: string[]; byWarehouse: { code: string; units: number; signedInStock?: number }[]; byWell: { id: string; name: string; rig: string; units: number }[] };
export type Prow = { key: string; name: string; pack: string; litre: boolean; delivered: number; transferredIn: number; returned: number; movedOut: number; counted: number; left: number | null };
export type Well = { id: string; name: string; rig: string; operator: string; paused: boolean; firstReport: string; lastReport: string; noReports: boolean; role: string; reason: string; includedIn: string; alongside: string[]; sentIn: number; productCount: number; counted: number; products: Prow[] };
export type Ix = { stockDate: string; stockAsOf: string; computedAt: string; summary: { warehouses: { units: number; committed: number; available: number; inTransit: number; productCount: number; warehouseCount: number }; wells: { units: number; delivered: number; transferredIn: number; returned: number; movedOut: number; productCount: number; wellCount: number; active: number; paused: number; groups: number; finished: number; noReports: number }; total: { units: number; productCount: number } }; products: Pack[]; wells: Well[]; unlinked: { name: string; pack: string; units: number }[] };
export type Lrow = { wh: string; whName?: string; key: string; name: string; pack: string; container: string; uniquem: boolean; inStock: number; pulled6?: number; last6?: number; perMonth: number; cover: number | null; status: string };
export type Low = { from6: string; tickets: number; warehouses: { code: string; name: string }[]; rows: Lrow[]; mim: { collectedAt: string; rows: Lrow[] } };

export type Meta = { version: number; parts: number; updatedAt: string; stockDate: string; attention?: number; groups?: number };
export type LowData = Low & { stockDate: string };

async function chunked<T>(name: string, tries = 3): Promise<{ data: T; meta: Meta } | null> {
  const fx = await fixture<{ data: T; meta: Meta }>(name); if (fx) return fx; // mockup preview only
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

const TZ = "America/Edmonton";
export function fmtDate(value: string | null | undefined) {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return new Date(value.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
}
