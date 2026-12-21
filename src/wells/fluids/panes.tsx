import { Fragment, useEffect, useState } from "react";
import { SkelCard, SkelRows } from "../../core/loaders";
import { ChevronDown, ChevronRight, FileSpreadsheet, Files, FileText, Image, Ticket } from "lucide-react";
import ProductsTab from "../tabs/ProductsTab";
import { useTabsData } from "../tabs/useTabs";
import { asList, dayLabel, loadGroup, type DocMap } from "../data";
import { readWellsListState, saveWellsListState, type DocsType } from "../listState";
import { useAuth } from "../../auth/AuthContext";
import { Kv } from "../sections/shared";
import VolumeTracking from "./VolumeTracking";
import { buildDocGroups, docCategoryOf, fileDisplayName, fileKind, mudDisplayInfo, ticketDisplayInfo, type DocCategory, type DocGroup, type DocRow } from "./docsModel";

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

const DOC_TABS: { id: DocsType; label: string; Icon: typeof FileText }[] = [
  { id: "all", label: "All", Icon: Files },
  { id: "mud", label: "Mud reports", Icon: FileText },
  { id: "tickets", label: "Tickets", Icon: Ticket },
  { id: "files", label: "Files & Photos", Icon: Image },
];

const CATEGORIES: DocCategory[] = ["mud", "tickets", "files"];

