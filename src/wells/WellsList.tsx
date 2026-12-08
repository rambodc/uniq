import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Drill } from "lucide-react";
import { AppIcon } from "../auth/AppIcon";
import { dayLabel, inSegment, loadAerIds, loadIndex, matches, segmentOf, whenLabel, type IndexMeta, type Segment, type WellRow } from "./data";
import { WellsPage } from "./chrome";

const SEGMENTS: { id: Segment; label: string }[] = [{ id: "active", label: "Active" }, { id: "all", label: "All" }, { id: "completed", label: "Completed" }, { id: "removed", label: "Removed" }];
const SORTS = { recent: "Newest first", lastReport: "Latest report", name: "Name A–Z" } as const;
type Sort = keyof typeof SORTS;
const PAGE = 100;

export function StatusPill({ status }: { status: string }) {
  const segment = segmentOf(status);
  return <span className={`wx-pill${segment === "active" ? " on" : ""}`}>{status || "—"}</span>;
}

export default function WellsList() {
  const [params, setParams] = useSearchParams();
  const segment = (SEGMENTS.some((s) => s.id === params.get("seg")) ? params.get("seg") : "active") as Segment;
  const query = params.get("q") || "";
  const province = params.get("prov") || "";
  const sort = (params.get("sort") && params.get("sort")! in SORTS ? params.get("sort") : "recent") as Sort;
  const [rows, setRows] = useState<WellRow[] | null>(null);
  const [meta, setMeta] = useState<IndexMeta | null>(null);
  const [aer, setAer] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [draft, setDraft] = useState(query);

  useEffect(() => {
    let active = true;
    loadIndex().then((result) => { if (active) { setRows(result.rows); setMeta(result.meta); } }).catch(() => { if (active) setError("The wells list could not be loaded. Refresh the page to try again."); });
    loadAerIds().then((ids) => { if (active) setAer(ids); });
    return () => { active = false; };
  }, []);
  useEffect(() => { const t = setTimeout(() => { if (draft !== query) set({ q: draft }); }, 250); return () => clearTimeout(t); });

  function set(next: Record<string, string>) {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) { if (value) merged.set(key, value); else merged.delete(key); }
    setParams(merged, { replace: true });
    setLimit(PAGE);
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
    <p className="portal-lead">Every well in the mud man app, with its daily reports and, for Alberta wells, AER and Petrinex data.</p>
    <nav className="wx-seg" aria-label="Well status">
      {SEGMENTS.map((s) => <Link key={s.id} className={s.id === segment ? "on" : ""} aria-current={s.id === segment ? "page" : undefined} to={`?${new URLSearchParams({ ...Object.fromEntries(params), seg: s.id })}`} replace>{s.label} <b>{rows ? counts[s.id] : "…"}</b></Link>)}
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
          <AppIcon icon={Drill} />
          <span className="wx-main"><strong>{row.name}</strong><small>{[row.status, [row.field, row.province].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</small></span>
          <span className="wx-cell"><span className="wx-mono">{row.lsd || "—"}</span><small>{row.operator || "—"}</small></span>
          <span className="wx-cell"><span>{row.contractor || "—"}</span><small>{row.rig ? `Rig ${row.rig} · ` : ""}{dayLabel(row.spud)} → {row.released ? dayLabel(row.released) : "—"}</small></span>
          <span className="wx-pills"><StatusPill status={row.status} />{aer.has(row.id) && <span className="wx-pill aer">AER data</span>}<span className="wx-pill">{row.reports} {row.reports === 1 ? "report" : "reports"}</span></span>
        </Link></li>)}
      </ul>}
      {shown.length > limit && <div className="wx-more"><button className="wx-btn" type="button" onClick={() => setLimit((value) => value + PAGE * 2)}>Show more ({(shown.length - limit).toLocaleString()} left)</button></div>}
    </>}
  </WellsPage>;
}
