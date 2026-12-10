import { useEffect, useMemo, useState } from "react";
import { InventoryTabs } from "./InvXpressPage";
import { InventoryFrame, PageLoader } from "./parts";
import { loadMimInventory, mimInventoryError, previewMimInventory, type MimInventoryResult, type MimRow } from "./mimInventory";
import { compareProductName } from "./productOrder";

function qty(value: number) {
  const n = Number(value) || 0;
  const text = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 });
  return n < 0 ? `−${text}` : text;
}

function day(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value || "")) return "";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function shortDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value || "")) return "";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function collected(value: string) {
  const parsed = new Date(value);
  if (!value || Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("en-US", { timeZone: "America/Edmonton", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

type SortKey = "name" | "code" | "pack" | "available" | "allocated" | "inTransit" | "shipped";
type SortDir = "asc" | "desc";
type Chip = "all" | "negative" | "allocated" | "inTransit";

function compareRows(a: MimRow, b: MimRow, key: SortKey, dir: SortDir) {
  const sign = dir === "asc" ? 1 : -1;
  const byName = compareProductName(a.name, b.name, a.pack, b.pack);
  if (key === "name") return byName * sign;
  if (key === "code" || key === "pack") return (a[key].localeCompare(b[key]) || byName) * sign;
  const delta = (a[key] || 0) - (b[key] || 0);
  return delta !== 0 ? delta * sign : byName;
}

function useMim() {
  const fixture = previewMimInventory();
  const [data, setData] = useState<MimInventoryResult | null | undefined>(fixture);
  const [error, setError] = useState("");
  useEffect(() => {
    if (fixture !== undefined) return;
    let active = true;
    loadMimInventory().then((next) => { if (active) { setData(next); setError(""); } }, (cause: unknown) => { if (active) setError(mimInventoryError(cause)); });
    return () => { active = false; };
  }, [fixture]);
  return { data, error };
}

const COLUMNS: [SortKey, string][] = [["name", "Product"], ["code", "Code"], ["pack", "Pack"], ["available", "Available"], ["allocated", "Allocated"], ["inTransit", "In transit"], ["shipped", "Shipped"]];

function MimView({ data }: { data: MimInventoryResult }) {
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "name", dir: "asc" });
  const [showAll, setShowAll] = useState(false);
  const rows = data.rows;
  const needle = query.trim().toLowerCase();
  const isNeg = (row: MimRow) => row.available < 0 || row.shipped < 0;
  const filtered = useMemo(() => rows.filter((row) => {
    if (needle && !`${row.name} ${row.pack} ${row.code}`.toLowerCase().includes(needle)) return false;
    if (chip === "negative") return row.available < 0 || row.shipped < 0;
    if (chip === "allocated") return row.allocated !== 0;
    if (chip === "inTransit") return row.inTransit !== 0;
    return true;
  }), [rows, needle, chip]);
  const ordered = useMemo(() => filtered.slice().sort((a, b) => compareRows(a, b, sort.key, sort.dir)), [filtered, sort]);
  const shown = showAll || needle ? ordered : ordered.slice(0, 25);
  const counts: [Chip, string, number][] = [
    ["all", "All", rows.length],
    ["negative", "Below zero", rows.filter((row) => row.available < 0 || row.shipped < 0).length],
    ["allocated", "Allocated", rows.filter((row) => row.allocated !== 0).length],
    ["inTransit", "In transit", rows.filter((row) => row.inTransit !== 0).length],
  ];
  const s = data.summary;
  const since = shortDay(data.shippedSince);
  const onSort = (key: SortKey) => setSort((current) => current.key !== key ? { key, dir: key === "name" || key === "code" || key === "pack" ? "asc" : "desc" } : { key, dir: current.dir === "asc" ? "desc" : "asc" });

  return <>
    <div className="ix-asof">
      <div>Mud Inventory as of <b>{day(data.asOf) || "—"}</b>{data.shippedSince ? <> (Qty’s shipped since <b>{day(data.shippedSince)}</b>)</> : null}</div>
      <div>Units = packs (sacks, pails, drums, totes)</div>
    </div>
    <div className="mi-wh">
      <span>Warehouse <b>{data.allWarehouses ? "All warehouses" : data.warehouse}</b></span>
      <span>{data.company}</span>
    </div>
    <div className="mi-stats">
      <section><div className="mi-sub">Products</div><div className="mi-big">{s.products.toLocaleString("en-US")}</div></section>
      <section className="c3"><div className="mi-sub">Available (OnHand-Alloc)</div><div className="mi-big">{qty(s.available)}<span> units</span></div></section>
      <section><div className="mi-sub">Allocated</div><div className="mi-big">{qty(s.allocated)}<span> units</span></div></section>
      <section><div className="mi-sub">In transit</div><div className="mi-big">{qty(s.inTransit)}<span> units</span></div></section>
      <section><div className="mi-sub">Last collected</div><div className="mi-big sm">{collected(data.collectedAt)}<span> MT</span></div></section>
    </div>
    <p className="ix-note">Available is MIM’s OnHand-Alloc (net on hand minus allocated). In transit is not part of available. Totals add units across pack sizes. No tickets on this tab.</p>
    <div className="ix-bar">
      <div><h2>By product</h2><p>Click a column title to sort. Negatives are highlighted.</p></div>
      <input className="xb-search" aria-label="Search product or code" placeholder="Search product or code…" value={query} onChange={(event) => setQuery(event.target.value)} />
    </div>
    <div className="ix-chips" role="group" aria-label="Filter products">
      {counts.map(([id, label, count]) => <button key={id} type="button" className={`ix-chip${chip === id ? " on" : ""}`} aria-pressed={chip === id} onClick={() => setChip(id)}>{label}<span>{count}</span></button>)}
    </div>
    <div className="ix-scroll mi-desktop">
      <table className="ix-table mi-table">
        <thead><tr>{COLUMNS.map(([key, label]) => {
          const active = sort.key === key;
          const text = key === "shipped" && since ? `Shipped since ${since}` : label;
          return <th key={key} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}><button type="button" onClick={() => onSort(key)}>{text}{active && <span className="ix-sort-arrow" aria-hidden="true">{sort.dir === "asc" ? "↑" : "↓"}</span>}</button></th>;
        })}</tr></thead>
        <tbody>{shown.map((row) => <tr key={row.key} className={isNeg(row) ? "neg" : ""}>
          <td><span className="mi-name">{row.name}</span></td>
          <td className="mi-code">{row.code || "—"}</td>
          <td>{row.pack ? <span className="ix-pack">{row.pack}</span> : <span className="mi-code">—</span>}</td>
          <td className="tot"><b className={row.available < 0 ? "mi-neg" : ""}>{qty(row.available)}</b></td>
          <td>{qty(row.allocated)}</td>
          <td>{qty(row.inTransit)}</td>
          <td className={row.shipped < 0 ? "mi-neg" : ""}>{qty(row.shipped)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="mi-cards">{shown.map((row) => <article key={row.key} className={`mi-card${isNeg(row) ? " neg" : ""}`}>
      <div className="mi-card-top">
        <div><span className="mi-name">{row.name}</span><span className="mi-code">Code {row.code || "—"}</span></div>
        {row.pack && <span className="ix-pack">{row.pack}</span>}
      </div>
      <div className="mi-kv">
        <div><span>Available</span><b className={row.available < 0 ? "mi-neg" : ""}>{qty(row.available)}</b></div>
        <div><span>Allocated</span><b>{qty(row.allocated)}</b></div>
        <div><span>In transit</span><b>{qty(row.inTransit)}</b></div>
        <div className="full"><span>{since ? `Shipped since ${since}` : "Shipped"}</span><b className={row.shipped < 0 ? "mi-neg" : ""}>{qty(row.shipped)}</b></div>
      </div>
    </article>)}</div>
    {ordered.length > 25 && !needle && <button className="ix-more" type="button" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show the first 25" : `Showing 25 of ${ordered.length} · Show all`}</button>}
    {!ordered.length && <p className="ix-note">No products match.</p>}
  </>;
}

export default function MimInventoryPage() {
  const { data, error } = useMim();
  return <InventoryFrame title="Inventory Bot" eyebrow="MIM" className="mi">
    <InventoryTabs />
    {error && <p className="xb-note" role="alert">{error}</p>}
    {data === undefined && !error && <PageLoader>Loading the MIM inventory…</PageLoader>}
    {data === null && !error && <div className="mi-empty" role="status">
      <h2>No MIM inventory yet</h2>
      <p>UniqEnergy’s stock at PR PREMIUM OILFIELD SERVICES shows here after the first MIM pull.</p>
    </div>}
    {data && <MimView data={data} />}
  </InventoryFrame>;
}