export function Documents({ id, version }: { id: string; version: string }) {
  const docs = useGroup(id, "documents", version);
  const { user } = useAuth();
  const uid = user?.uid;
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<DocsType>(() => readWellsListState(uid)?.docsType || "all");
  const choose = (type: DocsType) => { setFilter(type); saveWellsListState(uid, { docsType: type }); };
  if (!docs) return <SkelRows label="Loading documents…" rows={6} />;

  // Cost Summary & Invoice PDFs stay on the Pricing tab only.
  const rawRows = Object.keys(docs).sort().flatMap((key) => asList<DocRow>(docs[key].entries).filter((entry) => !entry.money));
  const grouped = buildDocGroups(rawRows);

  const countOf = (type: DocsType) => {
    if (showAll) return type === "all" ? grouped.raw.length : grouped.raw.filter((r) => docCategoryOf(r) === type).length;
    if (type === "all") return grouped.allLatest.length;
    return grouped.byCategory[type].length;
  };
  const rawCountOf = (type: DocsType) => (type === "all" ? grouped.raw.length : grouped.raw.filter((r) => docCategoryOf(r) === type).length);

  const populatedCats = CATEGORIES.filter((cat) => rawCountOf(cat) > 0);
  const showCategoryTabs = populatedCats.length > 1;
  const tabs = showCategoryTabs ? DOC_TABS.filter((tab) => tab.id === "all" || rawCountOf(tab.id) > 0) : [];
  const active: DocsType = showCategoryTabs
    ? (tabs.some((tab) => tab.id === filter) ? filter : "all")
    : (populatedCats[0] || "all");

  const needle = query.trim().toLowerCase();
  const hiddenForActive = Math.max(0, rawCountOf(active) - countOf(active));
  const toggleGroup = (k: string) => setExpanded((prev) => ({ ...prev, [k]: !prev[k] }));

  const matchesQuery = (row: DocRow) => {
    if (!needle) return true;
    const cat = docCategoryOf(row);
    const meta = cat === "mud"
      ? Object.values(mudDisplayInfo(row)).join(" ")
      : cat === "tickets"
        ? Object.values(ticketDisplayInfo(row)).join(" ")
        : `${fileDisplayName(row)} ${fileKind(row)}`;
    return `${String(row.name || "")} ${String(row.key || "")} ${meta}`.toLowerCase().includes(needle);
  };

  const renderRow = (row: DocRow, extra?: { groupKey: string; earlierCount: number; isOpen: boolean } | { isRevision: true }) => {
    const cat = docCategoryOf(row);
    const isRev = Boolean(extra && "isRevision" in extra);
    const href = String(row.pdfUrl || row.url || "");

    let title = String(row.name || row.key || "Document");
    let badgeText = "";
    let metaExtra = "";
    let RowIcon = FileText;
    let tone = `wx-dt-${cat}`;

    if (cat === "mud") {
      const info = mudDisplayInfo(row);
      title = info.title;
      badgeText = info.origin;
      metaExtra = info.author;
      RowIcon = FileText;
    } else if (cat === "tickets") {
      const info = ticketDisplayInfo(row);
      title = info.title;
      badgeText = info.badge;
      RowIcon = Ticket;
    } else {
      const kind = fileKind(row);
      title = fileDisplayName(row);
      badgeText = kind;
      RowIcon = kind === "Photo" ? Image : kind === "Spreadsheet" ? FileSpreadsheet : FileText;
      if (kind === "PDF") tone = "wx-dt-files-pdf";
    }

    const rowDate = row.year ? dayLabel(`${row.year}-${row.month}-${row.day}`) : dayLabel(row.date);
    const rowTime = row.hour != null && row.min != null ? timeOf(row.hour, row.min) : "";

    return (
      <div className={`wx-rep wx-doc ${tone}${isRev ? " wx-doc-rev" : ""}`} key={`${String(row.source || "")}-${String(row.key || "")}`}>
        <span className="wx-docicon"><RowIcon size={isRev ? 14 : 17} aria-hidden="true" /></span>
        <span className="wx-docdate">
          {rowDate}
          {rowTime ? <small className="wx-doctime">{rowTime}</small> : null}
        </span>
        <span className="wx-docmain">
          <span className="wx-doctitle">{title}</span>
          <span className="wx-docmeta">
            <span className={`wx-docbadge ${badgeText === "Auto-submitted" ? "auto" : ""}`}>{badgeText}</span>
            {metaExtra ? <span className="wx-docauthor">{metaExtra}</span> : null}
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
          </span>
        </span>
        {href ? <a className="pdf" href={href} target="_blank" rel="noreferrer"><FileText size={14} aria-hidden="true" /> Open</a> : <span />}
      </div>
    );
  };

  const shownGroups: DocGroup[] = showAll
    ? []
    : (active === "all" ? grouped.allLatest : grouped.byCategory[active]).filter((g) => matchesQuery(g.primary));
  const shownRaw: DocRow[] = showAll
    ? grouped.raw.filter((row) => (active === "all" || docCategoryOf(row) === active) && matchesQuery(row))
    : [];

  const singleCatTitle = !showCategoryTabs && populatedCats.length === 1
    ? (DOC_TABS.find((t) => t.id === populatedCats[0])?.label || "Documents")
    : "Documents";

  const activeCount = countOf(active);
  const activeRawCount = rawCountOf(active);

  return (
    <section className="wx-card wx-doccard">
      <div className="wx-dochead">
        <div>
          <h2 className="wx-doch2">{singleCatTitle} <span className="wx-docpill">{activeCount}</span></h2>
          <p className="wx-note" style={{ margin: "3px 0 0" }}>
            {rawRows.length === 0
              ? "No documents recorded for this well."
              : showAll
                ? `Showing all ${activeRawCount} saved files (manual & auto-submitted revisions included).`
                : hiddenForActive > 0
                  ? `Latest version per report · ${hiddenForActive} earlier ${hiddenForActive === 1 ? "save" : "saves"} tucked inside.`
                  : `${activeCount} ${activeCount === 1 ? "file" : "files"} from the mud man app. Links open in a new tab.`}
          </p>
        </div>
        {(grouped.hiddenInAll > 0 || hiddenForActive > 0) && (
          <button
            type="button"
            className={`wx-docmode${showAll ? " on" : ""}`}
            onClick={() => setShowAll((v) => !v)}
          >
            {showAll ? "Latest per report" : `Show all ${activeRawCount}`}
          </button>
        )}
      </div>

      {rawRows.length > 0 && (
        <div className="wx-docbar">
          {showCategoryTabs && (
            <div className="wx-tabs wx-doctabs" role="tablist" aria-label="Document category">
              {tabs.map(({ id: type, label, Icon }) => (
                <button key={type} type="button" role="tab" aria-selected={active === type} className={`wx-doctype wx-dt-${type}${active === type ? " on" : ""}`} onClick={() => choose(type)}>
                  <span className="wx-tabico"><Icon size={14} aria-hidden="true" /></span> {label} <b>{countOf(type)}</b>
                </button>
              ))}
            </div>
          )}
          <div className="wx-filters wx-docsearch">
            <input type="search" aria-label="Search documents" placeholder="Search reports, tickets, or files…" value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
        </div>
      )}

      {showAll ? (
        <div className="wx-doclist">
          {shownRaw.slice(0, 200).map((row) => renderRow(row))}
          {shownRaw.length === 0 && rawRows.length > 0 && <p className="wx-note" style={{ padding: "12px 0" }}>No documents match “{query}”.</p>}
          {shownRaw.length > 200 && <p className="wx-note">Showing 200 of {shownRaw.length}. Search to narrow it down.</p>}
        </div>
      ) : (
        <div className="wx-doclist">
          {shownGroups.slice(0, 200).map((g) => {
            const gk = `${g.category}:${g.reportKey || String(g.primary.key || "")}`;
            const isOpen = Boolean(expanded[gk]);
            return (
              <Fragment key={gk}>
                {renderRow(g.primary, { groupKey: gk, earlierCount: g.earlier.length, isOpen })}
                {isOpen && g.earlier.map((rev) => renderRow(rev, { isRevision: true }))}
              </Fragment>
            );
          })}
          {shownGroups.length === 0 && rawRows.length > 0 && <p className="wx-note" style={{ padding: "12px 0" }}>No documents match “{query}”.</p>}
          {shownGroups.length > 200 && <p className="wx-note">Showing 200 of {shownGroups.length}. Search to narrow it down.</p>}
        </div>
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
