import { RunNotes } from "./runNotes";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { rememberScroll, useBackTo, useDetailLink, useRestoreScroll } from "./navState";
import { MoreRows, useInfinite } from "./infinite";
import { AlertTriangle, ArrowUpRight, X, Check, ChevronDown, ChevronRight, FileText, Link2, RefreshCw, Search, Unlink } from "lucide-react";
import { PageShell } from "../auth/Shell";
import { BrandLoader, Spinner } from "../core/loaders";
import { messageOf } from "../core/api";
import { openTicketPdf } from "./ticketPdf";
import { warehouseLabel } from "./warehouseNames";
import { palletFor, useCatalog, packWords } from "./catalog";
import { NameLink, OpenProductPage, RowOpen } from "./productLinks";
import { Thumb, packLabel } from "./Thumb";
import { CountText } from "./anim";
import { matchScore, normSearch, searchRows } from "./smartSearch";
import { MobileSort, SortTh, ZeroChip, isZeroStock, nextSort, readSort, sortRows, type SortKind } from "./tableTools";
import {
  cachedTickets, fetchTicket, fmtDate, fmtDateTime, forgetTickets, loadMimInventory, loadTickets, loadXpressInventory, nf, qty, reasonText, searchWells, setTicketWell, statusLabel,
  type InvRow, type MimInventory, type TicketDetail as Detail, type TicketList, type Well, type XpressInventory,
} from "./data";


