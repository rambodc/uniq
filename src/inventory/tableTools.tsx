import type { ReactNode } from "react";

/** Column sorting for Inventory Bot tables (Dec 14, 2026). Sort is kept in the URL (sort, dir) so Back keeps it. */
export type Dir = "asc" | "desc";
export type SortState = { key: string; dir: Dir } | null;
export type SortKind = "text" | "num" | "date";

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const blank = (v: unknown) => v == null || v === "" || v === "—" || (typeof v === "number" && Number.isNaN(v));

/** Read sort/dir from the URL. */
export function readSort(sp: URLSearchParams): SortState {
  const key = sp.get("sort");
  if (!key) return null;
  return { key, dir: sp.get("dir") === "desc" ? "desc" : "asc" };
}
/** URL patch for clicking a header: first click sorts (text/date A→Z, oldest first; numbers largest first), second click reverses. */
export function nextSort(cur: SortState, key: string, kind: SortKind = "text"): { sort: string; dir: Dir } {
  if (!cur || cur.key !== key) return { sort: key, dir: kind === "num" ? "desc" : "asc" };
  return { sort: key, dir: cur.dir === "asc" ? "desc" : "asc" };
}
/** Compare two cell values of one kind; blanks always sort last. */
export function compareValues(a: unknown, b: unknown, kind: SortKind, dir: Dir): number {
  const ba = blank(a), bb = blank(b);
  if (ba || bb) return ba && bb ? 0 : ba ? 1 : -1;
  const s = dir === "asc" ? 1 : -1;
  if (kind === "num") return ((Number(a) || 0) - (Number(b) || 0)) * s;
  if (kind === "date") return (Date.parse(String(a)) - Date.parse(String(b))) * s || String(a).localeCompare(String(b)) * s;
  return collator.compare(String(a), String(b)) * s;
}
/** Sort rows by the chosen column. `cols` maps a key to [kind, getter]. Unknown key or no sort: rows unchanged. */
export function sortRows<T>(rows: T[], sort: SortState, cols: Record<string, [SortKind, (r: T) => unknown]>, tie?: (a: T, b: T) => number): T[] {
  if (!sort || !cols[sort.key]) return rows;
  const [kind, get] = cols[sort.key];
  return rows.map((r, i) => ({ r, i })).sort((x, y) => compareValues(get(x.r), get(y.r), kind, sort.dir) || (tie ? tie(x.r, y.r) : 0) || x.i - y.i).map((x) => x.r);
}

/** A clickable column header with a small arrow on the active column. */
export function SortTh({ label, k, kind = "text", sort, onSort, cls = "", children }: { label: string; k: string; kind?: SortKind; sort: SortState; onSort: (k: string, kind: SortKind) => void; cls?: string; children?: ReactNode }) {
  const on = sort?.key === k;
  return <th className={cls} aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}>
    <button type="button" className="ib-sortbtn" onClick={() => onSort(k, kind)}>{children}{label}{on && <span className="ix-sort-arrow" aria-hidden="true">{sort!.dir === "asc" ? "↑" : "↓"}</span>}</button>
  </th>;
}

/** Sort picker for phones, where the column headers are hidden and rows show as cards. */
export function MobileSort({ cols, sort, onSort }: { cols: [string, string, SortKind?][]; sort: SortState; onSort: (k: string, kind: SortKind) => void }) {
  const cur = sort ? cols.find(([k]) => k === sort.key) : undefined;
  return <div className="ib-msort">
    <label><span>Sort by</span><select value={cur ? sort!.key : ""} onChange={(e) => { const c = cols.find(([k]) => k === e.target.value); if (c) onSort(c[0], c[2] || "text"); else onSort("", "text"); }}>
      <option value="">Default order</option>{cols.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
    {cur && <button type="button" className="ib-chip" onClick={() => onSort(sort!.key, cur[2] || "text")} aria-label="Reverse sort order">{sort!.dir === "asc" ? "↑" : "↓"}</button>}
  </div>;
}

/** "Hide zero stock" toggle chip, off by default (zero-stock products show, they may need reordering). */
export function ZeroChip({ on, count, onToggle }: { on: boolean; count: number; onToggle: () => void }) {
  return <button type="button" className={"ib-chip" + (on ? " on" : "")} aria-pressed={on} onClick={onToggle}>Hide zero stock{count ? <b>{count}</b> : null}</button>;
}
/** Zero stock = exactly 0. Negative stock is never hidden. */
export const isZeroStock = (v: unknown) => Number(v) === 0;
