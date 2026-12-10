import { useState } from "react";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Boxes, ChevronDown, Coins, Flame, Gauge, History, PackageCheck, TrendingDown, Ticket as TicketIcon } from "lucide-react";
import { dayLabel } from "../data";
import { fmt } from "../overview/charts";
import { PackTile } from "../reports/icons";
import { sectionColor } from "../reports/model";
import { priceProds, type Price } from "./model";
import type { TabsData } from "./useTabs";
import { Area, Bars, Legend, Mini, Stacked, axis, type Key } from "./svg";
import { Card, Fact, OTHER, PALETTE } from "./ui";

const KIND: Record<string, { label: string; color: string }> = { received: { label: "Received", color: "#6f8dff" }, returned: { label: "Returned", color: "#fb7185" }, transferIn: { label: "Transfer in", color: "#a78bfa" }, transferOut: { label: "Transfer out", color: "#f5b942" } };

export default function InventoryTab({ data, prices, td }: { data: TabsData; prices: Price[] | null; td: number | null }) {
  const { reps, prods, days } = data.model;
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
    <div className="wt-kpis wt-k5 wo-s12">
      <Fact color="#f5b942" label="On hand now" value={<>{fmt(stockNow, 0)} <small className="wt-of">packs</small></>} sub={`${left.length} products in stock`} icon={<Boxes size={22} />} />
      <Fact color="#6f8dff" label="Received" value={<>{fmt(recv, 0)} <small className="wt-of">packs</small></>} sub={`${data.tickets.filter((t) => t.kind === "received").length} tickets`} icon={<ArrowDownToLine size={22} />} />
      <Fact color="#1ce7be" label="Used" value={<>{fmt(used, 0)} <small className="wt-of">packs</small></>} sub={`${fmt(perDay, 1)} per active day`} icon={<Flame size={22} />} />
      <Fact color="#fb7185" label="Returned" value={<>{fmt(ret, 0)} <small className="wt-of">packs</small></>} sub={`${data.tickets.filter((t) => t.kind === "returned").length} tickets`} icon={<ArrowUpFromLine size={22} />} />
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
      <ul className="wt-cover">{cover.slice(0, 7).map(({ p, perDay: pd, days: d }) => <li key={p.name}><PackTile pack={p.pack} size={30} /><span className="wt-bl"><b>{p.name}</b><small>{fmt(p.left, 0)} left · {fmt(pd, 1)}/day</small></span><em className={d < 3 ? "bad" : d < 7 ? "warn" : "ok"}>{d >= 99 ? "99+" : fmt(d, 1)} d</em></li>)}</ul>
    </Card>
    <Card span="wo-s6" color="#a78bfa" title="Top items on hand" icon={<Boxes size={15} />} hint="Packs left now">
      <Bars rows={left.slice(0, 8).map((p, i) => ({ label: p.name, sub: p.unit, value: p.left, color: PALETTE[i % PALETTE.length], icon: <PackTile pack={p.pack} size={28} /> }))} />
    </Card>
    <Card span="wo-s6" color="#1ce7be" title="Top items consumed" icon={<Flame size={15} />} hint="Packs used · daily pattern">
      <Bars rows={prods.filter((p) => p.used > 0).slice(0, 8).map((p, i) => ({ label: p.name, sub: p.unit, value: p.used, color: PALETTE[i % PALETTE.length], icon: <PackTile pack={p.pack} size={28} />, extra: <Mini v={p.perRep} color={PALETTE[i % PALETTE.length]} w={70} /> }))} />
    </Card>
    <Card span="wo-s12" color="#6f8dff" title="Tickets" icon={<TicketIcon size={15} />} hint={`${data.tickets.length} received, returned and transfer tickets`}>
      <div className="wx-scroll"><table className="wx-table wt-table"><thead><tr><th>Date</th><th>Ticket</th><th>Kind</th><th>Report</th><th className="r">Lines</th><th className="r">Packs</th><th>Biggest lines</th></tr></thead><tbody>
        {data.tickets.map((t, i) => { const k = KIND[t.kind] || { label: t.kind, color: "#94a3b8" }; return <tr key={i}><td>{dayLabel(t.date)}</td><td className="wt-mono">{t.ticket.length > 34 ? `${t.ticket.slice(0, 31)}…` : t.ticket}</td><td><span className="rp-secchip" style={{ "--c": k.color } as React.CSSProperties}><i />{k.label}</span></td><td>#{t.reportNumber}</td><td className="r">{t.products.length}</td><td className="r"><b>{fmt(t.products.reduce((a, p) => a + p.qty, 0), 0)}</b></td><td>{[...t.products].sort((a, b) => b.qty - a.qty).slice(0, 3).map((p) => `${p.name} ${fmt(p.qty, 0)}`).join(" · ")}</td></tr>; })}
      </tbody></table></div>
    </Card>
    <CostSection data={data} prices={prices} td={td} />
  </div>;
}

/** The only place dollars appear. Closed by default; opening it shows the cost graphs. */
function CostSection({ data, prices, td }: { data: TabsData; prices: Price[] | null; td: number | null }) {
  const [open, setOpen] = useState(false);
  const { reps, prods } = data.model;
  const priced = prices ? priceProds(prods, prices) : [];
  const usedP = priced.filter((p) => p.used > 0);
  const ok = usedP.filter((p) => p.cost != null);
  const total = ok.reduce((a, p) => a + (p.cost as number), 0);
  const top = [...ok].sort((a, b) => (b.cost as number) - (a.cost as number));
  const costKeys: Key[] = [...top.slice(0, 5).map((p, i) => ({ key: p.name, label: p.name, color: PALETTE[i] })), { key: "__o", label: "All other priced", color: OTHER }];
  const price = new Map(ok.map((p) => [p.name + "|" + p.unit, p.unitPrice as number]));
  const perRepCost = reps.map((r) => { const v: Record<string, number> = {}; let sum = 0; for (const l of r.lines) { const up = price.get(l.name + "|" + l.unit); if (!up || l.used <= 0) continue; const c = l.used * up; sum += c; const k = top.slice(0, 5).some((p) => p.name === l.name) ? l.name : "__o"; v[k] = (v[k] || 0) + c; } return { r, v, sum }; });
  const cum = perRepCost.map((x, i) => ({ label: axis(x.r.day), y: perRepCost.slice(0, i + 1).reduce((a, z) => a + z.sum, 0) }));
  const secs = [...new Set(reps.map((r) => r.section).filter(Boolean))].map((s) => ({ s, c: perRepCost.filter((x) => x.r.section === s).reduce((a, x) => a + x.sum, 0) }));
  const unpricedUsed = usedP.length - ok.length;
  return <section className={`wo-card wo-s12 wt-cost${open ? " open" : ""}`} style={{ "--c": "#f5b942" } as React.CSSProperties}>
    <button type="button" className="wt-costbar" aria-expanded={open} aria-controls="wt-cost-body" onClick={() => setOpen(!open)}>
      <span className="wo-ic"><Coins size={16} /></span><span className="wt-costt"><b>Cost &amp; pricing</b><small>{open ? "Estimated from list prices — tap to hide" : "Graphs and details about what these products cost — tap to expand"}</small></span>
      <span className="wt-switch" aria-hidden="true"><i /></span><ChevronDown size={18} className="wt-chev" aria-hidden="true" />
    </button>
    {open && <div id="wt-cost-body" className="wt-costbody">
      {!prices || prices.length === 0 ? <p className="wx-note wt-nopr"><b>No pricing data yet.</b> This well&apos;s copy holds quantities only. Prices will show here once the price list is copied to the Wells app.</p> : <>
        <p className="wt-priced-note"><b>Estimated at list price</b> — packs used × the price list, only where the product and pack size match. Not an invoice. {unpricedUsed > 0 ? `${unpricedUsed} of ${usedP.length} used products are left out (no matching price or a different pack size).` : ""}</p>
        <div className="wt-kpis">
          <Fact color="#f5b942" label="Estimated product cost" value={`$${fmt(total, 0)}`} sub={`${ok.length} of ${usedP.length} used products priced`} />
          <Fact color="#1ce7be" label="Per active day" value={`$${fmt(total / Math.max(1, data.model.days), 0)}`} sub={`${data.model.days} active days`} />
          <Fact color="#a78bfa" label="Per metre drilled" value={td ? `$${fmt(total / td, 2)}` : "—"} sub={td ? `${fmt(td)} m total depth` : "No total depth"} />
          <Fact color="#fb7185" label="Biggest cost" value={top[0]?.name || "—"} sub={top[0] ? <><em>${fmt(top[0].cost as number, 0)}</em> · {Math.round(((top[0].cost as number) / total) * 100)}% of the total</> : ""} />
        </div>
        <div className="wo-grid wt-costgrid">
          <Card span="wo-s7" color="#f5b942" title="Cumulative cost" icon={<Coins size={15} />} hint="Running total per report"><Area pts={cum} color="#f5b942" money /></Card>
          <Card span="wo-s5" color="#a78bfa" title="Cost by hole section" icon={<Coins size={15} />}><Bars money rows={secs.map((x) => ({ label: x.s, value: x.c, color: sectionColor(x.s) }))} /></Card>
          <Card span="wo-s7" color="#1ce7be" title="Daily cost" icon={<Coins size={15} />} hint="Top 5 products"><Stacked cols={perRepCost.filter((x) => x.sum > 0).map((x) => ({ label: axis(x.r.day), v: x.v }))} keys={costKeys} money /><Legend keys={costKeys} /></Card>
          <Card span="wo-s5" color="#6f8dff" title="Top products by cost" icon={<Coins size={15} />}><Bars money rows={top.slice(0, 8).map((p, i) => ({ label: p.name, sub: `${fmt(p.used, 1)} × ${p.unit} @ $${fmt(p.unitPrice as number, 2)}`, value: p.cost as number, color: PALETTE[i % PALETTE.length], icon: <PackTile pack={p.pack} size={28} /> }))} /></Card>
        </div>
        <div className="wx-scroll"><table className="wx-table wt-table"><thead><tr><th>Product</th><th>Pack</th><th className="r">Used</th><th className="r">List price</th><th className="r">Estimated cost</th><th className="r">Share</th></tr></thead><tbody>
          {[...ok.sort((a, b) => (b.cost as number) - (a.cost as number)), ...usedP.filter((p) => p.cost == null)].map((p) => <tr key={p.name + p.unit} className={p.cost == null ? "wt-dim" : ""}><td><b>{p.name}</b></td><td>{p.unit}</td><td className="r">{fmt(p.used, 1)}</td><td className="r">{p.unitPrice != null ? `$${fmt(p.unitPrice, 2)}` : "—"}</td><td className="r">{p.cost != null ? <b>${fmt(p.cost, 0)}</b> : <em>not priced · {p.why}</em>}</td><td className="r">{p.cost != null ? `${((p.cost / total) * 100).toFixed(1)}%` : ""}</td></tr>)}
        </tbody></table></div></>}
    </div>}
  </section>;
}