export function Frame({ children, backTo = "/dashboard", onBack, title = "Inventory", eyebrow = "Mini app" }: { children: ReactNode; backTo?: string; onBack?: (e: React.MouseEvent<HTMLAnchorElement>) => void; title?: string; eyebrow?: string }) {
  return <PageShell title={title} eyebrow={eyebrow} appId="inventoryBot" back backTo={backTo} onBack={onBack}><div className="ib"><div className="ib-anim" key={useLocation().pathname}>{children}</div></div></PageShell>;
}
const PAGE_TITLE = { xpress: "Xpress", mim: "MIM", rigs: "On Rigs", usage: "Product Usage", count: "Inventory Count" } as const;
/** The big page title (which tab you are on), the run notes row, then the tabs. The product page passes its own title and no notes. */
export function MainTabs({ on, title, notes = true }: { on?: "xpress" | "mim" | "usage" | "rigs" | "count"; title?: string; notes?: boolean }) {
  const tab = (id: typeof on, to: string, label: string) => <Link replace to={to} className={on === id ? "active" : ""} aria-current={on === id ? "page" : undefined}>{label}</Link>;
  return <><h2 className="ib-pagetitle">{title ?? (on ? PAGE_TITLE[on] : "Product")}</h2>{notes && <RunNotes />}<nav className="inv-tabs ib-tabs" aria-label="Inventory">
    {tab("usage", "/inventory-bot/usage", "Product Usage")}
    {tab("count", "/inventory-bot/count", "Inventory Count")}
    {tab("xpress", "/inventory-bot/xpress", "Xpress Inventory")}
    {tab("mim", "/inventory-bot/mim", "MIM Inventory")}
    {tab("rigs", "/inventory-bot/rigs", "On Rigs")}
  </nav></>;
}
function SubTabs({ on, count }: { on: "inv" | "tickets"; count?: number }) {
  return <div className="ib-sub" role="tablist" aria-label="Xpress">
    <Link replace role="tab" aria-selected={on === "inv"} to="/inventory-bot/xpress" className={on === "inv" ? "on" : ""}>Inventory</Link>
    <Link replace role="tab" aria-selected={on === "tickets"} to="/inventory-bot/tickets" className={on === "tickets" ? "on" : ""}>Tickets{count ? <b>{nf(count)}</b> : null}</Link>
  </div>;
}
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return <label className="ib-search"><Search size={17} aria-hidden="true" /><input ref={ref} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    {value && <button type="button" className="ib-search-clear" aria-label="Clear search" onClick={() => { onChange(""); ref.current?.focus(); }}><X size={16} aria-hidden="true" /></button>}</label>;
}
export function Failed({ error, retry }: { error: string; retry: () => void }) {
  return <div className="ib-card ib-failed"><p className="portal-status error" role="alert">{error}</p><button type="button" className="ib-btn" onClick={retry}><RefreshCw size={16} aria-hidden="true" />Try again</button></div>;
}
/** URL search params as page state, so Back returns to the same filter, search and page. */
export function useParam() {
  const [sp, setSp] = useSearchParams();
  const set = (patch: Record<string, string | number | null>, push = false) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === "" || v === 0) n.delete(k); else n.set(k, String(v)); }
    setSp(n, { replace: !push });
  };
  return [sp, set] as const;
}
export function useLoad<T>(load: () => Promise<T | null>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    load().then((d) => { if (live) setData(d); }, (e) => { if (live) setError(messageOf(e, "This could not be loaded.")); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);
  return { data, error, retry: () => { setError(""); setTick((t) => t + 1); } };
}

/* ---------- Xpress · Inventory ---------- */
function Stats({ items }: { items: [string, string, string?][] }) {
  return <div className="ib-statrow">{items.map(([l, v, t]) => <div key={l} className={"ib-stat " + (t || "")}><span>{l}</span><b><CountText text={v} /></b></div>)}</div>;
}
const cityOf = (code: string, name: string) => warehouseLabel(code, name).split(" – ")[0];
const tone = (v: number) => (v < 0 ? "neg" : v === 0 ? "zero" : "");
function StockCell({ v, max }: { v: number; max: number }) {
  return <span className="ib-tot"><b className={tone(v)}>{qty(v)}</b><i className="ib-bar" aria-hidden="true"><b style={{ width: v > 0 ? Math.max(4, (v / max) * 100) + "%" : "0" }} /></i></span>;
}
export function XpressInventoryPage() {
  const [sp, set] = useParam();
  const q = sp.get("q") || "", open = sp.get("open") || "", page = Number(sp.get("p") || 0);
  const hideZero = sp.get("z") === "1";
  const sort = readSort(sp);
  const cat = useCatalog();
  const onSort = (k: string, kind: SortKind) => set(k ? { ...nextSort(sort, k, kind), p: null } : { sort: null, dir: null, p: null });
  const { data, error, retry } = useLoad<XpressInventory>(loadXpressInventory);
  const zeros = (data?.rows || []).filter((p) => isZeroStock(p.total)).length;
  const rows = useMemo(() => sortRows(searchRows((data?.rows || []).filter((p) => !hideZero || !isZeroStock(p.total)), q, (p) => [p.name, p.unit && p.name + " " + p.unit, packWords(p.name, p.unit)]), sort, {
    name: ["text", (p) => p.name], wh: ["num", (p) => p.wh.length], committed: ["num", (p) => p.committed], available: ["num", (p) => p.available],
    wells: ["num", (p) => p.activeWells || null], total: ["num", (p) => p.total],
  }), [data, q, hideZero, sort]);
  const inf = useInfinite("xpress", rows.length, [q, hideZero, sort?.key, sort?.dir].join("|"), open ? rows.findIndex((p) => p.name === open) : -1, page);
  const shown = rows.slice(0, inf.count);
  const max = Math.max(1, ...rows.map((p) => p.total));
  useRestoreScroll(!!data);
  const toggleOpen = (name: string, isOpen: boolean) => { if (!isOpen) rememberScroll(); set({ open: isOpen ? null : name }, !isOpen); };
  const meta = (p: InvRow) => <span className="ib-meta"><span className="ib-pack">{packLabel(palletFor(cat, p.name, p.unit), p.unit)}</span>{p.wh.length > 0 && <span className="ib-cities">{cityOf(p.wh[0].code, p.wh[0].name)}{p.wh.length > 1 ? " +" + (p.wh.length - 1) : ""}</span>}</span>;
  return <Frame>
    <MainTabs on="xpress" />
    <SubTabs on="inv" count={cachedTickets()?.counts.all} />
    {error ? <Failed error={error} retry={retry} /> : !data ? <BrandLoader label="Loading Xpress inventory…" /> : <>
      <p className="ib-pull">Xpress warehouse stock, pulled {fmtDateTime(data.collectedAt)}.</p>
      <Stats items={[["Products", nf(data.rows.length)], ["In stock", nf(data.rows.length - zeros)], ["Zero stock", nf(zeros), zeros ? "warn" : ""], ["Warehouses", nf(data.warehouses.length)]]} />
      <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v, p: null })} placeholder="Search products" /></div>
      <div className="ib-chips ib-zerochips" role="group" aria-label="Filter products"><ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1", p: null })} /></div>
      <MobileSort cols={[["name", "Product"], ["wh", "Warehouses", "num"], ["committed", "Committed", "num"], ["available", "Available", "num"], ["wells", "Active wells", "num"], ["total", "Total", "num"]]} sort={sort} onSort={onSort} />
      <div className="ib-card ib-tablecard">
        <table className="ib-table ib-inv">
          <thead><tr><SortTh label="Product" k="name" sort={sort} onSort={onSort} /><SortTh label="Warehouses" k="wh" kind="num" cls="n" sort={sort} onSort={onSort} /><SortTh label="Committed" k="committed" kind="num" cls="n" sort={sort} onSort={onSort} /><SortTh label="Available" k="available" kind="num" cls="n" sort={sort} onSort={onSort} /><SortTh label="Active wells" k="wells" kind="num" cls="n" sort={sort} onSort={onSort} /><SortTh label="Total" k="total" kind="num" cls="n" sort={sort} onSort={onSort} /></tr></thead>
          <tbody>{shown.map((p) => { const isOpen = open === p.name; const pick = palletFor(cat, p.name, p.unit); return <Fragment key={p.name}>
            <tr className={"ib-prow pr-row" + (isOpen ? " is-open" : "")}>
              <td className="ib-pn"><div className="ib-pcell">
                <button type="button" className="ib-exp" aria-expanded={isOpen} aria-label={(isOpen ? "Hide" : "Show") + " warehouses for " + p.name} onClick={() => toggleOpen(p.name, isOpen)}>{isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}</button>
                <span className="ib-thumblink"><Thumb pick={pick} name={p.name} /></span>
                <div className="ib-ptext"><NameLink name={p.name} pack={p.unit} className="ib-plink">{p.name}</NameLink>{meta(p)}</div>
              </div><RowOpen name={p.name} pack={p.unit} onPackaging={() => toggleOpen(p.name, isOpen)} /></td>
              <td className="n">{p.wh.length}</td><td className="n">{qty(p.committed)}</td><td className={"n " + tone(p.available)}>{qty(p.available)}</td><td className="n">{p.activeWells || "—"}</td><td className="n"><StockCell v={p.total} max={max} /></td>
            </tr>
            {isOpen && <tr className="ib-expand"><td colSpan={6}><WhList p={p} /></td></tr>}
          </Fragment>; })}</tbody>
        </table>
        <div className="ib-cards">{shown.map((p) => { const isOpen = open === p.name; const pick = palletFor(cat, p.name, p.unit); return <article className={"ib-pcard pr-row" + (isOpen ? " is-open" : "")} key={p.name}>
          <div className="ib-pcard-h">
            <span className="ib-thumblink"><Thumb pick={pick} name={p.name} size="md" /></span>
            <div className="ib-ptext"><h3><NameLink name={p.name} pack={p.unit} className="ib-plink">{p.name}</NameLink></h3>{meta(p)}</div>
            <button type="button" className="ib-exp" aria-expanded={isOpen} aria-label={(isOpen ? "Hide" : "Show") + " warehouses for " + p.name} onClick={() => toggleOpen(p.name, isOpen)}>{isOpen ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}</button>
          </div>
          <dl><div className="tot"><dt>Total</dt><dd className={tone(p.total)}>{qty(p.total)}</dd></div><div><dt>Available</dt><dd className={tone(p.available)}>{qty(p.available)}</dd></div><div><dt>Committed</dt><dd>{qty(p.committed)}</dd></div><div><dt>Warehouses</dt><dd>{p.wh.length}</dd></div><div><dt>Active wells</dt><dd>{p.activeWells || "—"}</dd></div></dl>
          <RowOpen name={p.name} pack={p.unit} onPackaging={() => toggleOpen(p.name, isOpen)} />
          {isOpen && <WhList p={p} />}
        </article>; })}</div>
        {!rows.length && <p className="ib-empty">{q ? "No products match “" + q + "”." : "No stock in the latest pull."}</p>}
        <MoreRows inf={inf} />
      </div>
      <p className="ib-foot">Pictures show the package type, not the exact product. Active wells = main wells (active, or reported in the last 90 days) with a linked Xpress ticket for the product.</p>
    </>}
  </Frame>;
}
function WhList({ p }: { p: XpressInventory["rows"][number] }) {
  const dl = useDetailLink();
  return <div className="ib-whlist"><div className="pl-bar"><OpenProductPage name={p.name} pack={p.unit} /></div><div className="ib-whh"><span>Warehouse</span><span className="n">Committed</span><span className="n">Available</span><span className="n">Total</span></div>
    {p.wh.map((w) => <div className="ib-whr" key={w.code}><Link className="ib-whlink" to={"/inventory-bot/count?view=low&wh=" + encodeURIComponent(w.code)} state={dl.state} onClick={dl.onClick}>{warehouseLabel(w.code, w.name)}<ArrowUpRight size={13} aria-hidden="true" /></Link><span className="n">{qty(w.committed)}</span><span className="n">{qty(w.available)}</span><span className="n strong">{qty(w.onHand)}</span></div>)}
</div>;
}

