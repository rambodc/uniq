import { SkelCard } from "../core/loaders";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ChevronLeft, ChevronRight, Droplets, FileText, FlaskConical, Gauge, Layers, Package, Wrench } from "lucide-react";
import { asList, dayLabel, loadGroup, loadReport, loadWell, type DocMap } from "./data";
import { WellsPage } from "./chrome";
import { useFromHere, useKeepFrom } from "./nav";
import { annulus, annulusNames, calm, casingProgram, drillString, listOf, mudOf, mudTaken, num, parseRecs, pumps, rowsOf, sectionColor, summaryDays, targetsOf, usedProducts, type Row } from "./reports/model";
import { fmt } from "./reports/charts";
import { compareDocsByNewest, docReportNumber, type DocRow } from "./fluids/docsModel";
import "./reports/reports.css";
import { useAuth } from "../auth/AuthContext";
import { useWellPricing } from "./usePricing";
import { InUseChip, ReportPricing, ReportServices } from "./reports/Services";
import { rigLabel } from "./rigLabel";

type Doc = Record<string, unknown>;
const obj = (v: unknown): Doc => (v && typeof v === "object" ? (v as Doc) : {});
const str = (v: unknown) => (v == null ? "" : String(v).trim());

export default function ReportPage() {
  const { wellId = "", reportId = "" } = useParams();
  const id = decodeURIComponent(wellId);
  const reportKey = decodeURIComponent(reportId);
  const [well, setWell] = useState<Doc | null>(null);
  const [state, setState] = useState<{ key: string; report: Doc | null; inventory: DocMap; all: DocMap; docs: DocMap } | null>(null);
  const key = `${id}/${reportKey}`;
  useEffect(() => {
    let active = true;
    loadWell(id).then((doc) => { if (active) setWell(doc); }).catch(() => { if (active) setWell(null); });
    Promise.all([
      loadReport(id, reportKey),
      loadGroup(id, "reports").catch(() => ({}) as DocMap),
      loadGroup(id, "documents").catch(() => ({}) as DocMap),
    ]).then(([result, all, docs]) => {
      if (active) setState({ key, report: result.report, inventory: result.inventory, all, docs });
    }).catch(() => { if (active) setState({ key, report: null, inventory: {}, all: {}, docs: {} }); });
    return () => { active = false; };
  }, [id, reportKey, key]);
  const ready = state?.key === key ? state : null;
  const report = ready ? ready.report : undefined;
  const title = report ? `Report #${String(report.reportNumber ?? "")}${report.reportDay ? ` · ${dayLabel(report.reportDay)}` : ""}` : "Report";
  return (
    <WellsPage title={title} eyebrow={well ? `Uniq Wells · ${String(well.name || "")}` : "Uniq Wells"} backTo={`/wells/${encodeURIComponent(id)}/fluids/reports`}>
      {report === undefined ? (
        <SkelCard label="Loading report…" cards={3} lines={4} />
      ) : !report || !ready ? (
        <h2>That report is not in the copy.</h2>
      ) : (
        <Body id={id} well={well} report={report} reportId={reportKey} inventory={ready.inventory} all={ready.all} docs={ready.docs} />
      )}
    </WellsPage>
  );
}

