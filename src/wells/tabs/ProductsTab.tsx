import { Boxes, CalendarDays, Layers, PieChart, Trophy, BarChart3, TableProperties } from "lucide-react";
import { dayLabel, grouped } from "../data";
import { fmt } from "../overview/charts";
import { PACK, PackTile } from "../reports/icons";
import { sectionColor, type Pack } from "../reports/model";
import { Donut } from "../overview/charts";
import type { TabsData } from "./useTabs";
import { Bars, Legend, Mini, Stacked, axis, type Key } from "./svg";
import { Card, Fact, OTHER, PALETTE } from "./ui";

export default function ProductsTab({ data }: { data: TabsData }) {
  const { reps, prods, sections, days } = data.model;
  const used = prods.filter((p) => p.used > 0);
  const total = used.reduce((a, p) => a + p.used, 0);
  const top = used.slice(0, 6);
  const keys: Key[] = [...top.map((p, i) => ({ key: p.name, label: p.name, color: PALETTE[i] })), { key: "__other", label: "All other products", color: OTHER }];
  const cols = reps.filter((r) => r.used > 0).map((r) => { const v: Record<string, number> = {}; for (const l of r.lines) if (l.used > 0) { const k = top.some((p) => p.name === l.name) ? l.name : "__other"; v[k] = (v[k] || 0) + l.used; } return { label: axis(r.day), v }; });
  const byPack = (["sack", "pail", "litre", "other"] as Pack[]).map((k) => ({ k, n: used.filter((p) => p.pack === k).reduce((a, p) => a + p.used, 0), c: PACK[k].c2 })).filter((x) => x.n > 0);
  const best = used[0];
  const secRows = sections.map((s) => { const rs = reps.filter((r) => r.section === s); const map = new Map<string, number>(); for (const r of rs) for (const l of r.lines) if (l.used > 0) map.set(l.name, (map.get(l.name) || 0) + l.used); const sum = [...map.values()].reduce((a, b) => a + b, 0);
    return { s, reports: rs.length, sum, distinct: map.size, tops: [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3) }; });
  const secMax = Math.max(1, ...secRows.map((r) => r.sum));
  return <div className="wo-grid wt-tab">
    <div className="wt-kpis wo-s12">
      <Fact color="#1ce7be" label="Products used" value={<>{used.length} <small className="wt-of">of {prods.length} on location</small></>} sub={`${prods.length - used.length} arrived but were not used`} icon={<Boxes size={22} />} />
      <Fact color="#f5b942" label="Packs used" value={fmt(total, 0)} sub={`${fmt(total / Math.max(1, days), 1)} packs per active day · ${reps.length} reports`} icon={<Layers size={22} />} />
      <Fact color="#a78bfa" label="Most used" value={best?.name || "—"} sub={best ? <><em>{fmt(best.used, 1)}</em> × {best.unit} · {Math.round((best.used / total) * 100)}% of all packs</> : ""} icon={<Trophy size={22} />} />
      <Fact color="#6f8dff" label="Active days" value={days} sub={reps[0] && reps[reps.length - 1] ? `${dayLabel(reps[0].day)} → ${dayLabel(reps[reps.length - 1].day)}` : ""} icon={<CalendarDays size={22} />} />
    </div>
    <Card span="wo-s8" color="#1ce7be" title="Usage over time" icon={<BarChart3 size={15} />} hint="Packs used per daily report · top 6 products">
      <Stacked cols={cols} keys={keys} unit=" packs" /><Legend keys={keys} />
    </Card>
    <Card span="wo-s4" color="#f5b942" title="By pack type" icon={<PieChart size={15} />} hint="Share of packs used">
      <div className="wt-donut"><Donut parts={byPack.map((x) => [x.n, x.c] as [number, string])} />
        <ul className="wt-packs">{byPack.map((x) => <li key={x.k}><PackTile pack={x.k} size={30} /><span><b>{PACK[x.k].label}</b><small>{fmt(x.n, 0)} packs · {Math.round((x.n / total) * 100)}%</small></span></li>)}</ul></div>
    </Card>
    <Card span="wo-s7" color="#a78bfa" title="Most used products" icon={<Trophy size={15} />} hint="Packs used · daily pattern">
      <Bars rows={used.slice(0, 10).map((p, i) => ({ label: p.name, sub: `${p.unit} · ${p.reports} reports`, value: p.used, color: i < 6 ? PALETTE[i] : OTHER, icon: <PackTile pack={p.pack} size={30} />, extra: <Mini v={p.perRep} color={i < 6 ? PALETTE[i] : OTHER} /> }))} />
    </Card>
    <Card span="wo-s5" color="#fb7185" title="By hole section" icon={<Layers size={15} />} hint="What each phase consumed">
      <div className="wt-secs">{secRows.map((r) => <div key={r.s} className="wt-sec" style={{ "--c": sectionColor(r.s) } as React.CSSProperties}>
        <div className="wt-sec-h"><span className="rp-secchip"><i />{r.s}</span><b>{fmt(r.sum, 0)} packs</b><small>{r.distinct} products · {r.reports} reports</small></div>
        <span className="wt-track"><i style={{ width: `${(r.sum / secMax) * 100}%`, background: sectionColor(r.s) }} /></span>
        <p className="wt-top3">{r.tops.map(([n, q]) => <span key={n}>{n} <b>{fmt(q, 0)}</b></span>)}</p></div>)}</div>
    </Card>
    <Card span="wo-s12" color="#6f8dff" title="All products on this well" icon={<TableProperties size={15} />} hint="Quantities are summed from the daily reports">
      <div className="wx-scroll"><table className="wx-table wt-table"><thead><tr><th>Product</th><th>Pack</th><th className="r">Start</th><th className="r">Received</th><th className="r">Returned</th><th className="r">Used</th><th>Daily pattern</th><th>First – last used</th><th className="r">Left at end</th></tr></thead><tbody>
        {prods.map((p) => <tr key={p.name + p.unit} className={p.used > 0 ? "" : "wt-dim"}><td><b>{p.name}</b></td><td>{p.unit}</td><td className="r">{grouped(p.initial)}</td><td className="r">{grouped(p.received)}</td><td className="r">{grouped(p.returned)}</td><td className="r"><b>{grouped(p.used)}</b></td><td><Mini v={p.perRep} color="#1ce7be" w={110} h={20} /></td><td>{p.first ? `${dayLabel(p.first)} – ${dayLabel(p.last)}` : "—"}</td><td className="r">{grouped(p.left)}</td></tr>)}
      </tbody></table></div>
    </Card>
  </div>;
}
