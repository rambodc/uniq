import { SkelCard } from "../../core/loaders";
import { lazy, Suspense, useMemo, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Box, ClipboardList, Droplets, Expand, Flag, Layers, LineChart, Package, ShieldCheck } from "lucide-react";
import type { WellRow } from "../data";
import { CalendarStrip, DepthChart, DepthGauge, Donut, Ring, Sparkline, Strata, colorOfReport, fmt, shortDay } from "./charts";
import { INTERMEDIATE_COLOR, SURFACE_COLOR, prettyFlag, type OverviewModel } from "./model";
import type { View3D } from "./Well3D";
import "./overview.css";

const MapTile = lazy(() => import("./MapTile"));
const Well3D = lazy(() => import("./Well3D"));
type Well = Record<string, unknown>;
const href3d = (id: string) => `/wells/${encodeURIComponent(id)}/3d`;
const dayOf = (v: unknown) => { const m = String(v ?? "").match(/\d{4}-\d{2}-\d{2}/); return m ? m[0] : null; };
const longDay = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const duration = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a || !b) return null; const ms = Date.parse(b) - Date.parse(a); if (!Number.isFinite(ms) || ms < 0) return null;
  const h = Math.round(ms / 36e5); return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h`;
};
export const previewView = (model: OverviewModel): View3D => ({ visible: model.legs.map(() => true), exag: 1, colorBy: "legs", casing: true, progress: false });

/** The top row on every tab: Spud → release, Total depth, Formation · field, and the map. */
export function TopRow({ id, row, well, model }: { id: string; row: WellRow | null; well: Well | null | undefined; model: OverviewModel | null }) {
  const derived = (well?.derived || {}) as Record<string, unknown>;
  const spud = dayOf(derived.spudDay) || dayOf(row?.spud) || dayOf(well?.spud_date);
  const release = dayOf(derived.releasedDay) || dayOf(row?.released) || dayOf(well?.released_date);
  const onWell = duration(well?.spud_date ? new Date(String(well.spud_date)).toISOString() : null, well?.released_date ? new Date(String(well.released_date)).toISOString() : null);
  const td = Number(well?.totalDepth) || row?.td || model?.totalDepth || null;
  const legs = model?.legs || [];
  const formation = row?.formation || String(well?.formation || ""); const field = row?.field || String(well?.fieldName || "");
  const lat = row?.lat ?? (well?.lat != null ? Number(well.lat) : null); const lon = row?.lon ?? (well?.lon != null ? Number(well.lon) : null);
  const place = String(well?.address || row?.province || "");
  return <section className="wo-toprow">
    <div className="wo-fact" style={{ "--c": SURFACE_COLOR } as CSSProperties}><div><small>Spud → Release</small><b>{spud ? longDay(spud) : "—"} → {release ? longDay(release) : "—"}</b>
      <span className="wo-sub">{onWell ? <><em>{onWell}</em> on location</> : release ? "" : "Not released yet"}{model?.reports.length ? ` · ${model.reports.length} reports` : ""}</span></div>
      {model && <div className="wo-full"><CalendarStrip model={model} /></div>}</div>
    <div className="wo-fact" style={{ "--c": INTERMEDIATE_COLOR } as CSSProperties}><div><small>Total depth</small><b>{td ? `${fmt(td)} m MD` : "—"}</b>
      {legs.length > 1 && <span className="wo-sub"><em>{legs.length} legs</em>{legs.length <= 3 ? ` · ${legs.map((l, i) => fmt(i === 0 ? l.end : l.drilled)).join(" + ")} m` : ""}</span>}
      {model?.landingTvd != null && <span className="wo-sub">TVD ≈ {fmt(model.landingTvd)} m</span>}</div>{legs.length > 0 && <DepthGauge legs={legs} />}</div>
    <div className="wo-fact" style={{ "--c": "#1ce7be" } as CSSProperties}><div><small>Formation · Field</small><b>{formation || "—"}</b><span className="wo-sub">{field ? <><em>{field}</em> field</> : ""}{place ? `${field ? " · " : ""}${place}` : ""}</span></div><Strata /></div>
    <Suspense fallback={<div className="wo-maptile" />}><MapTile id={id} lat={lat} lon={lon} legs={legs} label={place || formation || "Well"} /></Suspense>
  </section>;
}

function Card({ title, icon: Icon, color, hint, span, children, id }: { title: string; icon: typeof Box; color: string; hint?: ReactNode; span: string; children: ReactNode; id?: string }) {
  return <section className={`wo-card ${span}`} style={{ "--c": color } as CSSProperties} id={id}><div className="wo-hd"><h2><span className="wo-ic"><Icon size={15} aria-hidden="true" /></span>{title}</h2>{hint && <span className="wo-hint">{hint}</span>}</div>{children}</section>;
}

export default function OverviewBody({ id, well, model, children }: { id: string; well: Well; model: OverviewModel | null; children?: ReactNode }) {
  const view = useMemo(() => (model ? previewView(model) : null), [model]);
  if (!model || !view) return <SkelCard label="Loading the overview…" cards={2} lines={4} />;
  const m = model; const legs = m.legs;
  const rig = [well.contractor_name, well.rig_name != null && well.rig_name !== "" ? `Rig ${well.rig_name}` : ""].filter(Boolean).join(" ") || "Rig not recorded";
  const onWell = duration(well.spud_date ? new Date(String(well.spud_date)).toISOString() : null, well.released_date ? new Date(String(well.released_date)).toISOString() : null);
  const mud = ([["Mud weight", "kg/m³", m.reports.map((r) => r.density), "#ff7a59"], ["Funnel vis", "s/L", m.reports.map((r) => r.fv), "#f5b942"], ["Plastic vis", "mPa·s", m.reports.map((r) => r.pv), "#a78bfa"], ["Yield point", "Pa", m.reports.map((r) => r.yp), "#5cb3ff"], ["Losses", "m³", m.reports.map((r) => r.losses), "#f472b6"]] as [string, string, (number | null)[], string][])
    .map(([n, u, v, c]) => [n, u, v.filter((x): x is number => x != null), c] as [string, string, number[], string]).filter(([, , v]) => v.length >= 2 && v.some((x) => x !== 0));
  const liquids = m.products.filter((p) => p.liquid).slice(0, 4); const packs = m.products.filter((p) => !p.liquid).slice(0, 5);
  const palette = ["#1ce7be", "#5cb3ff", "#a78bfa", "#f472b6", "#f5b942", "#ff7a59", "#a3e635"];
  const bars = (list: typeof liquids, unit: (u: string) => string, off: number) => { const mx = Math.max(...list.map((p) => p.used)); return <div className="wo-bars">{list.map((p, i) => <div className="wo-bar" key={`${p.name}-${p.unit}`} style={{ "--c": palette[(i + off) % palette.length] } as CSSProperties}><span title={p.name}>{p.name}</span><div className="wo-track"><i style={{ width: `${(p.used / mx) * 100}%` }} /></div><em>{fmt(p.used, 1)} <small>{unit(p.unit)}</small></em></div>)}</div>; };
  const maxMd = Math.max(1, ...legs.map((l) => l.end || 0), ...m.sections.map((s) => s.to || 0));
  const latest = [...m.reports].reverse().slice(0, 10);
  const incidents = m.safety.incidents.reduce((a, x) => a + x.count, 0);
  return <div className="wo-grid">
    <Card title="Wellbore in 3D" icon={Box} color="#1ce7be" span="wo-s7" hint={m.hasSurvey ? `Built from ${m.reports.filter((r) => r.md != null).length} daily-report surveys` : "No direction data in the reports; drawn straight down"}>
      {legs.length && legs[0].path.length >= 2 ? <Link className="wo-3d wo-3d-preview" to={href3d(id)} aria-label="Open the full 3D view"><Suspense fallback={null}><Well3D model={m} mode="preview" view={view} /></Suspense><span className="wo-expand"><Expand size={13} aria-hidden="true" /> Open 3D view</span></Link> : <p className="wx-note">No depth data in the reports yet.</p>}
      <div className="wo-legend"><span style={{ "--c": SURFACE_COLOR } as CSSProperties}><i />Surface</span><span style={{ "--c": INTERMEDIATE_COLOR } as CSSProperties}><i />Intermediate</span>
        {legs.slice(0, 8).map((l) => <span key={l.index} style={{ "--c": l.color } as CSSProperties}><i />{legs.length > 1 ? l.label : "Main hole"}</span>)}{legs.length > 8 && <span>+{legs.length - 8} legs</span>}
        {m.lateralTvd && <span style={{ "--c": "#5cb3ff" } as CSSProperties}><i />Target zone</span>}</div>
    </Card>
    <section className="wo-card wo-s5 wo-rig">
      <div className="wo-rig-img" role="img" aria-label="Illustration of a drilling rig"><span className="wo-badge"><i />{m.releaseDay ? `Released ${longDay(m.releaseDay)}` : String(well.status || "")}</span><span className="wo-illus">Illustration</span><div className="wo-rig-name"><small>Drilling rig</small><h3>{rig}</h3></div></div>
      <div className="wo-rig-body"><div className="wo-kv"><div><span className="wo-av" style={{ background: SURFACE_COLOR }}>{String(well.contractor_name || "?").slice(0, 2).toUpperCase()}</span><span><small>Contractor</small><b>{String(well.contractor_name || "—")}</b></span></div><div><span className="wo-av" style={{ background: "#5cb3ff" }}>{String(well.operator_name || "?").slice(0, 2).toUpperCase()}</span><span><small>Operator</small><b>{String(well.operator_name || "—")}</b></span></div></div>
        <div className="wo-stats"><div style={{ "--c": SURFACE_COLOR } as CSSProperties}><small>On well</small><b>{onWell || "—"}</b></div><div style={{ "--c": INTERMEDIATE_COLOR } as CSSProperties}><small>Drilled</small><b>{m.totalDepth ? `${fmt(m.totalDepth)} m` : "—"}</b></div><div style={{ "--c": "#1ce7be" } as CSSProperties}><small>Best ROP</small><b>{m.bestRop ? `${fmt(m.bestRop, 1)} m/h` : "—"}</b></div><div style={{ "--c": "#ff8a3d" } as CSSProperties}><small>Legs</small><b>{legs.length || "—"}</b></div></div></div>
    </section>

    <Card title="Depth vs day" icon={LineChart} color="#5cb3ff" span="wo-s7" hint={<span className="wo-legend">{legs.slice(0, 6).map((l) => <span key={l.index} style={{ "--c": l.color } as CSSProperties}><i />{legs.length > 1 ? l.label : "MD"}</span>)}{legs.length > 6 && <span>+{legs.length - 6}</span>}<span style={{ "--c": INTERMEDIATE_COLOR } as CSSProperties}><i />TVD</span></span>}><DepthChart model={m} /></Card>
    <Card title="Hole sections & casing" icon={Layers} color="#a78bfa" span="wo-s5" hint={legs.length > 1 ? `Multilateral · ${legs.length} legs` : undefined}>
      {m.sections.length ? <>
        <svg className="wo-secbar" viewBox="0 0 420 16" preserveAspectRatio="none" aria-hidden="true">{m.sections.map((s, i) => { const a = ((s.from || 0) / maxMd) * 420, b = ((s.to || s.from || 0) / maxMd) * 420; const color = i === m.sections.length - 1 && !/surf|inter/i.test(s.name) ? legs[0]?.color || s.color : s.color; return <rect key={s.name} x={a} y={2} width={Math.max(1, b - a)} height={12} rx={3} fill={color} />; })}</svg>
        {legs.length > 1 && <svg className="wo-legbars" viewBox={`0 0 420 ${Math.min(legs.length, 12) * 6}`} preserveAspectRatio="none" aria-hidden="true">{legs.slice(0, 12).map((l, i) => <rect key={l.index} x={((l.start || 0) / maxMd) * 420} y={i * 6} width={Math.max(2, (((l.end || 0) - (l.start || 0)) / maxMd) * 420)} height={4} rx={2} fill={l.color} />)}</svg>}
        <div className="wo-axis"><span>0 m</span><span>{fmt(maxMd)} m MD</span></div>
        {m.sections.map((s, i) => { const shoe = m.casing[i]; const color = i === m.sections.length - 1 && !/surf|inter/i.test(s.name) ? legs[0]?.color || s.color : s.color;
          return <div className="wo-sec" key={s.name} style={{ "--c": color } as CSSProperties}><i /><b>{s.name}</b><small>{[s.bit ? `${fmt(s.bit, 1)} mm hole` : "", s.from != null && s.to != null ? `${fmt(s.from)}–${fmt(s.to)} m` : ""].filter(Boolean).join(" · ")}</small><span>{shoe && i < m.sections.length - 1 ? `${shoe.od ? `${fmt(shoe.od, 1)} mm ` : ""}csg @ ${fmt(shoe.setAt)} m` : legs.length > 1 ? `${legs.length} legs` : "Open hole"}</span></div>; })}
        {legs.length > 1 && legs.length <= 4 && legs.map((l) => <div className="wo-sec" key={l.index} style={{ "--c": l.color } as CSSProperties}><i /><b>{l.label}</b><small>{l.start != null ? `from ${fmt(l.start)} m${l.startApprox ? " (est.)" : ""}` : ""} → {fmt(l.end)} m</small><span>{l.drilled != null ? `${fmt(l.drilled)} m drilled` : ""}</span></div>)}
      </> : <p className="wx-note">No hole sections in the reports yet.</p>}
    </Card>

    {m.steps.length > 1 && <Card title="Well story" icon={Flag} color="#f5b942" span="wo-s12" hint="From the reports' dates and depths">
      <div className="wo-steps" style={{ "--n": m.steps.length } as CSSProperties}>{m.steps.map((s, i) => <div className="wo-step" key={`${s.label}-${i}`} style={{ "--c": s.color } as CSSProperties}><span className="wo-dotn">{i + 1}</span><b>{s.label}</b><small>{[s.detail, s.day ? shortDay(s.day) : ""].filter(Boolean).join(" · ")}</small></div>)}</div>
    </Card>}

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

    {children}

    <Card title="Latest mud reports" icon={ClipboardList} color="#1ce7be" span="wo-s12" hint={m.reports.length ? `${m.reports.length} reports · ${shortDay(m.reports[0].day)} – ${shortDay(m.reports[m.reports.length - 1].day)}` : undefined} id="wo-reports">
      {latest.length ? <div className="wo-rlist">{latest.map((r) => { const c = colorOfReport(r, legs); return <Link className="wo-rrow" key={r.id} to={`/wells/${encodeURIComponent(id)}/reports/${encodeURIComponent(r.id)}`} style={{ "--c": c } as CSSProperties}>
        <span className="wo-rnum">#{r.n ?? "?"}</span><span className="wo-rdate"><b>{shortDay(r.day)}</b><small>{legs.length > 1 && r.leg > 0 ? `${r.section || "Main"} · leg ${r.leg + 1}` : r.section || "—"}</small></span>
        <span className="wo-ract"><b>{r.activity || "Report"}</b> <small>{r.md != null ? `· MD ${fmt(r.md)} m` : ""}{r.tvd != null ? ` · TVD ${fmt(r.tvd)} m` : ""}</small></span>
        <span className="wo-rbar"><span className="wo-track"><i style={{ width: `${((r.md || 0) / maxMd) * 100}%` }} /></span></span>
        <span className="wo-rmw">{r.density != null ? <><b>{fmt(r.density)}</b> <small>kg/m³</small></> : <small>—</small>}</span>
        <span className="wo-rchip">{r.activity === "Drilling" && r.rop ? `ROP ${fmt(r.rop, 1)} m/h` : r.inc != null ? `Inc ${fmt(r.inc, 1)}°` : "—"}</span></Link>; })}</div> : <p className="wx-note">No reports on this well.</p>}
      {m.reports.length > 0 && <Link className="wx-btn wo-viewall" to={`/wells/${encodeURIComponent(id)}/reports`}>All {m.reports.length} reports →</Link>}
    </Card>
  </div>;
}
