import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { Map as MlMap } from "maplibre-gl";
import { ArrowLeft, ChevronDown, ChevronRight, Layers as LayersIcon, Minus, Plus, RotateCcw, Search, Settings as SettingsIcon, X } from "lucide-react";
import { ThemeToggle } from "../../auth/Theme";
import { BrandLoader } from "../../core/loaders";
import { useAuth } from "../../auth/AuthContext";
import { errorText, loadHome, searchLicences, type AroundData, type HomeData, type HomeRow } from "../api";
import { BASE, StatusChip, usePhone } from "../ui";
import LicenceView from "../licence/LicenceView";
import { LayerChips } from "../licence/LicenceView";
import PlannerMap, { loadLayers, saveLayers, type Layers, type MapView } from "./PlannerMap";
import { DAY_CHOICES, TABS, addDays, cutoffOf, filterLabel, inWindow, matches, niceDate, readState, writeState, type HomeState, type Tab } from "./state";
import "../../wells/wells.css";
import "../../wells/home/wellsHome.css";
import "../licence/licence.css";
import "./home.css";

// The real Wells well page, imported directly. It cannot be lazy-loaded: WellsApp is part of the main bundle, so the build puts
// WellView inside the entry chunk, and a lazy import of that chunk has no default export (React error #306 in the right panel).
import WellView from "../../wells/WellView";

/** Kept for this tab, so Back to the home shows the list at once (and reloads quietly). */
let memo: HomeData | null = null;
const CAM = "wp.home.cam.v10", SCROLL = "wp.home.scroll.v10";
const readCam = (): MapView | null => { try { const v = JSON.parse(sessionStorage.getItem(CAM) || "null"); return v && Array.isArray(v.center) && typeof v.zoom === "number" ? v : null; } catch { return null; } };
/** The area around UniqEnergy wells: the middle 80% of their longitudes and latitudes. */
function wellsArea(wells: HomeData["wells"]): [number, number, number, number] {
  if (!wells.length) return [-115.5, 49, -109.5, 55.5];
  const lats = wells.map((w) => w[2]).sort((a, b) => a - b), lons = wells.map((w) => w[3]).sort((a, b) => a - b);
  const at = (a: number[], p: number) => a[Math.min(a.length - 1, Math.max(0, Math.floor(a.length * p)))];
  return [at(lons, 0.1), at(lats, 0.1), at(lons, 0.9), at(lats, 0.9)];
}
const licHref = (id: string) => BASE + "/licence/" + encodeURIComponent(id);
const wellHref = (id: string, tab: string, from: string) => "/wells/" + encodeURIComponent(id) + "/" + (tab || "info") + "?from=" + encodeURIComponent(from);
const sub = (r: HomeRow) => (r.status === "spudded" && r.spud
  ? "Spudded " + niceDate(r.spud) + (r.contractor ? " · " + r.contractor : "") + (r.rig ? " · Rig " + r.rig : "")
  : "Issued " + niceDate(r.issued) + " · Licence " + r.licence);

/** Well Planner home, modelled on the Wells map. Desktop: list | map | the picked licence or UniqEnergy well page docked on the
 *  right (the same page components in their compact layout). Phone: the full-screen map with a bottom sheet; the list and the
 *  search are full pages; a tap opens the licence page or the Wells well page. Everything is in the URL (see state.ts). */