/* ---------- Xpress · Tickets ---------- */
const FILTERS = [["all", "All"], ["linked", "Linked"], ["unmatched", "Unmatched"], ["nowell", "No well needed"]] as const;
export function TicketsPage() {
  const [sp, set] = useParam();
  const f = sp.get("f") || "all", q = (sp.get("q") || "").trim(), page = Number(sp.get("p") || 0);
  const sort = readSort(sp);
  const onSort = (k: string, kind: SortKind) => set(k ? { ...nextSort(sort, k, kind), p: null } : { sort: null, dir: null, p: null });
  const [data, setData] = useState<TicketList | null>(cachedTickets());
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => { let live = true; loadTickets().then((d) => live && setData(d), (e) => live && setError(messageOf(e, "The tickets could not be loaded."))); return () => { live = false; }; }, [tick]);
  const rows = useMemo(() => {
    if (!data) return [];
    const words = q.split(/\s+/).map(normSearch).filter(Boolean);
    const keep = data.rows.filter((t) => {
      if (f !== "all" && t.state !== f) return false;
      if (!words.length) return true;
      const w = t.wellId ? data.wells[t.wellId] : null;
      const hay = normSearch([t.no, t.customer, t.lsd, warehouseLabel(t.wh, t.whName), t.whName, t.typeLabel, w?.name || "", w?.uwi || ""].join(" "));
      // every word must appear (spaces and punctuation ignored); the whole query may also be one small typo away
      return words.every((x) => hay.includes(x)) || matchScore(q, [hay]) != null;
    });
    const wellName = (t: (typeof keep)[number]) => (t.wellId ? data.wells[t.wellId]?.name || "" : t.state === "unmatched" ? "No well linked" : "No well needed");
    return sortRows(keep, sort, {
      no: ["text", (t) => t.no], date: ["date", (t) => t.date], customer: ["text", (t) => t.customer], wh: ["text", (t) => warehouseLabel(t.wh, t.whName)], well: ["text", wellName],
    });
  }, [data, f, q, sort]);
  const inf = useInfinite("tickets", rows.length, [q, f, sort?.key, sort?.dir].join("|"), -1, page);
  const shown = rows.slice(0, inf.count);
  useRestoreScroll(!!data);
  const dl = useDetailLink();
  const href = (id: string) => "/inventory-bot/tickets/" + encodeURIComponent(id);
  return <Frame>
    <MainTabs on="xpress" />
    <SubTabs on="tickets" count={data?.counts.all} />
    {error ? <Failed error={error} retry={() => { setError(""); setTick((t) => t + 1); }} /> : !data ? <div className="ib-card ib-loading"><BrandLoader label="Loading Xpress tickets…" sub="Matching tickets to wells" /></div> : <>
      <p className="ib-pull">Every Xpress ticket and the main well it belongs to. Tickets without a well need a look.</p>
      <div className="ib-tools">
        <SearchBox value={sp.get("q") || ""} onChange={(v) => set({ q: v, p: null })} placeholder="Search ticket #, well, UWI, customer or LSD" />
      </div>
      <MobileSort cols={[["no", "Ticket"], ["date", "Date", "date"], ["customer", "Customer"], ["wh", "Warehouse"], ["well", "Well"]]} sort={sort} onSort={onSort} />
      <div className="ib-tools ib-tools-chips"><div className="ib-chips" role="group" aria-label="Filter tickets">{FILTERS.map(([k, l]) => <button type="button" key={k} className={"ib-chip" + (f === k ? " on" : "") + (k === "unmatched" ? " warn" : "")} aria-pressed={f === k} onClick={() => set({ f: k === "all" ? null : k, p: null })}>{k === "unmatched" && <AlertTriangle size={14} aria-hidden="true" />}{l} <b>{nf(data.counts[k] || 0)}</b></button>)}</div></div>
      <div className="ib-card ib-tablecard">
        <table className="ib-table ib-tk">
          <thead><tr><SortTh label="Ticket" k="no" sort={sort} onSort={onSort} /><SortTh label="Date" k="date" kind="date" sort={sort} onSort={onSort} /><SortTh label="Customer" k="customer" sort={sort} onSort={onSort} /><SortTh label="Warehouse" k="wh" sort={sort} onSort={onSort} /><SortTh label="Well" k="well" sort={sort} onSort={onSort} /></tr></thead>
          <tbody>{shown.map((t) => { const w = t.wellId ? data.wells[t.wellId] : null; return <tr key={t.id} className={"ib-rowlink" + (t.state === "unmatched" ? " is-unmatched" : "")}>
            <td><Link className="ib-tno" to={href(t.id)} {...dl}>{t.no}</Link><span className="ib-type">{t.typeLabel}</span></td>
            <td className="nw">{fmtDate(t.date)}</td>
            <td>{t.customer || "—"}{t.lsd && <small>LSD {t.lsd}</small>}</td>
            <td>{warehouseLabel(t.wh, t.whName)}</td>
            <td>{w ? <><b className="ib-wn">{w.name}</b><small>{w.uwi}{t.method === "manual" ? " · linked manually" + (t.by ? " by " + t.by : "") : ""}</small></>
              : t.state === "unmatched" ? <span className="ib-warn"><AlertTriangle size={15} aria-hidden="true" /><span><b>No well linked</b><small>{reasonText(t.reason)}</small></span></span>
              : <span className="ib-dim">No well needed<small>{t.typeLabel}</small></span>}</td>
          </tr>; })}</tbody>
        </table>
        <div className="ib-cards">{shown.map((t) => { const w = t.wellId ? data.wells[t.wellId] : null; return <Link to={href(t.id)} {...dl} key={t.id} className={"ib-tcard" + (t.state === "unmatched" ? " is-unmatched" : "")}>
          <div className="top"><b>{t.no}</b><span>{fmtDate(t.date)}</span></div>
          <div className="mid">{t.customer || "—"} · {t.typeLabel}</div>
          {w ? <div className="well"><Link2 size={14} aria-hidden="true" /><span>{w.name}<small>{w.uwi}</small></span></div>
            : t.state === "unmatched" ? <div className="well warn"><AlertTriangle size={14} aria-hidden="true" /><span><b>No well linked</b><small>{reasonText(t.reason)}</small></span></div>
            : <div className="well dim">No well needed</div>}
        </Link>; })}</div>
        {!rows.length && <p className="ib-empty">No tickets match.</p>}
        <MoreRows inf={inf} noun="tickets" />
      </div>
    </>}
  </Frame>;
}

