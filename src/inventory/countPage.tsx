import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronDown, ChevronRight, Info } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import { Failed, Frame, MainTabs, SearchBox, useLoad, useParam } from "./pages";
import { rememberScroll, useDetailLink, useRestoreScroll } from "./navState";
import { MoreRows, useInfinite, type Infinite } from "./infinite";
import { loadInventoryCount, loadLowStock, type CountData, type CountRow } from "./usageData";
import { RowThumb } from "./Thumb";
import { packWords } from "./catalog";
import { NameLink, OpenProductPage, PicLink, RowOpen } from "./productLinks";
import { CountUp } from "./anim";
import { SplitBar, SplitLegend, SplitPanel, TotalCell } from "./stockSplit";
import { warehouseLabel } from "./warehouseNames";
import { compareProductName } from "./productOrder";
import { searchRows } from "./smartSearch";
import { MobileSort, ZeroChip, isZeroStock, nextSort, readSort, SortTh, type SortKind } from "./tableTools";

/** Inventory Count (Dec 14, 2026): the full UniqEnergy inventory per product = Xpress + MIM + On Rigs.
 *  The rows come from the pipeline (inventoryBot/v2/views/inventoryCount): MIM is folded into products there. */

const qty = (v: number) => { const n = Number(v) || 0; const t = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 }); return n < 0 ? "−" + t : t; };
const nf = (n: number) => (Number(n) || 0).toLocaleString("en-US");
const day = (v: string) => /^\d{4}-\d{2}-\d{2}/.test(v || "") ? new Date(v.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const neg = (v: number) => (v < 0 ? "ix-neg" : v === 0 ? "ic-zero" : "");


function CountTabs({ on, lowCount }: { on: "count" | "low"; lowCount?: number }) {
  return <div className="ib-sub" role="tablist" aria-label="Inventory Count">
    <Link replace role="tab" aria-selected={on === "count"} to="/inventory-bot/count" className={on === "count" ? "on" : ""}>By product</Link>
    <Link replace role="tab" aria-selected={on === "low"} to="/inventory-bot/count?view=low" className={on === "low" ? "on" : ""}>Low stock by warehouse{lowCount != null && <b>{nf(lowCount)}</b>}</Link>
  </div>;
}

type CK = "name" | "xpress" | "mim" | "rigs" | "total";

function CountTable({ rows, sort, onSort, open, toggle, inf }: { rows: CountRow[]; sort: { key: string; dir: "asc" | "desc" } | null; onSort: (k: string, kind: SortKind) => void; open: string; toggle: (k: string) => void; inf?: Infinite }) {
  if (inf) rows = rows.slice(0, inf.count);
  const th = (label: string, k: CK, cls = "n") => <SortTh label={label} k={k} kind={k === "name" ? "text" : "num"} cls={cls} sort={sort} onSort={onSort} />;
  return <div className="ib-card ib-tablecard">
    <table className="ib-table ib-inv ic-table">
      <thead><tr>{th("Product", "name", "")}{th("Xpress", "xpress")}{th("MIM", "mim")}{th("On Rigs", "rigs")}{th("Total", "total")}</tr></thead>
      <tbody>{rows.map((r) => { const isOpen = open === r.key; return <Fragment key={r.key}>
        <tr className={"ib-rowbtn ic-row pr-row" + (isOpen ? " is-open" : "")}>
          <td className="ib-pn"><div className="pl-cell"><button type="button" className="ib-exp" aria-expanded={isOpen} aria-label={(isOpen ? "Hide" : "Show") + " details for " + r.name} onClick={() => toggle(r.key)}>{isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}</button><PicLink name={r.name} pack={r.pack}><RowThumb name={r.name} pack={r.pack} /></PicLink><NameLink name={r.name} pack={r.pack} className="pu-title pr-name">{r.name} <span className="ix-pack">{r.pack}</span></NameLink></div><RowOpen name={r.name} pack={r.pack} /></td>
          <td className={"n " + neg(r.xpress)}>{qty(r.xpress)}</td><td className={"n " + neg(r.mim)}>{qty(r.mim)}{r.mimNegative && <span className="ic-negflag" title="MIM shows a negative quantity"><AlertTriangle size={14} aria-label="MIM shows a negative quantity" /></span>}</td><td className={"n " + neg(r.rigs)}>{qty(r.rigs)}</td>
          <td className="n"><TotalCell s={r} /></td>
        </tr>
        {isOpen && <tr className="ib-expand"><td colSpan={5}><Detail r={r} /></td></tr>}
      </Fragment>; })}</tbody>
    </table>
    <div className="ib-cards">{rows.map((r) => { const isOpen = open === r.key; return <article className={"ib-pcard pr-row" + (isOpen ? " is-open" : "")} key={r.key}>
      <div className="pl-cell pl-cardh"><PicLink name={r.name} pack={r.pack}><RowThumb name={r.name} pack={r.pack} /></PicLink><div className="ib-ptext"><h3><NameLink name={r.name} pack={r.pack} className="pr-name">{r.name} <span className="ix-pack">{r.pack}</span></NameLink></h3></div><button type="button" className="ib-exp" aria-expanded={isOpen} aria-label={(isOpen ? "Hide" : "Show") + " details for " + r.name} onClick={() => toggle(r.key)}>{isOpen ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}</button></div><RowOpen name={r.name} pack={r.pack} />
      <dl><div><dt>Xpress</dt><dd className={neg(r.xpress)}>{qty(r.xpress)}</dd></div><div><dt>MIM</dt><dd className={neg(r.mim)}>{qty(r.mim)}</dd></div><div><dt>On Rigs</dt><dd className={neg(r.rigs)}>{qty(r.rigs)}</dd></div></dl>
      <div className="ic-cardtot"><span>Total</span><b className={neg(r.total)}>{qty(r.total)}</b></div><SplitBar s={r} />
      {isOpen && <Detail r={r} />}
    </article>; })}</div>
    {!rows.length && <p className="ib-empty">No products match.</p>}
    {inf && rows.length > 0 && <MoreRows inf={inf} />}
  </div>;
}
function Detail({ r }: { r: CountRow }) {
  const dl = useDetailLink();
  return <><div className="pl-bar"><OpenProductPage name={r.name} pack={r.pack} /></div><SplitPanel s={r} title="On hand · same total as Product Usage" mimNegative={r.mimNegative} note={r.mergedFrom?.length ? "Counted together: " + r.mergedFrom.join(", ") + "." : undefined} />
  <div className="ic-detail">
    <div><h4>Xpress warehouses · {qty(r.xpress)}</h4>
      {r.byWarehouse.map((h) => { const v = h.signedInStock ?? h.units; return <div key={h.code} className="ix-li"><span>{warehouseLabel(h.code)}</span><b className={v < 0 ? "ix-neg" : ""}>{qty(v)}</b></div>; })}
      {!r.byWarehouse.length && <div className="ix-li"><span className="m">None in stock</span><span className="m">0</span></div>}</div>
    <div><h4>MIM warehouse · {qty(r.mim)}</h4>
      {r.mimRows.map((m, i) => <div key={i} className="ix-li"><span>{m.name} <span className="m">{m.pack}</span></span><b className={m.qty < 0 ? "ix-neg" : ""}>{qty(m.qty)}</b></div>)}
      {!r.mimRows.length && <div className="ix-li"><span className="m">None in stock</span><span className="m">0</span></div>}</div>
    <div><h4>On rigs · {qty(r.rigs)} on {r.wellCount} {r.wellCount === 1 ? "rig" : "rigs"}</h4>
      {r.byWell.map((w) => <div key={w.id} className="ix-li"><span className="wl">{w.name} {w.rig && <span className="m">· rig {w.rig}</span>}</span><b>{qty(w.units)}</b></div>)}
      {!r.byWell.length && <div className="ix-li"><span className="m">None at active wells</span><span className="m">0</span></div>}
      {r.wellCount > r.byWell.length && <Link className="ib-link" to="/inventory-bot/rigs" state={dl.state} onClick={dl.onClick}>See all rigs<ChevronRight size={14} aria-hidden="true" /></Link>}</div>
  </div></>;
}

function ByProduct({ data }: { data: CountData }) {
  const [sp, set] = useParam();
  const q = sp.get("q") || "", chip = sp.get("chip") || "all", open = sp.get("open") || "";
  const hideZero = sp.get("z") === "1";
  const chosen = readSort(sp);
  const sort = chosen || { key: "total", dir: "desc" as const };
  const onSort = (k: string, kind: SortKind) => set(k ? nextSort(sort, k, kind) : { sort: null, dir: null });
  const all = data.rows;
  const units = all.filter((r) => !r.litre), litres = all.filter((r) => r.litre);
  const inChip = (r: CountRow) => chip === "xpress" ? r.xpress !== 0 : chip === "mim" ? r.mim !== 0 : chip === "rigs" ? r.rigs !== 0 : chip === "multi" ? [r.xpress, r.mim, r.rigs].filter((v) => v !== 0).length > 1 : true;
  const zeros = units.filter((r) => inChip(r) && isZeroStock(r.total)).length;
  const found = searchRows(units.filter((r) => inChip(r) && (!hideZero || !isZeroStock(r.total))), q, (r) => [r.name, r.name + " " + r.pack, packWords(r.name, r.pack), ...(r.xpressNames || [])]);
  const byName = (a: CountRow, b: CountRow) => compareProductName(a.name, b.name, a.pack, b.pack);
  const s = sort.dir === "asc" ? 1 : -1;
  const rows = found.slice().sort((a, b) => (sort.key === "name" ? byName(a, b) * s : ((a[sort.key as CK] as number) - (b[sort.key as CK] as number)) * s || byName(a, b)));
  const litreRows = searchRows(litres.filter((r) => !hideZero || !isZeroStock(r.total)), q, (r) => [r.name, r.name + " " + r.pack, packWords(r.name, r.pack)]).slice().sort(byName);
  const rkey = [q, chip, hideZero, sort.key, sort.dir].join("|");
  const infU = useInfinite("count", rows.length, rkey, open ? rows.findIndex((r) => r.key === open) : -1);
  const infL = useInfinite("count-litres", litreRows.length, rkey, open ? litreRows.findIndex((r) => r.key === open) : -1);
  const toggle = (k: string) => { const opening = open !== k; if (opening) rememberScroll(); set({ open: opening ? k : null }, opening); };
  const sum = (f: (r: CountRow) => number) => units.reduce((a, r) => a + f(r), 0);
  const x = sum((r) => r.xpress), m = sum((r) => r.mim), g = sum((r) => r.rigs);
  const cnt = (f: (r: CountRow) => boolean) => units.filter(f).length;
  return <>
    <p className="ib-pull">Full UniqEnergy inventory per product: Xpress + MIM + On Rigs. Xpress <b>{day(data.places?.xpress || data.stockDate)}</b> · MIM <b>{day(data.places?.mim || data.stockDate)}</b> · rigs <b>{day(data.places?.rigs || data.stockDate)}</b>. Units = packs (sacks, pails, drums, totes).</p>
    <div className="ib-statrow ic-stats">
      <div className="ib-stat"><span>Xpress</span><b className={neg(x)}><CountUp value={x} format={qty} /></b><small>{cnt((r) => r.xpress !== 0)} products · {data.summary.warehouseCount} warehouses</small></div>
      <div className="ib-stat"><span>MIM</span><b className={neg(m)}><CountUp value={m} format={qty} /></b><small>{cnt((r) => r.mim !== 0)} products · PR Premium</small></div>
      <div className="ib-stat"><span>On Rigs</span><b className={neg(g)}><CountUp value={g} format={qty} /></b><small>{cnt((r) => r.rigs !== 0)} products · {data.summary.rigGroups} rigs</small></div>
      <div className="ib-stat ic-total"><span>Total inventory</span><b className={neg(x + m + g)}><CountUp value={x + m + g} format={qty} /></b><small>Xpress + MIM + On Rigs · {units.length} products</small><SplitBar s={{ xpress: x, mim: m, rigs: g, total: x + m + g }} /></div>
    </div>
    <p className="ix-note"><Info size={15} aria-hidden="true" /><span>Each product is counted per pack size: 40 kg and 25 kg Barite stay separate. Names that differ only in wording (19 L, 19 Liters, 19LTR, case, punctuation) are one product, and packs within 6 % are one pack (22.7 kg = 22.68 kg, 18 L = 19 L). Pallets, empty pails and other packaging are listed below and are not in any total. On a rig = delivered from Xpress + transfers in − returns − moved out; usage is not subtracted. Click a product to see where it is.</span><SplitLegend /></p>
    <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null })} placeholder="Search product" /></div>
    <div className="ib-chips" role="group" aria-label="Filter products">
      {([["all", "All", units.length], ["xpress", "In Xpress", cnt((r) => r.xpress !== 0)], ["mim", "In MIM", cnt((r) => r.mim !== 0)], ["rigs", "On rigs", cnt((r) => r.rigs !== 0)], ["multi", "In more than one place", cnt((r) => [r.xpress, r.mim, r.rigs].filter((v) => v !== 0).length > 1)]] as const).map(([id, label, n]) => <button key={id} type="button" className={"ib-chip" + (chip === id ? " on" : "")} aria-pressed={chip === id} onClick={() => set({ chip: id === "all" ? null : id })}>{label}<b>{n}</b></button>)}
      <ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1" })} />
    </div>
    <MobileSort cols={[["name", "Product"], ["xpress", "Xpress", "num"], ["mim", "MIM", "num"], ["rigs", "On Rigs", "num"], ["total", "Total", "num"]]} sort={chosen} onSort={onSort} />
    <CountTable rows={rows} sort={sort} onSort={onSort} open={open} toggle={toggle} inf={infU} />
    {litreRows.length > 0 && <section className="ix-litre"><h2>Litre products (not in unit total)</h2><p>Pack 1 L stays on its own lines. These litres are not added to the totals above.</p>
      <CountTable rows={litreRows} sort={sort} onSort={onSort} open={open} toggle={toggle} inf={infL} /></section>}
    {(data.packaging || []).length > 0 && <section className="ix-litre"><h2>Packaging (not in any total)</h2><p>Pallets, empty pails, drums and totes, and fee lines. Listed so nothing is hidden; they are not products.</p>
      <div className="ib-card ib-tablecard"><table className="ib-table ib-inv ic-table"><thead><tr><th>Item</th><th className="n">Xpress</th><th className="n">MIM</th><th className="n">On Rigs</th><th className="n">Count</th></tr></thead>
        <tbody>{(data.packaging || []).map((p) => <tr key={p.key}><td>{p.name} <span className="ix-pack">{p.pack}</span></td><td className="n">{qty(p.xpress)}</td><td className="n">{qty(p.mim)}</td><td className="n">{qty(p.rigs)}</td><td className="n"><b>{qty(p.total)}</b></td></tr>)}</tbody></table></div></section>}
  </>;
}

export function InventoryCountPage({ lowView }: { lowView: (props: { sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) => ReactNode }) {
  const [sp, set] = useParam();
  const low = sp.get("view") === "low";
  const { data, error, retry } = useLoad(loadInventoryCount);
  const lw = useLoad(loadLowStock);
  const cd = data?.data;
  useRestoreScroll(!!cd);
  return <Frame>
    <MainTabs on="count" />
    <CountTabs on={low ? "low" : "count"} lowCount={lw.data?.meta.attention} />
    {low ? lowView({ sp, set }) : error ? <Failed error={error} retry={retry} /> : !cd ? <BrandLoader label="Loading inventory count…" /> : <ByProduct data={cd} />}
  </Frame>;
}