export default function PlannerHome() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const canWells = can("wells");
  const phone = usePhone();
  const [data, setData] = useState<HomeData | null>(memo);
  const [error, setError] = useState("");
  const [loadTry, setLoadTry] = useState(0);
  useEffect(() => {
    let live = true;
    loadHome().then((d) => { memo = d; if (live) setData(d); }).catch((e) => { if (live && !memo) setError(errorText(e, "The licences could not be loaded.")); });
    return () => { live = false; };
  }, [loadTry]);
  const defDays = data?.defaultDays || 45;
  const search = params.toString();
  const st = useMemo(() => readState(search, defDays), [search, defDays]);
  const stRef = useRef(st);
  useEffect(() => { stRef.current = st; });
  const update = (patch: Partial<HomeState>) => setParams(new URLSearchParams(writeState({ ...stRef.current, ...patch }, defDays)), { replace: true });

  // search box: typed text goes into the URL after a short pause
  const [draft, setDraft] = useState(st.q);
  const [draftFor, setDraftFor] = useState(st.q);
  if (draftFor !== st.q) { setDraftFor(st.q); setDraft(st.q); }
  useEffect(() => {
    if (draft === st.q) return;
    const t = setTimeout(() => update({ q: draft.trim() ? draft : "" }), 250);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  // older licences (any date) for a search of 3+ characters
  const [older, setOlder] = useState<{ q: string; rows: HomeRow[] }>({ q: "", rows: [] });
  useEffect(() => {
    const q = st.q.trim();
    if (q.length < 3) return;
    let live = true;
    const t = setTimeout(() => { searchLicences(q).then((d) => { if (live) setOlder({ q, rows: d.rows }); }).catch(() => undefined); }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [st.q]);

  const [layers, setLayersState] = useState<Layers>(loadLayers);
  const setLayers = (l: Layers) => { setLayersState(l); saveLayers(l); };
  const [filterOpen, setFilterOpen] = useState(false);
  const [optsOpen, setOptsOpen] = useState(false);
  const [around, setAround] = useState<AroundData | null>(null);
  const [panelR, setPanelR] = useState(5);
  const mapRef = useRef<MlMap | null>(null);

  const today = data?.today || new Date().toISOString().slice(0, 10);
  const cutoff = cutoffOf(st, today);
  const rows = useMemo(() => data?.rows || [], [data]);
  const inScope = useMemo(() => rows.filter((r) => inWindow(r, cutoff) && (!st.op || r.operator === st.op)), [rows, cutoff, st.op]);
  const searched = useMemo(() => inScope.filter((r) => matches(r, st.q)), [inScope, st.q]);
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: searched.length, new: 0, spudded: 0, draft: 0, ready: 0 };
    for (const r of searched) c[r.status]++;
    return c;
  }, [searched]);
  const list = useMemo(() => searched.filter((r) => st.tab === "all" || r.status === st.tab), [searched, st.tab]);
  const extra = useMemo(() => {
    if (!st.q.trim() || older.q !== st.q.trim()) return [];
    const have = new Set(rows.map((r) => r.licence));
    return older.rows.filter((r) => !have.has(r.licence) && (st.tab === "all" || r.status === st.tab));
  }, [older, st.q, st.tab, rows]);
  const operators = useMemo(() => [...new Set(rows.filter((r) => inWindow(r, cutoff)).map((r) => r.operator).filter(Boolean))].sort(), [rows, cutoff]);
  const tabLabel = TABS.find((t) => t.id === st.tab)?.label || "All";

  const selLic = st.sel.startsWith("lic:") ? st.sel.slice(4) : "";
  const selWell = st.sel.startsWith("well:") ? st.sel.slice(5) : "";
  const selRow = rows.find((r) => r.licence === selLic) || extra.find((r) => r.licence === selLic) || null;
  const wellRow = selWell ? data?.wells.find((w) => w[0] === selWell) || null : null;
  const mapLic = useMemo(() => list.filter((r) => r.lat != null && r.lon != null).map((r) => ({ licence: r.licence, lat: r.lat as number, lon: r.lon as number, status: r.status })), [list]);
  const aroundFor = around && selLic ? around : null;
  const mapAer = useMemo(() => (aroundFor ? aroundFor.aerPoints.map((p) => [p[0], p[1]] as [number, number]) : (data?.aer || []).map((a) => [a[4], a[5]] as [number, number])), [aroundFor, data]);
  const pin = useMemo(() => (selRow && selRow.lat != null && selRow.lon != null ? { lat: selRow.lat, lon: selRow.lon } : wellRow ? { lat: wellRow[2], lon: wellRow[3] } : null), [selRow, wellRow]);
  const view = useMemo<MapView>(() => readCam() || { bounds: wellsArea(data?.wells || []) }, [data]);
  const resetView = () => mapRef.current?.fitBounds(wellsArea(data?.wells || []), { padding: 40, duration: 600 });

  const here = () => window.location.pathname + window.location.search;
  const showOnMap = (lat: number | null, lon: number | null) => {
    const m = mapRef.current;
    if (!m || lat == null || lon == null) return;
    if (!m.getBounds().contains([lon, lat]) || m.getZoom() < 7) m.easeTo({ center: [lon, lat], zoom: Math.max(m.getZoom(), 9), duration: 500 });
  };
  const pickLicence = (r: HomeRow | string, fromList = false) => {
    const id = typeof r === "string" ? r : r.licence;
    if (phone) { navigate(licHref(id)); return; }
    if (fromList && typeof r !== "string") showOnMap(r.lat, r.lon);
    update({ sel: "lic:" + id, pt: "" });
  };
  const pickWell = (id: string) => {
    if (phone) { navigate(wellHref(id, "info", here())); return; }
    update({ sel: "well:" + id, pt: "" });
  };

  // list scroll: saved as it moves, put back when the list is drawn again (Back from a licence or well page)
  const listRef = useRef<HTMLDivElement | null>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (!data || restored.current) return;
    restored.current = true;
    const y = Number(sessionStorage.getItem(SCROLL + (phone ? ".m" : "")) || 0);
    if (y) requestAnimationFrame(() => { if (listRef.current) listRef.current.scrollTop = y; });
  }, [data, phone]);
  const onListScroll = () => { try { sessionStorage.setItem(SCROLL + (phone ? ".m" : ""), String(listRef.current?.scrollTop || 0)); } catch { /* private */ } };

  // phone sheet: drag the handle up for the full-page list, down for the map; a tap toggles
  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  const onGrabDown = (e: ReactPointerEvent) => { drag.current = { y: e.clientY, moved: false }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); };
  const onGrabMove = (e: ReactPointerEvent) => { if (drag.current && Math.abs(e.clientY - drag.current.y) > 6) drag.current.moved = true; };
  const onGrabUp = (e: ReactPointerEvent) => {
    const d = drag.current; drag.current = null;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (!d.moved) update({ v: st.v === "list" ? "map" : "list" });
    else if (dy < -30) update({ v: "list" });
    else if (dy > 30) update({ v: "map" });
  };

  const psInput = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (st.s) psInput.current?.focus({ preventScroll: true }); }, [st.s]);
  const searchBox = (id: string, page = false) => <label className={"wh-search" + (draft ? " on" : "")} htmlFor={id}>
    <Search size={18} aria-hidden="true" />
    <input id={id} ref={page ? psInput : undefined} type="search" value={draft} autoComplete="off" enterKeyHint="search" placeholder="Search licence, name, operator or field…" onChange={(e) => setDraft(e.target.value)} />
    {draft && <button type="button" className="wh-clr" aria-label="Clear search" onClick={() => { setDraft(""); update({ q: "" }); }}><X size={14} /></button>}
  </label>;
  const tabs = <nav className="wh-tabs wph-tabs" aria-label="Licence status">{TABS.map((t) => <button key={t.id} type="button" className={st.tab === t.id ? "on" : ""} aria-pressed={st.tab === t.id}
    onClick={() => update({ tab: t.id })}><span>{t.label}</span><b>{data ? counts[t.id].toLocaleString("en-US") : "…"}</b></button>)}</nav>;
  const filters = <div className="wh-filters wph-filters">
    <button type="button" className={"wph-fbtn" + (filterOpen ? " open" : "") + (st.since || st.d !== defDays ? " on" : "")} aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
      <span>{filterLabel(st)}</span><ChevronDown size={15} aria-hidden="true" /></button>
    <div className="wh-sel"><select aria-label="Operator" className={st.op ? "on" : ""} value={st.op} onChange={(e) => update({ op: e.target.value })}><option value="">All operators</option>{operators.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
  </div>;
  const dates = filterOpen && <DateFilter st={st} today={today} defDays={defDays} onApply={(d, since) => { update({ d, since }); setFilterOpen(false); }} onClose={() => setFilterOpen(false)} />;
  const row = (r: HomeRow, fromList: boolean) => <li key={r.licence}><button type="button" className={"wh-psr wph-row" + (r.licence === selLic ? " on" : "")} onClick={() => pickLicence(r, fromList)}>
    <i className={"wph-dot s-" + r.status} aria-hidden="true" />
    <span className="wh-psr-main"><strong>{r.name}</strong><small>{r.operator || "—"}</small><em>{sub(r)}</em></span>
    <StatusChip status={r.status} /><ChevronRight size={16} aria-hidden="true" className="wh-psr-go" /></button></li>;
  const listBody = <>
    <div className="wh-ps-h"><span>{data ? <><b>{list.length.toLocaleString("en-US")}</b> licence{list.length === 1 ? "" : "s"} · {tabLabel}</> : "Licences"}</span><span className="wph-sort">Newest first</span></div>
    {error && !data && <div className="wh-loaderr" role="alert"><span>{error}</span><button type="button" onClick={() => { setError(""); setLoadTry((n) => n + 1); }}>Try again</button></div>}
    {data && list.length === 0 && extra.length === 0 && <div className="wh-ps-empty" role="status"><b>No licences match</b><span>{filterLabel(st)} · {tabLabel}</span></div>}
    {list.length > 0 && <ul className="wh-pslist">{list.map((r) => row(r, true))}</ul>}
    {extra.length > 0 && <><div className="wh-ps-h"><span>Older licences</span></div><ul className="wh-pslist">{extra.map((r) => row(r, true))}</ul></>}
  </>;

  const mapBox = <section className="wh-mapwrap wph-mapwrap" aria-label="Licences map">
    {data && <PlannerMap licences={mapLic} wells={data.wells} aer={mapAer} layers={layers} selected={selLic} pin={pin} view={view}
      onPickLicence={(id) => pickLicence(id)} onPickWell={pickWell} onReady={(m) => { mapRef.current = m; }}
      onMove={(v) => { try { sessionStorage.setItem(CAM, JSON.stringify(v)); } catch { /* private */ } }} />}
    {!data && !error && <div className="wh-brandload"><BrandLoader label="Loading licences…" /></div>}
    {!phone && <>
      <div className="wph-tl"><LayerChips layers={layers} onChange={setLayers} /><button type="button" className="wpm-chip" onClick={resetView}><RotateCcw size={13} aria-hidden="true" />Reset view</button></div>
      <div className="wph-tr"><div className="wpm-zoom"><button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={15} /></button><button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={15} /></button></div></div>
    </>}
    {phone && <>
      <Link className="wh-fback" to="/dashboard" aria-label="Back to Home"><ArrowLeft size={20} aria-hidden="true" /></Link>
      <button type="button" className={"wh-opt" + (optsOpen ? " on" : "")} aria-label="Map layers" aria-expanded={optsOpen} onClick={() => setOptsOpen(!optsOpen)}><LayersIcon size={19} /></button>
      {optsOpen && <div className="wph-mopts"><LayerChips layers={layers} onChange={setLayers} /><button type="button" className="wpm-chip" onClick={resetView}><RotateCcw size={13} aria-hidden="true" />Reset view</button></div>}
    </>}
  </section>;

  if (phone) {
    const full = st.v === "list";
    return <div className="wh wph is-phone">
      {mapBox}
      <section className={"wph-sheet" + (full ? " is-full" : "")} aria-label="Licences">
        {full && <div className="wph-sheet-top">
          <button type="button" className="wh-ps-back" aria-label="Back to the map" onClick={() => update({ v: "map" })}><ArrowLeft size={20} aria-hidden="true" /></button>
          <b>Well Planner</b><ThemeToggle /></div>}
        <div className="wph-grab" role="button" tabIndex={0} aria-label={full ? "Show the map" : "Show the list"} onPointerDown={onGrabDown} onPointerMove={onGrabMove} onPointerUp={onGrabUp}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") update({ v: full ? "map" : "list" }); }}><i /></div>
        <div className="wph-sheet-head">
          {tabs}
          <div className={"wh-sbtn" + (st.q ? " on" : "")}>
            <button type="button" className="wh-sbtn-main" onClick={() => update({ s: true })}><Search size={18} aria-hidden="true" /><span>{st.q || "Search licence, name, operator…"}</span></button>
            {st.q && <button type="button" className="wh-clr" aria-label="Clear search" onClick={() => { setDraft(""); update({ q: "" }); }}><X size={14} /></button>}
          </div>
        </div>
        {full && <div className="wph-sheet-body" ref={listRef} onScroll={onListScroll}>{filters}{dates}{listBody}</div>}
      </section>
      {st.s && <section className="wh-ps wph-ps" aria-label="Search licences">
        <div className="wh-ps-top">
          <button type="button" className="wh-ps-back" aria-label="Close search" onClick={() => update({ s: false })}><ArrowLeft size={20} aria-hidden="true" /></button>
          {searchBox("wph-ps-q", true)}
        </div>
        <div className="wh-ps-body">
          {!st.q.trim() ? <p className="wh-ps-hint">Search {inScope.length.toLocaleString("en-US")} licences by licence number, name, operator, field or rig. Three letters or more also finds older licences.</p> : <>
            <div className="wh-ps-h"><span><b>{searched.length.toLocaleString("en-US")}</b> licence{searched.length === 1 ? "" : "s"} · {filterLabel(st)}</span></div>
            {searched.length > 0 && <ul className="wh-pslist">{searched.slice(0, 200).map((r) => row(r, false))}</ul>}
            {older.q === st.q.trim() && older.rows.filter((r) => !rows.some((x) => x.licence === r.licence)).length > 0 && <><div className="wh-ps-h"><span>Older licences</span></div>
              <ul className="wh-pslist">{older.rows.filter((r) => !rows.some((x) => x.licence === r.licence)).map((r) => row(r, false))}</ul></>}
            {searched.length === 0 && !(older.q === st.q.trim() && older.rows.length) && <div className="wh-ps-empty" role="status"><b>No licences match “{st.q.trim()}”</b><span>Try a licence number, name, operator or field.</span></div>}
          </>}
        </div>
      </section>}
    </div>;
  }

  return <div className={"wh wph" + (selLic || selWell ? " has-right" : "")}>
    <aside className="wh-side" aria-label="Licences">
      <div className="wh-top">
        <Link className="wh-back" to="/dashboard"><ArrowLeft size={18} aria-hidden="true" /><span>Back</span></Link>
        <Link className="wh-brand" to="/dashboard" aria-label="UniqEnergy home"><img src="/brand/uniqenergy-mark-64.png" alt="" width={22} height={22} /><span>UniqEnergy</span></Link>
        <Link className="wph-gear" to={BASE + "/settings"} aria-label="Well Planner settings" title="Settings"><SettingsIcon size={17} /></Link>
        <ThemeToggle />
      </div>
      <div className="wh-scroll" ref={listRef} onScroll={onListScroll}>
        {searchBox("wph-q")}
        {filters}
        {dates}
        {tabs}
        <section className="wh-list">{listBody}</section>
      </div>
    </aside>
    {mapBox}
    {selLic && <aside className="wh-right" aria-label="Licence page">
      <LicenceView key={selLic} licence={selLic} mode="panel" r={panelR} onRadius={setPanelR} onAround={setAround}
        panel={{ onFull: () => navigate(licHref(selLic) + (panelR !== 5 ? "?r=" + panelR : "")), onClose: () => update({ sel: "" }), onExpand: (r) => navigate(licHref(selLic) + "?x=1" + (r !== 5 ? "&r=" + r : "")) }} />
    </aside>}
    {selWell && <aside className="wh-right" aria-label="Well page">
      {canWells ? <WellView panel={{ id: selWell, tab: st.pt || "info", onTab: (t) => update({ pt: t }), onClose: () => update({ sel: "", pt: "" }), onFull: () => window.open(wellHref(selWell, st.pt || "info", here()), "_blank", "noopener") }} />
        : <div className="wt-panel"><div className="wt-panelbar"><span /><button type="button" className="wt-x" aria-label="Close well page" onClick={() => update({ sel: "", pt: "" })}><X size={18} /></button></div>
          <div className="wt-panelbody"><p className="portal-empty">You need access to the Wells mini app to see this well. Ask your admin to turn on Wells for your account.</p></div></div>}
    </aside>}
  </div>;
}

