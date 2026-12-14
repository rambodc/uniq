import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Boxes, Coins, Flame, Gauge, History, PackageCheck, TrendingDown, Ticket as TicketIcon } from "lucide-react";
import { dayLabel } from "../data";
import { fmt } from "../overview/charts";
import { PackTile } from "../reports/icons";
import { priceProds, type Price } from "./model";
import type { TabsData } from "./useTabs";
import { Area, Bars, Legend, Mini, Stacked, axis, type Key } from "./svg";
import { Card, Fact, PALETTE } from "./ui";

const KIND: Record<string, { label: string; color: string }> = { received: { label: "Received", color: "#6f8dff" }, returned: { label: "Returned", color: "#fb7185" }, transferIn: { label: "Transfer in", color: "#a78bfa" }, transferOut: { label: "Transfer out", color: "#f5b942" } };

/** `showPricing` is the per-user "Show pricing" switch (User Access, Wells). Off: quantities only. On: the real list price sits right next
 *  to each product's quantity, only where the product and pack size match the price list; nothing is estimated or filled in. */
export default function InventoryTab({ data, prices, showPricing, priceList = null, noPricing = false }: { data: TabsData; prices: Price[] | null; showPricing: boolean; priceList?: string | null; noPricing?: boolean }) {
  const { reps, prods, days } = data.model;
  const priced = showPricing && prices?.length ? priceProds(prods, prices) : [];
  const unitPrice = new Map(priced.filter((p) => p.unitPrice != null).map((p) => [p.name + "|" + p.unit, p.unitPrice as number]));
  const money = (n: number, d = 0) => `$${fmt(n, d)}`;
  /** " · $92.00 each" next to a quantity; empty when pricing is off or the product has no matching list price. */
  const tag = (p: { name: string; unit: string }) => { const u = unitPrice.get(p.name + "|" + p.unit); return u == null ? "" : ` · ${money(u, 2)} each`; };
  const usedOk = priced.filter((p) => p.used > 0 && p.cost != null);
  const usedTotal = usedOk.reduce((a, p) => a + (p.cost as number), 0), usedCount = priced.filter((p) => p.used > 0).length;
  const live = reps.filter((r) => r.stock != null);
  const stockNow = live.length ? (live[live.length - 1].stock as number) : 0;
  const recv = prods.reduce((a, p) => a + p.received, 0), start = prods.reduce((a, p) => a + p.initial, 0), ret = prods.reduce((a, p) => a + p.returned, 0), used = prods.reduce((a, p) => a + p.used, 0);
  const perDay = used / Math.max(1, days);
  const left = prods.filter((p) => p.left > 0).sort((a, b) => b.left - a.left);
  const cover = prods.filter((p) => p.used > 0 && p.left > 0).map((p) => ({ p, perDay: p.used / Math.max(1, days), days: p.left / (p.used / Math.max(1, days)) })).sort((a, b) => a.days - b.days);
  const stockPts = reps.map((r, i) => ({ label: axis(r.day), y: r.stock ?? (i ? null : 0) }));
  const marks = reps.map((r, i) => (r.received > 0 ? { i, label: `+${fmt(r.received, 0)}` } : null)).filter(Boolean) as { i: number; label: string }[];
  const flowKeys: Key[] = [{ key: "used", label: "Used", color: "#1ce7be" }, { key: "received", label: "Received", color: "#6f8dff" }, { key: "returned", label: "Returned", color: "#fb7185" }];
  const flow = reps.filter((r) => r.used + r.received + r.returned > 0).map((r) => ({ label: axis(r.day), v: { used: r.used, received: r.received, returned: r.returned } }));
  const parts = [{ l: "On location at start", v: start, c: "#a78bfa" }, { l: "Received + transferred in", v: recv, c: "#6f8dff" }];
  const out = [{ l: "Used", v: used, c: "#1ce7be" }, { l: "Returned", v: ret, c: "#fb7185" }, { l: "Left at end", v: stockNow || prods.reduce((a, p) => a + p.left, 0), c: "#f5b942" }];
  const inTot = parts.reduce((a, p) => a + p.v, 0) || 1;
  return <div className="wo-grid wt-tab">
    <div className={`wt-kpis ${showPricing && priced.length ? "wt-k6" : "wt-k5"} wo-s12`}>
      <Fact color="#f5b942" label="On hand now" value={<>{fmt(stockNow, 0)} <small className="wt-of">packs</small></>} sub={`${left.length} products in stock`} icon={<Boxes size={22} />} />
      <Fact color="#6f8dff" label="Received" value={<>{fmt(recv, 0)} <small className="wt-of">packs</small></>} sub={`${data.tickets.filter((t) => t.kind === "received").length} tickets`} icon={<ArrowDownToLine size={22} />} />
      <Fact color="#1ce7be" label="Used" value={<>{fmt(used, 0)} <small className="wt-of">packs</small></>} sub={`${fmt(perDay, 1)} per active day`} icon={<Flame size={22} />} />
      <Fact color="#fb7185" label="Returned" value={<>{fmt(ret, 0)} <small className="wt-of">packs</small></>} sub={`${data.tickets.filter((t) => t.kind === "returned").length} tickets`} icon={<ArrowUpFromLine size={22} />} />
      {showPricing && priced.length > 0 && <Fact color="#f5b942" label="Used, at the well's prices" value={money(usedTotal)} sub={`${usedOk.length} of ${usedCount} used products priced${priceList ? ` · ${priceList.replace(/_/g, " ")}` : ""}`} icon={<Coins size={22} />} />}
      <Fact color="#a78bfa" label="Transfers" value={data.tickets.filter((t) => /transfer/i.test(t.kind)).length} sub="in / out of this well" icon={<ArrowLeftRight size={22} />} />
    </div>
    <Card span="wo-s8" color="#f5b942" title="Stock on hand over time" icon={<TrendingDown size={15} />} hint="Packs after each daily report · amber = delivery">
      <Area pts={stockPts} color="#f5b942" marks={marks} />
    </Card>
    <Card span="wo-s4" color="#6f8dff" title="Where the stock went" icon={<PackageCheck size={15} />} hint="Packs, whole job">
      <div className="wt-flow"><div className="wt-flowbar" aria-hidden="true">{parts.map((p) => <i key={p.l} style={{ flexGrow: p.v, background: p.c }} />)}</div>
        <ul>{parts.map((p) => <li key={p.l}><i style={{ background: p.c }} /><span>{p.l}</span><b>+{fmt(p.v, 0)}</b></li>)}</ul>
        <div className="wt-flowbar" aria-hidden="true">{out.map((p) => <i key={p.l} style={{ flexGrow: p.v, background: p.c }} />)}</div>
        <ul>{out.map((p) => <li key={p.l}><i style={{ background: p.c }} /><span>{p.l}</span><b>{p.l === "Left at end" ? "=" : "−"}{fmt(p.v, 0)}</b></li>)}</ul>
        <small className="wo-hint">{fmt(inTot, 0)} packs came in · {Math.round((used / inTot) * 100)}% were used</small></div>
    </Card>
    <Card span="wo-s7" color="#1ce7be" title="Daily movement" icon={<History size={15} />} hint="Used, received and returned per report">
      <Stacked cols={flow} keys={flowKeys} unit=" packs" h={190} /><Legend keys={flowKeys} />
    </Card>
    <Card span="wo-s5" color="#fb7185" title="Running low" icon={<Gauge size={15} />} hint={`Days of cover at average use · ${prods.filter((p) => p.used > 0 && p.left <= 0).length} used up`}>
      <ul className="wt-cover">{cover.slice(0, 7).map(({ p, perDay: pd, days: d }) => <li key={p.name}><PackTile pack={p.pack} size={30} /><span className="wt-bl"><b>{p.name}</b><small>{fmt(p.left, 0)} left · {fmt(pd, 1)}/day{tag(p)}</small></span><em className={d < 3 ? "bad" : d < 7 ? "warn" : "ok"}>{d >= 99 ? "99+" : fmt(d, 1)} d</em></li>)}</ul>
    </Card>
    <Card span="wo-s6" color="#a78bfa" title="Top items on hand" icon={<Boxes size={15} />} hint="Packs left now">
      <Bars rows={left.slice(0, 8).map((p, i) => ({ label: p.name, sub: `${p.unit}${tag(p)}`, value: p.left, color: PALETTE[i % PALETTE.length], icon: <PackTile pack={p.pack} size={28} /> }))} />
    </Card>
    <Card span="wo-s6" color="#1ce7be" title="Top items consumed" icon={<Flame size={15} />} hint="Packs used · daily pattern">
      <Bars rows={prods.filter((p) => p.used > 0).slice(0, 8).map((p, i) => ({ label: p.name, sub: `${p.unit}${tag(p)}`, value: p.used, color: PALETTE[i % PALETTE.length], icon: <PackTile pack={p.pack} size={28} />, extra: <Mini v={p.perRep} color={PALETTE[i % PALETTE.length]} w={70} /> }))} />
    </Card>
    {showPricing && priced.length > 0 && <Card span="wo-s12" color="#f5b942" title="Product prices" icon={<Coins size={15} />} hint={`This well's own prices${priceList ? ` · ${priceList.replace(/_/g, " ")} price list` : ""} · ${priced.filter((p) => p.unitPrice != null).length} of ${priced.length} products priced`}>
      <div className="wx-scroll"><table className="wx-table wt-table"><thead><tr><th>Product</th><th>Pack</th><th className="r">Price each</th><th className="r">Used</th><th className="r">Left</th><th className="r">Used value</th></tr></thead><tbody>
        {[...priced].sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || a.name.localeCompare(b.name)).map((p) => <tr key={p.name + "|" + p.unit}><td><b>{p.name}</b></td><td>{p.unit || "—"}</td><td className="r">{p.unitPrice != null ? money(p.unitPrice, 2) : <small className="wo-hint">no price</small>}</td><td className="r">{fmt(p.used, 0)}</td><td className="r">{fmt(p.left, 0)}</td><td className="r"><b>{p.cost != null ? money(p.cost, 2) : "—"}</b></td></tr>)}
      </tbody></table></div>
    </Card>}
    {noPricing && <p className="wx-note wo-s12">No prices have been copied for this well yet, so quantities only are shown.</p>}
    <Card span="wo-s12" color="#6f8dff" title="Tickets" icon={<TicketIcon size={15} />} hint={`${data.tickets.length} received, returned and transfer tickets`}>
      <div className="wx-scroll"><table className="wx-table wt-table"><thead><tr><th>Date</th><th>Ticket</th><th>Kind</th><th>Report</th><th className="r">Lines</th><th className="r">Packs</th><th>Biggest lines</th></tr></thead><tbody>
        {data.tickets.map((t, i) => { const k = KIND[t.kind] || { label: t.kind, color: "#94a3b8" }; return <tr key={i}><td>{dayLabel(t.date)}</td><td className="wt-mono">{t.ticket.length > 34 ? `${t.ticket.slice(0, 31)}…` : t.ticket}</td><td><span className="rp-secchip" style={{ "--c": k.color } as React.CSSProperties}><i />{k.label}</span></td><td>#{t.reportNumber}</td><td className="r">{t.products.length}</td><td className="r"><b>{fmt(t.products.reduce((a, p) => a + p.qty, 0), 0)}</b></td><td>{[...t.products].sort((a, b) => b.qty - a.qty).slice(0, 3).map((p) => `${p.name} ${fmt(p.qty, 0)}`).join(" · ")}</td></tr>; })}
      </tbody></table></div>
    </Card>
  </div>;
}
