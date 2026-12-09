import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import { ExternalLink, Files, FileText, Image, RefreshCw, Sparkles, Ticket } from "lucide-react";
import { messageOf, requestWellDetail } from "../core/api";
import { asList, dayLabel, grouped, loadGroup, loadIndex, loadWell, nearestOurs, prettyEmail, watchRequest, whenLabel, type DetailRequest, type DocMap, type WellRow } from "./data";
import { WellsPage } from "./chrome";
import { StatusPill } from "./WellsList";
import { readWellsListState, saveWellsListState, type DocsType } from "./listState";
import { useAuth } from "../auth/AuthContext";

const TABS = ["overview", "reports", "nearby", "products", "inventory", "safety", "notes", "volumes", "documents"] as const;
type Tab = (typeof TABS)[number];
const LABELS: Record<Tab, string> = { overview: "Overview", reports: "Reports", nearby: "Nearby", products: "Products", inventory: "Inventory", safety: "Safety", notes: "Notes", volumes: "Volume tracking", documents: "Documents" };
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
  const [rows, setRows] = useState<WellRow[] | null>(null);
  const [well, setWell] = useState<Well | null | undefined>(undefined);
  const [request, setRequest] = useState<DetailRequest | null>(null);
  const asked = useRef("");
  const [askError, setAskError] = useState("");

  useEffect(() => {
    let active = true;
    loadIndex().then((result) => { if (active) setRows(result.rows); }).catch(() => { if (active) setRows([]); });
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
  const counts: Partial<Record<Tab, number>> = { reports: Number(derived.reportCount) || row?.reports || undefined, documents: Number(derived.documents) || undefined };
  const refresh = () => { setAskError(""); requestWellDetail(id).catch((error) => setAskError(messageOf(error, "The well could not be refreshed."))); };

  if (rows && !row && well === null) return <WellsPage title="Well" backTo="/wells"><p className="portal-empty">That well is not in the list.</p></WellsPage>;
  const name = row?.name || String(well?.name || "Well");
  return <WellsPage title={name} eyebrow="Wells · Well" backTo="/wells">
    <p className="wx-sub">{row && <StatusPill status={row.status} />} {[row?.lsd, row?.operator, [row?.contractor, row?.rig && `Rig ${row.rig}`].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}{version ? ` · details synced ${whenLabel(version)}` : ""}</p>
    <div className="wx-actions">
      <button className="wx-btn" type="button" onClick={refresh} disabled={busy} aria-busy={busy}><RefreshCw size={18} aria-hidden="true" /> {busy ? "Refreshing…" : "Refresh this well"}</button>
      {row?.lat != null && row?.lon != null && <a className="wx-btn" href={`https://www.google.com/maps?q=${row.lat},${row.lon}`} target="_blank" rel="noreferrer"><ExternalLink size={18} aria-hidden="true" /> Map</a>}
    </div>
    {askError && <p className="portal-empty" role="alert">{askError}</p>}
    {request?.status === "error" && <p className="portal-empty" role="alert">The last refresh failed: {request.error || "unknown error"}. Try again in a minute.</p>}
    <div className="wx-facts">
      <Fact label="Licence" value={row?.licence || well?.license} />
      <Fact label="Spud → release" value={`${dayLabel(row?.spud)} → ${row?.released ? dayLabel(row.released) : "—"}`} />
      <Fact label="Total depth" value={row?.td ? `${grouped(row.td, 0)} m MD` : "—"} />
      <Fact label="Formation · field" value={[row?.formation, row?.field].filter(Boolean).join(" · ")} />
    </div>
    <nav className="wx-tabs" aria-label="Well sections">
      {TABS.map((item) => <NavLink key={item} className={({ isActive }) => (isActive ? "on" : "")} to={`/wells/${encodeURIComponent(id)}/${item}`}>{LABELS[item]}{counts[item] ? <b>{counts[item]}</b> : null}</NavLink>)}
    </nav>
    {NEEDS_DETAIL.includes(current) && !well ? <DetailWaiting well={well} request={request} /> : <>
      {current === "overview" && <Overview id={id} well={well || null} version={version} request={request} />}
      {current === "reports" && <Reports id={id} version={version} />}
      {current === "nearby" && <Nearby rows={rows || []} row={row} />}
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

function Overview({ id, well, version, request }: { id: string; well: Well | null; version: string; request: DetailRequest | null }) {
  const reports = useGroup(id, "reports", version);
  const latest = Object.entries(reports || {}).map(([rid, r]) => ({ id: rid, ...(r as Record<string, unknown>) }) as Record<string, unknown> & { id: string }).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 5);
  return <>
      <section className="wx-card"><h2>Mud reports</h2>
        {!well ? <p className="wx-note">{request?.status === "error" ? "Details failed to load." : "Loading this well's reports from the mud man app…"}</p> : !reports ? <p className="wx-note">Loading reports…</p> : latest.length === 0 ? <p className="wx-note">No reports on this well.</p> : <>
          {latest.map((report) => <div className="wx-rep" key={report.id}><span>#{String(report.reportNumber ?? "")}</span><span>{dayLabel(report.reportDay || report.date)}</span><Link to={`/wells/${encodeURIComponent(id)}/reports/${encodeURIComponent(report.id)}`}>{activityLine(report)}</Link><span /></div>)}
          <p><Link to={`/wells/${encodeURIComponent(id)}/reports`}>All {String((well.derived as Record<string, unknown> | undefined)?.reportCount ?? "")} reports</Link></p>
        </>}
      </section>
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

function Nearby({ rows, row }: { rows: WellRow[]; row: WellRow | null }) {
  const ours = row ? nearestOurs(rows, row) : [];
  return <section className="wx-card"><h2>Our wells nearby</h2>{!row || row.lat == null ? <p className="wx-note">This well has no coordinates in the mud man app.</p> : <div className="wx-scroll"><table className="wx-table"><thead><tr><th>Well</th><th>km</th><th>Spud</th><th>Reports</th></tr></thead><tbody>
    {ours.map(({ row: other, km }) => <tr key={other.id}><td><Link to={`/wells/${encodeURIComponent(other.id)}`}>{other.name}</Link></td><td>{km.toFixed(1)}</td><td>{dayLabel(other.spud)}</td><td>{other.reports}</td></tr>)}
  </tbody></table></div>}</section>;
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

const DOC_TYPES: { id: DocsType; label: string; Icon: typeof FileText }[] = [
  { id: "all", label: "All", Icon: Files },
  { id: "pdfs", label: "Mud reports", Icon: FileText },
  { id: "pdfsAutoReportSubmitted", label: "Auto reports", Icon: Sparkles },
  { id: "tickets", label: "Tickets", Icon: Ticket },
  { id: "wellphotos", label: "Photos", Icon: Image },
];

function docTypeOf(source: string): DocsType | "other" {
  return DOC_TYPES.some((type) => type.id === source && type.id !== "all") ? (source as DocsType) : "other";
}

function Documents({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "documents", version);
  const { user } = useAuth();
  const uid = user?.uid;
  const [query, setQuery] = useState("");
  // The chosen document type is kept in sessionStorage (cleared on log out), like the Wells list's spot.
  const [filter, setFilter] = useState<DocsType>(() => readWellsListState(uid)?.docsType || "all");
  const choose = (type: DocsType) => { setFilter(type); saveWellsListState(uid, { docsType: type }); };
  if (!docs) return <p className="wx-note">Loading documents…</p>;
  const rows = Object.keys(docs).sort().flatMap((key) => asList<Record<string, string>>(docs[key].entries));
  const countOf = (type: DocsType) => (type === "all" ? rows.length : rows.filter((row) => row.source === type).length);
  const tabs = DOC_TYPES.filter((type) => type.id === "all" || countOf(type.id) > 0);
  const active: DocsType = tabs.some((type) => type.id === filter) ? filter : "all";
  const needle = query.trim().toLowerCase();
  const shown = rows.filter((row) => (active === "all" || row.source === active) && (!needle || `${row.name} ${row.source}`.toLowerCase().includes(needle)));
  return <section className="wx-card"><h2>Documents</h2><p className="wx-note">{rows.length} PDFs and photos from the mud man app. Links open in a new tab.</p>
    <div className="wx-filters wx-docsearch">
      <input type="search" aria-label="Search documents" placeholder="Search documents…" value={query} onChange={(event) => setQuery(event.target.value)} />
    </div>
    <div className="wx-tabs wx-doctabs" role="tablist" aria-label="Document type">
      {tabs.map(({ id: type, label, Icon }) => <button key={type} type="button" role="tab" aria-selected={active === type} className={`wx-doctype wx-dt-${type}${active === type ? " on" : ""}`} onClick={() => choose(type)}><span className="wx-tabico"><Icon size={14} aria-hidden="true" /></span> {label} <b>{countOf(type)}</b></button>)}
    </div>
    {shown.slice(0, 200).map((row) => {
      const type = docTypeOf(row.source);
      const Icon = DOC_TYPES.find((item) => item.id === type)?.Icon || FileText;
      return <div className={`wx-rep wx-doc wx-dt-${type}`} key={`${row.source}-${row.key}`}><span className="wx-docicon"><Icon size={17} aria-hidden="true" /></span><span>{row.year ? dayLabel(`${row.year}-${row.month}-${row.day}`) : dayLabel(row.date)}</span><span>{row.name || row.key}<br /><small>{labelFor(row.source)}</small></span>{row.pdfUrl ? <a className="pdf" href={row.pdfUrl} target="_blank" rel="noreferrer"><FileText size={15} aria-hidden="true" /> Open</a> : <span />}</div>;
    })}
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
