import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import { DatabaseZap, ExternalLink, FileText, RefreshCw } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { messageOf, requestWellDetail } from "../core/api";
import { asList, dayLabel, grouped, loadAer, loadGroup, loadIndex, loadWell, nearestOurs, prettyEmail, watchRequest, whenLabel, type AerSummary, type DetailRequest, type DocMap, type WellRow } from "./data";
import { WellsPage } from "./chrome";
import { StatusPill } from "./WellsList";
import { ProductionChart } from "./ProductionChart";

const TABS = ["overview", "reports", "aer", "nearby", "products", "inventory", "safety", "notes", "volumes", "documents"] as const;
type Tab = (typeof TABS)[number];
const LABELS: Record<Tab, string> = { overview: "Overview", reports: "Reports", aer: "AER data", nearby: "Nearby", products: "Products", inventory: "Inventory", safety: "Safety", notes: "Notes", volumes: "Volume tracking", documents: "Documents" };
const NEEDS_DETAIL: Tab[] = ["reports", "products", "inventory", "safety", "notes", "volumes", "documents"];
type Well = Record<string, unknown>;

function useGroup(id: string, group: string, version: string) {
  const [pack, setPack] = useState<{ key: string; docs: DocMap } | null>(null);
  const key = `${id}:${group}:${version}`;
  useEffect(() => {
    if (!version) return;
    let active = true;
    loadGroup(id, group).then((docs) => { if (active) setPack({ key, docs }); }).catch(() => { if (active) setPack({ key, docs: {} }); });
    return () => { active = false; };
  }, [id, group, version, key]);
  return pack?.key === key ? pack.docs : null;
}

