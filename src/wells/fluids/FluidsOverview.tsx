import { Link } from "react-router-dom";
import type { CSSProperties } from "react";
import { ClipboardList, Droplets, Package, ShieldCheck } from "lucide-react";
import { SkelCard } from "../../core/loaders";
import { Card } from "../overview/Overview";
import { Donut, Ring, Sparkline, colorOfReport, fmt, shortDay } from "../overview/charts";
import { prettyFlag, type OverviewModel } from "../overview/model";
import { useFromHere } from "../nav";
import "../overview/overview.css";

type Well = Record<string, unknown>;

/** Fluids > Overview: mud properties, products, safety/notes/docs and the latest mud reports (the cards that used to sit under the 3D model). */
export default function FluidsOverview({ id, well, model }: { id: string; well: Well; model: OverviewModel | null }) {
  const fromHere = useFromHere();
  if (!model) return <SkelCard label="Loading fluids…" cards={2} lines={4} />;
  const m = model; const legs = m.legs;
  const mud = ([["Mud weight", "kg/m³", m.reports.map((r) => r.density), "#ff7a59"], ["Funnel vis", "s/L", m.reports.map((r) => r.fv), "#f5b942"], ["Plastic vis", "mPa·s", m.reports.map((r) => r.pv), "#a78bfa"], ["Yield point", "Pa", m.reports.map((r) => r.yp), "#5cb3ff"], ["Losses", "m³", m.reports.map((r) => r.losses), "#f472b6"]] as [string, string, (number | null)[], string][])
    .map(([n, u, v, c]) => [n, u, v.filter((x): x is number => x != null), c] as [string, string, number[], string]).filter(([, , v]) => v.length >= 2 && v.some((x) => x !== 0));
  const liquids = m.products.filter((p) => p.liquid).slice(0, 4); const packs = m.products.filter((p) => !p.liquid).slice(0, 5);
  const palette = ["#1ce7be", "#5cb3ff", "#a78bfa", "#f472b6", "#f5b942", "#ff7a59", "#a3e635"];
  const bars = (list: typeof liquids, unit: (u: string) => string, off: number) => { const mx = Math.max(...list.map((p) => p.used)); return <div className="wo-bars">{list.map((p, i) => <div className="wo-bar" key={`${p.name}-${p.unit}`} style={{ "--c": palette[(i + off) % palette.length] } as CSSProperties}><span title={p.name}>{p.name}</span><div className="wo-track"><i style={{ width: `${(p.used / mx) * 100}%` }} /></div><em>{fmt(p.used, 1)} <small>{unit(p.unit)}</small></em></div>)}</div>; };
  const maxMd = Math.max(1, ...legs.map((l) => l.end || 0), ...m.sections.map((s) => s.to || 0));
  const latest = [...m.reports].reverse().slice(0, 10);
  const incidents = m.safety.incidents.reduce((a, x) => a + x.count, 0);
  return <div className="wo-grid">
    <Card title="Mud properties" icon={Droplets} color="#ff7a59" span="wo-s4" hint={m.fluid || undefined}>
      {mud.length ? mud.map(([n, u, v, c]) => <div className="wo-sparkrow" key={n} style={{ "--c": c } as CSSProperties}><div><b>{n}</b><small>{fmt(Math.min(...v), 1)}–{fmt(Math.max(...v), 1)} {u}</small></div><Sparkline values={v} color={c} /><div className="wo-v">{fmt(v[v.length - 1], 1)}<small>{u}</small></div></div>) : <p className="wx-note">No mud properties in the reports yet.</p>}
    </Card>
    <Card title="Top products used" icon={Package} color="#1ce7be" span="wo-s4" hint={m.productsTotal ? `${m.productsUsed} of ${m.productsTotal} used` : undefined}>
      {m.products.length ? <>{liquids.length > 0 && <><div className="wo-grp">Liquids · litres</div>{bars(liquids, () => "L", 0)}</>}{packs.length > 0 && <><div className="wo-grp">Sacks &amp; pails · units used</div>{bars(packs, (u) => (u ? `× ${u}` : ""), 4)}</>}</> : <p className="wx-note">No products used yet.</p>}
    </Card>
    <Card title="Safety · notes · docs" icon={ShieldCheck} color="#a3e635" span="wo-s4">
      <div className="wo-minis">
        <div className="wo-mini"><Ring value={m.safety.noIncident} total={m.safety.reports} color={incidents ? "#ff7a59" : "#a3e635"} label={m.safety.reports ? `${m.safety.noIncident}/${m.safety.reports}` : "—"} /><b>{incidents ? `${incidents} flagged` : "No incidents"}</b><small>{incidents ? m.safety.incidents.map((x) => prettyFlag(x.name)).join(", ") : m.safety.formsTotal ? `Pre-job & vehicle forms ${m.safety.formsOk}/${m.safety.formsTotal}` : "No safety forms"}</small></div>
        <div className="wo-mini"><Ring value={m.notes.lines ? 1 : 0} total={1} color="#f5b942" label={String(m.notes.lines)} /><b>Note lines</b><small>{m.notes.overages ? "+ product overages note" : "Well notes"}</small></div>
        <div className="wo-mini"><Donut parts={[[m.docs.mud, "#1ce7be"], [m.docs.auto, "#c39bff"], [m.docs.tickets, "#f5b942"], [m.docs.photos, "#5cb3ff"]]} /><b>Documents</b><small><span style={{ color: "#1ce7be" }}>{m.docs.mud}</span> mud · <span style={{ color: "#c39bff" }}>{m.docs.auto}</span> auto · <span style={{ color: "#f5b942" }}>{m.docs.tickets}</span> tickets{m.docs.photos ? <> · <span style={{ color: "#5cb3ff" }}>{m.docs.photos}</span> photos</> : null}</small></div>
      </div>
      <div className="wo-kv3"><div><small>Received</small><b style={{ color: "#5cb3ff" }}>{fmt(Number((well.derived as Record<string, unknown> | undefined)?.receivedTickets) || 0)} tickets</b></div><div><small>Returned</small><b style={{ color: "#f472b6" }}>{fmt(Number((well.derived as Record<string, unknown> | undefined)?.returnedTickets) || 0)} tickets</b></div><div><small>Transfers</small><b style={{ color: "#f5b942" }}>{fmt(Number((well.derived as Record<string, unknown> | undefined)?.transfers) || 0)}</b></div></div>
    </Card>

    <Card title="Latest mud reports" icon={ClipboardList} color="#1ce7be" span="wo-s12" hint={m.reports.length ? `${m.reports.length} reports · ${shortDay(m.reports[0].day)} – ${shortDay(m.reports[m.reports.length - 1].day)}` : undefined} id="wo-reports">
      {latest.length ? <div className="wo-rlist">{latest.map((r) => { const c = colorOfReport(r, legs); return <Link className="wo-rrow" key={r.id} to={fromHere(`/wells/${encodeURIComponent(id)}/fluids/reports/${encodeURIComponent(r.id)}`)} style={{ "--c": c } as CSSProperties}>
        <span className="wo-rnum">#{r.n ?? "?"}</span><span className="wo-rdate"><b>{shortDay(r.day)}</b><small>{legs.length > 1 && r.leg > 0 ? `${r.section || "Main"} · leg ${r.leg + 1}` : r.section || "—"}</small></span>
        <span className="wo-ract"><b>{r.activity || "Report"}</b> <small>{r.md != null ? `· MD ${fmt(r.md)} m` : ""}{r.tvd != null ? ` · TVD ${fmt(r.tvd)} m` : ""}</small></span>
        <span className="wo-rbar"><span className="wo-track"><i style={{ width: `${((r.md || 0) / maxMd) * 100}%` }} /></span></span>
        <span className="wo-rmw">{r.density != null ? <><b>{fmt(r.density)}</b> <small>kg/m³</small></> : <small>—</small>}</span>
        <span className="wo-rchip">{r.activity === "Drilling" && r.rop ? `ROP ${fmt(r.rop, 1)} m/h` : r.inc != null ? `Inc ${fmt(r.inc, 1)}°` : "—"}</span></Link>; })}</div> : <p className="wx-note">No reports on this well.</p>}
      {m.reports.length > 0 && <Link className="wx-btn wo-viewall" to={fromHere(`/wells/${encodeURIComponent(id)}/fluids/reports`)}>All {m.reports.length} reports →</Link>}
    </Card>
  </div>;
}
