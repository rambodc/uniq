import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ListIcon, Map as MapIcon } from "lucide-react";
import WellIcon from "../auth/WellIcon";
import { AppIcon } from "../auth/AppIcon";
import { useAuth } from "../auth/AuthContext";
import { dayLabel, inSegment, cachedIndex, loadIndex, matches, segmentOf, whenLabel, type IndexMeta, type Segment, type WellRow } from "./data";
import { WellsPage } from "./chrome";
import { readWellsListState, saveWellsListState } from "./listState";
import type { MapFilters } from "./map/WellsMap";

const WellsMap = lazy(() => import("./map/WellsMap"));

const SEGMENTS: { id: Segment; label: string }[] = [{ id: "active", label: "Active" }, { id: "all", label: "All" }, { id: "completed", label: "Completed" }, { id: "removed", label: "Removed" }];
const SORTS = { recent: "Newest first", lastReport: "Latest report", name: "Name A–Z" } as const;
type Sort = keyof typeof SORTS;
const PAGE = 100;

type View = "map" | "list";
type Filters = { seg: Segment; q: string; prov: string; sort: Sort; view: View; op: string; ctr: string; sel: string; full: string };
/** The address bar for a set of filters. The map is the default view; ?view=list is the row list. */
function filterParams(next: Filters) {
  const map = next.view === "map";
  return new URLSearchParams(Object.entries({
    view: map ? "" : "list", seg: next.seg === "active" ? "" : next.seg, q: next.q,
    prov: map ? "" : next.prov, sort: map || next.sort === "recent" ? "" : next.sort,
    op: map ? next.op : "", ctr: map ? next.ctr : "", sel: map ? next.sel : "", full: map && next.full ? "1" : "",
  }).filter(([, v]) => v));
}


export function StatusPill({ status }: { status: string }) {
  const segment = segmentOf(status);
  return <span className={`wx-pill${segment === "active" ? " on" : ""}`}>{status || "—"}</span>;
}