/* ---------- Ticket detail ---------- */
export function TicketPage() {
  const { id = "" } = useParams();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [mode, setMode] = useState<"" | "picker" | "notthis">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [actErr, setActErr] = useState("");
  useEffect(() => { let live = true; fetchTicket({ id }).then((x) => { if (!live) return; setD(x); setMode(!x.well && x.candidates.length && x.ticket.matchState === "unmatched" && x.ticket.reason !== "removed" ? "picker" : ""); }, (e) => live && setError(messageOf(e, "This ticket could not be loaded."))); return () => { live = false; }; }, [id, tick]);
  const apply = async (wellId: string | null, n = "") => {
    setBusy(wellId || "remove"); setActErr("");
    try { await setTicketWell({ id, wellId, note: n }); forgetTickets(); setMode(""); setNote(""); setTick((t) => t + 1); }
    catch (e) { setActErr(messageOf(e, "That change could not be saved.")); }
    finally { setBusy(""); }
  };
  const t = d?.ticket;
  const { to: back, onBack } = useBackTo("/inventory-bot/tickets", true, true);
  if (error) return <Frame backTo={back} onBack={onBack} title="Ticket" eyebrow="Xpress ticket"><Failed error={error} retry={() => { setError(""); setTick((x) => x + 1); }} /></Frame>;
  if (!d || !t) return <Frame backTo={back} onBack={onBack} title="Ticket" eyebrow="Xpress ticket"><BrandLoader label="Loading ticket…" /></Frame>;
  const well = d.well; const by = t.matchedBy;
  const lastRemoval = [...(t.history || [])].reverse().find((h) => h.action === "remove");
  return <Frame backTo={back} onBack={onBack} title={t.ticketNumber} eyebrow={"Xpress ticket · " + t.typeLabel}>
    <section className="ib-card ib-head">
      <dl className="ib-facts">
        <div><dt>Date</dt><dd>{fmtDate(t.date)}</dd></div>
        <div><dt>Customer</dt><dd>{t.customer || "—"}</dd></div>
        <div><dt>Warehouse</dt><dd>{t.warehouseName || t.warehouseCode ? warehouseLabel(t.warehouseCode, t.warehouseName) : "—"}</dd></div>
        <div><dt>LSD on ticket</dt><dd>{t.lsd || "—"}</dd></div>
        <div><dt>Rig</dt><dd>{t.rig || "—"}</dd></div>
        <div><dt>Weight</dt><dd>{t.totalWeight ? nf(Math.round(t.totalWeight)) + " kg" : "—"}</dd></div>
      </dl>
      {t.hasPdf ? <PdfButton path={t.pdfPath} /> : <p className="ib-hint">No PDF for this ticket yet.</p>}
    </section>

    <section className={"ib-card ib-well" + (!well && t.wellBound ? " is-unmatched" : "")} aria-labelledby="wellh">
      <h2 id="wellh">Well</h2>
      {well ? <>
        <div className="ib-cur"><div><b className="ib-wn big">{well.name}</b><span>{well.uwi || "No UWI"} · {well.operator || "Operator not listed"}</span><span className="st">{statusLabel(well.status)}</span></div></div>
        <p className="ib-by">{t.matchMethod === "manual" && by && by !== "auto" ? <>Linked by: <b>manual by {by.name}</b> on {fmtDate(t.matchedAt)}</> : <>Linked by: <b>auto</b> (ticket # <code>{t.ticketNumber}</code> is cited in this well’s reports)</>}</p>
        {d.cited.length > 0 && <p className="ib-by">Also cited by {d.cited.map((w) => w.name).join(", ")}. Check this is the right one.</p>}
        {mode !== "notthis" && <div className="ib-actions">
          <button type="button" className={"ib-btn" + (mode === "picker" ? " on" : "")} aria-expanded={mode === "picker"} onClick={() => setMode(mode === "picker" ? "" : "picker")}><Link2 size={17} aria-hidden="true" />Change well</button>
          <button type="button" className="ib-btn danger" onClick={() => { setMode("notthis"); setActErr(""); }}><Unlink size={17} aria-hidden="true" />Not this well</button>
        </div>}
        {mode === "notthis" && <div className="ib-inline">
          <h3>Not this well</h3>
          <p>This removes the link to <b>{well.name}</b> and marks the ticket unmatched. Add a note so the next person knows why.</p>
          <label className="ib-note"><span>Note</span><textarea rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Why is this the wrong well?" /></label>
          <div className="ib-actions"><button type="button" className="ib-btn danger solid" disabled={!note.trim() || !!busy} onClick={() => apply(null, note.trim())}>{busy === "remove" ? <Spinner /> : <Unlink size={17} aria-hidden="true" />}Remove link and mark unmatched</button><button type="button" className="ib-btn" disabled={!!busy} onClick={() => { setMode(""); setNote(""); }}>Cancel</button></div>
        </div>}
      </> : t.wellBound || t.matchState === "unmatched" ? <>
        <div className="ib-nolink"><AlertTriangle size={20} aria-hidden="true" /><div><b>No well linked</b><span>{reasonText(t.reason)}</span></div></div>
        {lastRemoval && <div className="ib-hist"><b>Marked unmatched by {typeof lastRemoval.by === "string" ? lastRemoval.by : lastRemoval.by.name} · {fmtDate(lastRemoval.at)}</b><span>{d.previous[0] ? "Not " + d.previous[0].name + ". " : ""}{lastRemoval.note}</span></div>}
        {mode !== "picker" && <div className="ib-actions"><button type="button" className="ib-btn use" onClick={() => setMode("picker")}><Link2 size={17} aria-hidden="true" />Link to well</button></div>}
      </> : <>
        <p className="ib-by">No well needed for a {t.typeLabel.toLowerCase()} ticket.</p>
        {mode !== "picker" && <div className="ib-actions"><button type="button" className="ib-btn" onClick={() => setMode("picker")}><Link2 size={17} aria-hidden="true" />Link to well</button></div>}
      </>}
      {mode === "picker" && <Picker title={well ? "Change well" : "Link to well"} current={well?.id || null} suggestions={d.candidates} lsd={t.lsd} busy={busy} onPick={(w) => apply(w)} onCancel={() => setMode("")} />}
      {actErr && <p className="portal-status error" role="alert">{actErr}</p>}
    </section>

    <section className="ib-card ib-lines" aria-labelledby="prodh">
      <h2 id="prodh">Products <small>{t.lines.length} line{t.lines.length === 1 ? "" : "s"}</small></h2>
      {t.lines.length ? <>
        <table className="ib-table"><thead><tr><th>Product</th><th className="n">Quantity</th><th>Unit</th></tr></thead>
          <tbody>{t.lines.map((l, i) => <tr key={i} className="pr-row pr-linerow"><td><NameLink name={l.description || l.name} pack={l.unit} className="ib-plink">{l.description || l.name}</NameLink><RowOpen name={l.description || l.name} pack={l.unit} /></td><td className="n strong">{qty(l.qty)}</td><td>{l.unit || "—"}</td></tr>)}</tbody></table>
        <div className="ib-cards">{t.lines.map((l, i) => <div className="ib-lcard pr-row" key={i}><span><NameLink name={l.description || l.name} pack={l.unit} className="ib-plink">{l.description || l.name}</NameLink></span><RowOpen name={l.description || l.name} pack={l.unit} /><b>{qty(l.qty)}<small>{l.unit}</small></b></div>)}</div>
      </> : <p className="ib-hint">Xpress has only the ticket header so far. Products show once its PDF is collected.</p>}
    </section>
  </Frame>;
}
function PdfButton({ path }: { path: string }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  return <div className="ib-pdf"><button type="button" className="ib-btn" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { await openTicketPdf(path); } catch (e) { setErr(messageOf(e, "The PDF could not be opened.")); } finally { setBusy(false); } }}>{busy ? <Spinner /> : <FileText size={17} aria-hidden="true" />}Open ticket PDF</button>{err && <span className="portal-status error" role="alert">{err}</span>}</div>;
}
function Picker({ title, current, suggestions, lsd, busy, onPick, onCancel }: { title: string; current: string | null; suggestions: Well[]; lsd: string; busy: string; onPick: (id: string) => void; onCancel: () => void }) {
  const [q, setQ] = useState(""); const [res, setRes] = useState<Well[] | null>(null); const [searching, setSearching] = useState(false); const [err, setErr] = useState("");
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onQuery = (value: string) => {
    setQ(value); clearTimeout(timer.current);
    const query = value.trim(); const n = ++seq.current;
    if (query.length < 2) { setRes(null); setSearching(false); return; }
    setSearching(true); setErr("");
    timer.current = setTimeout(() => { searchWells({ query }).then((r) => { if (n === seq.current) setRes(r.wells); }, (e) => { if (n === seq.current) setErr(messageOf(e, "Search failed.")); }).finally(() => { if (n === seq.current) setSearching(false); }); }, 300);
  };
  const list = res ?? suggestions;
  return <div className="ib-inline ib-picker">
    <h3>{title}</h3>
    <SearchBox value={q} onChange={onQuery} placeholder="Search main wells by name, UWI or operator" />
    <p className="ib-hint">{searching ? <span className="ib-inline-note"><Spinner size={14} />Searching wells…</span> : res ? (res.length ? nf(res.length) + " best matches" : "No main wells match.") : suggestions.length ? "Suggested: same LSD as the ticket (" + lsd + ")" : "Type a well name, UWI or operator"}</p>
    {err && <p className="portal-status error" role="alert">{err}</p>}
    {list.length > 0 && <ul className="ib-results">{list.map((w) => <li key={w.id} className={w.id === current ? "cur" : ""}>
      <span><b>{w.name}</b><small>{w.uwi || "No UWI"} · {w.operator || "—"} · {statusLabel(w.status)}{w.lastReport ? " · last report " + fmtDate(w.lastReport) : ""}</small></span>
      {w.id === current ? <span className="ib-tag"><Check size={14} aria-hidden="true" />Current</span> : <button type="button" className="ib-btn use sm" disabled={!!busy} onClick={() => onPick(w.id)}>{busy === w.id ? <Spinner /> : null}Use this well</button>}
    </li>)}</ul>}
    <div className="ib-actions"><button type="button" className="ib-btn" disabled={!!busy} onClick={onCancel}>Cancel</button></div>
  </div>;
}

