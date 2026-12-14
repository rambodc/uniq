import { SkelRows } from "../../core/loaders";
import { useFromHere } from "../nav";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Search, X } from "lucide-react";
import { dayLabel, loadGroup, loadInventories, type DocMap } from "../data";
import { rowsOf, type Row } from "./model";
import { fmt } from "./charts";
import "./reports.css";
import { useAuth } from "../../auth/AuthContext";
import { useWellPricing } from "../usePricing";
import { WellServices } from "./Services";

/** Reports tab: a plain numbered list, one row per daily report; the whole row is the link to the report page. */
export default function ReportsTab({ id, version }: { id: string; version: string }) {
  const fromHere = useFromHere();
  const { showPricing } = useAuth();
  const pricing = useWellPricing(id, showPricing);
  const [data, setData] = useState<{ key: string; rows: Row[] } | null>(null);
  const key = `${id}:${version}`;
  useEffect(() => {
    let active = true;
    Promise.all([loadGroup(id, "reports"), loadInventories(id).catch(() => null)]).then(([reports, inv]) => { if (active) setData({ key, rows: rowsOf(reports as DocMap, inv as Record<string, DocMap> | null) }); }).catch(() => { if (active) setData({ key, rows: [] }); });
    return () => { active = false; };
  }, [id, key]);
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("");
  const [oldest, setOldest] = useState(false);
  const rows = useMemo(() => (data?.key === key ? data.rows : null), [data, key]);
  if (!rows) return <SkelRows label="Loading reports…" rows={6} />;
  if (!rows.length) return <section className="wx-card"><h2>Daily reports</h2><p className="wx-note">No daily reports in the copy yet.</p></section>;

  const sections = [...new Set(rows.map((r) => r.section).filter(Boolean))];
  const needle = query.trim().toLowerCase();
  const shown = rows.filter((r) => (!section || r.section === section) && (!needle || `#${r.n} ${r.n} ${r.day} ${dayLabel(r.day)} ${r.section} ${r.activity} ${r.summary}`.toLowerCase().includes(needle)));
  if (!oldest) shown.reverse();
  const first = rows[0], last = rows[rows.length - 1];

  return <div className="rp-tab">
    <p className="rp-lead"><b>{rows.length}</b> daily report{rows.length === 1 ? "" : "s"}{first.day && last.day ? <> · {dayLabel(first.day)} → {dayLabel(last.day)}</> : null}</p>
    <div className="rp-find">
      <label className="rp-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search reports" placeholder="Search number, date or activity" value={query} onChange={(e) => setQuery(e.target.value)} />{query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}</label>
      {sections.length > 1 && <select aria-label="Hole section" value={section} onChange={(e) => setSection(e.target.value)}><option value="">All sections</option>{sections.map((s) => <option key={s} value={s}>{s}</option>)}</select>}
      <select aria-label="Sort" value={oldest ? "old" : "new"} onChange={(e) => setOldest(e.target.value === "old")}><option value="new">Newest first</option><option value="old">Oldest first</option></select>
    </div>
    <ol className="rp-rows">
      {shown.map((r) => <li key={r.id}><Link className="rp-row" to={fromHere(`/wells/${encodeURIComponent(id)}/fluids/reports/${encodeURIComponent(r.id)}`)} aria-label={`Open report ${r.n ?? ""}, ${dayLabel(r.day)}${r.activity ? `, ${r.activity}` : ""}`}>
        <b className="rp-n">#{r.n ?? "—"}</b>
        <span className="rp-main"><strong>{r.activity || "No activity recorded"}</strong><small>{dayLabel(r.day)}{r.section ? ` · ${r.section}` : ""}</small></span>
        <span className="rp-md">{r.md != null ? `${fmt(r.md)} m` : "—"}</span>
        <ChevronRight className="rp-chev" size={18} aria-hidden="true" />
      </Link></li>)}
    </ol>
    {!shown.length && <p className="wx-note">No reports match.</p>}
    <WellServices id={id} version={version} pricing={pricing} />
    <p className="wx-note">Report PDFs are on the Documents tab.</p>
  </div>;
}
