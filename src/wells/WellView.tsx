import { SkelCard, SkelRows } from "../core/loaders";
import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { ArrowUpRight, X } from "lucide-react";
import { BadgeCheck, CircleDot, Files, FileText, Image, MapPin, PauseCircle, RefreshCw, Sparkles, Ticket } from "lucide-react";
import { AppIcon } from "../auth/AppIcon";
import { ICONS, miniAppById } from "../auth/miniApps";
import NearbyTab from "./tabs/NearbyTab";
import ProductsTab from "./tabs/ProductsTab";
import InventoryTab from "./tabs/InventoryTab";
import { useTabsData } from "./tabs/useTabs";
import type { Price } from "./tabs/model";
import { STATUS_COLORS, statusKey } from "./geo";
import "./tabs/tabs.css";
import { messageOf, requestWellDetail } from "../core/api";
import { asList, dayLabel, grouped, loadGroup, loadPrices, loadIndex, loadWell, loadWellAer, prettyEmail, watchRequest, whenLabel, type DetailRequest, type DocMap, type WellRow } from "./data";
import { WellTempPage } from "./chrome";
import { touchRecent } from "./recent/recent";
import { readWellsListState, saveWellsListState, type DocsType } from "./listState";
import { useAuth } from "../auth/AuthContext";
import OverviewBody, { DrillingCard, TopRow, WellStory } from "./overview/Overview";
import Well3DPage from "./overview/Well3DPage";
import { useOverview } from "./overview/useOverview";
import ReportsTab from "./reports/ReportsTab";
import { useKeepFrom } from "./nav";
import AerTab from "./aer/AerTab";
import type { WellAer } from "./aer/model";

const TABS = ["overview", "reports", "aer", "nearby", "products", "inventory", "safety", "notes", "volumes", "documents"] as const;
type Tab = (typeof TABS)[number];
const LABELS: Record<Tab, string> = { overview: "Overview", reports: "Reports", aer: "AER", nearby: "Nearby", products: "Products", inventory: "Inventory", safety: "Safety", notes: "Notes", volumes: "Volume tracking", documents: "Documents" };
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

/** The same well page in two places: the full page at /wells/:id/:tab, and (desktop) docked on the right of the Wells map.
 *  The map passes `panel`; everything below it is shared, only the frame (bar, tab links) differs. */
export type WellPanel = { id: string; tab: string; onTab: (tab: string) => void; onBack3d?: () => void; onFull: () => void; onClose: () => void };

