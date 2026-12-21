import { SkelCard } from "../core/loaders";
import { Fragment, lazy, Suspense, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { dayLabel, loadGroup, loadReport, loadWell, type DocMap } from "./data";
import { WellsPage } from "./chrome";
import { useFromHere, useKeepFrom } from "./nav";
import { annulus, annulusNames, calm, casingProgram, drillString, listOf, mudOf, mudTaken, num, parseRecs, pumps, rowsOf, sectionColor, summaryDays, targetsOf, usedProducts, activityKind, type Row } from "./reports/model";
import { ActTile, AnnulusArt, BitFace, PACK, PackTile, PropIcon, Triplex, type PropKey } from "./reports/icons";
import { DepthMini, Gauge, PhScale, Spark, Thermo, fmt } from "./reports/charts";
import type { CasingData, StringData, TankData } from "./reports/Report3D";
import "./reports/reports.css";
import { useAuth } from "../auth/AuthContext";
import { useWellPricing } from "./usePricing";
import { InUseChip, ReportPricing, ReportServices } from "./reports/Services";
import { rigLabel } from "./rigLabel";

const Report3D = lazy(() => import("./reports/Report3D"));
type Doc = Record<string, unknown>;
const obj = (v: unknown): Doc => (v && typeof v === "object" ? (v as Doc) : {});
const CASING_COLORS = ["#f5b942", "#a78bfa", "#5cb3ff", "#f472b6", "#a3e635"];

export default function ReportPage() {
  const { wellId = "", reportId = "" } = useParams();
  const id = decodeURIComponent(wellId);
  const reportKey = decodeURIComponent(reportId);
  const [well, setWell] = useState<Doc | null>(null);
  const [state, setState] = useState<{ key: string; report: Doc | null; inventory: DocMap; all: DocMap } | null>(null);
  const key = `${id}/${reportKey}`;
  useEffect(() => {
    let active = true;
    loadWell(id).then((doc) => { if (active) setWell(doc); }).catch(() => { if (active) setWell(null); });
    Promise.all([loadReport(id, reportKey), loadGroup(id, "reports").catch(() => ({}) as DocMap)]).then(([result, all]) => {
      if (active) setState({ key, report: result.report, inventory: result.inventory, all });
    }).catch(() => { if (active) setState({ key, report: null, inventory: {}, all: {} }); });
    return () => { active = false; };
  }, [id, reportKey, key]);
  const ready = state?.key === key ? state : null;
  const report = ready ? ready.report : undefined;
  const title = report ? `Report #${String(report.reportNumber ?? "")}${report.reportDay ? ` · ${dayLabel(report.reportDay)}` : ""}` : "Report";
  return <WellsPage title={title} eyebrow={well ? `Uniq Wells · ${String(well.name || "")}` : "Uniq Wells"} backTo={`/wells/${encodeURIComponent(id)}/fluids/reports`}>
    {report === undefined ? <SkelCard label="Loading report…" cards={3} lines={4} /> : !report || !ready ? <h2>That report is not in the copy.</h2> : <Body id={id} well={well} report={report} reportId={reportKey} inventory={ready.inventory} all={ready.all} />}
  </WellsPage>;
}

function Body({ id, well, report, reportId, inventory, all }: { id: string; well: Doc | null; report: Doc; reportId: string; inventory: DocMap; all: DocMap }) {
  const keepFrom = useKeepFrom(), fromHere = useFromHere();
  const { showPricing } = useAuth();
  const pricing = useWellPricing(id, showPricing);
  // The report's own Pricing tab: only with Show pricing on AND when this report has pricing data. Otherwise no money anywhere.
  const [params, setParams] = useSearchParams();
  const canPrice = showPricing && !!pricing?.reports?.[reportId];
  const view = canPrice && params.get("view") === "pricing" ? "pricing" : "report";
  const pick = (v: string) => { const next = new URLSearchParams(params); if (v === "pricing") next.set("view", "pricing"); else next.delete("view"); setParams(next, { replace: true }); };
  const rows = useMemo(() => rowsOf({ ...all, [reportId]: report }), [all, report, reportId]);
  const me = rows.find((r) => r.id === reportId) as Row;
  const idx = rows.indexOf(me); const prev = idx > 0 ? rows[idx - 1] : null; const next = idx >= 0 && idx < rows.length - 1 ? rows[idx + 1] : null;
  const m = mudOf(report), taken = mudTaken(m);
  const info = obj(obj(report.drilling).drillinginfo), bit = obj(obj(report.drilling).bit), pump = obj(obj(report.drilling).pump), v = obj(report.volumes), notes = obj(report.notes);
  const recText = String(notes.recommendation || "");
  const scene = useMemo(() => sceneOf(report, all, me), [report, all, me]);
  const { targets, casings, parts, surfaceShoe, tankData, casingData, stringData } = scene;
  const used = usedProducts(inventory);
  const ann = annulus(report); const annNames = annulusNames(ann, parts, casings);
  const pumpList = pumps(report);
  const shakers = listOf(obj(report.solidsControl).shakers), controls = listOf(obj(report.solidsControl).solidcontrols);
  const dens = rows.map((r) => r.density).filter((x): x is number => x != null);
  const deepest = Math.max(0, ...rows.map((r) => r.md ?? 0));
  const link = (r: Row) => keepFrom(`/wells/${encodeURIComponent(id)}/fluids/reports/${encodeURIComponent(r.id)}`);
  const delta = (k: keyof Row, d = 0) => { const a = me[k] as number | null, b = prev ? (prev[k] as number | null) : null; if (a == null || b == null) return null; const dv = a - b; return <span className={`rp-delta ${dv > 0 ? "up" : dv < 0 ? "dn" : ""}`}>{dv === 0 ? "=" : dv > 0 ? "▲" : "▼"} {dv ? fmt(Math.abs(dv), d) : ""} vs #{prev?.n}</span>; };
  const { tankVol, annular, pipe: pipeVol, storage, losses } = tankData;
  const cumLosses = rows.slice(0, idx + 1).reduce((acc, r) => acc + (r.losses ?? 0), 0);
  const reserve = num(v.totalStorageVol), active = num(v.totalVol);
  const nozzles = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => num(bit[`nozzle${i}`])).filter((x): x is number => x != null && x > 0);
  const nozzleText = nozzles.length ? (new Set(nozzles).size === 1 ? `${nozzles.length} × ${fmt(nozzles[0], 1)} mm` : `${nozzles.map((x) => fmt(x, 1)).join(", ")} mm`) : "—";
  const days = summaryDays(String(notes.summary || ""));
  const recs = parseRecs(recText);
  const recCount = recs.groups.reduce((s, g) => s + g.items.length, 0) + recs.notes.length + recs.alerts.length;
  const packs = used.reduce<Record<string, number>>((a, l) => { a[l.pack] = (a[l.pack] || 0) + 1; return a; }, {});

  return <div className="rp-page">
    <div className="rp-head">
      <div className="rp-htitle"><ActTile kind={me.kind} size={56} /><div><b>{me.activity || "No activity recorded"}</b><p>{String(well?.name || report.well_name || "")}</p></div></div>
      <nav className="rp-pn" aria-label="Other reports">{prev ? <Link to={link(prev)}>‹ #{prev.n}</Link> : <span className="off">‹</span>}{next ? <Link to={link(next)}>#{next.n} ›</Link> : <span className="off">›</span>}</nav>
    </div>
    <div className="rp-metaline">
      {me.section && <span className="rp-secchip big" style={{ "--c": sectionColor(me.section) } as CSSProperties}><i />{me.section} hole</span>}
      {m.time ? <span className="rp-m2"><b>Mud check</b> {String(m.time)}</span> : null}
      {report.propertyType ? <span className="rp-m2"><b>Fluid</b> {String(report.propertyType).replace(/([a-z])([A-Z])/g, "$1 $2")}</span> : null}
      {rigLabel(well?.contractor_name, well?.rig_name) ? <span className="rp-m2"><b>Rig</b> {rigLabel(well?.contractor_name, well?.rig_name)}</span> : null}
      {report.status ? <span className="rp-m2"><b>Status</b> {String(report.status)}</span> : null}
      <InUseChip report={report} />
    </div>
    {canPrice && <div className="wx-tabs wt-tabs wt-subtabs rp-viewtabs" role="tablist" aria-label="Report views">{[["report", "Report"], ["pricing", "Pricing"]].map(([k, label]) => <a key={k} href={"?view=" + k} role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={(e) => { e.preventDefault(); pick(k); }}>{label}</a>)}</div>}
    {view === "pricing" ? <ReportPricing report={report} reportId={reportId} pricing={pricing ?? null} inventory={inventory} /> : <>

    {!taken && <p className="rp-banner-note">No mud check was entered on this report, so the property cards show only what was recorded.</p>}
    <div className="rp-props">
      <Prop c="#ff7a59" icon="density" label="Density" value={me.density} unit="kg/m³" delta={delta("density")}
        vis={me.density != null && dens.length > 1 ? <><Gauge value={me.density} lo={Math.min(...dens)} hi={Math.max(...dens, targets.densityAlert || 0)} c="#ff7a59" mark={targets.densityAlert} /><div className="rp-grow"><Spark rows={rows} k="density" n={me.n} c="#ff7a59" line={targets.densityAlert} /></div></> : undefined}
        foot={targets.densityAlert ? <><span>Gauge: lightest → heaviest on this well</span><span className="t-amber">┅ {fmt(targets.densityAlert)} alert (recommendation)</span></> : <span>Gauge: lightest → heaviest on this well</span>} rows={rows} k="density" n={me.n} />
      <Prop c="#f5b942" icon="visc" label="Funnel viscosity" value={me.fv} unit="s/L" delta={delta("fv")} vis={<Spark rows={rows} k="fv" n={me.n} c="#f5b942" line={targets.visc} lineColor="#1ce7be" />} foot={targets.visc ? <span className="t-teal">┅ target {fmt(targets.visc)} s/L (recommendation)</span> : undefined} rows={rows} k="fv" n={me.n} />
      <Prop c="#1ce7be" icon="depth" label="Depth (MD)" value={me.md} unit="m" delta={delta("md")} vis={me.md != null ? <DepthMini tvd={me.tvd} inc={me.inc} az={num(info.azimuth)} /> : undefined} foot={me.md != null && deepest ? <span>{me.md >= deepest ? <b>Deepest on the well</b> : `Deepest: ${fmt(deepest)} m`}</span> : undefined} rows={rows} k="md" n={me.n} />
      <Prop c="#a78bfa" icon="yp" label="Yield point" value={me.yp} unit="Pa" d={1} delta={delta("yp", 1)} foot={taken ? <><span>PV {fmt(me.pv, 1)} mPa·s</span><span>Gels {[m.sec10GelStrength, m.min10GelStrength, m.min30GelStrength].map((x) => (num(x) == null ? "—" : fmt(num(x), 1))).join("/")} Pa</span></> : undefined} rows={rows} k="yp" n={me.n} />
      <Prop c="#ff5f6d" icon="temp" label="Temperature" value={me.temp} unit="°C" delta={delta("temp")} vis={me.temp != null ? <><Thermo t={me.temp} /><div className="rp-grow"><Spark rows={rows} k="temp" n={me.n} c="#ff5f6d" /></div></> : undefined} rows={rows} k="temp" n={me.n} />
      <Prop c="#5cb3ff" icon="fl" label="Fluid loss" value={me.fl} unit="mL" d={1} delta={delta("fl", 1)} warn={me.fl === 0 ? "0 recorded" : undefined} foot={<>{targets.waterloss && <span>Target {targets.waterloss.join("–")} (recommendation)</span>}{num(m.fluidCake) != null && taken && <span>Cake {fmt(num(m.fluidCake), 1)} mm</span>}</>} rows={rows} k="fl" n={me.n} />
      <Prop c="#a3e635" icon="ph" label="pH" value={me.ph} unit={m.phStripMeter != null ? "strip" : ""} d={1} delta={delta("ph", 1)} vis={me.ph != null ? <PhScale ph={me.ph} /> : undefined} foot={/no ph control/i.test(recText) ? <span>No pH control required (recommendation)</span> : undefined} rows={rows} k="ph" n={me.n} />
      <HydroCard hydro={taken ? num(m.hydrostaticPre) : null} ecd={num(pump.ecd)} density={me.density} tvd={me.tvd} />
    </div>

    <Rheology m={m} taken={taken} />

    <Title icon={<PackTile pack="litre" size={30} />} title="Volumes" hint="Surface tanks, hole and losses · m³" />
    <section className="wx-card rp-vol">
      <div className="rp-stage"><Suspense fallback={<div className="rp-stage-host" />}><Report3D kind="tanks" data={tankData} /></Suspense>
        <span className="rp-cap">{targets.surfaceVolume ? `3D view · tank capacity is not in the report, so the tank is drawn against the ${fmt(targets.surfaceVolume)} m³ surface volume the recommendation asks for` : "3D view · tank capacity is not in the report, so the tank is drawn full and not to scale"}</span></div>
      <div className="rp-vstats">
        <div className="rp-vtot"><div style={{ "--c": "#1ce7be" } as CSSProperties}><small>Active</small><b>{fmt(active, 1)}</b><em> m³</em></div><div style={{ "--c": "#94a3b8" } as CSSProperties}><small>Reserve</small><b>{fmt(reserve, 1)}</b><em> m³</em></div><div style={{ "--c": "var(--portal-text)" } as CSSProperties}><small>Total</small><b>{active == null && reserve == null ? "—" : fmt((active || 0) + (reserve || 0), 1)}</b><em> m³</em></div></div>
        {(tankVol || annular || pipeVol) ? <div><small className="wx-note">Where the active mud is</small><div className="rp-stack">{tankVol ? <i style={{ flex: tankVol, background: "#f5b942" }}>Tanks</i> : null}{annular ? <i style={{ flex: annular, background: "#1ce7be" }}>Annulus</i> : null}{pipeVol ? <i style={{ flex: pipeVol, background: "#5cb3ff" }}>Pipe</i> : null}</div></div> : null}
        <VRow c="#f5b942" label="Surface tanks" hint={tankVol != null && targets.surfaceVolume ? `${Math.round((tankVol / targets.surfaceVolume) * 100)}% of the ${fmt(targets.surfaceVolume)} m³ target` : ""} value={tankVol} d={1} />
        <VRow c="#1ce7be" label="Hole: annulus" value={annular} d={2} />
        <VRow c="#5cb3ff" label="Hole: inside the pipe" value={pipeVol} d={2} />
        {storage.length ? storage.map((s, i) => <VRow key={i} c="#94a3b8" label={s.name || `Storage ${i + 1}`} value={s.vol} d={1} />) : <VRow c="#94a3b8" label="Storage tanks" hint="none named or filled" value={reserve} d={1} />}
        {losses != null && <div className="rp-loss"><PropIcon k="fl" size={32} /><div><small>Report losses</small><b>{fmt(losses, 1)} m³</b>{cumLosses > 0 && <small className="inl"> · {fmt(cumLosses, 1)} m³ cumulative</small>}</div></div>}
        <div className="rp-times">{[["Surface → bit", v.surfaceToBit], ["Bottoms up", v.bottomsUp], ["Full circulation", v.surfaceToSurface]].map(([k, x]) => <div key={String(k)}><small>{String(k)}</small><b>{num(x) != null ? `${fmt(num(x), 1)} min` : "—"}</b></div>)}</div>
      </div>
    </section>

    <Title icon={<PackTile pack="sack" size={30} />} title="Products" hint="Quantities" />
    <div className="rp-banner" style={{ "--c": "#ffb35c", backgroundImage: "url(/images/wells/report-products.jpg)" } as CSSProperties}><span className="rp-illus">Illustration</span><div className="rp-bt"><small>Products used</small><h2>{used.length ? `${used.length} product${used.length === 1 ? "" : "s"} added on report #${me.n ?? ""}` : "No products added on this report"}</h2><p>{Object.entries(packs).map(([k, n]) => `${n} in ${PACK[k as keyof typeof PACK].label.toLowerCase()}`).join(" · ")}{used.length ? " · stock left after this report" : ""}</p></div></div>
    {used.length > 0 && <div className="rp-prods">{used.map((l) => { const p = PACK[l.pack]; const litres = /^\s*1\s*l\s*$/i.test(l.unit); return <div className="rp-pc" key={`${l.name}-${l.unit}`} style={{ "--a1": p.c1, "--a2": p.c2 } as CSSProperties}>
      <PackTile pack={l.pack} /><b className="n">{l.name}</b><small>{p.label} · {l.unit || "unit not recorded"}</small>
      <div className="q">{fmt(l.used, 2)} <em>{litres ? "L" : `× ${l.unit}`}</em></div>
      {l.remaining != null && <><span className="rp-pbar"><i style={{ width: `${(l.used / (l.used + l.remaining || 1)) * 100}%` }} /></span><small>{fmt(l.remaining, 2)}{litres ? " L" : ""} left after this report</small></>}</div>; })}</div>}
    <p className="wx-note"><Link to={fromHere(`/wells/${encodeURIComponent(id)}/fluids/products`)}>All products on this well</Link></p>
    <ReportServices report={report} reportId={reportId} pricing={null} />

    {pumpList.length > 0 && <>
      <Title icon={<span className="rp-ic" style={{ "--c": "#ff5f6d" } as CSSProperties}><PropIcon k="wave" size={18} /></span>} title="Pumps" hint={[...new Set(pumpList.map((p) => [p.kind, p.model].filter(Boolean).join(" · ")))].filter(Boolean).join(", ")} />
      <section className="wx-card rp-eq"><div className="rp-img" style={{ backgroundImage: "url(/images/wells/report-pump.jpg)" }}><span className="rp-illus">Illustration</span></div>
        <div className="rp-eqside"><div className="rp-pumps">{pumpList.map((p) => <div className="rp-pump" key={p.name}><div className="ph"><Triplex on={!!p.spm} /><b>{p.name}</b><span className={p.spm ? "pill on" : "pill off"}>{p.spm ? `${fmt(p.spm)} spm` : "No strokes recorded"}</span></div>
          <div className="rp-kv two"><Kv k="Type · model" v={[p.kind, p.model].filter(Boolean).join(" · ") || "—"} /><Kv k="Liner × stroke" v={p.liner || p.stroke ? `${fmt(p.liner, 1)} × ${fmt(p.stroke, 1)}` : "—"} u={p.liner || p.stroke ? "mm" : ""} /><Kv k="Output" v={fmt(p.output, 2)} u={p.output ? "L/stroke" : ""} /><Kv k="Make" v={p.make || "—"} /></div></div>)}</div>
          <div className="rp-kv"><Kv k="Total flow" v={fmt(num(pump.totalOutput), 3)} u={num(pump.totalOutput) != null ? "m³/min" : ""} /><Kv k="Pump pressure" v={fmt(num(pump.totalPressure))} u={num(pump.totalPressure) != null ? "kPa" : ""} /><Kv k="ECD" v={fmt(num(pump.ecd), 1)} u={num(pump.ecd) != null ? "kg/m³" : ""} /></div></div></section></>}

    <div className="rp-grid2">
      <section className="wx-card rp-c5"><div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#a78bfa" } as CSSProperties}><PropIcon k="list" size={18} /></span>Casing program</h2><span className="wx-note">3D cut-away · depths compressed</span></div>
        {casings.length ? <><div className="rp-stage sm"><Suspense fallback={<div className="rp-stage-host" />}><Report3D kind="casing" data={casingData} /></Suspense></div>
          {casings.map((c, i) => <VRow key={`${c.type}${c.setAt}`} c={CASING_COLORS[i % CASING_COLORS.length]} label={`${c.type}${c.od ? ` ${fmt(c.od, 1)} mm` : ""}`} hint={`${c.id ? `ID ${fmt(c.id, 1)} · ` : ""}${c.onReport ? "on this report" : `from report #${c.from}`}`} text={`${c.top ? `${fmt(c.top)}–` : "to "}${fmt(c.setAt)} m`} />)}
          {me.md != null && <VRow c="#1ce7be" label={`Open hole${num(bit.size) ? ` ${fmt(num(bit.size))} mm` : ""}`} text={`to ${fmt(me.md)} m`} />}</> : <p className="wx-note">No casing on this report or earlier ones.</p>}</section>
      <section className="wx-card rp-c7"><div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#ff8a3d" } as CSSProperties}><PropIcon k="bit" size={18} /></span>Drill assembly (BHA)</h2><span className="wx-note">{parts.length ? `Drill string ${fmt(parts.reduce((s, p) => s + p.length, 0), 1)} m · lengths compressed` : ""}</span></div>
        {parts.length ? <div className="rp-stage sm"><Suspense fallback={<div className="rp-stage-host" />}><Report3D kind="string" data={stringData} /></Suspense></div> : <p className="wx-note">No drill string on this report.</p>}
        <div className="rp-bit"><BitFace nozzles={nozzles.length} label={nozzles.length ? `${nozzles.length} nozzles` : "nozzles not recorded"} /><div className="rp-kv"><Kv k={`Bit${bit.bitNumber ? ` #${String(bit.bitNumber)}` : ""}`} v={num(bit.size) ? `${fmt(num(bit.size))} mm` : "—"} u={String(bit.type || "")} /><Kv k="In at" v={num(bit.depth) ? `${fmt(num(bit.depth))} m` : "—"} u={num(bit.bitDepth) ? `→ ${fmt(num(bit.bitDepth))} m` : ""} /><Kv k="Nozzles" v={nozzleText} /><Kv k="TFA" v={fmt(num(bit.tfa), 1)} u={num(bit.tfa) ? "mm²" : ""} /><Kv k="Jet impact" v={fmt(num(bit.jetImpact), 1)} u={num(bit.jetImpact) ? "unit not recorded" : ""} /><Kv k="Nozzle velocity" v={fmt(num(bit.nozzleVelocity), 1)} u={num(bit.nozzleVelocity) ? "m/s" : ""} /></div></div>
        <div className="rp-kv four"><Kv k="RPM" v={fmt(num(info.rpm))} /><Kv k="Torque" v={fmt(num(info.torque ?? bit.torque))} /><Kv k="WOB" v={fmt(num(info.weightOnBit))} /><Kv k="ROP" v={fmt(num(info.rop), 1)} u={num(info.rop) != null ? "m/h" : ""} /></div></section>
    </div>

    {ann.length > 0 && <><Title icon={<span className="rp-ic" style={{ "--c": "#5cb3ff" } as CSSProperties}><PropIcon k="flow" size={18} /></span>} title="Hydraulics" hint="Annular flow, bit up to surface · units not recorded" />
      <section className="wx-card rp-hyd"><AnnulusArt casingLabel={surfaceShoe ? `csg ${fmt(surfaceShoe)} m` : ""} />
        <div className="rp-hrows"><div className="rp-legend"><span><i style={{ background: "linear-gradient(90deg,#5cb3ff,#1ce7be)" }} />Annular velocity</span><span><i style={{ background: "#f5b942" }} />Critical velocity</span></div>
          {(() => { const max = Math.max(...ann.map((h) => Math.max(h.av || 0, h.cv || 0)), 1); return ann.map((h, i) => <div className="rp-hrow" key={i}><div><b>{annNames[i]}</b><small>{h.len ? `${fmt(h.len)} m · ` : ""}{h.hole && h.od ? `${fmt(h.hole)} × ${fmt(h.od)} mm` : ""}</small></div>
            <div className="rp-hbar" style={{ "--w": `${((h.av || 0) / max) * 80}%` } as CSSProperties}><i />{h.cv != null && <u style={{ left: `${(h.cv / max) * 80}%` }} />}<span>{fmt(h.av, 1)}</span></div><div><b>{fmt(h.dp, 1)}</b><small>pressure drop</small></div>{h.flow && <span className="rp-turb">{/turb/i.test(h.flow) ? "Turbulent" : /lam/i.test(h.flow) ? "Laminar" : h.flow}</span>}</div>); })()}
          <div className="rp-kv"><Kv k="Annular pressure drop" v={fmt(ann.reduce((s, h) => s + (h.dp || 0), 0), 1)} /><Kv k="Bit nozzle velocity" v={fmt(num(bit.nozzleVelocity), 1)} u={num(bit.nozzleVelocity) ? "m/s" : ""} /><Kv k="Jet impact" v={fmt(num(bit.jetImpact), 1)} /></div></div></section></>}

    {(shakers.length > 0 || controls.length > 0) && <section className="wx-card rp-solids"><div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#a3e635" } as CSSProperties}><PropIcon k="wave" size={18} /></span>Solids control</h2><span className="wx-note">Shakers and centrifuges</span></div>
      <div className="rp-kv six">{shakers.map((s, i) => <Kv key={`s${i}`} k={`Shaker${s.make ? ` · ${String(s.make)}` : ""}`} v={[s.screen1, s.screen2, s.screen3, s.screen4].map(num).filter((x) => x != null && x > 0).join(" / ") || "—"} u="mesh" />)}
        {controls.map((c, i) => <Fragment key={i}><Kv k={String(c.type || "Solids control")} v={fmt(num(c.hoursRan))} u="h ran" /><Kv k="Overflow" v={fmt(num(c.overFlow))} u={num(c.overFlow) != null ? "kg/m³" : ""} /><Kv k="Underflow" v={fmt(num(c.underFlow))} u={num(c.underFlow) != null ? "kg/m³" : ""} /></Fragment>)}</div></section>}

    <Title icon={<span className="rp-ic" style={{ "--c": "#1ce7be" } as CSSProperties}><PropIcon k="list" size={18} /></span>} title="Summary & recommendations" hint="As written by the mud engineer" />
    <div className="rp-banner short" style={{ "--c": "#5ef2d0", backgroundImage: "url(/images/wells/report-summary.jpg)" } as CSSProperties}><span className="rp-illus">Illustration</span><div className="rp-bt"><small>Day summary</small><h2>Report #{me.n ?? ""}{me.activity ? ` · ${me.activity}` : ""}{me.md != null ? ` at ${fmt(me.md)} m` : ""}</h2><p>{days.filter((d) => d.day).length ? `${days.filter((d) => d.day).length} days covered · ` : ""}{recCount} recommendation{recCount === 1 ? "" : "s"}</p></div></div>
    <div className="rp-sumgrid">
      <div className="rp-col">
        <section className="wx-card"><h2 className="rp-h3">Summary</h2>{days.length ? <div className="rp-tl">{days.flatMap((d) => d.lines.map((s, j) => <div className="rp-tli" key={`${d.day}${j}`}><ActTile kind={/TD reached/i.test(s) ? "Rigging Up" : /mix/i.test(s) ? "Circulating" : activityKind(s) === "Other" ? "Drilling" : activityKind(s)} size={38} /><div>{j === 0 && d.day && <small>{d.day}</small>}<p>{s}</p></div></div>))}</div> : <p className="wx-note">No summary on this report.</p>}</section>
        <section className="wx-card"><h2 className="rp-h3">This report at a glance</h2><div className="rp-kv two">
          <Kv k={prev ? `Depth since #${prev.n}` : "Depth"} v={me.md != null ? (prev?.md != null ? `${fmt(prev.md)} → ${fmt(me.md)}` : fmt(me.md)) : "—"} u={me.md != null ? `m${prev?.md != null ? ` (${me.md - prev.md >= 0 ? "+" : ""}${fmt(me.md - prev.md)})` : ""}` : ""} />
          <Kv k="Report losses" v={losses != null ? fmt(losses, 1) : "—"} u={losses != null ? (cumLosses > 0 ? `m³ (${fmt(cumLosses, 1)} cum.)` : "m³") : ""} />
          <Kv k="Products added" v={String(used.length)} />
          <Kv k={targets.densityAlert ? "Density vs alert" : "Density"} v={fmt(me.density)} u={me.density != null ? (targets.densityAlert ? `/ ${fmt(targets.densityAlert)} kg/m³` : "kg/m³") : ""} /></div></section>
      </div>
      <section className="wx-card"><h2 className="rp-h3">Recommendations</h2>{recCount ? <div className="rp-recs">
        {recs.groups.map((g, gi) => <div key={gi} className="rp-recgrp">{g.title && <div className="rp-rgt">{calm(g.title)}{g.sub && <span> · {calm(g.sub)}</span>}</div>}{g.items.map((it, i) => <Rec key={i} text={calm(it)} />)}</div>)}
        {recs.notes.map((n, i) => <Rec key={`n${i}`} text={calm(n)} />)}
        {recs.alerts.map((a, i) => <div key={`a${i}`} className="rp-alert"><span className="rp-ic" style={{ "--c": "#f5b942" } as CSSProperties}><PropIcon k="alert" size={22} /></span><p>{calm(a)}</p></div>)}
      </div> : <p className="wx-note">No recommendation on this report.</p>}</section>
    </div>
    </>}
  </div>;
}

/** Everything the 3D scenes need, built once per report so the scenes do not redraw on every render. */
function sceneOf(report: Doc, all: DocMap, me: Row) {
  const v = obj(report.volumes), bit = obj(obj(report.drilling).bit);
  const targets = targetsOf(String(obj(report.notes).recommendation || ""));
  const casings = casingProgram(report, Object.values(all).map((raw) => ({ n: num(raw.reportNumber), raw })), me.n);
  const parts = drillString(report);
  const storage = [1, 2, 3, 4, 5].map((i) => ({ name: String(v[`storage${i}Name`] || ""), vol: num(v[`storage${i}`]) || 0 })).filter((s) => s.name || s.vol > 0);
  const surfaceShoe = casings.find((c) => /surface/i.test(c.type))?.setAt ?? null;
  const tankData: TankData = { tankVol: num(v.totalTankVol), target: targets.surfaceVolume, storage, annular: num(v.annularVol), pipe: num(v.pipeVol), losses: num(v.totalLosses), td: me.md, shoe: surfaceShoe, lateral: (me.inc ?? 0) > 60 };
  const casingData: CasingData = { strings: casings.map((c, i) => ({ label: `${c.type.replace(/\s*casing\s*/i, " ").trim() || "Casing"} ${c.od ? `${fmt(c.od, 1)} mm` : ""}`.trim(), od: c.od, setAt: c.setAt as number, color: CASING_COLORS[i % CASING_COLORS.length] })), hole: num(bit.size), td: me.md };
  const stringData: StringData = { parts, bit: num(bit.size) };
  return { targets, casings, parts, surfaceShoe, tankData, casingData, stringData };
}

function Title({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return <div className="rp-title">{icon}<h2>{title}</h2>{hint && <span className="wx-note">{hint}</span>}</div>;
}
function Kv({ k, v, u }: { k: string; v: string; u?: string }) { return <div><small>{k}</small><b>{v}{u ? <em> {u}</em> : null}</b></div>; }
function VRow({ c, label, hint, value, d = 0, text }: { c: string; label: string; hint?: string; value?: number | null; d?: number; text?: string }) {
  return <div className="rp-vrow" style={{ "--c": c } as CSSProperties}><i /><span>{label}{hint ? <small> · {hint}</small> : null}</span><b>{text ?? (value == null ? "—" : `${fmt(value, d)} m³`)}</b></div>;
}
function Prop({ c, icon, label, value, unit, d = 0, delta, vis, foot, warn, rows, k, n }: { c: string; icon: PropKey; label: string; value: number | null; unit: string; d?: number; delta: ReactNode; vis?: ReactNode; foot?: ReactNode; warn?: string; rows: Row[]; k: keyof Row; n: number | null }) {
  return <div className="rp-prop" style={{ "--c": c } as CSSProperties}>{warn && <span className="rp-warn">{warn}</span>}
    <div className="top"><span className="rp-ic big"><PropIcon k={icon} size={21} /></span><small>{label}</small></div>
    <div className="val"><b>{value == null ? "—" : fmt(value, d)}</b>{value != null && <em>{unit}</em>}{value != null && delta}</div>
    <div className="vis">{value == null ? <p className="rp-notrend">Not recorded on this report</p> : vis ?? <Spark rows={rows} k={k} n={n} c={c} />}</div>
    <div className="foot">{foot}</div></div>;
}
function HydroCard({ hydro, ecd, density, tvd }: { hydro: number | null; ecd: number | null; density: number | null; tvd: number | null }) {
  return <div className="rp-prop" style={{ "--c": "#22d3ee" } as CSSProperties}><div className="top"><span className="rp-ic big"><PropIcon k="wave" size={21} /></span><small>Hydrostatic · ECD</small></div>
    <div className="val"><b>{hydro == null ? "—" : fmt(hydro)}</b>{hydro != null && <em>kPa</em>}</div>
    <div className="vis">{ecd != null ? <div className="rp-ecd"><p><span>ECD</span><b>{fmt(ecd, 1)} kg/m³</b></p>{density != null && <><span className="rp-pbar"><i style={{ width: `${Math.min(100, (density / ecd) * 100)}%`, background: "linear-gradient(90deg,#22d3ee,#1ce7be)" }} /></span><p><span>Static {fmt(density)}</span><span>Circulating {fmt(ecd, 1)}</span></p></>}</div> : <p className="rp-notrend">ECD not recorded</p>}</div>
    <div className="foot">{tvd != null && <span>At TVD {fmt(tvd)} m</span>}</div></div>;
}
function Rheology({ m, taken }: { m: Doc; taken: boolean }) {
  if (!taken) return null;
  const fann = [600, 300, 200, 100, 6, 3].map((r) => ({ r, v: num(m[`fann${r}`]) })).filter((x) => x.v != null) as { r: number; v: number }[];
  const fmax = Math.max(1, ...fann.map((x) => x.v));
  const chem: [string, unknown, string][] = [["Chloride", m.chloride, "mg/L"], ["Calcium", m.calcium, "mg/L"], ["Pf / Mf", m.alkalinitypF != null || m.alkalinitymF != null ? `${m.alkalinitypF ?? "—"} / ${m.alkalinitymF ?? "—"}` : null, ""], ["Pm", m.mudAlkalinityPm, ""], ["Carbonates", m.carbonates, "mg/L"], ["Bicarbonates", m.biCarbonates, "mg/L"], ["Low-grav solids", m.loGravSolids, "kg/m³"], ["High-grav solids", m.hiGravSolids, "kg/m³"], ["MBT", m.methyleneBlue, "kg/m³"], ["Sand", m.sandContent, "%"], ["Drill solids", m.drillSolids, "kg/m³"], ["Oil", m.oilContent, "%"]];
  const custom = [1, 2, 3, 4, 5, 6].map((i) => [m[`propName${i}`], m[`propValue${i}`]]).filter(([a, b]) => a && b !== "" && b != null).map(([a, b]) => [String(a), b, ""] as [string, unknown, string]);
  const shown = [...chem, ...custom].filter(([, val]) => val != null && val !== "");
  const water = num(m.waterContent), solids = num(m.solidsContents), oil = num(m.oilContent);
  return <>
    <Title icon={<span className="rp-ic" style={{ "--c": "#f5b942" } as CSSProperties}><PropIcon k="visc" size={18} /></span>} title="Rheology & chemistry" hint={m.time ? `Check at ${String(m.time)}` : ""} />
    <div className="rp-grid2">
      {fann.length > 0 && <section className="wx-card rp-c5"><div className="rp-hd"><h2 className="rp-h3">Fann dial readings</h2><span className="wx-note">{[["PV", m.plasticVis], ["YP", m.yieldPoint], ["AV", m.apparentVis]].filter(([, x]) => num(x) != null).map(([k, x]) => `${k} ${fmt(num(x), 1)}`).join(" · ")}</span></div>
        <div className="rp-fann">{fann.map((x) => <div key={x.r}><b>{fmt(x.v, 1)}</b><i style={{ height: `${Math.max(4, (x.v / fmax) * 100)}px`, opacity: x.v ? 1 : 0.35 }} /><small>{x.r} rpm</small></div>)}</div></section>}
      <section className={`wx-card ${fann.length ? "rp-c7" : "rp-c12"}`}><div className="rp-hd"><h2 className="rp-h3">Solids & chemistry</h2><span className="wx-note">{[water != null ? `Water ${fmt(water, 2)}%` : "", solids != null ? `solids ${fmt(solids, 2)}%` : "", oil != null ? `oil ${fmt(oil, 2)}%` : ""].filter(Boolean).join(" · ")}</span></div>
        {water != null && <div className="rp-watbar"><i style={{ flex: water, background: "linear-gradient(90deg,#5cb3ff,#22d3ee)" }} /><i style={{ flex: Math.max(solids || 0, 0.8), background: "#f5b942" }} />{oil ? <i style={{ flex: oil, background: "#a3e635" }} /> : null}</div>}
        {shown.length ? <div className="rp-kv">{shown.map(([k, val, u]) => <Kv key={k} k={k} v={typeof val === "number" || num(val) != null ? fmt(num(val), 2) : String(val)} u={u} />)}</div> : <p className="wx-note">No chemistry recorded.</p>}</section>
    </div></>;
}
const REC_ICONS: [RegExp, PropKey, string][] = [[/viscos/i, "visc", "#f5b942"], [/water ?loss|fluid ?loss/i, "fl", "#5cb3ff"], [/density|weight/i, "density", "#ff7a59"], [/\bph\b/i, "ph", "#a3e635"], [/lost|loss/i, "fl", "#ff5f6d"], [/track|record|sheet/i, "list", "#1ce7be"], [/pail|litre|liter|bag|sx|sack|add|mix|trickle/i, "flow", "#a78bfa"]];
function Rec({ text }: { text: string }) {
  const [, icon, c] = REC_ICONS.find(([re]) => re.test(text)) || [null, "list", "#1ce7be"];
  const parts = text.split(/(\d[\d.,]*(?:\s*-\s*\d[\d.,]*)?\s*(?:s\/l|cc'?s|m³|m3'?s?|kg\/m³|kg\/m3|litres?|liters?|pails?|bags?|sx|hours?|hour|%)?)/i);
  return <div className="rp-rec" style={{ "--c": c } as CSSProperties}><span className="rp-ic"><PropIcon k={icon as PropKey} size={20} /></span><p>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p))}</p></div>;
}
