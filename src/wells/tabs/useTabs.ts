import { useEffect, useState } from "react";
import { asList, loadGroup, loadInventories } from "../data";
import { buildModel, type Model } from "./model";

export type Ticket = { ticket: string; kind: string; date: string; reportNumber: number; products: { name: string; qty: number; unit: string }[] };
export type TabsData = { model: Model; tickets: Ticket[] };
/** Reports + per-report inventory + products + tickets for one well, loaded once per tab visit. */
export function useTabsData(id: string, version: string): TabsData | null {
  const [state, setState] = useState<{ key: string; data: TabsData } | null>(null);
  const key = `${id}:${version}`;
  useEffect(() => {
    if (!version) return;
    let active = true;
    Promise.all([loadGroup(id, "reports"), loadInventories(id), loadGroup(id, "products"), loadGroup(id, "inventory")]).then(([reports, inv, products, inventory]) => {
      if (!active) return;
      const tickets = ["received", "returned", "transfers"].flatMap((k) => asList<Record<string, unknown>>((inventory[k] as Record<string, unknown> | undefined)?.entries)).map((e) => ({
        ticket: String(e.ticket || e.kind || ""), kind: String(e.kind || ""), date: String(e.date || ""), reportNumber: Number(e.reportNumber) || 0,
        products: asList<Record<string, unknown>>(e.products).map((p) => ({ name: String(p.name || ""), qty: Number(p.qty) || 0, unit: String(p.unit || "") })) })).sort((a, b) => b.date.localeCompare(a.date));
      setState({ key, data: { model: buildModel(reports as never, inv as never, products as never), tickets } });
    }).catch(() => {});
    return () => { active = false; };
  }, [id, version, key]);
  return state?.key === key ? state.data : null;
}
