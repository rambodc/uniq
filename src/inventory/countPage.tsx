import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import { Failed, Frame, MainTabs, SearchBox, useLoad, useParam } from "./pages";
import { rememberScroll, useDetailLink, useRestoreScroll } from "./navState";
import { loadLowStock, loadOnRigs, type Ix, type LowData, type Lrow, type Pack } from "./usageData";
import { RowThumb } from "./Thumb";
import { warehouseLabel } from "./warehouseNames";
import { compareProductName } from "./productOrder";
import { searchRows } from "./smartSearch";
import { MobileSort, ZeroChip, isZeroStock, nextSort, readSort, SortTh, type SortKind } from "./tableTools";

/** Inventory Count (mockup, Dec 14, 2026): the full UniqEnergy inventory per product = Xpress + MIM + On Rigs.
 *  Moved here from the On Rigs tab's "Inventory count" sub-view. Low stock by warehouse moved here from Product Usage. */

const qty = (v: number) => { const n = Number(v) || 0; const t = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 }); return n < 0 ? "−" + t : t; };
const nf = (n: number) => (Number(n) || 0).toLocaleString("en-US");
const day = (v: string) => /^\d{4}-\d{2}-\d{2}/.test(v || "") ? new Date(v.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const neg = (v: number) => (v < 0 ? "ix-neg" : v === 0 ? "ic-zero" : "");

export type CountRow = { key: string; name: string; pack: string; litre: boolean; xpress: number; mim: number; rigs: number; total: number; pack_: Pack | null; mimRows: Lrow[] };

const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const packKey = (s: string) => (s || "").toLowerCase().replace(/\s+/g, "");

/** Attach each MIM row to a count row: same key, else the same product (id, then name), preferring the same pack size, else the biggest row; otherwise it gets its own row. */
export function buildCount(ix: Ix, low: LowData | null): CountRow[] {
  const rows = new Map<string, CountRow>();
  for (const p of ix.products) rows.set(p.key, { key: p.key, name: p.name, pack: p.pack, litre: p.litre, xpress: p.warehouses, mim: 0, rigs: p.wells, total: 0, pack_: p, mimRows: [] });
  for (const m of low?.mim.rows || []) {
    let hit = rows.get(m.key);
    if (!hit) {
      const pid = m.key.split("|")[0];
      let cands = pid.startsWith("app_") ? ix.products.filter((p) => p.key.split("|")[0] === pid) : [];
      if (!cands.length) { const nm = norm(m.name); cands = ix.products.filter((p) => norm(p.name) === nm || (p.xpressNames || []).some((x) => norm(x) === nm)); }
      const same = cands.filter((p) => packKey(p.pack) === packKey(m.pack));
      const pick = (same.length ? same : cands).slice().sort((a, b) => b.total - a.total)[0];
      hit = pick ? rows.get(pick.key) : undefined;
    }
    if (!hit) { hit = { key: "mim:" + m.key, name: m.name, pack: m.pack, litre: /^1 ?l$/i.test(m.pack), xpress: 0, mim: 0, rigs: 0, total: 0, pack_: null, mimRows: [] }; rows.set(hit.key, hit); }
    hit.mim += m.inStock; hit.mimRows.push(m);
  }
  const out = [...rows.values()];
  for (const r of out) r.total = r.xpress + r.mim + r.rigs;
  return out;
}

function CountTabs({ on, lowCount }: { on: "count" | "low"; lowCount?: number }) {
  return <div className="ib-sub" role="tablist" aria-label="Inventory Count">
    <Link role="tab" aria-selected={on === "count"} to="/inventory-bot/count" className={on === "count" ? "on" : ""}>By product</Link>
    <Link role="tab" aria-selected={on === "low"} to="/inventory-bot/count?view=low" className={on === "low" ? "on" : ""}>Low stock by warehouse{lowCount != null && <b>{nf(lowCount)}</b>}</Link>
  </div>;
}

type CK = "name" | "xpress" | "mim" | "rigs" | "total";

function CountTable({ rows, sort, onSort, open, toggle }: { rows: CountRow[]; sort: { key: string; dir: "asc" | "desc" } | null; onSort: (k: string, kind: SortKind) => void; open: string; toggle: (k: string) => void }) {
  const th = (label: string, k: CK, cls = "n") => <SortTh label={label} k={k} kind={k === "name" ? "text" : "num"} cls={cls} sort={sort} onSort={onSort} />;
  return <div className="ib-card ib-tablecard">
    <table className="ib-table ib-inv ic-table">
      <thead><tr>{th("Product", "name", "")}{th("Xpress", "xpress")}{th("MIM", "mim")}{th("On Rigs", "rigs")}{th("Total", "total")}</tr></thead>
      <tbody>{rows.map((r) => { const isOpen = open === r.key; return <Fragment key={r.key}>
        <tr className={"ib-rowbtn ic-row" + (isOpen ? " is-open" : "")}>
          <td className="ib-pn"><button type="button" className="pu-name ic-name" aria-expanded={isOpen} onClick={() => toggle(r.key)}>{isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}<RowThumb name={r.name} pack={r.pack} /><span className="pu-title">{r.name} <span className="ix-pack">{r.pack}</span></span></button></td>
          <td className={"n " + neg(r.xpress)}>{qty(r.xpress)}</td><td className={"n " + neg(r.mim)}>{qty(r.mim)}</td><td className={"n " + neg(r.rigs)}>{qty(r.rigs)}</td>
          <td className="n"><span className="ib-tot"><b className={neg(r.total)}>{qty(r.total)}</b></span></td>
        </tr>
        {isOpen && <tr className="ib-expand"><td colSpan={5}><Detail r={r} /></td></tr>}
      </Fragment>; })}</tbody>
    </table>
    <div className="ib-cards">{rows.map((r) => { const isOpen = open === r.key; return <article className={"ib-pcard" + (isOpen ? " is-open" : "")} key={r.key}>
      <button type="button" className="ib-pcard-h ic-cardh" aria-expanded={isOpen} onClick={() => toggle(r.key)}><RowThumb name={r.name} pack={r.pack} /><div className="ib-ptext"><h3>{r.name} <span className="ix-pack">{r.pack}</span></h3></div>{isOpen ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}</button>
      <dl><div><dt>Xpress</dt><dd className={neg(r.xpress)}>{qty(r.xpress)}</dd></div><div><dt>MIM</dt><dd className={neg(r.mim)}>{qty(r.mim)}</dd></div><div><dt>On Rigs</dt><dd className={neg(r.rigs)}>{qty(r.rigs)}</dd></div></dl>
      <div className="ic-cardtot"><span>Total</span><b className={neg(r.total)}>{qty(r.total)}</b></div>
      {isOpen && <Detail r={r} />}
    </article>; })}</div>
    {!rows.length && <p className="ib-empty">No products match.</p>}
  </div>;
}
function Detail({ r }: { r: CountRow }) {
  const p = r.pack_; const dl = useDetailLink();
  return <div className="ic-detail">
    <div><h4>Xpress warehouses · {qty(r.xpress)}</h4>
      {(p?.byWarehouse || []).map((h) => { const v = h.signedInStock ?? h.units; return <div key={h.code} className="ix-li"><span>{warehouseLabel(h.code)}</span><b className={v < 0 ? "ix-neg" : ""}>{qty(v)}</b></div>; })}
      {!(p?.byWarehouse || []).length && <div className="ix-li"><span className="m">None in stock</span><span className="m">0</span></div>}</div>
    <div><h4>MIM warehouse · {qty(r.mim)}</h4>
      {r.mimRows.map((m, i) => <div key={i} className="ix-li"><span>{m.name} <span className="m">{m.pack}</span></span><b className={m.inStock < 0 ? "ix-neg" : ""}>{qty(m.inStock)}</b></div>)}
      {!r.mimRows.length && <div className="ix-li"><span className="m">None in stock</span><span className="m">0</span></div>}</div>
    <div><h4>On rigs · {qty(r.rigs)} on {(p?.byWell || []).length} {(p?.byWell || []).length === 1 ? "rig" : "rigs"}</h4>
      {(p?.byWell || []).slice(0, 5).map((w) => <div key={w.id} className="ix-li"><span className="wl">{w.name} {w.rig && <span className="m">· rig {w.rig}</span>}</span><b>{qty(w.units)}</b></div>)}
      {!(p?.byWell || []).length && <div className="ix-li"><span className="m">None at active wells</span><span className="m">0</span></div>}
      {(p?.byWell || []).length > 5 && <Link className="ib-link" to="/inventory-bot/rigs" state={dl.state} onClick={dl.onClick}>See all rigs<ChevronRight size={14} aria-hidden="true" /></Link>}</div>
  </div>;
}

function ByProduct({ ix, low }: { ix: Ix; low: LowData | null }) {
  const [sp, set] = useParam();
  const q = sp.get("q") || "", chip = sp.get("chip") || "all", open = sp.get("open") || "";
  const hideZero = sp.get("z") === "1";
  const chosen = readSort(sp);
  const sort = chosen || { key: "total", dir: "desc" as const };
  const onSort = (k: string, kind: SortKind) => set(k ? nextSort(sort, k, kind) : { sort: null, dir: null });
  const all = buildCount(ix, low);
  const units = all.filter((r) => !r.litre), litres = all.filter((r) => r.litre);
  const inChip = (r: CountRow) => chip === "xpress" ? r.xpress !== 0 : chip === "mim" ? r.mim !== 0 : chip === "rigs" ? r.rigs !== 0 : chip === "multi" ? [r.xpress, r.mim, r.rigs].filter((v) => v !== 0).length > 1 : true;
  const zeros = units.filter((r) => inChip(r) && isZeroStock(r.total)).length;
  const found = searchRows(units.filter((r) => inChip(r) && (!hideZero || !isZeroStock(r.total))), q, (r) => [r.name, r.name + " " + r.pack, ...(r.pack_?.xpressNames || [])]);
  const byName = (a: CountRow, b: CountRow) => compareProductName(a.name, b.name, a.pack, b.pack);
  const s = sort.dir === "asc" ? 1 : -1;
  const rows = found.slice().sort((a, b) => (sort.key === "name" ? byName(a, b) * s : ((a[sort.key as CK] as number) - (b[sort.key as CK] as number)) * s || byName(a, b)));
  const litreRows = searchRows(litres.filter((r) => !hideZero || !isZeroStock(r.total)), q, (r) => [r.name, r.name + " " + r.pack]).slice().sort(byName);
  const toggle = (k: string) => { const opening = open !== k; if (opening) rememberScroll(); set({ open: opening ? k : null }, opening); };
  const sum = (f: (r: CountRow) => number) => units.reduce((a, r) => a + f(r), 0);
  const x = sum((r) => r.xpress), m = sum((r) => r.mim), g = sum((r) => r.rigs);
  const cnt = (f: (r: CountRow) => boolean) => units.filter(f).length;
  return <>
    <p className="ib-pull">Full UniqEnergy inventory per product: Xpress + MIM + On Rigs. Count as of <b>{day(ix.stockDate)}</b>. Units = packs (sacks, pails, drums, totes).</p>
    <div className="ib-statrow ic-stats">
      <div className="ib-stat"><span>Xpress</span><b className={neg(x)}>{qty(x)}</b><small>{cnt((r) => r.xpress !== 0)} products · {ix.summary.warehouses.warehouseCount} warehouses</small></div>
      <div className="ib-stat"><span>MIM</span><b className={neg(m)}>{qty(m)}</b><small>{cnt((r) => r.mim !== 0)} products · PR Premium</small></div>
      <div className="ib-stat"><span>On Rigs</span><b className={neg(g)}>{qty(g)}</b><small>{cnt((r) => r.rigs !== 0)} products · {ix.summary.wells.groups} rigs</small></div>
      <div className="ib-stat ic-total"><span>Total inventory</span><b className={neg(x + m + g)}>{qty(x + m + g)}</b><small>Xpress + MIM + On Rigs · {units.length} products</small></div>
    </div>
    <p className="ix-note"><Info size={15} aria-hidden="true" /><span>Each product is counted per pack size. 40 kg Barite and 25 kg Barite stay separate. 18 L pails count as 19 L. Counted on a rig = delivered from Xpress + transfers in − returns − moved out. Usage is not subtracted. Click a product to see where it is.</span></p>
    <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null })} placeholder="Search product" /></div>
    <div className="ib-chips" role="group" aria-label="Filter products">
      {([["all", "All", units.length], ["xpress", "In Xpress", cnt((r) => r.xpress !== 0)], ["mim", "In MIM", cnt((r) => r.mim !== 0)], ["rigs", "On rigs", cnt((r) => r.rigs !== 0)], ["multi", "In more than one place", cnt((r) => [r.xpress, r.mim, r.rigs].filter((v) => v !== 0).length > 1)]] as const).map(([id, label, n]) => <button key={id} type="button" className={"ib-chip" + (chip === id ? " on" : "")} aria-pressed={chip === id} onClick={() => set({ chip: id === "all" ? null : id })}>{label}<b>{n}</b></button>)}
      <ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1" })} />
    </div>
    <MobileSort cols={[["name", "Product"], ["xpress", "Xpress", "num"], ["mim", "MIM", "num"], ["rigs", "On Rigs", "num"], ["total", "Total", "num"]]} sort={chosen} onSort={onSort} />
    <CountTable rows={rows} sort={sort} onSort={onSort} open={open} toggle={toggle} />
    {litreRows.length > 0 && <section className="ix-litre"><h2>Litre products (not in unit total)</h2><p>Pack 1 L stays on its own lines. These litres are not added to the totals above.</p>
      <CountTable rows={litreRows} sort={sort} onSort={onSort} open={open} toggle={toggle} /></section>}
  </>;
}

export function InventoryCountPage({ lowView }: { lowView: (props: { sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) => ReactNode }) {
  const [sp, set] = useParam();
  const low = sp.get("view") === "low";
  const { data, error, retry } = useLoad(loadOnRigs);
  const lw = useLoad(loadLowStock);
  const ix = data?.data;
  useRestoreScroll(!!ix);
  return <Frame>
    <MainTabs on="count" />
    <CountTabs on={low ? "low" : "count"} lowCount={lw.data?.meta.attention} />
    {low ? lowView({ sp, set }) : error ? <Failed error={error} retry={retry} /> : !ix ? <BrandLoader label="Loading inventory count…" /> : <ByProduct ix={ix} low={lw.data?.data || null} />}
  </Frame>;
}
