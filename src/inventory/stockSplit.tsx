import "./stock.css";
import { CountUp } from "./anim";

/** One on-hand breakdown for a product, computed once by the box (count_build) and shown the same way on every tab:
 *  Xpress warehouses + MIM + On Rigs = Total. */
export type StockSplit = { xpress: number; mim: number; rigs: number; total: number };
const PARTS = [["xpress", "Xpress", "Warehouses"], ["mim", "MIM", "PR Premium"], ["rigs", "Rigs", "Active wells"]] as const;
export const fmtQty = (v: number) => { const n = Number(v) || 0; const t = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 }); return n < 0 ? "−" + t : t; };
const tip = (s: StockSplit) => "Xpress " + fmtQty(s.xpress) + " + MIM " + fmtQty(s.mim) + " + Rigs " + fmtQty(s.rigs) + " = " + fmtQty(s.total);

/** Stacked bar: one coloured piece per place, sized by its share of the positive stock. */
export function SplitBar({ s, tall = false }: { s: StockSplit; tall?: boolean }) {
  const pos = PARTS.map(([k]) => Math.max(0, s[k])); const sum = pos.reduce((a, b) => a + b, 0);
  return <span className={"sp-bar" + (tall ? " tall" : "")} role="img" aria-label={tip(s)} title={tip(s)}>
    {sum > 0 ? PARTS.map(([k], i) => pos[i] > 0 && <i key={k} className={"sp-" + k} style={{ flexGrow: pos[i] }} />) : <i className="sp-none" />}
  </span>;
}
/** Table cell: bold total with the bar under it. */
export function TotalCell({ s }: { s: StockSplit }) {
  return <span className="sp-cell"><b className={s.total < 0 ? "ix-neg" : s.total === 0 ? "sp-zero" : ""}>{fmtQty(s.total)}</b><SplitBar s={s} /></span>;
}
/** Small coloured chips: Xpress 618 · MIM 237 · Rigs 173. */
export function SplitChips({ s }: { s: StockSplit }) {
  return <span className="sp-chips">{PARTS.map(([k, label]) => <span key={k} className={"sp-chip" + (s[k] === 0 ? " zero" : "")}><i className={"sp-" + k} />{label}<b className={s[k] < 0 ? "ix-neg" : ""}>{fmtQty(s[k])}</b></span>)}</span>;
}
/** Large version for panels and product pages: three tiles that add up to one total. */
export function SplitPanel({ s, title = "On hand", note, mimNegative }: { s: StockSplit; title?: string; note?: string; mimNegative?: boolean }) {
  const pos = Math.max(1, PARTS.reduce((a, [k]) => a + Math.max(0, s[k]), 0));
  return <div className="sp-panel">
    <div className="sp-head"><span>{title}</span><b className={s.total < 0 ? "ix-neg" : ""}><CountUp value={s.total} format={fmtQty} /></b></div>
    <SplitBar s={s} tall />
    <div className="sp-tiles">{PARTS.map(([k, label, sub], i) => <div key={k} className="sp-tile"><span className="sp-lab"><i className={"sp-" + k} />{label}</span><b className={s[k] < 0 ? "ix-neg" : s[k] === 0 ? "sp-zero" : ""}>{fmtQty(s[k])}</b><small>{s[k] > 0 ? Math.round((s[k] / pos) * 100) + "% · " : ""}{sub}</small>{i < 2 && <em aria-hidden="true">+</em>}</div>)}</div>
    {(mimNegative || s.mim < 0) && <p className="sp-warn">MIM shows a negative quantity for this product. It is left as MIM reports it; check the MIM count.</p>}
    {note && <p className="sp-note">{note}</p>}
  </div>;
}
export const SplitLegend = () => <span className="sp-legend" aria-hidden="true">{PARTS.map(([k, label]) => <span key={k}><i className={"sp-" + k} />{label}</span>)}</span>;