function Body({ id, well, report, reportId, inventory, all, docs }: { id: string; well: Doc | null; report: Doc; reportId: string; inventory: DocMap; all: DocMap; docs: DocMap }) {
  const keepFrom = useKeepFrom(), fromHere = useFromHere();
  const { showPricing } = useAuth();
  const pricing = useWellPricing(id, showPricing);
  const [params, setParams] = useSearchParams();
  const canPrice = showPricing && !!pricing?.reports?.[reportId];
  const view = canPrice && params.get("view") === "pricing" ? "pricing" : "report";
  const pick = (v: string) => {
    const next = new URLSearchParams(params);
    if (v === "pricing") next.set("view", "pricing");
    else next.delete("view");
    setParams(next, { replace: true });
  };

  const rows = useMemo(() => rowsOf({ ...all, [reportId]: report }), [all, report, reportId]);
  const me = rows.find((r) => r.id === reportId) as Row;
  const idx = rows.indexOf(me);
  const prev = idx > 0 ? rows[idx - 1] : null;
  const next = idx >= 0 && idx < rows.length - 1 ? rows[idx + 1] : null;

  // Latest PDF for this exact report number (if available in documents)
  const latestPdfUrl = useMemo(() => {
    if (me.n == null) return "";
    const entries = Object.keys(docs).flatMap((k) => asList<DocRow>(docs[k]?.entries).filter((e) => !e.money));
    const matches = entries.filter((e) => docReportNumber(e) === me.n && (e.pdfUrl || e.url)).sort(compareDocsByNewest);
    return matches[0] ? String(matches[0].pdfUrl || matches[0].url || "") : "";
  }, [docs, me.n]);

  const m = mudOf(report), taken = mudTaken(m);
  const info = obj(obj(report.drilling).drillinginfo);
  const bit = obj(obj(report.drilling).bit);
  const pump = obj(obj(report.drilling).pump);
  const v = obj(report.volumes);
  const notes = obj(report.notes);
  const svc = obj(report.services);
  const recText = String(notes.recommendation || "");
  const targets = useMemo(() => targetsOf(recText), [recText]);

  const allRaw = useMemo(() => Object.entries({ ...all, [reportId]: report }).map(([, raw]) => ({ n: num(raw.reportNumber), raw })), [all, report, reportId]);
  const casings = useMemo(() => casingProgram(report, allRaw, me.n), [report, allRaw, me.n]);
  const parts = useMemo(() => drillString(report), [report]);
  const used = useMemo(() => usedProducts(inventory), [inventory]);
  const ann = useMemo(() => annulus(report), [report]);
  const annNames = useMemo(() => annulusNames(ann, parts, casings), [ann, parts, casings]);
  const pumpList = useMemo(() => pumps(report), [report]);
  const shakers = listOf(obj(report.solidsControl).shakers);
  const controls = listOf(obj(report.solidsControl).solidcontrols);

  const link = (r: Row) => keepFrom(`/wells/${encodeURIComponent(id)}/fluids/reports/${encodeURIComponent(r.id)}`);

  // Deltas vs previous report
  const mdDelta = me.md != null && prev?.md != null ? me.md - prev.md : null;
  const densDelta = me.density != null && prev?.density != null ? me.density - prev.density : null;
  const fvDelta = me.fv != null && prev?.fv != null ? me.fv - prev.fv : null;

  // Volumes & Losses (verified mapping matching VolumeTracking)
  const tankVol = num(v.totalTankVol);
  const annularVol = num(v.annVol);
  const pipeVol = num(v.pipeVol);
  const addVol = num(v.additionalVol);
  const activeVol = num(v.totalVol);
  const reserveVol = num(v.totalStorageVol);
  const totalSystemVol = activeVol != null || reserveVol != null ? (activeVol || 0) + (reserveVol || 0) : null;
  const storageTanks = listOf(v.storageVol).map((s) => ({ name: str(s.tankName), vol: num(s.vol) })).filter((s) => s.vol != null && s.vol > 0);

  const lossDownhole = num(v.downhole) ?? 0;
  const lossShakers = num(v.cuttings) ?? 0;
  const lossCentrifuges = num(v.shakersCentrifuge) ?? 0;
  const lossOther = (num(v.holeEnlargement) ?? 0) + (num(v.other) ?? 0);
  const lossCompSum = lossDownhole + lossShakers + lossCentrifuges + lossOther;
  const reportLosses = num(v.totalLosses) ?? (lossCompSum > 0 ? lossCompSum : 0);
  const cumLosses = rows.slice(0, idx + 1).reduce((acc, r) => acc + (r.losses ?? 0), 0);
  const hasLosses = reportLosses > 0 || lossCompSum > 0;

  // Bit nozzles
  const nozzles = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => num(bit[`nozzle${i}`])).filter((x): x is number => x != null && x > 0);
  const nozzleText = nozzles.length ? (new Set(nozzles).size === 1 ? `${nozzles.length} × ${fmt(nozzles[0], 1)} mm` : `${nozzles.map((x) => fmt(x, 1)).join(", ")} mm`) : "—";

  const days = summaryDays(String(notes.summary || ""));
  const recs = parseRecs(recText);
  const hasRecs = recs.groups.length > 0 || recs.notes.length > 0 || recs.alerts.length > 0;
  const mudman = str(svc.firstname) || str(report.mudman) || str(report.createdBy);
  const fluidLabel = str(report.propertyType).replace(/([a-z])([A-Z])/g, "$1 $2");
  const rig = rigLabel(well?.contractor_name, well?.rig_name);

  // Volume bar segments (proportional across active + reserve)
  const volSegments = [
    { label: "Surface tanks", value: tankVol ?? 0, color: "#f5b942" },
    { label: "Annulus", value: annularVol ?? 0, color: "#1ce7be" },
    { label: "Inside pipe", value: pipeVol ?? 0, color: "#5cb3ff" },
    { label: "Storage", value: reserveVol ?? 0, color: "#94a3b8" },
  ].filter((s) => s.value > 0);
  const volSegTotal = volSegments.reduce((s, x) => s + x.value, 0);

  return (
    <div className="rp2-page">
      {/* Compact Header & Navigation */}
      <header className="rp2-header">
        <div className="rp2-head-top">
          <div className="rp2-head-title">
            <span className="rp2-num">#{me.n ?? "—"}</span>
            <div className="rp2-title-copy">
              <h1>{me.activity || "Daily Mud Report"}</h1>
              <p>
                <span>{str(well?.name || report.well_name) || "Well"}</span>
                {report.reportDay ? <> · <b>{dayLabel(report.reportDay)}</b></> : null}
                {m.time ? <> · Mud check {String(m.time)}</> : null}
              </p>
            </div>
          </div>
          <div className="rp2-head-actions">
            {latestPdfUrl && (
              <a className="rp2-pdfbtn" href={latestPdfUrl} target="_blank" rel="noreferrer">
                <FileText size={14} aria-hidden="true" /> Report PDF <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
            <nav className="rp2-pn" aria-label="Other reports">
              {prev ? <Link to={link(prev)}><ChevronLeft size={15} aria-hidden="true" /> #{prev.n}</Link> : <span className="off"><ChevronLeft size={15} aria-hidden="true" /></span>}
              {next ? <Link to={link(next)}>#{next.n} <ChevronRight size={15} aria-hidden="true" /></Link> : <span className="off"><ChevronRight size={15} aria-hidden="true" /></span>}
            </nav>
          </div>
        </div>

        <div className="rp2-meta">
          {me.section && <span className="rp-secchip" style={{ "--c": sectionColor(me.section) } as CSSProperties}><i />{me.section} hole</span>}
          {fluidLabel && <span className="rp2-chip"><b>Fluid</b> {fluidLabel}</span>}
          {rig && <span className="rp2-chip"><b>Rig</b> {rig}</span>}
          {mudman && <span className="rp2-chip"><b>Mudman</b> {mudman}</span>}
          {report.status ? <span className="rp2-chip"><b>Status</b> {String(report.status)}</span> : null}
          <InUseChip report={report} />
        </div>

        {canPrice && (
          <div className="rp2-viewtabs" role="tablist" aria-label="Report views">
            {[["report", "Report"], ["pricing", "Pricing"]].map(([k, label]) => (
              <a key={k} href={"?view=" + k} role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={(e) => { e.preventDefault(); pick(k); }}>
                {label}
              </a>
            ))}
          </div>
        )}
      </header>

      {view === "pricing" ? (
        <ReportPricing report={report} reportId={reportId} pricing={pricing ?? null} inventory={inventory} />
      ) : (
        <>
          {/* Compact 6-Tile KPI Strip */}
          <div className="rp2-kpis">
            <KpiTile
              label="Depth MD"
              value={me.md != null ? fmt(me.md) : "—"}
              unit={me.md != null ? "m" : ""}
              sub={mdDelta != null && mdDelta !== 0 ? `${mdDelta > 0 ? "+" : ""}${fmt(mdDelta)} m vs #${prev?.n}` : (me.tvd != null ? `TVD ${fmt(me.tvd)} m` : undefined)}
              accent="#1ce7be"
            />
            <KpiTile
              label="Depth TVD"
              value={me.tvd != null ? fmt(me.tvd) : "—"}
              unit={me.tvd != null ? "m" : ""}
              sub={[me.inc != null ? `Inc ${fmt(me.inc, 1)}°` : "", num(info.azimuth) != null ? `Azm ${fmt(num(info.azimuth), 1)}°` : ""].filter(Boolean).join(" · ") || undefined}
              accent="#5cb3ff"
            />
            <KpiTile
              label="Density"
              value={me.density != null ? fmt(me.density) : "—"}
              unit={me.density != null ? "kg/m³" : ""}
              sub={densDelta != null && densDelta !== 0 ? `${densDelta > 0 ? "+" : ""}${fmt(densDelta)} vs #${prev?.n}` : (targets.densityAlert ? `Alert ${fmt(targets.densityAlert)}` : undefined)}
              accent="#ff7a59"
            />
            <KpiTile
              label="Funnel Visc"
              value={me.fv != null ? fmt(me.fv) : "—"}
              unit={me.fv != null ? "s/L" : ""}
              sub={fvDelta != null && fvDelta !== 0 ? `${fvDelta > 0 ? "+" : ""}${fmt(fvDelta)} vs #${prev?.n}` : (targets.visc ? `Target ${fmt(targets.visc)} s/L` : undefined)}
              accent="#f5b942"
            />
            <KpiTile
              label="YP / PV"
              value={me.yp != null ? fmt(me.yp, 1) : "—"}
              unit={me.yp != null ? "Pa" : ""}
              sub={me.pv != null ? `PV ${fmt(me.pv, 1)} mPa·s` : undefined}
              accent="#a78bfa"
            />
            <KpiTile
              label="Report Losses"
              value={fmt(reportLosses, 1)}
              unit="m³"
              sub={cumLosses > 0 ? `${fmt(cumLosses, 1)} m³ cumulative` : "No well losses to date"}
              accent={hasLosses ? "#ff5f6d" : "#94a3b8"}
              alert={hasLosses}
            />
          </div>

          {/* Core 2-Column Mud Report Body: Properties & Chemistry (left) + Volumes & Losses (right) */}
          <div className="rp2-grid">
            <MudPropertiesPanel m={m} taken={taken} ecd={num(pump.ecd)} targets={targets} />

            <section className="wx-card rp2-card rp2-c5">
              <div className="rp2-sechd">
                <h2><Droplets size={15} aria-hidden="true" /> Volumes &amp; Losses</h2>
                <span className="wx-note">m³ · circulation in min</span>
              </div>

              {/* Active / Reserve / Total strip */}
              <div className="rp2-vstrip">
                <div><small>Active</small><b>{fmt(activeVol, 1)}</b><em> m³</em></div>
                <div><small>Storage</small><b>{fmt(reserveVol, 1)}</b><em> m³</em></div>
                <div><small>Total System</small><b>{fmt(totalSystemVol, 1)}</b><em> m³</em></div>
              </div>

              {/* Clean divided horizontal volume bar (NO 3D!) */}
              {volSegTotal > 0 && (
                <div className="rp2-vbar-wrap">
                  <div className="rp2-vbar" role="img" aria-label="Volume breakdown">
                    {volSegments.map((s) => (
                      <i key={s.label} style={{ flex: s.value, background: s.color }} title={`${s.label}: ${fmt(s.value, 1)} m³`} />
                    ))}
                  </div>
                  <div className="rp2-vlegend">
                    {volSegments.map((s) => (
                      <span key={s.label}><i style={{ background: s.color }} />{s.label} <b>{fmt(s.value, 1)}</b></span>
                    ))}
                  </div>
                </div>
              )}

              {/* Compact tabular breakdown of Active + Storage */}
              <div className="rp2-kvlist">
                {tankVol != null && <KvRow dot="#f5b942" k="Surface tanks" v={`${fmt(tankVol, 1)} m³`} />}
                {annularVol != null && <KvRow dot="#1ce7be" k="Annular volume" v={`${fmt(annularVol, 2)} m³`} />}
                {pipeVol != null && <KvRow dot="#5cb3ff" k="Inside drill pipe" v={`${fmt(pipeVol, 2)} m³`} />}
                {addVol != null && addVol > 0 && <KvRow dot="#a78bfa" k="Additional volume" v={`${fmt(addVol, 1)} m³`} />}
                {storageTanks.map((s, i) => (
                  <KvRow key={i} dot="#94a3b8" k={s.name || `Storage ${i + 1}`} v={`${fmt(s.vol, 1)} m³`} />
                ))}
              </div>

              {/* Circulation times */}
              {(num(v.surfaceToBit) != null || num(v.bottomsUp) != null || num(v.surfaceToSurface) != null) && (
                <div className="rp2-circ">
                  <div><small>Surface → Bit</small><b>{num(v.surfaceToBit) != null ? `${fmt(num(v.surfaceToBit), 1)} min` : "—"}</b></div>
                  <div><small>Bottoms Up</small><b>{num(v.bottomsUp) != null ? `${fmt(num(v.bottomsUp), 1)} min` : "—"}</b></div>
                  <div><small>Full Circ</small><b>{num(v.surfaceToSurface) != null ? `${fmt(num(v.surfaceToSurface), 1)} min` : "—"}</b></div>
                </div>
              )}

              {/* Prominent Losses Box */}
              <div className={`rp2-losses${hasLosses ? " has" : ""}`}>
                <div className="rp2-losses-hd">
                  <div>
                    <small>Report Losses</small>
                    <b>{fmt(reportLosses, 1)} <em>m³</em></b>
                  </div>
                  <div className="r">
                    <small>Cumulative Well Losses</small>
                    <span>{fmt(cumLosses, 1)} m³</span>
                  </div>
                </div>
                <div className="rp2-losses-grid">
                  <div><small>Downhole</small><b className={lossDownhole > 0 ? "hi" : ""}>{fmt(lossDownhole, 1)}</b></div>
                  <div><small>Shakers</small><b className={lossShakers > 0 ? "hi" : ""}>{fmt(lossShakers, 1)}</b></div>
                  <div><small>Centrifuges</small><b className={lossCentrifuges > 0 ? "hi" : ""}>{fmt(lossCentrifuges, 1)}</b></div>
                  {lossOther > 0 && <div><small>Other / Washout</small><b className="hi">{fmt(lossOther, 1)}</b></div>}
                </div>
              </div>
            </section>
          </div>

          {/* Products Used Table */}
          <section className="wx-card rp2-card">
            <div className="rp2-sechd">
              <h2><Package size={15} aria-hidden="true" /> Products Used <span className="rp2-cnt">{used.length}</span></h2>
              <Link className="rp2-link" to={fromHere(`/wells/${encodeURIComponent(id)}/fluids/products`)}>All well inventory →</Link>
            </div>
            {used.length > 0 ? (
              <div className="wx-scroll">
                <table className="wx-table rp2-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Unit / Pack</th>
                      <th className="r">Used Today</th>
                      <th className="r">Remaining On Site</th>
                      <th className="r rp2-barcol">Used Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {used.map((l) => {
                      const litres = /^s*1s*ls*$/i.test(l.unit);
                      const pct = l.remaining != null ? Math.min(100, Math.round((l.used / Math.max(l.used + l.remaining, 0.001)) * 100)) : null;
                      return (
                        <tr key={`${l.name}-${l.unit}`}>
                          <td><b>{l.name}</b></td>
                          <td className="muted">{l.unit || "—"}</td>
                          <td className="r num"><b>{fmt(l.used, 2)}</b>{litres ? " L" : ""}</td>
                          <td className="r num muted">{l.remaining != null ? `${fmt(l.remaining, 2)}${litres ? " L" : ""}` : "—"}</td>
                          <td className="r rp2-barcol">
                            {pct != null ? (
                              <span className="rp2-minibar" title={`${pct}% of available stock used today`}>
                                <i style={{ width: `${Math.max(4, pct)}%` }} />
                              </span>
                            ) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="wx-note" style={{ margin: 0 }}>No products added on report #{me.n ?? ""}.</p>
            )}
          </section>

          {/* Services (quantities & tickets only — money stays on Pricing tab) */}
          <ReportServices report={report} reportId={reportId} pricing={null} />

          {/* Drilling Parameters, Bit, BHA, Casing, Pumps, Hydraulics & Solids Control */}
          {(casings.length > 0 || parts.length > 0 || pumpList.length > 0 || ann.length > 0 || shakers.length > 0 || controls.length > 0 || num(info.rop) != null || num(bit.size) != null) && (
            <div className="rp2-grid">
              {/* Left: Drilling Info, Bit, Casing, BHA */}
              <section className="wx-card rp2-card rp2-c6">
                <div className="rp2-sechd">
                  <h2><Layers size={15} aria-hidden="true" /> Drilling, Bit, Casing &amp; BHA</h2>
                </div>

                {/* Drilling Info strip */}
                <div className="rp2-kvgrid four">
                  <KvCell k="ROP" v={num(info.rop) != null ? fmt(num(info.rop), 1) : "—"} u={num(info.rop) != null ? "m/h" : ""} />
                  <KvCell k="RPM" v={fmt(num(info.rpm))} />
                  <KvCell k="WOB" v={fmt(num(info.weightOnBit))} u={num(info.weightOnBit) != null ? "daN" : ""} />
                  <KvCell k="Torque" v={fmt(num(info.torque ?? bit.torque))} u={num(info.torque ?? bit.torque) != null ? "ft·lb" : ""} />
                </div>

                {/* Bit & Nozzles */}
                {(num(bit.size) != null || str(bit.type) || nozzles.length > 0) && (
                  <>
                    <h3 className="rp2-subhd">Bit &amp; Nozzles</h3>
                    <div className="rp2-kvgrid four">
                      <KvCell k={`Bit${bit.bitNumber ? ` #${String(bit.bitNumber)}` : ""}`} v={num(bit.size) != null ? `${fmt(num(bit.size))} mm` : "—"} u={str(bit.type)} />
                      <KvCell k="Depth In / Out" v={num(bit.depth) != null ? `${fmt(num(bit.depth))} m` : "—"} u={num(bit.bitDepth) != null ? `→ ${fmt(num(bit.bitDepth))} m` : ""} />
                      <KvCell k="Nozzles" v={nozzleText} />
                      <KvCell k="Nozzle Vel / Jet" v={num(bit.nozzleVelocity) != null ? `${fmt(num(bit.nozzleVelocity), 1)} m/s` : "—"} u={num(bit.jetImpact) != null ? `· ${fmt(num(bit.jetImpact), 0)} N` : ""} />
                    </div>
                  </>
                )}

                {/* Drill String (BHA) */}
                {parts.length > 0 && (
                  <>
                    <h3 className="rp2-subhd">Drill Assembly ({fmt(parts.reduce((s, p) => s + p.length, 0), 1)} m)</h3>
                    <table className="wx-table rp2-table compact">
                      <thead><tr><th>Component</th><th className="r">ID (mm)</th><th className="r">OD (mm)</th><th className="r">Length (m)</th></tr></thead>
                      <tbody>
                        {parts.map((p, i) => (
                          <tr key={i}><td><b>{p.type}</b></td><td className="r num">{fmt(p.id, 1)}</td><td className="r num">{fmt(p.od, 1)}</td><td className="r num"><b>{fmt(p.length, 1)}</b></td></tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                {/* Casing Program */}
                {casings.length > 0 && (
                  <>
                    <h3 className="rp2-subhd">Casing Program</h3>
                    <table className="wx-table rp2-table compact">
                      <thead><tr><th>String</th><th className="r">ID / OD (mm)</th><th className="r">Set @ (m)</th></tr></thead>
                      <tbody>
                        {casings.map((c, i) => (
                          <tr key={`${c.type}${c.setAt}${i}`}>
                            <td><b>{c.type}</b>{!c.onReport && c.from != null ? <small className="muted"> (#{c.from})</small> : null}</td>
                            <td className="r num">{c.id != null ? fmt(c.id, 1) : "—"} / {c.od != null ? fmt(c.od, 1) : "—"}</td>
                            <td className="r num"><b>{c.top ? `${fmt(c.top)}–` : ""}{fmt(c.setAt)}</b></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </section>

              {/* Right: Pumps, Hydraulics, Solids Control */}
              <section className="wx-card rp2-card rp2-c6">
                <div className="rp2-sechd">
                  <h2><Gauge size={15} aria-hidden="true" /> Pumps, Hydraulics &amp; Solids Control</h2>
                </div>

                {pumpList.length > 0 && (
                  <>
                    <div className="rp2-kvgrid three">
                      <KvCell k="Total Flow" v={fmt(num(pump.totalOutput), 3)} u={num(pump.totalOutput) != null ? "m³/min" : ""} />
                      <KvCell k="Pump Pressure" v={fmt(num(pump.totalPressure))} u={num(pump.totalPressure) != null ? "kPa" : ""} />
                      <KvCell k="ECD" v={fmt(num(pump.ecd), 1)} u={num(pump.ecd) != null ? "kg/m³" : ""} />
                    </div>
                    <table className="wx-table rp2-table compact" style={{ marginTop: 8 }}>
                      <thead><tr><th>Pump</th><th>Make / Model</th><th className="r">Liner × Stroke</th><th className="r">L/stk</th><th className="r">SPM</th></tr></thead>
                      <tbody>
                        {pumpList.map((p) => (
                          <tr key={p.name}>
                            <td><b>{p.name}</b></td>
                            <td className="muted">{[p.make, p.model].filter(Boolean).join(" ") || p.kind || "—"}</td>
                            <td className="r num">{p.liner || p.stroke ? `${fmt(p.liner, 1)} × ${fmt(p.stroke, 0)}` : "—"}</td>
                            <td className="r num">{fmt(p.output, 2)}</td>
                            <td className="r num"><b>{p.spm ? fmt(p.spm, 1) : "—"}</b></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                {ann.length > 0 && (
                  <>
                    <h3 className="rp2-subhd">Annular Hydraulics</h3>
                    <div className="wx-scroll">
                      <table className="wx-table rp2-table compact">
                        <thead><tr><th>Interval</th><th className="r">Len (m)</th><th className="r">Ann / Crit Vel</th><th className="r">P.Drop</th><th>Flow</th></tr></thead>
                        <tbody>
                          {ann.map((h, i) => (
                            <tr key={i}>
                              <td><b>{annNames[i]}</b>{h.hole && h.od ? <small className="muted"> · {fmt(h.hole)}×{fmt(h.od)}</small> : null}</td>
                              <td className="r num">{fmt(h.len, 0)}</td>
                              <td className="r num">{fmt(h.av, 1)} <span className="muted">/ {fmt(h.cv, 1)}</span></td>
                              <td className="r num">{fmt(h.dp, 1)}</td>
                              <td>{h.flow ? <span className={`rp2-flow ${/turb/i.test(h.flow) ? "turb" : "lam"}`}>{/turb/i.test(h.flow) ? "Turb" : /lam/i.test(h.flow) ? "Lam" : h.flow}</span> : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {(shakers.length > 0 || controls.length > 0) && (
                  <>
                    <h3 className="rp2-subhd">Solids Control</h3>
                    <div className="rp2-kvgrid three">
                      {shakers.map((s, i) => (
                        <KvCell key={`s${i}`} k={`Shaker ${i + 1}${s.make ? ` · ${String(s.make)}` : ""}`} v={[s.screen1, s.screen2, s.screen3, s.screen4].map(num).filter((x) => x != null && x > 0).join(" / ") || "—"} u="mesh" />
                      ))}
                      {controls.map((c, i) => (
                        <KvCell key={`c${i}`} k={String(c.type || `Centrifuge ${i + 1}`)} v={num(c.hoursRan) != null ? `${fmt(num(c.hoursRan))} h` : "—"} u={[num(c.overFlow) != null ? `OF ${fmt(num(c.overFlow))}` : "", num(c.underFlow) != null ? `UF ${fmt(num(c.underFlow))}` : ""].filter(Boolean).join(" · ")} />
                      ))}
                    </div>
                  </>
                )}
              </section>
            </div>
          )}

          {/* Activity Summary & Recommendations */}
          {(days.length > 0 || hasRecs) && (
            <div className="rp2-grid">
              <section className={`wx-card rp2-card ${hasRecs ? "rp2-c5" : "rp2-c12"}`}>
                <div className="rp2-sechd">
                  <h2><Wrench size={15} aria-hidden="true" /> Activity Summary</h2>
                </div>
                {days.length > 0 ? (
                  <div className="rp2-summary">
                    {days.map((d, di) => (
                      <div key={`${d.day}${di}`} className="rp2-sumday">
                        {d.day && <small className="rp2-sumdate">{d.day}</small>}
                        <ul>{d.lines.map((s, j) => <li key={j}>{s}</li>)}</ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="wx-note" style={{ margin: 0 }}>No activity summary on this report.</p>
                )}
              </section>

              {hasRecs && (
                <section className="wx-card rp2-card rp2-c7">
                  <div className="rp2-sechd">
                    <h2><FlaskConical size={15} aria-hidden="true" /> Recommendations</h2>
                  </div>
                  {recs.alerts.map((a, i) => <div className="rp2-alert" key={i}>{calm(a)}</div>)}
                  {recs.notes.length > 0 && <div className="rp2-recnotes">{recs.notes.map((n, i) => <p key={i}>{n}</p>)}</div>}
                  <div className="rp2-recgroups">
                    {recs.groups.map((g, i) => (
                      <div key={i} className="rp2-recgroup">
                        {g.title && <h3>{calm(g.title)}{g.sub ? <small> · {g.sub}</small> : null}</h3>}
                        {g.items.length > 0 && (
                          <ul>{g.items.map((item, j) => <li key={j}><HighlightNums text={item} /></li>)}</ul>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KpiTile({ label, value, unit, sub, accent, alert }: { label: string; value: string; unit?: string; sub?: string; accent: string; alert?: boolean }) {
  return (
    <div className={`rp2-kpi${alert ? " alert" : ""}`} style={{ "--c": accent } as CSSProperties}>
      <small>{label}</small>
      <div className="rp2-kpi-v"><b>{value}</b>{unit ? <em>{unit}</em> : null}</div>
      {sub ? <span className="rp2-kpi-sub">{sub}</span> : null}
    </div>
  );
}

function KvCell({ k, v, u }: { k: string; v: string; u?: string }) {
  return (
    <div className="rp2-kvcell">
      <small>{k}</small>
      <b>{v}{u ? <em> {u}</em> : null}</b>
    </div>
  );
}

function KvRow({ dot, k, v }: { dot: string; k: string; v: string }) {
  return (
    <div className="rp2-kvrow">
      <span><i style={{ background: dot }} />{k}</span>
      <b>{v}</b>
    </div>
  );
}

function MudPropertiesPanel({ m, taken, ecd, targets }: { m: Doc; taken: boolean; ecd: number | null; targets: ReturnType<typeof targetsOf> }) {
  const fann = [600, 300, 200, 100, 6, 3].map((r) => ({ r, v: num(m[`fann${r}`]) })).filter((x): x is { r: number; v: number } => x.v != null);
  const fmax = Math.max(...fann.map((x) => x.v), 1);
  const water = num(m.waterContent), solids = num(m.solidsContent), oil = num(m.oilContent);

  const gels = [m.sec10GelStrength, m.min10GelStrength, m.min30GelStrength].map((x) => (num(x) == null ? "—" : fmt(num(x), 1))).join(" / ");
  const hasGels = [m.sec10GelStrength, m.min10GelStrength, m.min30GelStrength].some((x) => num(x) != null);

  const rawCoreProps: [string, string, string?][] = [
    ["Density", fmt(num(m.density)), "kg/m³"],
    ["Funnel Visc", fmt(num(m.funnelViscosity)), "s/L"],
    ["Temperature", fmt(num(m.temprature), 1), "°C"],
    ["Plastic Visc (PV)", fmt(num(m.plasticVis), 1), "mPa·s"],
    ["Yield Point (YP)", fmt(num(m.yieldPoint), 1), "Pa"],
    ["Apparent Visc", fmt(num(m.apparentVis), 1), "mPa·s"],
    ...(hasGels ? [["Gels 10s/10m/30m", gels, "Pa"] as [string, string, string]] : []),
    ["Fluid Loss", fmt(num(m.fluidLoss), 1), targets.waterloss ? `mL (tgt ${targets.waterloss.join("–")})` : "mL/30m"],
    ["Filter Cake", fmt(num(m.fluidCake), 1), "mm"],
    ["pH", fmt(num(m.phStripMeter) ?? num(m.ph), 1), ""],
    ["Hydrostatic", fmt(num(m.hydrostaticPre), 1), "kPa"],
    ...(ecd != null ? [["ECD", fmt(ecd, 1), "kg/m³"] as [string, string, string]] : []),
  ];
  const coreProps = rawCoreProps.filter(([, v]) => v !== "—");

  const rawChemFields: [string, unknown, string][] = [
    ["Water", water, "%"],
    ["Solids", solids, "%"],
    ["Oil", oil, "%"],
    ["Sand", m.sandContent, "%"],
    ["Chlorides", m.chloride, "mg/L"],
    ["Calcium", m.calcium, "mg/L"],
    ["Carbonates", m.carbonates, "mg/L"],
    ["Bicarbonates", m.biCarbonates, "mg/L"],
    ["MBT", m.methyleneBlue, "kg/m³"],
    ["Pm", m.mudAlkalinityPm, "mL"],
    ["Pf", m.alkalinityPf, "mL"],
    ["Mf", m.alkalinityMf, "mL"],
    ["LGS", m.lowGravSolidsPer, "%"],
    ["Drill Solids", m.drillSolids, "kg/m³"],
    ["HGS", m.hiGravSolidsPer, "%"],
    ["ASG", m.asg, ""],
    ["Shut Off", m.shutOff, "mL"],
  ];
  const chemFields = rawChemFields.filter(([, val]) => val != null && val !== "" && (typeof val !== "number" || val !== 0 || val === water || val === solids));

  return (
    <section className="wx-card rp2-card rp2-c7">
      <div className="rp2-sechd">
        <h2><FlaskConical size={15} aria-hidden="true" /> Mud Properties &amp; Chemistry</h2>
        {water != null && (
          <span className="wx-note">
            {[water != null ? `Water ${fmt(water, 1)}%` : "", solids != null ? `Solids ${fmt(solids, 1)}%` : "", oil ? `Oil ${fmt(oil, 1)}%` : ""].filter(Boolean).join(" · ")}
          </span>
        )}
      </div>

      {!taken && <p className="wx-note" style={{ margin: "0 0 8px" }}>No mud check was entered on this report.</p>}

      {coreProps.length > 0 && (
        <div className="rp2-kvgrid four">
          {coreProps.map(([k, v, u]) => <KvCell key={k} k={k} v={v} u={u} />)}
        </div>
      )}

      {/* Compact Fann Viscometer Dial Readings */}
      {fann.length > 0 && (
        <div className="rp2-fann-wrap">
          <h3 className="rp2-subhd">Fann Dial Readings (rpm)</h3>
          <div className="rp2-fann">
            {fann.map((x) => (
              <div key={x.r} className="rp2-fann-cell">
                <small>{x.r}</small>
                <b>{fmt(x.v, 1)}</b>
                <span className="rp2-fann-bar"><i style={{ width: `${Math.max(8, (x.v / fmax) * 100)}%` }} /></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Phase bar + Chemistry grid */}
      {water != null && (
        <div className="rp2-phasebar" title={`Water ${fmt(water, 1)}% · Solids ${fmt(solids, 1)}%${oil ? ` · Oil ${fmt(oil, 1)}%` : ""}`}>
          <i style={{ flex: water, background: "#38bdf8" }} />
          <i style={{ flex: Math.max(solids || 0, 1), background: "#f5b942" }} />
          {oil ? <i style={{ flex: oil, background: "#a3e635" }} /> : null}
        </div>
      )}

      {chemFields.length > 0 && (
        <>
          <h3 className="rp2-subhd">Solids &amp; Chemistry</h3>
          <div className="rp2-kvgrid four">
            {chemFields.map(([k, val, u]) => (
              <KvCell key={k} k={k} v={typeof val === "number" || num(val) != null ? fmt(num(val), 2) : String(val)} u={u} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function HighlightNums({ text }: { text: string }) {
  const parts = text.split(/(\d[\d.,]*(?:\s*-\s*\d[\d.,]*)?\s*(?:s\/l|cc'?s|m³|m3'?s?|kg\/m³|kg\/m3|litres?|liters?|pails?|bags?|sacks?|sx|pouches?|hours?|hour|%)?)/i);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p))}</>;
}