/** Issued-date filter, inline under its button (it pushes the list down; no popup): 45 / 50 / 60 / 90 / 100 days, a custom
 *  number of days, or issued since a date. */
function DateFilter({ st, today, defDays, onApply, onClose }: { st: HomeState; today: string; defDays: number; onApply: (d: number, since: string) => void; onClose: () => void }) {
  const [days, setDays] = useState(st.since ? "" : String(st.d));
  const [since, setSince] = useState(st.since);
  const n = Math.round(Number(days));
  const okDays = days !== "" && n >= 1 && n <= 100;
  const min = addDays(today, -100);
  const okSince = !!since && since >= min && since <= today;
  return <div className="wph-dates" role="group" aria-label="Issued date">
    <div className="wph-dchips">{DAY_CHOICES.map((d) => <button key={d} type="button" className={!since && n === d ? "on" : ""} onClick={() => { setDays(String(d)); setSince(""); }}>{d} days</button>)}</div>
    <div className="wph-dform">
      <label><span>Custom days (1–100)</span><input type="number" min={1} max={100} inputMode="numeric" value={since ? "" : days} placeholder="e.g. 75" onChange={(e) => { setDays(e.target.value); setSince(""); }} /></label>
      <label><span>Or issued since</span><input type="date" min={min} max={today} value={since} onChange={(e) => { setSince(e.target.value); if (e.target.value) setDays(""); }} /></label>
    </div>
    <p className="wph-dnote">New licences move to Spudded once AER shows a spud. New licences with no spud drop off after 90 days. Drafts and Ready always stay.</p>
    <div className="wph-dacts">
      <button type="button" className="wph-dbtn" onClick={() => { onApply(defDays, ""); }}>Reset</button>
      <button type="button" className="wph-dbtn" onClick={onClose}>Cancel</button>
      <button type="button" className="wph-dbtn pri" disabled={!(since ? okSince : okDays)} onClick={() => (since ? onApply(defDays, since) : onApply(n, ""))}>Apply</button>
    </div>
  </div>;
}