export default function WellsList() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const uid = user?.uid;
  // The spot saved for this person (sessionStorage, cleared on log out) fills in anything the URL does not say.
  const [saved] = useState(() => readWellsListState(user?.uid));
  const [filters, setFilters] = useState<Filters>(() => {
    const pick = (key: "seg" | "q" | "prov" | "sort") => params.get(key) ?? saved?.[key] ?? "";
    const seg = pick("seg");
    const sort = pick("sort");
    return {
      seg: (SEGMENTS.some((s) => s.id === seg) ? seg : "active") as Segment,
      q: pick("q"),
      prov: pick("prov"),
      sort: (sort in SORTS ? sort : "recent") as Sort,
      view: params.get("view") === "list" ? "list" : params.get("view") === "map" ? "map" : (saved?.view === "list" ? "list" : "map"),
      op: params.get("op") ?? saved?.op ?? "",
      ctr: params.get("ctr") ?? saved?.ctr ?? "",
      sel: params.get("sel") ?? "",
      full: params.get("full") === "1" ? "1" : "",
    };
  });
  const { seg: segment, q: query, prov: province, sort, view, op, ctr, sel, full } = filters;
  const cached = useRef(cachedIndex()).current;
  const [rows, setRows] = useState<WellRow[] | null>(cached?.rows ?? null);
  const [meta, setMeta] = useState<IndexMeta | null>(cached?.meta ?? null);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(saved?.limit && saved.limit > PAGE ? saved.limit : PAGE);
  const [draft, setDraft] = useState(query);

  useEffect(() => {
    let active = true;
    loadIndex().then((result) => { if (active) { setRows(result.rows); setMeta(result.meta); } }).catch(() => { if (active && !cached) setError("The wells list could not be loaded. Refresh the page to try again."); });
    return () => { active = false; };
  }, [cached]);
  useEffect(() => { const t = setTimeout(() => { if (draft !== query) set({ q: draft }); }, 250); return () => clearTimeout(t); });

  // Keep the address bar in step with the shown filters, so a refresh agrees with what is shown. Links inside the page
  // (Full page, Exit full page, Back to Wells, browser Back) change the address instead; then the page follows it.
  const urlKey = params.toString();
  const lastUrl = useRef(urlKey);
  useEffect(() => {
    if (urlKey !== lastUrl.current) {
      lastUrl.current = urlKey;
      const v: View = params.get("view") === "list" ? "list" : "map";
      const fullNow = v === "map" && params.get("full") === "1" ? "1" : "";
      const selNow = params.get("sel") ?? "";
      setFilters((cur) => (cur.view === v && cur.full === fullNow && cur.sel === selNow ? cur : { ...cur, view: v, full: fullNow, sel: selNow }));
      return;
    }
    const wanted = filterParams(filters).toString();
    if (wanted !== urlKey) { lastUrl.current = wanted; setParams(new URLSearchParams(wanted), { replace: true }); }
  }, [filters, urlKey, params, setParams]);

  // Save the filters and how many rows are shown, so Back (or a later visit from the dashboard) brings them back.
  useEffect(() => { saveWellsListState(uid, { seg: segment, q: query, prov: province, sort: sort === "recent" ? "" : sort, limit, view, op, ctr }); }, [uid, segment, query, province, sort, limit, view, op, ctr]);

  // Put the list back at the same scroll position, before the first paint when the rows are already in memory.
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (restored.current || !rows || !meta) return;
    restored.current = true;
    const y = saved?.scrollY || 0;
    if (y > 0) window.scrollTo(0, y);
  }, [rows, meta, saved]);
  // Remember the scroll position as the person leaves the list (opening a well, Back to the dashboard, the logo), before the next page can reset it.
  useEffect(() => {
    if (!uid) return;
    const save = () => { if (restored.current) saveWellsListState(uid, { scrollY: window.scrollY }); };
    const onClick = (event: MouseEvent) => { if ((event.target as Element | null)?.closest?.("a[href]")) save(); };
    document.addEventListener("click", onClick, true);
    window.addEventListener("pagehide", save);
    window.addEventListener("popstate", save);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener("pagehide", save); window.removeEventListener("popstate", save); };
  }, [uid]);

  function set(next: Partial<Record<"seg" | "q" | "prov" | "sort" | "op" | "ctr" | "sel", string>>) {
    const clean: Partial<typeof filters> = {};
    if (next.seg !== undefined) clean.seg = (SEGMENTS.some((s) => s.id === next.seg) ? next.seg : "active") as Segment;
    if (next.q !== undefined) clean.q = next.q;
    if (next.prov !== undefined) clean.prov = next.prov;
    if (next.sort !== undefined) clean.sort = (next.sort in SORTS ? next.sort : "recent") as Sort;
    if (next.op !== undefined) clean.op = next.op;
    if (next.ctr !== undefined) clean.ctr = next.ctr;
    if (next.sel !== undefined) clean.sel = next.sel;
    setFilters((current) => ({ ...current, ...clean }));
    setLimit(PAGE);
    saveWellsListState(uid, { scrollY: 0 });
  }

  const counts = useMemo(() => Object.fromEntries(SEGMENTS.map((s) => [s.id, (rows || []).filter((row) => inSegment(row, s.id)).length])), [rows]);
  const provinces = useMemo(() => [...new Set((rows || []).map((row) => row.province).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => {
    const list = (rows || []).filter((row) => inSegment(row, segment) && (view === "map" ? (!op || row.operator === op) && (!ctr || row.contractor === ctr || row.rig === ctr) : !province || row.province === province) && matches(row, query));
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "lastReport") list.sort((a, b) => (b.lastReport || "").localeCompare(a.lastReport || "") || b.id.localeCompare(a.id));
    else list.sort((a, b) => b.id.localeCompare(a.id));
    return list;
  }, [rows, segment, province, query, sort, view, op, ctr]);
  const operators = useMemo(() => [...new Set((rows || []).filter((row) => inSegment(row, segment)).map((row) => row.operator).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows, segment]);
  const contractors = useMemo(() => [...new Set((rows || []).filter((row) => inSegment(row, segment)).map((row) => row.contractor).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows, segment]);

  const href = (patch: Partial<Filters>) => `/wells?${filterParams({ ...filters, ...patch })}`;
  const segNav = <nav className="wx-seg" aria-label="Well status">
    {SEGMENTS.filter((s) => view === "list" || s.id !== "removed").map((s) => <Link key={s.id} className={s.id === segment ? "on" : ""} aria-current={s.id === segment ? "page" : undefined} onClick={() => { if (s.id !== segment) set({ seg: s.id }); }} to={`?${filterParams({ ...filters, seg: s.id })}`} replace>{s.label} <b>{rows ? counts[s.id].toLocaleString() : "…"}</b></Link>)}
  </nav>;
  const viewToggle = <div className="wm-view" role="group" aria-label="View">
    <Link className={view === "map" ? "on" : ""} aria-current={view === "map" ? "page" : undefined} to={href({ view: "map", full: "" })} replace onClick={() => setFilters((c) => ({ ...c, view: "map", full: "" }))}><MapIcon size={17} aria-hidden="true" /> Map</Link>
    <Link className={view === "list" ? "on" : ""} aria-current={view === "list" ? "page" : undefined} to={href({ view: "list", full: "" })} replace onClick={() => setFilters((c) => ({ ...c, view: "list", full: "" }))}><ListIcon size={17} aria-hidden="true" /> List</Link>
  </div>;
  const loading = <>
    {error && <p className="portal-empty" role="alert">{error}</p>}
    {!rows && !error && <p className="wx-note">Loading wells…</p>}
    {rows && !meta && <p className="portal-empty">The wells list has not been built yet.</p>}
  </>;

  if (view === "map") {
    const mapProps = rows && meta ? {
      rows: shown, allRows: rows, filters: { q: query, op, ctr } as MapFilters, draft, setDraft,
      setFilter: (next: Partial<MapFilters>) => set(next), operators, contractors, selectedId: sel,
      onSelect: (id: string) => setFilters((c) => ({ ...c, sel: id })), full: !!full,
      fullHref: href({ full: "1" }), mapHref: href({ full: "" }), listHref: href({ view: "list", full: "" }),
    } : null;
    if (full) return <WellsPage title="Wells map" bare>
      {loading}
      {mapProps && <Suspense fallback={<p className="wx-note">Loading the map…</p>}><WellsMap {...mapProps} head={segNav} /></Suspense>}
    </WellsPage>;
    return <WellsPage title="Wells" floatingBack="always">
      <div className="wm-bar">{segNav}{rows && <span className="wx-pill wm-onmap">{shown.length.toLocaleString()} {shown.length === 1 ? "well" : "wells"}</span>}<span className="grow" />{viewToggle}</div>
      {loading}
      {mapProps && <Suspense fallback={<p className="wx-note">Loading the map…</p>}><WellsMap {...mapProps} /></Suspense>}
    </WellsPage>;
  }

  return <WellsPage title="Wells" floatingBack="always">
    <div className="wm-bar">{segNav}<span className="grow" />{viewToggle}</div>
    <div className="wx-filters">
      <input type="search" aria-label="Search wells" placeholder="Search name, LSD, licence, operator, rig…" value={draft} onChange={(event) => setDraft(event.target.value)} />
      <select aria-label="Province" value={province} onChange={(event) => set({ prov: event.target.value })}><option value="">All provinces</option>{provinces.map((p) => <option key={p} value={p}>{p}</option>)}</select>
      <select aria-label="Sort" value={sort} onChange={(event) => set({ sort: event.target.value === "recent" ? "" : event.target.value })}>{Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    </div>
    {loading}
    {rows && meta && <>
      <div className="wx-count"><span>{shown.length.toLocaleString()} {shown.length === 1 ? "well" : "wells"}</span><span>Updated {whenLabel(meta.lastDailyAt || meta.builtAt)}</span></div>
      {shown.length === 0 ? <p className="portal-empty">No wells match.</p> : <ul className="wx-list">
        {shown.slice(0, limit).map((row) => <li key={row.id}><Link className="wx-row" to={`/wells/${encodeURIComponent(row.id)}`}>
          <AppIcon icon={WellIcon} />
          <span className="wx-main"><strong>{row.name}</strong><small>{[row.status, [row.field, row.province].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</small></span>
          <span className="wx-cell"><span className="wx-mono">{row.lsd || "—"}</span><small>{row.operator || "—"}</small></span>
          <span className="wx-cell"><span>{row.contractor || "—"}</span><small>{row.rig ? `Rig ${row.rig} · ` : ""}{dayLabel(row.spud)} → {row.released ? dayLabel(row.released) : "—"}</small></span>
          <span className="wx-pills"><StatusPill status={row.status} /><span className="wx-pill">{row.reports} {row.reports === 1 ? "report" : "reports"}</span></span>
        </Link></li>)}
      </ul>}
      {shown.length > limit && <div className="wx-more"><button className="wx-btn" type="button" onClick={() => setLimit((value) => value + PAGE * 2)}>Show more ({(shown.length - limit).toLocaleString()} left)</button></div>}
    </>}
  </WellsPage>;
}