export default function WellView() {
  const { wellId = "", tab = "overview" } = useParams();
  const id = decodeURIComponent(wellId);
  const current = (TABS.includes(tab as Tab) ? tab : "overview") as Tab;
  const { can } = useAuth();
  const [rows, setRows] = useState<WellRow[] | null>(null);
  const [well, setWell] = useState<Well | null | undefined>(undefined);
  const [aer, setAer] = useState<AerSummary | null | undefined>(undefined);
  const [request, setRequest] = useState<DetailRequest | null>(null);
  const asked = useRef("");
  const [askError, setAskError] = useState("");

  useEffect(() => {
    let active = true;
    loadIndex().then((result) => { if (active) setRows(result.rows); }).catch(() => { if (active) setRows([]); });
    loadAer(id).then((doc) => { if (active) setAer(doc); }).catch(() => { if (active) setAer(null); });
    loadWell(id).then((doc) => { if (active) setWell(doc); }).catch(() => { if (active) setWell(null); });
    const stop = watchRequest(id, (next) => { if (active) setRequest(next); });
    return () => { active = false; stop(); };
  }, [id]);
  // First open: no detail copy yet, so ask the box for it once.
  useEffect(() => {
    if (well !== null || asked.current === id) return;
    asked.current = id;
    requestWellDetail(id).catch((error) => setAskError(messageOf(error, "The well's details could not be requested.")));
  }, [well, id]);
  // The box finished: reload the detail copy.
  const doneAt = request?.status === "done" ? request.doneAt || "" : "";
  useEffect(() => {
    if (!doneAt) return;
    let active = true;
    loadWell(id).then((doc) => { if (active && doc) setWell(doc); });
    return () => { active = false; };
  }, [doneAt, id]);

  const row = useMemo(() => rows?.find((item) => item.id === id) || null, [rows, id]);
  const version = well ? String(well.detailSyncedAt || "") : "";
  const derived = (well?.derived || {}) as Record<string, unknown>;
  const busy = request?.status === "pending" || request?.status === "working";
  const counts: Partial<Record<Tab, number>> = { reports: Number(derived.reportCount) || row?.reports || undefined, documents: Number(derived.documents) || undefined, nearby: aer?.nearby?.length || undefined };
  const refresh = () => { setAskError(""); requestWellDetail(id).catch((error) => setAskError(messageOf(error, "The well could not be refreshed."))); };

  if (rows && !row && well === null) return <WellsPage title="Well" backTo="/wells"><p className="portal-empty">That well is not in the list.</p></WellsPage>;
  const name = row?.name || String(well?.name || "Well");
  return <WellsPage title={name} eyebrow="Wells · Well" backTo="/wells">
    <p className="wx-sub">{row && <StatusPill status={row.status} />} {[row?.lsd, row?.operator, [row?.contractor, row?.rig && `Rig ${row.rig}`].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}{version ? ` · details synced ${whenLabel(version)}` : ""}</p>
    <div className="wx-actions">
      {can("aer") && <Link className="wx-btn aer" to={`/aer/new?well=${encodeURIComponent(id)}`}><DatabaseZap size={18} aria-hidden="true" /> Ask AER about this well</Link>}
      <button className="wx-btn" type="button" onClick={refresh} disabled={busy} aria-busy={busy}><RefreshCw size={18} aria-hidden="true" /> {busy ? "Refreshing…" : "Refresh this well"}</button>
      {row?.lat != null && row?.lon != null && <a className="wx-btn" href={`https://www.google.com/maps?q=${row.lat},${row.lon}`} target="_blank" rel="noreferrer"><ExternalLink size={18} aria-hidden="true" /> Map</a>}
    </div>
    {askError && <p className="portal-empty" role="alert">{askError}</p>}
    {request?.status === "error" && <p className="portal-empty" role="alert">The last refresh failed: {request.error || "unknown error"}. Try again in a minute.</p>}
    <div className="wx-facts">
      <Fact label="Licence" value={[row?.licence || aer?.licence?.number, aer?.licence?.status].filter(Boolean).join(" · ")} />
      <Fact label="Spud → release" value={`${dayLabel(row?.spud)} → ${row?.released ? dayLabel(row.released) : "—"}`} />
      <Fact label="Total depth" value={row?.td ? `${grouped(row.td, 0)} m MD` : aer?.td ? `${grouped(aer.td, 0)} m MD` : "—"} />
      <Fact label="Formation · field" value={[row?.formation, row?.field].filter(Boolean).join(" · ")} />
    </div>
    <nav className="wx-tabs" aria-label="Well sections">
      {TABS.map((item) => <NavLink key={item} className={({ isActive }) => `${item === "aer" ? "aer-tab" : ""}${isActive ? " on" : ""}`} to={`/wells/${encodeURIComponent(id)}/${item}`}>{item === "aer" && <DatabaseZap size={15} aria-hidden="true" />}{LABELS[item]}{counts[item] ? <b>{counts[item]}</b> : null}</NavLink>)}
    </nav>
    {NEEDS_DETAIL.includes(current) && !well ? <DetailWaiting well={well} request={request} /> : <>
      {current === "overview" && <Overview id={id} row={row} well={well || null} aer={aer} version={version} request={request} />}
      {current === "reports" && <Reports id={id} version={version} />}
      {current === "aer" && <AerTab aer={aer} row={row} />}
      {current === "nearby" && <Nearby rows={rows || []} row={row} aer={aer} />}
      {current === "products" && <Products id={id} version={version} />}
      {current === "inventory" && <Inventory id={id} version={version} />}
      {current === "safety" && <Safety id={id} version={version} />}
      {current === "notes" && <Notes id={id} version={version} />}
      {current === "volumes" && <Volumes id={id} version={version} />}
      {current === "documents" && <Documents id={id} version={version} />}
    </>}
  </WellsPage>;
}

function DetailWaiting({ well, request }: { well: Well | null | undefined; request: DetailRequest | null }) {
  if (well === undefined) return <p className="wx-note">Loading well…</p>;
  if (request?.status === "error") return <section className="wx-card"><h2>Details not loaded</h2><p className="wx-note">The mud man app copy failed. Use Refresh this well to try again.</p></section>;
  return <section className="wx-card" aria-live="polite"><h2>Loading this well&apos;s full details</h2><p className="wx-note">This is the first time anyone opened this well, so its reports are being copied from the mud man app. It usually takes about a minute; this page updates by itself.</p></section>;
}

function Fact({ label, value }: { label: string; value: unknown }) {
  const text = value == null || value === "" ? "—" : String(value);
  return <div className="wx-fact"><small>{label}</small><b>{text}</b></div>;
}
function Kv({ label, value }: { label: string; value: unknown }) {
  const text = value == null || value === "" ? "—" : String(value);
  return <div><dt>{label}</dt><dd>{text}</dd></div>;
}
const asOfLine = (aer: AerSummary) => [aer.asOf?.petrinexMonth && `Petrinex to ${aer.asOf.petrinexMonth}`, aer.asOf?.st1 && `ST1 to ${aer.asOf.st1}`, aer.asOf?.st37 && `ST37 ${aer.asOf.st37}`].filter(Boolean) as string[];

function Overview({ id, row, well, aer, version, request }: { id: string; row: WellRow | null; well: Well | null; aer: AerSummary | null | undefined; version: string; request: DetailRequest | null }) {
  const reports = useGroup(id, "reports", version);
  const latest = Object.entries(reports || {}).map(([rid, r]) => ({ id: rid, ...(r as Record<string, unknown>) }) as Record<string, unknown> & { id: string }).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 5);
  return <>
    {aer?.production && <section className="wx-card"><h2>Monthly production <span className="wx-pill aer">Petrinex · to {aer.production.lastMonth}</span></h2>
      <ProductionChart production={aer.production} />
      <div className="wx-stats">
        <div className="wx-stat"><small>Last 12 months oil</small><b>{grouped(aer.production.oil12, 0)} m³</b></div>
        <div className="wx-stat"><small>Oil since {aer.production.months[0] ? `20${aer.production.months[0].slice(0, 2)}` : "—"}</small><b>{grouped(aer.production.cumOil, 0)} m³</b></div>
        <div className="wx-stat"><small>Gas</small><b>{grouped(aer.production.cumGas, 0)} e3m³</b></div>
        <div className="wx-stat"><small>Water</small><b>{grouped(aer.production.cumWater, 0)} m³</b></div>
      </div>
    </section>}
    <div className="wx-grid2">
      <section className="wx-card"><h2>AER &amp; Petrinex</h2>
        {aer === undefined ? <p className="wx-note">Loading…</p> : !aer ? <p className="wx-note">{row && row.province && row.province !== "AB" ? "Outside Alberta: no AER or Petrinex data." : "No AER match for this well (no licence, or the licence is not in the Petrinex list)."}</p> : <>
          <dl className="wx-kv two">
            <Kv label="UWI" value={aer.uwi} /><Kv label="Licensee" value={aer.licensee} />
            <Kv label="Status" value={[aer.status?.fluid, aer.status?.mode].filter((v) => v && v !== "N/A").join(" · ")} /><Kv label="Status date" value={dayLabel(aer.status?.date)} />
            <Kv label="Field · pool" value={[aer.field, aer.pool].filter(Boolean).join(" · ")} /><Kv label="Facility" value={aer.facility?.name} />
          </dl>
          <div className="wx-src">{asOfLine(aer).map((s) => <span key={s}>{s}</span>)}<span>Matched by {aer.match.method}</span></div>
          <p><Link to={`/wells/${encodeURIComponent(id)}/aer`}>All AER data</Link></p>
        </>}
      </section>
      <section className="wx-card"><h2>Mud reports</h2>
        {!well ? <p className="wx-note">{request?.status === "error" ? "Details failed to load." : "Loading this well's reports from the mud man app…"}</p> : !reports ? <p className="wx-note">Loading reports…</p> : latest.length === 0 ? <p className="wx-note">No reports on this well.</p> : <>
          {latest.map((report) => <div className="wx-rep" key={report.id}><span>#{String(report.reportNumber ?? "")}</span><span>{dayLabel(report.reportDay || report.date)}</span><Link to={`/wells/${encodeURIComponent(id)}/reports/${encodeURIComponent(report.id)}`}>{activityLine(report)}</Link><span /></div>)}
          <p><Link to={`/wells/${encodeURIComponent(id)}/reports`}>All {String((well.derived as Record<string, unknown> | undefined)?.reportCount ?? "")} reports</Link></p>
        </>}
      </section>
    </div>
    {well && <Properties well={well} />}
  </>;
}

function Properties({ well }: { well: Well }) {
  const imported = (well.imported || {}) as Record<string, string>;
  const exported = (well.inventoryExported || {}) as Record<string, string>;
  const derived = (well.derived || {}) as Record<string, string>;
  return <>
    <section className="wx-card"><h2>Well</h2><dl className="wx-kv">
      <Kv label="Well name" value={well.name} /><Kv label="LSD / UWI" value={well.location} /><Kv label="Licence" value={well.license} />
      <Kv label="AFE" value={well.afe} /><Kv label="Field" value={well.fieldName} /><Kv label="Formation" value={well.formation} />
      <Kv label="Province" value={well.province} /><Kv label="Total depth (m)" value={well.totalDepth} /><Kv label="Status" value={well.status} />
    </dl></section>
    <section className="wx-card"><h2>Operator and rig</h2><dl className="wx-kv">
      <Kv label="Operator" value={well.operator_name} /><Kv label="Operator contact" value={well.operator_contact} /><Kv label="Operator phone" value={well.operator_phone} />
      <Kv label="Drilling contractor" value={well.contractor_name} /><Kv label="Rig" value={well.rig_name} /><Kv label="Mud men" value={Object.keys((well.MudmanAccess || {}) as object).map(prettyEmail).join(", ")} />
    </dl></section>
    <section className="wx-card"><h2>Dates</h2><dl className="wx-kv">
      <Kv label="Spud" value={derived.spudDay ? dayLabel(derived.spudDay) : dayLabel(well.spud_date)} /><Kv label="Released" value={derived.releasedDay ? dayLabel(derived.releasedDay) : "—"} /><Kv label="First report" value={dayLabel(derived.firstReportDate)} />
      <Kv label="Last report" value={`${dayLabel(derived.lastReportDate)}${derived.lastReportNumber ? ` · #${derived.lastReportNumber}` : ""}`} /><Kv label="Inventory came from" value={imported.fromWellName} /><Kv label="Inventory sent to" value={exported.toWellName} />
    </dl></section>
  </>;
}

function Reports({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "reports", version);
  const [query, setQuery] = useState("");
  const rows = useMemo(() => Object.entries(docs || {}).map(([reportId, report]) => ({ id: reportId, ...(report as Record<string, unknown>) }) as Record<string, unknown> & { id: string }).sort((a, b) => b.id.localeCompare(a.id)), [docs]);
  const needle = query.trim().toLowerCase();
  const shown = rows.filter((row) => !needle || `${row.reportNumber} ${row.reportDay || row.date} ${row.holeSectionType} ${row.propertyType} ${activityLine(row)}`.toLowerCase().includes(needle));
  if (!docs) return <p className="wx-note">Loading reports…</p>;
  return <section className="wx-card"><h2>Daily reports</h2>
    <p className="wx-note">{rows.length} submitted reports. Open one to see it on its own page. Report PDFs are on the Documents tab.</p>
    <div className="wx-filters" style={{ gridTemplateColumns: "1fr" }}><input type="search" aria-label="Search reports" placeholder="Search report #, date, hole section or activity…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
    <div className="wx-scroll"><table className="wx-table"><thead><tr><th>#</th><th>Date</th><th>Hole section</th><th>Fluid system</th><th>Activity · depth</th></tr></thead><tbody>
      {shown.map((row) => <tr key={row.id}><td><Link to={`/wells/${encodeURIComponent(id)}/reports/${encodeURIComponent(row.id)}`}>#{String(row.reportNumber ?? "")}</Link></td><td>{dayLabel(row.reportDay || row.date)}</td><td>{String(row.holeSectionType || "—")}</td><td>{String(row.propertyType || "—")}</td><td>{activityLine(row)}</td></tr>)}
    </tbody></table></div>
  </section>;
}

export function activityLine(row: Record<string, unknown>) {
  const info = ((row.drilling as Record<string, unknown> | undefined)?.drillinginfo || {}) as Record<string, unknown>;
  const activity = String(info.activity || "");
  const depth = info.depthMD;
  if (!activity && (depth == null || depth === "")) return "Report";
  return [activity, depth != null && depth !== "" ? `MD ${grouped(depth, 0)} m` : ""].filter(Boolean).join(" · ");
}

function AerTab({ aer, row }: { aer: AerSummary | null | undefined; row: WellRow | null }) {
  if (aer === undefined) return <p className="wx-note">Loading AER data…</p>;
  if (!aer) return <section className="wx-card"><h2>No AER data</h2><p className="wx-note">{row && row.province && row.province !== "AB" ? "This well is outside Alberta. AER and Petrinex only cover Alberta." : "This well did not match the AER/Petrinex lists by licence number or UWI."}</p></section>;
  const lic = aer.licence || {};
  return <>
    <section className="wx-card"><h2>Licence <span className="wx-pill aer">AER · Petrinex</span></h2><dl className="wx-kv">
      <Kv label="Licence" value={lic.number} /><Kv label="Issued" value={dayLabel(lic.issued)} /><Kv label="Status" value={[lic.status, lic.statusDate && dayLabel(lic.statusDate)].filter(Boolean).join(" · ")} />
      <Kv label="Licensee" value={lic.licensee || aer.licensee} /><Kv label="Substance" value={lic.substance} /><Kv label="Purpose" value={lic.purpose} />
      <Kv label="Projected formation" value={lic.projFormation} /><Kv label="Terminating formation" value={lic.termFormation} /><Kv label="Projected TD (m)" value={grouped(lic.projTD, 0)} />
      <Kv label="Drilling operation" value={lic.drillOp} /><Kv label="AER class" value={lic.aerClass} /><Kv label="Matched by" value={`${aer.match.method} · ${aer.match.legs} ${aer.match.legs === 1 ? "leg" : "legs"}`} />
    </dl></section>
    <section className="wx-card"><h2>Well and status</h2><dl className="wx-kv">
      <Kv label="UWI" value={aer.uwi} /><Kv label="Petrinex name" value={aer.name} /><Kv label="Status" value={[aer.status?.fluid, aer.status?.mode, aer.status?.type].filter((v) => v && v !== "N/A").join(" · ")} />
      <Kv label="Status date" value={dayLabel(aer.status?.date)} /><Kv label="Spud" value={dayLabel(aer.spud)} /><Kv label="Finished drilling" value={dayLabel(aer.finishedDrill)} />
      <Kv label="TD / TVD (m)" value={`${grouped(aer.td, 0)} / ${grouped(aer.tvd, 0)}`} /><Kv label="Horizontal" value={aer.horizontal} /><Kv label="Field · pool" value={[aer.field, aer.pool].filter(Boolean).join(" · ")} />
      <Kv label="Facility" value={aer.facility?.name} /><Kv label="Facility type" value={aer.facility?.type} /><Kv label="Facility operator" value={aer.facility?.operator} />
    </dl>
    {aer.legsList && aer.legsList.length > 1 && <div className="wx-scroll"><table className="wx-table"><thead><tr><th>Leg UWI</th><th>Fluid</th><th>Mode</th><th>TD (m)</th></tr></thead><tbody>{aer.legsList.map((leg) => <tr key={leg.uwi}><td>{leg.uwi}</td><td>{leg.fluid || "—"}</td><td>{leg.mode || "—"}</td><td>{grouped(leg.td, 0)}</td></tr>)}</tbody></table></div>}
    </section>
    {aer.production && <section className="wx-card"><h2>Monthly production <span className="wx-pill aer">to {aer.production.lastMonth}</span></h2><ProductionChart production={aer.production} />
      <div className="wx-scroll"><table className="wx-table"><thead><tr><th>Month</th><th>Oil m³</th><th>Gas e3m³</th><th>Water m³</th><th>Hours</th></tr></thead><tbody>
        {aer.production.months.map((m, i) => ({ m, i })).reverse().slice(0, 12).map(({ m, i }) => <tr key={m}><td>20{m.slice(0, 2)}-{m.slice(2)}</td><td>{grouped(aer.production!.oil[i], 1)}</td><td>{grouped(aer.production!.gas[i], 1)}</td><td>{grouped(aer.production!.water[i], 1)}</td><td>{grouped(aer.production!.hrs[i], 0)}</td></tr>)}
      </tbody></table></div></section>}
    <div className="wx-grid2">
      <section className="wx-card"><h2>Drilling activity (ST49)</h2>{aer.st49?.length ? aer.st49.map((s) => <p key={s.date} className="wx-note">{dayLabel(s.date)} · {s.contractor} rig {s.rig}</p>) : <p className="wx-note">No ST49 spud notices on file (2017 onward).</p>}
        {aer.st1 && <p className="wx-note">ST1 licence notice {dayLabel(aer.st1.date)}: {[aer.st1.wellType, aer.st1.substance, aer.st1.termZone].filter(Boolean).join(" · ")}</p>}</section>
      <section className="wx-card"><h2>Frac</h2>{aer.frac ? <><dl className="wx-kv two"><Kv label="Events" value={aer.frac.events} /><Kv label="Stages" value={aer.frac.stages} /><Kv label="Water (m³)" value={grouped(aer.frac.waterM3, 0)} /><Kv label="Submitted" value={dayLabel(aer.frac.submitted)} /></dl>
        {aer.frac.additives?.length ? <div className="wx-src">{aer.frac.additives.map((a) => <span key={a}>{a}</span>)}</div> : null}</> : <p className="wx-note">No frac disclosure on file.</p>}</section>
    </div>
    {aer.casingFailures?.length ? <section className="wx-card"><h2>Casing failures</h2><div className="wx-scroll"><table className="wx-table"><thead><tr><th>Detected</th><th>Type</th><th>Depth (mKB)</th><th>Resolution</th><th>Status</th></tr></thead><tbody>{aer.casingFailures.map((c, i) => <tr key={i}><td>{c.detected || "—"}</td><td>{c.type || "—"}</td><td>{[c.top, c.bottom].filter(Boolean).join("–") || "—"}</td><td>{c.resolution || "—"}</td><td>{c.status || "—"}</td></tr>)}</tbody></table></div></section> : null}
    <p className="wx-note">Sources: {asOfLine(aer).join(" · ")}. Public AER and Petrinex files, joined by licence number.</p>
  </>;
}

function Nearby({ rows, row, aer }: { rows: WellRow[]; row: WellRow | null; aer: AerSummary | null | undefined }) {
  const ours = row ? nearestOurs(rows, row) : [];
  return <div className="wx-grid2">
    <section className="wx-card"><h2>Our wells nearby</h2>{!row || row.lat == null ? <p className="wx-note">This well has no coordinates in the mud man app.</p> : <div className="wx-scroll"><table className="wx-table"><thead><tr><th>Well</th><th>km</th><th>Spud</th><th>Reports</th></tr></thead><tbody>
      {ours.map(({ row: other, km }) => <tr key={other.id}><td><Link to={`/wells/${encodeURIComponent(other.id)}`}>{other.name}</Link></td><td>{km.toFixed(1)}</td><td>{dayLabel(other.spud)}</td><td>{other.reports}</td></tr>)}
    </tbody></table></div>}</section>
    <section className="wx-card"><h2>AER wells nearby <span className="wx-pill aer">10 nearest</span></h2>{!aer?.nearby?.length ? <p className="wx-note">No AER location for this well.</p> : <div className="wx-scroll"><table className="wx-table"><thead><tr><th>Well</th><th>km</th><th>Status</th><th>Oil, last 12 mo (m³)</th></tr></thead><tbody>
      {aer.nearby.map((n) => <tr key={n.licence} className={n.oursWellId ? "ours" : ""}><td>{n.oursWellId ? <Link to={`/wells/${encodeURIComponent(n.oursWellId)}/aer`}>{n.name || n.licence}</Link> : n.name || `Licence ${n.licence}`}<br /><small>{n.licensee}</small></td><td>{grouped(n.km, 1)}</td><td>{[n.fluid, n.mode].filter((v) => v && v !== "N/A").join(" · ") || "—"}</td><td>{grouped(n.oil12, 0)}</td></tr>)}
    </tbody></table></div>}</section>
  </div>;
}

function Products({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "products", version);
  if (!docs) return <p className="wx-note">Loading products…</p>;
  const rows = Object.values(docs).sort((a, b) => Number(b.totalUsed || 0) - Number(a.totalUsed || 0) || String(a.name).localeCompare(String(b.name)));
  const used = rows.filter((row) => Number(row.totalUsed) > 0).length;
  return <section className="wx-card"><h2>Products on this well</h2><p className="wx-note">{used} products used, {rows.length - used} more were on location but not used. Quantities are summed from the daily reports.</p>
    <div className="wx-scroll"><table className="wx-table"><thead><tr><th>Product</th><th>Pack</th><th>Start</th><th>Received</th><th>Returned</th><th>Used</th><th>First – last used</th><th>Left at end</th></tr></thead><tbody>
      {rows.map((row) => <tr key={`${row.name}-${row.unit}`}><td>{String(row.name)}</td><td>{String(row.unit || "")}</td><td>{grouped(row.initialQty ?? 0)}</td><td>{grouped(row.totalReceived ?? 0)}</td><td>{grouped(row.totalReturned ?? 0)}</td><td><b>{grouped(row.totalUsed ?? 0)}</b></td><td>{row.firstUsedDate ? `${dayLabel(row.firstUsedDate)} – ${dayLabel(row.lastUsedDate)}` : "—"}</td><td>{grouped(row.remainingAtEnd ?? 0)}</td></tr>)}
    </tbody></table></div></section>;
}

function Inventory({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "inventory", version);
  if (!docs) return <p className="wx-note">Loading inventory…</p>;
  const received = asList<Record<string, unknown>>(docs.received?.entries);
  const returned = asList<Record<string, unknown>>(docs.returned?.entries);
  const transfers = asList<Record<string, unknown>>(docs.transfers?.entries);
  const left = asList<Record<string, unknown>>(docs.remainingAtEnd?.lines).filter((line) => Number(line.remaining) > 0).length;
  return <>
    <section className="wx-card"><h2>Inventory summary</h2><div className="wx-stats">
      <div className="wx-stat"><small>Received tickets</small><b>{received.length}</b></div><div className="wx-stat"><small>Returned tickets</small><b>{returned.length}</b></div>
      <div className="wx-stat"><small>Transfers</small><b>{transfers.length}</b></div><div className="wx-stat"><small>Products left at end</small><b>{left}</b></div>
    </div></section>
    <div className="wx-grid2"><TicketColumn title="Received" rows={received} /><TicketColumn title="Returned and transfers" rows={[...returned, ...transfers]} /></div>
  </>;
}
function TicketColumn({ title, rows }: { title: string; rows: Record<string, unknown>[] }) {
  return <section className="wx-card"><h2>{title}</h2>{rows.length === 0 && <p className="wx-note">None.</p>}
    {rows.map((row, index) => {
      const products = asList<Record<string, unknown>>(row.products);
      return <div key={`${row.reportId}-${row.key}-${index}`}><p className="wx-note"><b>{String(row.ticket || row.kind)}</b> · {String(row.kind)} · {dayLabel(row.date)} · report #{String(row.reportNumber || "")}</p>
        <div className="wx-scroll"><table className="wx-table"><tbody>{products.slice(0, 8).map((product, i) => <tr key={i}><td>{String(product.name)}</td><td>{String(product.unit || "")}</td><td>{String(product.qty ?? "")}</td></tr>)}</tbody></table></div>
        {products.length > 8 && <p className="wx-note">… {products.length - 8} more lines</p>}</div>;
    })}</section>;
}

function Safety({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "safety", version);
  if (!docs) return <p className="wx-note">Loading safety…</p>;
  const checks = asList<Record<string, unknown>>(docs.accidents?.byReport).map((row) => (row.accident || {}) as Record<string, boolean>);
  const tally = (key: string) => checks.filter((row) => row[key]).length;
  const forms = Object.values((docs.forms?.safety?.pdfs || {}) as Record<string, Record<string, string>>).sort((a, b) => String(b.yymmddhhmm || "").localeCompare(String(a.yymmddhhmm || "")));
  const labels = [["none", "No problems"], ["kick", "Kick"], ["lostCirculation", "Lost circulation"], ["stuckPipe", "Stuck pipe"], ["tightHoleReaming", "Tight hole reaming"], ["mudRing", "Mud ring"], ["waterFlow", "Water flow"], ["holeCleaningIssues", "Hole cleaning issues"]] as const;
  return <>
    <section className="wx-card"><h2>Hole problems reported</h2><p className="wx-note">One check per report ({checks.length} reports)</p><div className="wx-stats">{labels.map(([key, label]) => <div className="wx-stat" key={key}><small>{label}</small><b>{tally(key)}</b></div>)}</div></section>
    <section className="wx-card"><h2>Safety forms</h2><p className="wx-note">{forms.length} submitted PDFs</p>
      {forms.slice(0, 12).map((form) => <div className="wx-rep" key={form.name}><span /><span>{form.year ? dayLabel(`${form.year}-${form.month}-${form.day}`) : dayLabel(form.date)}</span><span>{form.name}</span>{form.pdfUrl ? <a className="pdf" href={form.pdfUrl} target="_blank" rel="noreferrer"><FileText size={15} aria-hidden="true" /> PDF</a> : <span />}</div>)}
    </section>
  </>;
}

function Notes({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "notes", version);
  if (!docs) return <p className="wx-note">Loading notes…</p>;
  const text = String(docs.wellNotes?.well_notes || "");
  const summary = (docs.summaryData?.well_notesAndSummaryData || {}) as Record<string, unknown>;
  const main = (summary.mainNotes || {}) as Record<string, unknown>;
  return <div className="wx-grid2">
    <section className="wx-card"><h2>Well notes</h2><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{text || "No well notes."}</p></section>
    <section className="wx-card"><h2>Summary</h2><dl className="wx-kv two"><Kv label="Mud-up depth (m)" value={summary.mudUpDepth} /><Kv label="Problems logged" value={(main.nrOfProblems as number) ?? 0} /></dl>
      <p className="wx-note">Drilling fluid summary</p><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{String(main.drillingFluidSummary || "—")}</p></section>
  </div>;
}

function Volumes({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "tracking", version);
  if (!docs) return <p className="wx-note">Loading volume tracking…</p>;
  const volume = (docs.volumeTracking || {}) as Record<string, unknown>;
  if (!Object.keys(volume).length) return <p className="portal-empty">No volume tracking sheet for this well.</p>;
  const totals = (volume.totals || {}) as Record<string, unknown>;
  const count = Number(volume.numberOfLegs) || 0;
  const column = (key: string) => asList<number>(volume[key]);
  const cols: [string, string, number][] = [["Start", "hg_LegStart", 0], ["End", "hg_LegEnd", 0], ["Drilled", "hg_TotalDrilled", 0], ["Leg vol", "hg_LegVolume", 2], ["Shaker", "sl_ShakerLosses", 2], ["Centrifuge", "sl_CentrifugeLosses", 2], ["Surface", "sl_SurfaceLosses", 2], ["Formation", "dl_FormationLosses", 2], ["Total losses", "o_TotalLosses", 2]];
  return <>
    <section className="wx-card"><h2>Well totals (m³)</h2><dl className="wx-kv">
      <Kv label="Total drilled (m)" value={grouped(totals.tohg_TotalDrilled, 0)} /><Kv label="Leg volume" value={grouped(totals.tohg_LegVolume)} /><Kv label="Formation losses" value={grouped(totals.todl_FormationLosses)} />
      <Kv label="Total losses" value={grouped(totals.too_TotalLosses)} /><Kv label="Surface losses" value={grouped(totals.tosl_SurfaceLosses)} /><Kv label="Cumulative flowback" value={grouped(totals.too_CumulativeFlowback)} />
    </dl></section>
    <section className="wx-card"><h2>Per leg (m³)</h2><div className="wx-scroll"><table className="wx-table"><thead><tr><th>Leg</th>{cols.map(([label]) => <th key={label}>{label}</th>)}</tr></thead><tbody>
      {Array.from({ length: count + 1 }, (_, leg) => <tr key={leg}><td>Leg {leg}</td>{cols.map(([label, key, digits]) => <td key={label}>{grouped(column(key)[leg], digits)}</td>)}</tr>)}
    </tbody></table></div></section>
  </>;
}

function Documents({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "documents", version);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  if (!docs) return <p className="wx-note">Loading documents…</p>;
  const rows = Object.keys(docs).sort().flatMap((key) => asList<Record<string, string>>(docs[key].entries));
  const needle = query.trim().toLowerCase();
  const shown = rows.filter((row) => (filter === "all" || row.source === filter) && (!needle || `${row.name} ${row.source}`.toLowerCase().includes(needle)));
  return <section className="wx-card"><h2>Documents</h2><p className="wx-note">{rows.length} PDFs and photos from the mud man app. Links open in a new tab.</p>
    <div className="wx-filters" style={{ gridTemplateColumns: "minmax(0,1fr) 190px" }}>
      <input type="search" aria-label="Search documents" placeholder="Search documents…" value={query} onChange={(event) => setQuery(event.target.value)} />
      <select aria-label="Document type" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All types</option><option value="pdfs">Report PDFs</option><option value="pdfsAutoReportSubmitted">Auto report PDFs</option><option value="tickets">Ticket PDFs</option><option value="wellphotos">Photos</option></select>
    </div>
    {shown.slice(0, 200).map((row) => <div className="wx-rep" key={`${row.source}-${row.key}`}><span /><span>{row.year ? dayLabel(`${row.year}-${row.month}-${row.day}`) : dayLabel(row.date)}</span><span>{row.name || row.key}<br /><small>{labelFor(row.source)}</small></span>{row.pdfUrl ? <a className="pdf" href={row.pdfUrl} target="_blank" rel="noreferrer"><FileText size={15} aria-hidden="true" /> Open</a> : <span />}</div>)}
    {shown.length > 200 && <p className="wx-note">Showing 200 of {shown.length}. Search to narrow it down.</p>}
  </section>;
}
function labelFor(source: string) {
  if (source === "tickets") return "Ticket PDF";
  if (source === "pdfs") return "Report PDF";
  if (source === "pdfsAutoReportSubmitted") return "Auto report PDF";
  if (source === "wellphotos") return "Photo";
  return source || "File";
}
