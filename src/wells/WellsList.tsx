import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import WellIcon from "../auth/WellIcon";
import { AppIcon } from "../auth/AppIcon";
import { useAuth } from "../auth/AuthContext";
import { dayLabel, inSegment, cachedIndex, loadIndex, matches, segmentOf, whenLabel, type IndexMeta, type Segment, type WellRow } from "./data";
import { WellsPage } from "./chrome";
import { readWellsListState, saveWellsListState } from "./listState";

const SEGMENTS: { id: Segment; label: string }[] = [{ id: "active", label: "Active" }, { id: "all", label: "All" }, { id: "completed", label: "Completed" }, { id: "removed", label: "Removed" }];
const SORTS = { recent: "Newest first", lastReport: "Latest report", name: "Name A–Z" } as const;
type Sort = keyof typeof SORTS;
const PAGE = 100;

type Filters = { seg: Segment; q: string; prov: string; sort: Sort };
function filterParams(next: Filters) {
  return new URLSearchParams(Object.entries({ seg: next.seg === "active" ? "" : next.seg, q: next.q, prov: next.prov, sort: next.sort === "recent" ? "" : next.sort }).filter(([, v]) => v));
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
    };
  });
  const { seg: segment, q: query, prov: province, sort } = filters;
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

  // Keep the address bar in step with the shown filters, so a refresh agrees with what is shown.
  useEffect(() => {
    const wanted = filterParams(filters);
    if (wanted.toString() !== params.toString()) setParams(wanted, { replace: true });
  }, [filters, params, setParams]);

  // Save the filters and how many rows are shown, so Back (or a later visit from the dashboard) brings them back.
  useEffect(() => { saveWellsListState(uid, { seg: segment, q: query, prov: province, sort: sort === "recent" ? "" : sort, limit }); }, [uid, segment, query, province, sort, limit]);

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

  function set(next: Partial<Record<keyof typeof filters, string>>) {
    const clean: Partial<typeof filters> = {};
    if (next.seg !== undefined) clean.seg = (SEGMENTS.some((s) => s.id === next.seg) ? next.seg : "active") as Segment;
    if (next.q !== undefined) clean.q = next.q;
    if (next.prov !== undefined) clean.prov = next.prov;
    if (next.sort !== undefined) clean.sort = (next.sort in SORTS ? next.sort : "recent") as Sort;
    setFilters((current) => ({ ...current, ...clean }));
    setLimit(PAGE);
    saveWellsListState(uid, { scrollY: 0 });
  }

  const counts = useMemo(() => Object.fromEntries(SEGMENTS.map((s) => [s.id, (rows || []).filter((row) => inSegment(row, s.id)).length])), [rows]);
  const provinces = useMemo(() => [...new Set((rows || []).map((row) => row.province).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => {
    const list = (rows || []).filter((row) => inSegment(row, segment) && (!province || row.province === province) && matches(row, query));
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "lastReport") list.sort((a, b) => (b.lastReport || "").localeCompare(a.lastReport || "") || b.id.localeCompare(a.id));
    else list.sort((a, b) => b.id.localeCompare(a.id));
    return list;
  }, [rows, segment, province, query, sort]);

  return <WellsPage title="Wells">
    <p className="portal-lead">Every well in the mud man app, with its daily reports, products and inventory.</p>
    <nav className="wx-seg" aria-label="Well status">
      {SEGMENTS.map((s) => <Link key={s.id} className={s.id === segment ? "on" : ""} aria-current={s.id === segment ? "page" : undefined} onClick={() => { if (s.id !== segment) set({ seg: s.id }); }} to={`?${filterParams({ ...filters, seg: s.id })}`} replace>{s.label} <b>{rows ? counts[s.id] : "…"}</b></Link>)}
    </nav>
    <div className="wx-filters">
      <input type="search" aria-label="Search wells" placeholder="Search name, LSD, licence, operator, rig…" value={draft} onChange={(event) => setDraft(event.target.value)} />
      <select aria-label="Province" value={province} onChange={(event) => set({ prov: event.target.value })}><option value="">All provinces</option>{provinces.map((p) => <option key={p} value={p}>{p}</option>)}</select>
      <select aria-label="Sort" value={sort} onChange={(event) => set({ sort: event.target.value === "recent" ? "" : event.target.value })}>{Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    </div>
    {error && <p className="portal-empty" role="alert">{error}</p>}
    {!rows && !error && <p className="wx-note">Loading wells…</p>}
    {rows && !meta && <p className="portal-empty">The wells list has not been built yet.</p>}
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
