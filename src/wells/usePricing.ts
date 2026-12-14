import { useEffect, useState } from "react";
import type { WellPricing } from "../core/api";
import { loadWellPricing } from "./data";

/** This well's own prices, fetched only when this person's Show pricing switch is on.
 *  undefined = loading (or pricing off), null = no pricing copy for this well (no prices are shown). */
export function useWellPricing(id: string, enabled: boolean): WellPricing | null | undefined {
  const [state, setState] = useState<{ id: string; pricing: WellPricing | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadWellPricing(id).then((pricing) => { if (active) setState({ id, pricing }); });
    return () => { active = false; };
  }, [id, enabled]);
  if (!enabled) return undefined;
  return state?.id === id ? state.pricing : undefined;
}

/** Any date the mud man app writes ("2026-06-16", "Wed Jun 11 2025 16:53:20 GMT-0600 (…)", epoch ms) as "Jun 11, 2025". */
export function anyDay(value: unknown): string {
  if (value == null || value === "") return "—";
  const s = String(value);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : new Date(typeof value === "number" ? value : s.replace(/\s*\(.*\)\s*$/, ""));
  return Number.isNaN(d.getTime()) ? s.slice(0, 24) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export function anyWhen(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "";
  return new Date(n).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}
export const money = (v: unknown, d = 2) => { const n = Number(v); return v == null || v === "" || !Number.isFinite(n) ? "—" : `$${new Intl.NumberFormat("en-CA", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n)}`; };
