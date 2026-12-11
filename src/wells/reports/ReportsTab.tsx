import { SkelRows } from "../../core/loaders";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Search } from "lucide-react";
import { dayLabel, loadGroup, loadInventories, type DocMap } from "../data";
import { rowsOf, sectionColor, type Row } from "./model";
import { ACTIVITY, ActTile, PackTile, PropIcon } from "./icons";
import { fmt } from "./charts";
import "./reports.css";

/** Reports tab: one card per daily report; the whole card is the link to the report page. */
export default function ReportsTab({ id, version }: { id: string; version: string }) {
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
  const kinds = rows.reduce<Record<string, number>>((a, r) => { a[r.kind] = (a[r.kind] || 0) + 1; return a; }, {});
  const deepest = rows.reduce<Row | null>((b, r) => (r.md != null && (!b || (b.md ?? 0) < r.md) ? r : b), null);
  const last = rows[rows.length - 1];
  const maxMd = deepest?.md || 1;
  const needle = query.trim().toLowerCase();
  const shown = rows.filter((r) => (!section || r.section === section) && (!needle || `#${r.n} ${r.n} ${r.day} ${dayLabel(r.day)} ${r.section} ${r.activity} ${r.summary}`.toLowerCase().includes(needle)));
  if (!oldest) shown.reverse();
  const first = rows[0];

  return <div className="rp-tab">
    <div className="rp-sumrow">
      <div className="rp-sum"><small>Daily reports</small><b>{rows.length}</b><span>{first.day && last.day ? `${dayLabel(first.day)} → ${dayLabel(last.day)}` : ""}</span>
        <div className="rp-secbar">{sections.map((s) => <i key={s} style={{ "--c": sectionColor(s), flex: rows.filter((r) => r.section === s).length } as CSSProperties} />)}</div>
        <div className="rp-chips">{sections.map((s) => <span key={s} className="rp-secchip" style={{ "--c": sectionColor(s) } as CSSProperties}><i />{s} {rows.filter((r) => r.section === s).length}</span>)}</div></div>
      <div className="rp-sum"><small>Deepest · latest</small><b>{deepest ? `${fmt(deepest.md)} m` : "—"}</b><span>{deepest ? `MD on #${deepest.n}` : "No depths recorded"}{last.md != null && last !== deepest ? ` · last report #${last.n} at ${fmt(last.md)} m` : ""}</span></div>
      <div className="rp-sum"><small>Activities</small><div className="rp-actlegend">{Object.entries(kinds).map(([k, n]) => <span key={k}><ActTile kind={k as keyof typeof ACTIVITY} size={26} />{k} <em>× {n}</em></span>)}</div></div>
    </div>
    <div className="rp-tools">
      <label className="rp-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search reports" placeholder="Search report #, date, section, activity or notes…" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <div className="rp-seg" role="group" aria-label="Hole section"><button type="button" className={section ? "" : "on"} onClick={() => setSection("")}>All</button>{sections.map((s) => <button type="button" key={s} className={section === s ? "on" : ""} style={{ "--c": sectionColor(s) } as CSSProperties} onClick={() => setSection(s)}><i />{s}</button>)}</div>
      <div className="rp-seg" role="group" aria-label="Sort"><button type="button" className={oldest ? "" : "on"} onClick={() => setOldest(false)}>Newest first</button><button type="button" className={oldest ? "on" : ""} onClick={() => setOldest(true)}>Oldest</button></div>
    </div>
    <div className="rp-list">
      {shown.map((r) => <Link key={r.id} className="rp-card" style={{ "--sc": sectionColor(r.section) } as CSSProperties} to={`/wells/${encodeURIComponent(id)}/reports/${encodeURIComponent(r.id)}`} aria-label={`Open report ${r.n ?? ""}, ${dayLabel(r.day)}${r.activity ? `, ${r.activity}` : ""}`}>
        <ActTile kind={r.kind} size={54} />
        <div className="rp-num"><b>#{r.n ?? "—"}</b><small>{dayLabel(r.day)}</small>{r.section && <span className="rp-secchip" style={{ "--c": sectionColor(r.section) } as CSSProperties}><i />{r.section}</span>}</div>
        <div className="rp-actx"><b>{r.activity || "No activity recorded"}</b><p>{r.summary || "No summary written"}</p></div>
        <div className="rp-depth"><small>Depth</small><b>{r.md != null ? `${fmt(r.md)} m` : "—"}</b> <small>{r.md != null ? "MD" : ""}{r.tvd != null && r.md != null && r.tvd < r.md - 1 ? ` · TVD ${fmt(r.tvd)} m` : ""}{r.inc ? ` · ${fmt(r.inc, 1)}°` : ""}</small><span className="rp-dbar"><i style={{ width: `${Math.max(2, ((r.md || 0) / maxMd) * 100)}%` }} /></span></div>
        <div className="rp-met">
          <Met c="#ff7a59" icon={<PropIcon k="density" size={12} />} label="Density" value={r.density} unit="kg/m³" />
          <Met c="#f5b942" icon={<PropIcon k="visc" size={12} />} label="Visc" value={r.fv} unit="s/L" />
          <Met c="#ff5f6d" icon={<PropIcon k="fl" size={12} />} label="Losses" value={r.losses} unit="m³" digits={1} warn={(r.losses || 0) > 0} />
          <Met c="#a78bfa" icon={<PackTile pack="pail" size={14} />} label="Products" value={r.productsUsed} unit="used" />
        </div>
        <ChevronRight className="rp-chev" size={22} aria-hidden="true" />
      </Link>)}
      {!shown.length && <p className="wx-note">No reports match.</p>}
    </div>
    <p className="wx-note">Report PDFs are on the Documents tab.</p>
  </div>;
}

function Met({ c, icon, label, value, unit, digits = 0, warn }: { c: string; icon: React.ReactNode; label: string; value: number | null; unit: string; digits?: number; warn?: boolean }) {
  return <span className={warn ? "rp-m warn" : "rp-m"} style={{ "--c": c } as CSSProperties}><small>{icon}{label}</small><b>{value == null ? "—" : fmt(value, digits)}{value != null && <em> {unit}</em>}</b></span>;
}
