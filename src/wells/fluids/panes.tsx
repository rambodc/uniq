import { Fragment, useEffect, useState } from "react";
import { SkelCard, SkelRows } from "../../core/loaders";
import { ChevronDown, ChevronRight, Files, FileText, Image, Sparkles, Ticket } from "lucide-react";
import ProductsTab from "../tabs/ProductsTab";
import { useTabsData } from "../tabs/useTabs";
import { asList, dayLabel, loadGroup, type DocMap } from "../data";
import { readWellsListState, saveWellsListState, type DocsType } from "../listState";
import { useAuth } from "../../auth/AuthContext";
import { Kv } from "../sections/shared";
import VolumeTracking from "./VolumeTracking";
import { buildDocGroups, type DocGroup, type DocRow } from "./docsModel";

/** The Fluids sub-tabs that read one group of the well's copied mud man app data. */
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

/** Inventory: quantities only (prices live on the Pricing tab for Show pricing users). */
export function ProductsInventoryPane({ id, version }: { id: string; version: string }) {
  const data = useTabsData(id, version);
  if (!data) return <SkelCard label="Loading inventory…" cards={2} lines={4} />;
  return <ProductsTab data={data} />;
}

export function Safety({ id, version }: { id: string; version: string }) {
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

export function Notes({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "notes", version);
  if (!docs) return <SkelCard label="Loading notes…" lines={5} />;
  const text = String(docs.wellNotes?.well_notes || "").trim();
  const summary = (docs.summaryData?.well_notesAndSummaryData || {}) as Record<string, unknown>;
  const main = (summary.mainNotes || {}) as Record<string, unknown>;
  const summaryText = String(main.drillingFluidSummary || "").trim();
  const hasSummary = Boolean(summaryText || Number(summary.mudUpDepth) > 0 || Number(main.nrOfProblems) > 0);

  if (!text && !hasSummary) {
    return <p className="portal-empty">No well notes or drilling fluid summary recorded for this well.</p>;
  }

  const notesCard = text ? (
    <section className="wx-card">
      <h2>Well notes</h2>
      <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{text}</p>
    </section>
  ) : null;

  const summaryCard = hasSummary ? (
    <section className="wx-card">
      <h2>Summary</h2>
      <dl className="wx-kv two">
        <Kv label="Mud-up depth (m)" value={summary.mudUpDepth} />
        <Kv label="Problems logged" value={(main.nrOfProblems as number) ?? 0} />
      </dl>
      <p className="wx-note">Drilling fluid summary</p>
      <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{summaryText || "—"}</p>
    </section>
  ) : null;

  if (notesCard && summaryCard) {
    return <div className="wx-grid2 wx-notes-grid">{notesCard}{summaryCard}</div>;
  }
  return <>{notesCard}{summaryCard}</>;
}

export function Volumes({ id, version }: { id: string; version: string }) {
  return <VolumeTracking id={id} version={version} />;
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

export function Documents({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "documents", version);
  const { user } = useAuth();
  const uid = user?.uid;
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // The chosen document type is kept in sessionStorage (cleared on log out), like the Wells list's spot.
  const [filter, setFilter] = useState<DocsType>(() => readWellsListState(uid)?.docsType || "all");
  const choose = (type: DocsType) => { setFilter(type); saveWellsListState(uid, { docsType: type }); };
  if (!docs) return <SkelRows label="Loading documents…" rows={6} />;

  // Cost Summary PDFs are on the Pricing tab only.
  const rawRows = Object.keys(docs).sort().flatMap((key) => asList<DocRow>(docs[key].entries).filter((entry) => !entry.money));
  const grouped = buildDocGroups(rawRows);

  const countOf = (type: DocsType) => {
    if (showAll) return type === "all" ? grouped.raw.length : grouped.raw.filter((r) => r.source === type).length;
    if (type === "all") return grouped.allLatest.length;
    return (grouped.bySource[type] || []).length;
  };
  const rawCountOf = (type: DocsType) => (type === "all" ? grouped.raw.length : grouped.raw.filter((r) => r.source === type).length);
  const tabs = DOC_TYPES.filter((type) => type.id === "all" || rawCountOf(type.id) > 0);
  const active: DocsType = tabs.some((type) => type.id === filter) ? filter : "all";
  const needle = query.trim().toLowerCase();

  const hiddenForActive = Math.max(0, rawCountOf(active) - countOf(active));
  const toggleGroup = (k: string) => setExpanded((prev) => ({ ...prev, [k]: !prev[k] }));

  const renderRow = (row: DocRow, extra?: { groupKey: string; earlierCount: number; isOpen: boolean } | { isRevision: true }) => {
    const type = docTypeOf(row.source);
    const Icon = DOC_TYPES.find((item) => item.id === type)?.Icon || FileText;
    const isRev = extra && "isRevision" in extra;
    return (
      <div className={`wx-rep wx-doc wx-dt-${type}${isRev ? " wx-doc-rev" : ""}`} key={`${row.source}-${row.key}`}>
        <span className="wx-docicon"><Icon size={isRev ? 14 : 17} aria-hidden="true" /></span>
        <span>
          {row.year ? dayLabel(`${row.year}-${row.month}-${row.day}`) : dayLabel(row.date)}
          {row.hour != null && row.min != null ? <small className="wx-doctime"> {timeOf(row.hour, row.min)}</small> : null}
        </span>
        <span>
          {row.name || row.key}
          <br />
          <small>
            {isRev ? "Earlier save · " : ""}{labelFor(row.source)}
            {extra && "earlierCount" in extra && extra.earlierCount > 0 && (
              <button
                type="button"
                className="wx-docrev-btn"
                aria-expanded={extra.isOpen}
                onClick={() => toggleGroup(extra.groupKey)}
              >
                {extra.isOpen ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
                +{extra.earlierCount} earlier {extra.earlierCount === 1 ? "save" : "saves"}
              </button>
            )}
          </small>
        </span>
        {row.pdfUrl ? <a className="pdf" href={row.pdfUrl} target="_blank" rel="noreferrer"><FileText size={15} aria-hidden="true" /> Open</a> : <span />}
      </div>
    );
  };

  const shownGroups: DocGroup[] = showAll
    ? []
    : (active === "all" ? grouped.allLatest : (grouped.bySource[active] || [])).filter(
        (g) => !needle || `${g.primary.name} ${g.primary.source}`.toLowerCase().includes(needle)
      );
  const shownRaw: DocRow[] = showAll
    ? grouped.raw.filter((row) => (active === "all" || row.source === active) && (!needle || `${row.name} ${row.source}`.toLowerCase().includes(needle)))
    : [];

  return (
    <section className="wx-card">
      <div className="wx-dochead">
        <div>
          <h2>Documents</h2>
          <p className="wx-note" style={{ margin: "2px 0 0" }}>
            {showAll
              ? `Showing all ${rawCountOf(active)} saved files (including earlier revisions and auto-saves).`
              : hiddenForActive > 0
                ? `Showing ${countOf(active)} latest files · ${hiddenForActive} earlier ${active === "all" ? "saves & auto-reports" : "saves"} hidden.`
                : `${countOf(active)} files from the mud man app. Links open in a new tab.`}
          </p>
        </div>
        {(grouped.hiddenInAll > 0 || hiddenForActive > 0) && (
          <button
            type="button"
            className={`wx-docmode${showAll ? " on" : ""}`}
            onClick={() => setShowAll((v) => !v)}
          >
            {showAll ? "Latest per report" : `Show all ${rawCountOf(active)}`}
          </button>
        )}
      </div>

      <div className="wx-filters wx-docsearch">
        <input type="search" aria-label="Search documents" placeholder="Search documents…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="wx-tabs wx-doctabs" role="tablist" aria-label="Document type">
        {tabs.map(({ id: type, label, Icon }) => (
          <button key={type} type="button" role="tab" aria-selected={active === type} className={`wx-doctype wx-dt-${type}${active === type ? " on" : ""}`} onClick={() => choose(type)}>
            <span className="wx-tabico"><Icon size={14} aria-hidden="true" /></span> {label} <b>{countOf(type)}</b>
          </button>
        ))}
      </div>

      {showAll ? (
        <>
          {shownRaw.slice(0, 200).map((row) => renderRow(row))}
          {shownRaw.length > 200 && <p className="wx-note">Showing 200 of {shownRaw.length}. Search to narrow it down.</p>}
        </>
      ) : (
        <>
          {shownGroups.slice(0, 200).map((g) => {
            const gk = `${g.primary.source}:${g.reportKey || g.primary.key}`;
            const isOpen = Boolean(expanded[gk]);
            return (
              <Fragment key={gk}>
                {renderRow(g.primary, { groupKey: gk, earlierCount: g.earlier.length, isOpen })}
                {isOpen && g.earlier.map((rev) => renderRow(rev, { isRevision: true }))}
              </Fragment>
            );
          })}
          {shownGroups.length > 200 && <p className="wx-note">Showing 200 of {shownGroups.length}. Search to narrow it down.</p>}
        </>
      )}
    </section>
  );
}

/** "09", "57" -> "9:57 AM" (the mud man app's submit time). */
function timeOf(hour: unknown, min: unknown) {
  const h = Number(hour), m = Number(min);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function labelFor(source: string) {
  if (source === "tickets") return "Ticket PDF";
  if (source === "pdfs") return "Report PDF";
  if (source === "pdfsAutoReportSubmitted") return "Auto report PDF";
  if (source === "wellphotos") return "Photo";
  return source || "File";
}