/* ---------- MIM · Inventory ---------- */
const shortWh = (w: string) => (/PR PREMIUM/i.test(w) ? "PR Premium" : w);
export function MimInventoryPage() {
  const [sp, set] = useParam();
  const q = sp.get("q") || "", page = Number(sp.get("p") || 0);
  const hideZero = sp.get("z") === "1";
  const sort = readSort(sp);
  const cat = useCatalog();
  const onSort = (k: string, kind: SortKind) => set(k ? { ...nextSort(sort, k, kind), p: null } : { sort: null, dir: null, p: null });
  const { data, error, retry } = useLoad<MimInventory>(loadMimInventory);
  const zeros = (data?.rows || []).filter((p) => isZeroStock(p.total)).length;
  const rows = useMemo(() => sortRows(searchRows((data?.rows || []).filter((p) => !hideZero || !isZeroStock(p.total)), q, (p) => [p.name, p.pack && p.name + " " + p.pack, packWords(p.name, p.pack)]), sort, {
    name: ["text", (p) => p.name], committed: ["num", (p) => p.committed], available: ["num", (p) => p.available], total: ["num", (p) => p.total],
  }), [data, q, hideZero, sort]);
  const inf = useInfinite("mim", rows.length, [q, hideZero, sort?.key, sort?.dir].join("|"), -1, page);
  const shown = rows.slice(0, inf.count);
  const max = Math.max(1, ...rows.map((p) => p.total));
  useRestoreScroll(!!data);
  return <Frame>
    <MainTabs on="mim" />
    {error ? <Failed error={error} retry={retry} /> : !data ? <BrandLoader label="Loading MIM inventory…" /> : <>
      <p className="ib-pull">{data.warehouse} warehouse, last pulled {fmtDateTime(data.collectedAt)}.</p>
      <Stats items={[["Products", nf(data.rows.length)], ["In stock", nf(data.rows.length - zeros)], ["Zero stock", nf(zeros), zeros ? "warn" : ""], ["Warehouse", shortWh(data.warehouse)]]} />
      <p className="ib-soon"><b>MIM tickets come later.</b> Today this tab shows warehouse stock only, so Active wells fills in once MIM tickets are pulled.</p>
      <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v, p: null })} placeholder="Search products" /></div>
      <div className="ib-chips ib-zerochips" role="group" aria-label="Filter products"><ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1", p: null })} /></div>
      <MobileSort cols={[["name", "Product"], ["committed", "Committed", "num"], ["available", "Available", "num"], ["total", "Total", "num"]]} sort={sort} onSort={onSort} />
      <div className="ib-card ib-tablecard">
        <table className="ib-table ib-inv">
          <thead><tr><SortTh label="Product" k="name" sort={sort} onSort={onSort} /><th className="n">Warehouse</th><SortTh label="Committed" k="committed" kind="num" cls="n" sort={sort} onSort={onSort} /><SortTh label="Available" k="available" kind="num" cls="n" sort={sort} onSort={onSort} /><th className="n">Active wells</th><SortTh label="Total" k="total" kind="num" cls="n" sort={sort} onSort={onSort} /></tr></thead>
          <tbody>{shown.map((p, i) => { const pick = palletFor(cat, p.name, p.pack); return <tr className="ib-prow pr-row" key={p.name + i}>
            <td className="ib-pn"><div className="ib-pcell">
              <span className="ib-thumblink"><Thumb pick={pick} name={p.name} /></span>
              <div className="ib-ptext"><NameLink name={p.name} pack={p.pack} src="mim" className="ib-plink">{p.name}</NameLink><span className="ib-meta"><span className="ib-pack">{packLabel(pick, p.pack)}</span></span></div>
            </div><RowOpen name={p.name} pack={p.pack} src="mim" /></td>
            <td className="n"><span className="ib-whchip">{shortWh(data.warehouse)}</span></td><td className="n">{qty(p.committed)}</td><td className={"n " + tone(p.available)}>{qty(p.available)}</td><td className="n dim">—</td><td className="n"><StockCell v={p.total} max={max} /></td></tr>; })}</tbody>
        </table>
        <div className="ib-cards">{shown.map((p, i) => { const pick = palletFor(cat, p.name, p.pack); return <article className="ib-pcard pr-row" key={p.name + i}>
          <div className="ib-pcard-h">
            <span className="ib-thumblink"><Thumb pick={pick} name={p.name} size="md" /></span>
            <div className="ib-ptext"><h3><NameLink name={p.name} pack={p.pack} src="mim" className="ib-plink">{p.name}</NameLink></h3><span className="ib-meta"><span className="ib-pack">{packLabel(pick, p.pack)}</span><span className="ib-cities">{shortWh(data.warehouse)}</span></span></div>
          </div>
          <dl><div className="tot"><dt>Total</dt><dd className={tone(p.total)}>{qty(p.total)}</dd></div><div><dt>Available</dt><dd className={tone(p.available)}>{qty(p.available)}</dd></div><div><dt>Committed</dt><dd>{qty(p.committed)}</dd></div></dl><RowOpen name={p.name} pack={p.pack} src="mim" /></article>; })}</div>
        {!rows.length && <p className="ib-empty">{q ? "No products match “" + q + "”." : "No stock in the latest pull."}</p>}
        <MoreRows inf={inf} />
      </div>
      <p className="ib-foot">Pictures show the package type, not the exact product.</p>
    </>}
  </Frame>;
}
