import { doc, getDoc } from "firebase/firestore";
import { db } from "../../core/firebase";
import { previewActive } from "../../auth/preview";
import type { Cust, Insights, Op, Point } from "./types";

type Raw = Record<string, unknown>;
let cache: Promise<Insights> | null = null;

async function read(name: string): Promise<Raw | null> {
  if (previewActive()) { // dev-only local screenshots: a copy of the precompute output served by Vite
    const all = (await (await fetch("/aer-insights-preview.json")).json()) as Record<string, Raw>;
    return all[name] ?? null;
  }
  try {
    const snap = await getDoc(doc(db, "aer", "_insights", "summaries", name));
    const json = snap.exists() ? snap.get("json") : null;
    return typeof json === "string" ? (JSON.parse(json) as Raw) : null;
  } catch {
    return null;
  }
}

/** Reads the six small summary docs once per visit (no live BigQuery from the browser). */
export function loadInsights(): Promise<Insights> {
  if (!cache) {
    cache = (async () => {
      const [meta, core, points, towers, drilling, customers] = await Promise.all(["meta", "core", "points", "towers", "drilling", "customers"].map(read));
      if (!meta || !core || !points || !towers || !drilling) throw new Error("missing");
      const byKey = (customers?.byKey || {}) as Record<string, Cust>;
      const has = !!customers;
      const cust = (k: string | null): Cust => (!has ? { s: "unknown" } : (k && byKey[k]) || { s: "none" });
      const ops = (core.ops as Omit<Op, "cust">[]).map((o) => ({ ...o, cust: cust(o.k) }));
      const pts = (points.pts as Omit<Point, "cust">[]).map((p) => ({ ...p, cust: cust(p.k).s }));
      return {
        meta: meta as unknown as Insights["meta"],
        ...(core as unknown as Pick<Insights, "zones" | "areas" | "weekly" | "month" | "zm" | "prevTotal" | "status" | "prodMonth">),
        ops, pts,
        twps: towers.twps as Insights["twps"],
        ...(drilling as unknown as Pick<Insights, "spw" | "contr" | "spuds">),
        hasCustomers: has,
        our: has ? (customers!.our as [number, number][]) : [],
      } as Insights;
    })();
    cache.catch(() => { cache = null; });
  }
  return cache;
}