export default function WellView({ panel }: { panel?: WellPanel } = {}) {
  const keepFrom = useKeepFrom();
  const params = useParams();
  const wellId = panel ? encodeURIComponent(panel.id) : params.wellId || "";
  const tab = panel ? panel.tab : params.tab || "overview";
  const id = decodeURIComponent(wellId);
  const current = (TABS.includes(tab as Tab) ? tab : "overview") as Tab;
  const [rows, setRows] = useState<WellRow[] | null>(null);
  const [well, setWell] = useState<Well | null | undefined>(undefined);
  const [request, setRequest] = useState<DetailRequest | null>(null);
  const asked = useRef("");
  const [aer, setAer] = useState<{ id: string; doc: WellAer | null } | null>(null);
  const [askError, setAskError] = useState("");
  const { user } = useAuth();
  const uid = user?.uid;
  // Opening a well (from the map, a link or the address bar) puts it at the top of Recently viewed.
  useEffect(() => { touchRecent(uid, id, true); }, [uid, id]);

  useEffect(() => {
    let active = true;
    loadIndex().then((result) => { if (active) setRows(result.rows); }).catch(() => { if (active) setRows([]); });
    loadWell(id).then((doc) => { if (active) setWell(doc); }).catch(() => { if (active) setWell(null); });
    const stop = watchRequest(id, (next) => { if (active) setRequest(next); });
    loadWellAer(id).then((doc) => { if (active) setAer({ id, doc: doc as WellAer | null }); }).catch(() => { if (active) setAer({ id, doc: null }); });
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

  // The AER tab only shows when the box wrote AER data with production or injection for this well.
  const aerDoc = aer?.id === id && aer.doc?.hasData ? aer.doc : null;
  const tabs = TABS.filter((item) => item !== "aer" || aerDoc);
  const row = useMemo(() => rows?.find((item) => item.id === id) || null, [rows, id]);
  const version = well ? String(well.detailSyncedAt || "") : "";
  const derived = (well?.derived || {}) as Record<string, unknown>;
  const busy = request?.status === "pending" || request?.status === "working";
  const model = useOverview(id, well, version);
  const counts: Partial<Record<Tab, number>> = { reports: Number(derived.reportCount) || row?.reports || undefined, documents: Number(derived.documents) || undefined };
  const refresh = () => { setAskError(""); requestWellDetail(id).catch((error) => setAskError(messageOf(error, "The well could not be refreshed."))); };

  // In the panel, "Open 3D view" shows the 3D page right there (its Back returns to this well) instead of leaving the map.
  const open3d = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest?.("a[href*='/3d']");
    if (a && panel && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); panel.onTab("3d"); }
  };
  const frame = (title: string, status: string | undefined, head: React.ReactNode, body: React.ReactNode) => panel
    ? <div className="wt-panel"><div className="wt-panelbar"><button type="button" className="wt-full" onClick={panel.onFull}><ArrowUpRight size={16} aria-hidden="true" /> Open full page</button><button type="button" className="wt-x" aria-label="Close well page" onClick={panel.onClose}><X size={18} /></button></div><div className="wt-panelbody" onClickCapture={open3d}>{panel.tab === "3d" ? <div className="wx"><Well3DPage panel={{ id, onBack: () => (panel.onBack3d ? panel.onBack3d() : panel.onTab("overview")) }} /></div> : <div className="wx">{head}{body}</div>}</div></div>
    : <WellTempPage title={title} status={status} head={head}>{body}</WellTempPage>;
  if (rows && !row && well === null) return frame("Well", undefined, null, <p className="portal-empty">That well is not in the Wells index.</p>);
  const name = row?.name || String(well?.name || "Well");
  const sk = statusKey(row?.status || "");
  const pill = { active: { label: "Active", Icon: CircleDot }, paused: { label: "Paused", Icon: PauseCircle }, completed: { label: /reviewed/i.test(row?.status || "") ? "Completed · reviewed" : "Completed", Icon: BadgeCheck }, other: { label: row?.status || "—", Icon: CircleDot } }[sk];
  const place = [row?.lsd, row?.field && `${row.field} field`, row?.province].filter(Boolean).join(" · ");
  const WellsIcon = ICONS[miniAppById("wells").icon];
  const head = <header className="wt-head">
    <AppIcon icon={WellsIcon} />
    <div className="wt-id"><h1>{name}</h1>{place && <p className="wt-loc"><MapPin size={14} aria-hidden="true" />{place}</p>}</div>
    {row && <span className="wt-status" style={{ "--c": STATUS_COLORS[sk] } as React.CSSProperties}><pill.Icon size={15} aria-hidden="true" />{pill.label}</span>}
  </header>;
  return frame(name, row?.status, head, <>
    {askError && <p className="portal-empty" role="alert">{askError}</p>}
    {request?.status === "error" && <p className="portal-empty" role="alert">The last refresh failed: {request.error || "unknown error"}. Try again in a minute.</p>}
    <nav className="wx-tabs wt-tabs" aria-label="Well sections">
      {tabs.map((item) => panel
        ? <a key={item} className={item === current ? "on" : ""} href={`/wells/${encodeURIComponent(id)}/${item}`} onClick={(e) => { e.preventDefault(); panel.onTab(item); }}>{LABELS[item]}{counts[item] ? <b>{counts[item]}</b> : null}</a>
        : <NavLink key={item} className={({ isActive }) => (isActive ? "on" : "")} replace to={keepFrom(`/wells/${encodeURIComponent(id)}/${item}`)}>{LABELS[item]}{counts[item] ? <b>{counts[item]}</b> : null}</NavLink>)}
    </nav>
    {current === "overview" && well && <WellStory model={model} />}
    {current === "overview" && well && <DrillingCard well={well} />}
    {current === "overview" && <TopRow id={id} row={row} well={well} model={model} />}
    {NEEDS_DETAIL.includes(current) && !well ? <DetailWaiting well={well} request={request} /> : <>
      {current === "overview" && (well ? <OverviewBody id={id} well={well} model={model}><div className="wo-s12 wo-props"><Properties well={well} onRefresh={refresh} busy={busy} /></div></OverviewBody> : <DetailWaiting well={well} request={request} />)}
      {current === "reports" && <ReportsTab id={id} version={version} />}
      {current === "aer" && (aerDoc ? <AerTab aer={aerDoc} /> : (aer?.id === id ? <p className="wx-note">No AER production or injection data for this well.</p> : <SkelCard label="Loading AER data…" cards={2} lines={4} />))}
      {current === "nearby" && <NearbyTab rows={rows || []} row={row} />}
      {current === "products" && <ProductsPane id={id} version={version} />}
      {current === "inventory" && <InventoryPane id={id} version={version} />}
      {current === "safety" && <Safety id={id} version={version} />}
      {current === "notes" && <Notes id={id} version={version} />}
      {current === "volumes" && <Volumes id={id} version={version} />}
      {current === "documents" && <Documents id={id} version={version} />}
    </>}
  </>);
}

function ProductsPane({ id, version }: { id: string; version: string }) {
  const data = useTabsData(id, version);
  return data ? <ProductsTab data={data} /> : <SkelCard label="Loading products…" cards={2} lines={4} />;
}
/** Current list prices for the Cost & pricing section; [] (and its "no pricing data yet" note) when the box has not copied them. */
function usePrices(): Price[] | null {
  const [list, setList] = useState<Price[] | null>(null);
  useEffect(() => { let active = true; loadPrices().then((l) => { if (active) setList(l); }).catch(() => { if (active) setList([]); }); return () => { active = false; }; }, []);
  return list;
}
function InventoryPane({ id, version }: { id: string; version: string }) {
  const data = useTabsData(id, version);
  const prices = usePrices();
  const { showPricing } = useAuth();
  return data ? <InventoryTab data={data} prices={prices} showPricing={showPricing} /> : <SkelCard label="Loading inventory…" cards={2} lines={5} />;
}
function DetailWaiting({ well, request }: { well: Well | null | undefined; request: DetailRequest | null }) {
  if (well === undefined) return <SkelCard label="Loading well…" cards={2} lines={4} />;
  if (request?.status === "error") return <section className="wx-card"><h2>Details not loaded</h2><p className="wx-note">The mud man app copy failed. Use Refresh this well to try again.</p></section>;
  return <section className="wx-card" aria-live="polite"><h2>Loading this well&apos;s full details</h2><p className="wx-note">This is the first time anyone opened this well, so its reports are being copied from the mud man app. It usually takes about a minute; this page updates by itself.</p></section>;
}

function Kv({ label, value }: { label: string; value: unknown }) {
  const text = value == null || value === "" ? "—" : String(value);
  return <div><dt>{label}</dt><dd>{text}</dd></div>;
}

function Properties({ well, onRefresh, busy }: { well: Well; onRefresh: () => void; busy: boolean }) {
  const imported = (well.imported || {}) as Record<string, string>;
  const exported = (well.inventoryExported || {}) as Record<string, string>;
  const derived = (well.derived || {}) as Record<string, string>;
  return <>
    <section className="wx-card"><h2>Well <span className="wt-synced">{well.detailSyncedAt ? `details synced ${whenLabel(String(well.detailSyncedAt))}` : ""}</span> <button className={`wx-refresh${busy ? " busy" : ""}`} type="button" onClick={onRefresh} disabled={busy} aria-busy={busy} aria-label={busy ? "Refreshing this well…" : "Refresh this well"} title={busy ? "Refreshing this well…" : "Refresh this well"}><RefreshCw size={15} aria-hidden="true" /></button></h2><dl className="wx-kv">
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

function Safety({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "safety", version);
  if (!docs) return <SkelCard label="Loading safety…" lines={5} />;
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
  if (!docs) return <SkelCard label="Loading notes…" lines={5} />;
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
  if (!docs) return <SkelCard label="Loading volume tracking…" cards={2} lines={4} />;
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
  if (!docs) return <SkelRows label="Loading documents…" rows={6} />;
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
