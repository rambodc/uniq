import { Fragment, useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import { Failed, Frame, MainTabs, SearchBox, useLoad, useParam } from "./pages";
import { rememberScroll, useRestoreScroll } from "./navState";
import { MoreRows, useInfinite, type Infinite } from "./infinite";
import { loadInventoryCount, loadLowStock, loadOnRigs, loadUsage, type CountData, type Ix, type LowData, type Lrow, type Prow, type Pu, type Status, type Urow, type Well } from "./usageData";
import { ContainerIcon } from "./containers";
import { SplitLegend, SplitPanel, TotalCell } from "./stockSplit";
import { RowThumb } from "./Thumb";
import { packWords } from "./catalog";
import { NameLink, OpenProductPage, PicLink, RowOpen } from "./productLinks";
import { CountUp } from "./anim";
import { warehouseLabel } from "./warehouseNames";
import { compareProductName } from "./productOrder";
import { matchScore, normSearch, searchRows } from "./smartSearch";
import { MobileSort, ZeroChip, isZeroStock, nextSort, readSort, sortRows, SortTh as ColTh, type SortKind, type SortState } from "./tableTools";

const nf = (n: number) => (Number(n) || 0).toLocaleString("en-US");
const qty = (v: number) => { const n = Number(v) || 0; const t = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 }); return n < 0 ? "−" + t : t; };
const day = (v: string) => /^\d{4}-\d{2}-\d{2}/.test(v || "") ? new Date(v.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const stamp = (v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("en-US", { timeZone: "America/Edmonton", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(d) + " MT"; };
const mon = (k: string) => { const [y, m] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) + " '" + String(y).slice(2); };
const neg = (v: number) => (v < 0 ? "ix-neg" : "");

const LABEL: Record<Status, string> = { order: "Order now", soon: "Order soon", ok: "Healthy", over: "Overstock", unstocked: "Not stocked", idle: "No usage" };
const RANK: Record<Status, number> = { order: 0, soon: 1, ok: 2, over: 3, unstocked: 4, idle: 5 };
const cover = (d: number | null) => (d == null ? "—" : nf(d) + " days");

/* ================= Product Usage ================= */
type SK = "name" | "total" | "onHand" | "forecast30" | "days" | "status";
function cmp(a: Urow, b: Urow, key: SK, dir: "asc" | "desc") {
  const s = dir === "asc" ? 1 : -1; const byName = compareProductName(a.name, b.name, a.pack, b.pack);
  if (key === "name") return byName * s;
  if (key === "status") { const d = RANK[a.status] - RANK[b.status]; return d === 0 ? (a.days ?? 99999) - (b.days ?? 99999) || byName : d * s; }
  const miss = dir === "asc" ? 99999 : -1;
  const l = key === "days" ? (a.days ?? miss) : (a[key] || 0), r = key === "days" ? (b.days ?? miss) : (b[key] || 0);
  return l !== r ? (l - r) * s : byName;
}
function SortTh({ label, k, sort, onSort, cls = "" }: { label: string; k: SK; sort: { key: SK; dir: "asc" | "desc" }; onSort: (k: SK) => void; cls?: string }) {
  const on = sort.key === k;
  return <th className={cls} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}><button type="button" onClick={() => onSort(k)}>{label}{on && <span className="ix-sort-arrow" aria-hidden="true">{sort.dir === "asc" ? "↑" : "↓"}</span>}</button></th>;
}
const Pill = ({ status }: { status: Status }) => <span className={"pu-status " + status}>{LABEL[status]}</span>;

function Chart({ row, months, partial }: { row: Urow; months: string[]; partial: boolean }) {
  const W = 760, H = 270, p = { l: 56, r: 48, t: 26, b: 40 };
  const f1 = row.forecast30, f2 = Math.max(0, row.forecast60 - row.forecast30);
  const vals = [...row.months.map((v) => v ?? 0), f1, f2];
  const max = Math.max(1, ...vals);
  const n = row.months.length + 2; const iw = W - p.l - p.r, ih = H - p.t - p.b;
  const x = (i: number) => p.l + (i / (n - 1)) * iw; const y = (v: number) => p.t + ih - (v / max) * ih;
  const path = row.months.reduce((s, v, i) => (v == null ? { c: s.c, d: false } : { c: s.c + (s.d ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1), d: true }), { c: "", d: false }).c;
  const last = row.months.length - 1;
  const fpath = "M" + x(last).toFixed(1) + " " + y(row.months[last] ?? 0).toFixed(1) + "L" + x(last + 1).toFixed(1) + " " + y(f1).toFixed(1) + "L" + x(last + 2).toFixed(1) + " " + y(f2).toFixed(1);
  const ticks = [0, Math.round(max / 2), Math.round(max)];
  return <svg className="pu-chart" viewBox={"0 0 " + W + " " + H} role="img" aria-label={"Monthly usage of " + row.name + " with forecast"}>
    {ticks.map((t) => <g key={t}><line x1={p.l} x2={W - p.r} y1={y(t)} y2={y(t)} /><text x={p.l - 8} y={y(t) + 4} textAnchor="end">{qty(t)}</text></g>)}
    <rect className="fz" x={x(last) + 4} y={p.t} width={W - p.r - x(last) - 4} height={ih} rx="8" />
    <path className="fc" d={fpath} /><path d={path} />
    {row.months.map((v, i) => <g key={months[i]}>{v != null && <circle className={i === last && partial ? "partial" : undefined} cx={x(i)} cy={y(v)} r={i === last && partial ? 5 : 3.6} />}<text x={x(i)} y={H - 14} textAnchor="middle">{mon(months[i]).slice(0, 3)}{i === last && partial ? "*" : ""}</text></g>)}
    <circle className="fcp" cx={x(last + 1)} cy={y(f1)} r="4.2" /><circle className="fcp" cx={x(last + 2)} cy={y(f2)} r="4.2" />
    <text className="ftxt" x={x(last + 1)} y={y(f1) - 10} textAnchor="middle">{qty(f1)}</text><text className="ftxt" x={x(last + 2)} y={y(f2) - 10} textAnchor="middle">{qty(f2)}</text>
    <text x={x(last + 1)} y={H - 14} textAnchor="middle">+30d</text><text x={x(last + 2)} y={H - 14} textAnchor="middle">+60d</text>
  </svg>;
}
const normKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
type RigUse = { id: string; name: string; rig: string; operator: string; paused: boolean; lastReport: string; counted: number };
/** Rigs that hold this product now, from the On Rigs view (views/onRigs): each counted rig group's product lines.
 *  A line belongs to the product when its key is one of the product's stock keys, or (keys differ between views for some products,
 *  e.g. app_helix vs uniq:helix) when its product id or name matches and the pack is the same. Only rigs with a count above zero. */
function rigsUsing(row: Urow, ix: Ix): RigUse[] {
  const keys = new Set([row.key, ...(row.stockKeys || [])]);
  const pid = (row as Urow & { productId?: string }).productId || "";
  const pack = normKey(row.pack), name = normKey(row.name);
  const mine = (p: Prow & { productId?: string }) => keys.has(p.key) || (normKey(p.pack) === pack && ((pid && p.productId === pid) || normKey(p.name) === name));
  return ix.wells.filter((w) => w.role === "current").map((w) => ({ w, counted: w.products.filter(mine).reduce((a, p) => a + (Number(p.counted) || 0), 0) }))
    .filter((x) => x.counted > 0).sort((a, b) => b.counted - a.counted || compareProductName(a.w.name, b.w.name))
    .map(({ w, counted }) => ({ id: w.id, name: w.name, rig: w.rig, operator: w.operator, paused: w.paused, lastReport: w.lastReport, counted }));
}
function RigsUsing({ row, rigs }: { row: Urow; rigs: { data: Ix | null; error: string; loading: boolean } }) {
  const list = rigs.data ? rigsUsing(row, rigs.data) : [];
  return <section className="pu-rigs" aria-label={"Wells using " + row.name}>
    <h3 className="pu-h">Wells using this product{list.length ? <small> · {list.length} {list.length === 1 ? "well" : "wells"}</small> : null}</h3>
    {rigs.error ? <p className="ib-hint">The well list could not be loaded right now.</p> : !rigs.data ? <p className="ib-hint">Loading wells…</p> : !list.length ? <p className="ib-hint">No active well has this product counted right now.</p> : <ul className="pu-riglist">
      {list.map((r) => <li key={r.id}><a href={"/wells/" + encodeURIComponent(r.id)} target="_blank" rel="noopener noreferrer">
        <span className="pu-rign">{r.name}<small>{[r.rig && "Rig " + r.rig, r.operator, r.paused ? "Paused" : "Active", r.lastReport ? "last report " + day(r.lastReport) : "no report yet"].filter(Boolean).join(" · ")}</small></span>
        <b>{qty(r.counted)}<small>{row.pack}</small></b><ArrowUpRight size={16} aria-hidden="true" /></a></li>)}
    </ul>}
  </section>;
}
function Panel({ row, pu, rigs }: { row: Urow; pu: Pu; rigs: { data: Ix | null; error: string; loading: boolean } }) {
  const { months, partial, historyStart } = pu; const lastI = months.length - 1;
  return <div className="pu-panel">
    <div className="pu-detail-head"><ContainerIcon type={row.container} />
      <div><h2>{row.name} <span className="ix-pack">{row.pack}</span></h2><p>{row.uniquem ? <span className="pu-badge">Uniquem</span> : null} {row.uniquemLabel && row.uniquemLabel !== row.name ? row.uniquemLabel : "Past 12 months of daily-report usage"}</p></div>
      <span className="pl-headacts"><OpenProductPage name={row.name} pack={row.pack} /><Pill status={row.status} /></span></div>
    {row.stock && <SplitPanel s={row.stock} title="On hand · Xpress + MIM + Rigs" note="Same numbers as Inventory Count and the product page. Days of cover below count all three places." mimNegative={row.stock.mim < 0} />}
    <div className="pu-stats pu-stats4">
      <section><span>Next 30 days</span><b>{qty(row.forecast30)}</b><small>Forecast use</small></section>
      <section><span>Next 60 days</span><b>{qty(row.forecast60)}</b><small>Forecast use</small></section>
      <section className={"cv " + row.status}><span>Days of cover</span><b>{cover(row.days)}</b><small>{LABEL[row.status]}</small></section>
      <section><span>12-month total</span><b>{qty(row.total)}</b><small>Average {qty(row.average)} / month</small></section>
    </div>
    <RigsUsing row={row} rigs={rigs} />
    <h3 className="pu-h">Monthly usage and forecast</h3>
    <div className="pu-legend"><span><i className="a" />Used per month</span><span><i className="b" />This month so far (partial)</span><span><i className="c" />Forecast, next two 30-day periods</span></div>
    <div className="pu-twocol">
      <Chart row={row} months={months} partial={partial} />
      <div className="pu-mlist" role="table" aria-label="Monthly usage">
        <div className="pu-mrow head" role="row"><span>Month</span><span>Used</span></div>
        {months.map((m, i) => { const v = row.months[i]; const blank = Boolean(historyStart && m < historyStart) || v == null; return <div className="pu-mrow" role="row" key={m}><span>{mon(m)}{i === lastI && partial ? " (partial)" : ""}</span><b>{blank ? "—" : qty(v || 0)}</b></div>; })}
        <div className="pu-mrow fc" role="row"><span>Forecast, next 30 days</span><b>{qty(row.forecast30)}</b></div>
        <div className="pu-mrow fc" role="row"><span>Forecast, next 60 days</span><b>{qty(row.forecast60)}</b></div>
        <div className="pu-mrow total" role="row"><span>12-month total</span><b>{qty(row.total)}</b></div>
        <div className="pu-mrow" role="row"><span>Monthly average</span><b>{qty(row.average)}</b></div>
      </div>
    </div>
    <p className="ib-foot">{pu.method} On hand = Xpress ({day(pu.places?.xpress || pu.stockDate)}) + MIM ({day(pu.places?.mim || pu.stockDate)}) + rigs ({day(pu.places?.rigs || pu.stockDate)}).</p>
  </div>;
}
function UsageTable({ pu, rigs, rows, sort, onSort, openKey, toggle, caption, inf }: { pu: Pu; rigs: { data: Ix | null; error: string; loading: boolean }; rows: Urow[]; sort: { key: SK; dir: "asc" | "desc" }; onSort: (k: SK) => void; openKey: string; toggle: (k: string) => void; caption?: string; inf?: Infinite }) {
  if (inf) rows = rows.slice(0, inf.count);
  return <div className="ib-card ib-tablecard"><div className="ib-scroll"><table className="ib-table pu-table">
    <thead><tr><SortTh label="Product" k="name" sort={sort} onSort={onSort} /><SortTh label="12-month use" k="total" sort={sort} onSort={onSort} cls="n" /><SortTh label="On hand" k="onHand" sort={sort} onSort={onSort} cls="n" /><SortTh label="Next 30 days" k="forecast30" sort={sort} onSort={onSort} cls="n pu-opt" /><SortTh label="Cover" k="days" sort={sort} onSort={onSort} cls="n" /><SortTh label="Status" k="status" sort={sort} onSort={onSort} /></tr></thead>
    <tbody>{rows.map((row) => { const open = openKey === row.key; return <Fragment key={row.key}>
      <tr className={"ib-rowbtn pr-row" + (open ? " is-open" : "")}>
        <td data-label="Product"><div className="pl-cell"><button type="button" className="ib-exp" aria-expanded={open} aria-label={(open ? "Hide" : "Show") + " details for " + row.name} onClick={() => toggle(row.key)}>{open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}</button><PicLink name={row.name} pack={row.pack}><RowThumb name={row.name} pack={row.pack} /></PicLink><NameLink name={row.name} pack={row.pack} className="pu-title pr-name">{row.name} <span className="ix-pack">{row.pack}</span></NameLink>{row.uniquem && <span className="pu-badge">Uniquem</span>}</div><RowOpen name={row.name} pack={row.pack} /></td>
        <td className="n strong" data-label="12-month use">{qty(row.total)}</td><td className="n strong sp-td" data-label="On hand">{row.stock ? <TotalCell s={row.stock} /> : qty(row.onHand)}</td><td className="n pu-opt" data-label="Next 30 days">{qty(row.forecast30)}</td><td className="n" data-label="Cover">{cover(row.days)}</td><td data-label="Status"><Pill status={row.status} /></td></tr>
      {open && <tr className="pu-expand"><td colSpan={6}><Panel row={row} pu={pu} rigs={rigs} /></td></tr>}</Fragment>; })}</tbody></table></div>{inf && rows.length > 0 && <MoreRows inf={inf} />}{caption && <p className="ib-foot pu-cap">{caption}</p>}</div>;
}
const WSTAT: Record<string, string> = { out: "Out of stock", low: "Under 1 month", soon: "1 to 2 months", ok: "OK", high: "Over 6 months", idle: "No pulls" };
const WRANK: Record<string, number> = { out: 0, low: 1, soon: 2, ok: 3, high: 4, idle: 5 };

export function LowStockView({ low, sp, set }: { low: LowData; sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) {
  const wh = sp.get("wh") || "all"; const st = sp.get("st") || "attention"; const q = sp.get("q") || ""; const hideZero = sp.get("z") === "1"; const sort = readSort(sp);
  const onSort = (k: string, kind: SortKind) => set(k ? nextSort(sort, k, kind) : { sort: null, dir: null });
  const rows: Lrow[] = useMemo(() => [...low.rows, ...low.mim.rows].filter((r) => r.status !== "idle"), [low]);
  const whs = [...low.warehouses.filter((w) => rows.some((r) => r.wh === w.code)), { code: "MIM", name: "MIM (PR Premium)" }];
  const byWh = rows.filter((r) => wh === "all" || r.wh === wh);
  const bad = (r: Lrow) => ["out", "low", "soon"].includes(r.status);
  const inFilter = byWh.filter((r) => (st === "attention" ? bad(r) : st === "all" ? true : r.status === st));
  const zeros = inFilter.filter((r) => isZeroStock(r.inStock)).length;
  const found = searchRows(inFilter.filter((r) => !hideZero || !isZeroStock(r.inStock)), q, (r) => [r.name, r.name + " " + r.pack, packWords(r.name, r.pack)]);
  const list = sort ? sortRows(found, sort, {
    wh: ["text", (r) => (r.wh === "MIM" ? "MIM" : warehouseLabel(r.wh, low.warehouses.find((w) => w.code === r.wh)?.name))], product: ["text", (r) => r.name], inStock: ["num", (r) => r.inStock], allPlaces: ["num", (r) => r.allPlaces ?? null],
    pulled: ["num", (r) => (r.wh === "MIM" ? r.last6 : r.pulled6) ?? null], perMonth: ["num", (r) => r.perMonth], cover: ["num", (r) => r.cover], status: ["num", (r) => WRANK[r.status]],
  }, (a, b) => compareProductName(a.name, b.name)) : q.trim() ? found : found.slice().sort((a, b) => WRANK[a.status] - WRANK[b.status] || (a.cover ?? 99) - (b.cover ?? 99) || compareProductName(a.name, b.name));
  const inf = useInfinite("low", list.length, [q, wh, st, hideZero, sort?.key, sort?.dir].join("|"));
  const shown = list.slice(0, inf.count);
  const cnt = (s: string) => byWh.filter((r) => (s === "attention" ? bad(r) : s === "all" ? true : r.status === s)).length;
  return <>
    <div className="ix-asof"><div><b>Low and high stock by warehouse</b> · In stock is this warehouse only; All places is the product total in Xpress + MIM + rigs · stock as of {day(low.stockDate)} · pulls are Xpress delivery tickets since {day(low.from6)} (last 6 months) less credits</div><div>MIM has no tickets yet, so it is measured against company-wide usage</div></div>
    <div className="ib-chips" role="group" aria-label="Warehouse">
      <button type="button" className={"ib-chip" + (wh === "all" ? " on" : "")} onClick={() => set({ wh: null, all: null })}>All warehouses<b>{rows.filter(bad).length}</b></button>
      {whs.map((w) => <button key={w.code} type="button" className={"ib-chip" + (wh === w.code ? " on" : "")} title={warehouseLabel(w.code, w.name)} onClick={() => set({ wh: w.code, all: null })}>{w.code}<b>{rows.filter((r) => r.wh === w.code && bad(r)).length}</b></button>)}
    </div>
    <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null, all: null })} placeholder="Search product" />
      <div className="ib-chips" role="group" aria-label="Status">
        <ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1", all: null })} />
        {([["attention", "Needs attention"], ["out", "Out of stock"], ["low", "Under 1 month"], ["soon", "1 to 2 months"], ["high", "Over 6 months"], ["all", "Everything"]] as const).map(([id, label]) => <button key={id} type="button" className={"ib-chip" + (id === "out" || id === "low" ? " warn" : "") + (st === id ? " on" : "")} onClick={() => set({ st: id === "attention" ? null : id, all: null })}>{label}<b>{cnt(id)}</b></button>)}
      </div></div>
    <MobileSort cols={[["wh", "Warehouse"], ["product", "Product"], ["inStock", "In stock", "num"], ["allPlaces", "All places", "num"], ["pulled", "Pulled, 6 mo", "num"], ["perMonth", "Per month", "num"], ["cover", "Months left", "num"], ["status", "Status", "num"]]} sort={sort} onSort={onSort} />
    <div className="ib-card ib-tablecard"><div className="ib-scroll"><table className="ib-table pu-table ls-table">
      <thead><tr><ColTh label="Warehouse" k="wh" sort={sort} onSort={onSort} /><ColTh label="Product" k="product" sort={sort} onSort={onSort} /><ColTh label="In stock" k="inStock" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="All places" k="allPlaces" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Pulled, 6 mo" k="pulled" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Per month" k="perMonth" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Months left" k="cover" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Status" k="status" kind="num" sort={sort} onSort={onSort} /></tr></thead>
      <tbody>{shown.map((r) => <tr key={r.wh + r.key} className="pr-row">
        <td data-label="Warehouse"><b>{r.wh}</b>{r.wh !== "MIM" && <small>{warehouseLabel(r.wh, low.warehouses.find((w) => w.code === r.wh)?.name)}</small>}</td>
        <td data-label="Product"><span className="pu-name plain"><PicLink name={r.name} pack={r.pack}><RowThumb name={r.name} pack={r.pack} /></PicLink><NameLink name={r.name} pack={r.pack} className="pu-title pr-name">{r.name} <span className="ix-pack">{r.pack}</span></NameLink>{r.uniquem && <span className="pu-badge">Uniquem</span>}</span><RowOpen name={r.name} pack={r.pack} src={r.wh === "MIM" ? "mim" : undefined} /></td>
        <td className={"n strong " + neg(r.inStock)} data-label="In stock">{qty(r.inStock)}</td>
        <td className="n" data-label="All places">{r.allPlaces == null ? "—" : qty(r.allPlaces)}</td>
        <td className="n" data-label="Pulled, 6 mo">{r.wh === "MIM" ? <>{qty(r.last6 || 0)}<small>company usage</small></> : qty(r.pulled6 || 0)}</td>
        <td className="n" data-label="Per month">{qty(r.perMonth)}</td>
        <td className="n" data-label="Months left">{r.cover == null ? "—" : r.cover.toLocaleString("en-US", { maximumFractionDigits: 1 })}</td>
        <td data-label="Status"><span className={"pu-status w-" + r.status}>{WSTAT[r.status]}</span></td></tr>)}</tbody></table></div>
      {!list.length && <p className="ib-empty">Nothing to flag here.</p>}
      <MoreRows inf={inf} />
    </div>
    <p className="ib-foot">Months left = in stock ÷ average monthly pull. Under 1 month is red, 1 to 2 months amber, over 6 months is flagged as high. No prices are shown.</p>
  </>;
}

function UsageList({ pu, rigs, sp, set }: { pu: Pu; rigs: { data: Ix | null; error: string; loading: boolean }; sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) {
  const open = sp.get("open") || ""; const q = sp.get("q") || "";
  const chip = (sp.get("chip") || "all") as "all" | Status; const uq = sp.get("uniq") === "1";
  const chosen = readSort(sp); const hideZero = sp.get("z") === "1";
  const sort = { key: (chosen?.key || "name") as SK, dir: (chosen?.dir || "asc") as "asc" | "desc" };
  const onSort = (k: SK) => { const d = sort.key !== k ? (k === "name" || k === "status" ? "asc" : "desc") : sort.dir === "asc" ? "desc" : "asc"; set({ sort: k, dir: d }); };
  const mobileSort = (k: string, kind: SortKind) => set(k ? nextSort(chosen, k, kind) : { sort: null, dir: null });
  const toggle = (k: string) => { const opening = open !== k; if (opening) rememberScroll(); set({ open: opening ? k : null }, opening); };
  const units = pu.products.filter((r) => !r.litre), litres = pu.products.filter((r) => r.litre);
  const needle = q.trim();
  const zeros = pu.products.filter((r) => (!uq || r.uniquem) && (chip === "all" || r.status === chip) && isZeroStock(r.onHand)).length;
  const keep = (r: Urow) => (!uq || r.uniquem) && (chip === "all" || r.status === chip) && (!hideZero || !isZeroStock(r.onHand));
  const order = (list: Urow[]) => { const f = searchRows(list.filter(keep), q, (r) => [r.name, r.name + " " + r.pack, packWords(r.name, r.pack)]); return needle && !chosen ? f : f.sort((a, b) => cmp(a, b, sort.key, sort.dir)); };
  const rows = order(units); const litreRows = order(litres);
  const rkey = [q, chip, uq, hideZero, chosen?.key, chosen?.dir].join("|");
  const infU = useInfinite("usage", rows.length, rkey, open ? rows.findIndex((r) => r.key === open) : -1);
  const infL = useInfinite("usage-litres", litreRows.length, rkey, open ? litreRows.findIndex((r) => r.key === open) : -1);
  const c = (s: Status) => units.filter((r) => r.status === s).length;
  const lastM = pu.months[pu.months.length - 1]; const partial = pu.partial ? mon(lastM) + " is partial" : "The latest month is complete";
    return <>
      <div className="ix-asof"><div><b>Updated {stamp(pu.generatedAt)}</b> · past 12 months · {partial} · {nf(pu.summary.reports)} daily reports · {nf(pu.summary.wells)} wells</div><div>Units only · litres are listed below</div></div>
      <div className="pu-cards">
        <section className="pu-card order"><span>Order now</span><b><CountUp value={c("order")} format={nf} /></b><small>Under 30 days of cover</small></section>
        <section className="pu-card soon"><span>Order soon</span><b><CountUp value={c("soon")} format={nf} /></b><small>30 to 59 days of cover</small></section>
        <section className="pu-card ok"><span>Healthy</span><b><CountUp value={c("ok")} format={nf} /></b><small>60 to 180 days of cover</small></section>
        <section className="pu-card over"><span>Overstock</span><b><CountUp value={c("over")} format={nf} /></b><small>More than 6 months on hand</small></section>
        <section className="pu-card unstocked"><span>Not stocked</span><b><CountUp value={c("unstocked")} format={nf} /></b><small>Usage, nothing on hand anywhere</small></section>
      </div>
      <div className="ix-bar"><div><h2>By product</h2><p>Usage is what the mud men entered as used in the daily reports. On hand is everything we hold: Xpress warehouses + MIM + active rigs, the same total as Inventory Count. It only drives the warnings. Click a product to open its chart here.</p><p className="sp-sub"><SplitLegend /></p></div></div>
      <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null })} placeholder="Search product" /></div>
      <div className="ib-chips" role="group" aria-label="Filter products">
        {([["all", "All", units.length], ["order", "Order now", c("order")], ["soon", "Order soon", c("soon")], ["ok", "Healthy", c("ok")], ["over", "Overstock", c("over")], ["unstocked", "Not stocked", c("unstocked")], ["idle", "No usage", c("idle")]] as const).map(([id, label, n]) => <button key={id} type="button" className={"ib-chip" + (id === "order" ? " warn" : "") + (chip === id ? " on" : "")} aria-pressed={chip === id} onClick={() => set({ chip: id === "all" ? null : id })}>{label}<b>{n}</b></button>)}
        <button type="button" className={"ib-chip pu-uniq" + (uq ? " on" : "")} aria-pressed={uq} onClick={() => set({ uniq: uq ? null : "1" })}>Uniquem only<b>{units.filter((r) => r.uniquem).length}</b></button>
        <ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1" })} />
      </div>
      <MobileSort cols={[["name", "Product"], ["total", "12-month use", "num"], ["onHand", "On hand", "num"], ["forecast30", "Next 30 days", "num"], ["days", "Cover", "num"], ["status", "Status"]]} sort={chosen} onSort={mobileSort} />
      <UsageTable pu={pu} rigs={rigs} rows={rows} sort={sort} onSort={onSort} openKey={open} toggle={toggle} caption={partial + ". No prices are shown."} inf={infU} />
      {!rows.length && <p className="ib-foot">No products match.</p>}
      {litreRows.length > 0 && <section className="ix-litre"><h2>Litre products (not in the unit counts)</h2><p>Pack 1 L stays on its own lines. These litres are not added to the counts above.</p>
        <UsageTable pu={pu} rigs={rigs} rows={litreRows} sort={sort} onSort={onSort} openKey={open} toggle={toggle} caption="Litres follow the same forecast as packs." inf={infL} /></section>}
  </>;
}

/** Days of cover from the shared on-hand total (same rule as the box, lib/productUsage.js coverFor). */
function coverOf(onHand: number, daily: number, readQty: number): { status: Status; days: number | null } {
  if (!(readQty > 0)) return { status: "idle", days: null };
  if (!(onHand > 0)) return { status: "unstocked", days: null };
  if (!(daily > 0)) return { status: "over", days: null };
  const days = Math.floor(onHand / daily);
  return { status: days < 30 ? "order" : days < 60 ? "soon" : days > 180 ? "over" : "ok", days };
}
/** On hand comes from the shared stock rows (views/inventoryCount, the same rows Inventory Count shows), so the totals always match. */
function withStock(pu: Pu, count: CountData | null): Pu {
  if (!count) return pu;
  const byKey = new Map(count.rows.map((r) => [r.key, r]));
  const places = count.places || pu.places;
  return { ...pu, places, products: pu.products.map((row) => {
    const keys = row.stockKeys?.length ? row.stockKeys : [row.key];
    const hits = keys.map((k) => byKey.get(k)).filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (!hits.length) return row;
    const sum = (f: "xpress" | "mim" | "rigs") => Math.round(hits.reduce((a, h) => a + (Number(h[f]) || 0), 0) * 1000) / 1000;
    const stock = { xpress: sum("xpress"), mim: sum("mim"), rigs: sum("rigs"), total: 0 }; stock.total = Math.round((stock.xpress + stock.mim + stock.rigs) * 1000) / 1000;
    const cover = row.daily != null && row.readQty != null ? coverOf(stock.total, row.daily, row.readQty) : { status: row.status, days: row.days };
    return { ...row, stock, onHand: stock.total, ...cover };
  }) };
}

export function UsagePage() {
  const [sp, set] = useParam();
  const { data: loaded, error, retry } = useLoad(loadUsage);
  const cnt = useLoad(loadInventoryCount);
  const onRigs = useLoad(loadOnRigs);
  const rigs = { data: onRigs.data?.data || null, error: onRigs.error, loading: !onRigs.data && !onRigs.error };
  const ready = !!loaded && (!!cnt.data || !!cnt.error);
  const pu = useMemo(() => (loaded && ready ? withStock(loaded.data, cnt.data?.data || null) : null), [loaded, ready, cnt.data]);
  useRestoreScroll(!!pu);
  return <Frame>
    <MainTabs on="usage" />
    {error ? <Failed error={error} retry={retry} /> : !pu ? <BrandLoader label="Loading product usage…" /> : <UsageList pu={pu} rigs={rigs} sp={sp} set={set} />}
  </Frame>;
}

export function LowStock({ sp, set }: { sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) {
  const { data, error, retry } = useLoad(loadLowStock);
  useRestoreScroll(!!data);
  if (error) return <Failed error={error} retry={retry} />;
  if (!data) return <BrandLoader label="Loading low stock…" />;
  return <LowStockView low={data.data} sp={sp} set={set} />;
}

/* ================= On Rigs ================= */

/** Clickable header for the rig list grid (divs, not a table). */
function HeadBtn({ label, k, kind = "text", sort, onSort, cls = "" }: { label: string; k: string; kind?: SortKind; sort: SortState; onSort: (k: string, kind: SortKind) => void; cls?: string }) {
  const on = sort?.key === k;
  return <span className={cls} aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}><button type="button" className="ib-sortbtn" onClick={() => onSort(k, kind)}>{label}{on && <span className="ix-sort-arrow" aria-hidden="true">{sort!.dir === "asc" ? "↑" : "↓"}</span>}</button></span>;
}
/** Products of one open rig, with sortable headers (kept while the page is open). */
function RigProducts({ lst, hasLeft, rig }: { lst: Prow[]; hasLeft: boolean; rig: string }) {
  const [sort, setSort] = useState<SortState>(null);
  const infP = useInfinite("rig-products:" + rig, lst.length, (sort?.key || "") + "|" + (sort?.dir || ""));
  const onSort = (k: string, kind: SortKind) => { if (!k) { setSort(null); return; } const n = nextSort(sort, k, kind); setSort({ key: n.sort, dir: n.dir }); };
  const rows = sort ? sortRows(lst, sort, { name: ["text", (p) => p.name], delivered: ["num", (p) => p.delivered], tin: ["num", (p) => p.transferredIn], returned: ["num", (p) => p.returned], movedOut: ["num", (p) => p.movedOut], counted: ["num", (p) => p.counted], left: ["num", (p) => p.left] }, (a, b) => compareProductName(a.name, b.name, a.pack, b.pack)) : lst;
  return <div className="ib-scroll"><table className="ib-table pu-table rg-table"><thead><tr><ColTh label="Product" k="name" sort={sort} onSort={onSort} /><ColTh label="Delivered" k="delivered" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Transferred in" k="tin" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Returned" k="returned" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Moved out" k="movedOut" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Counted" k="counted" kind="num" cls="n" sort={sort} onSort={onSort} />{hasLeft && <ColTh label="Left on last report" k="left" kind="num" cls="n" sort={sort} onSort={onSort} />}</tr></thead>
    <tbody>{rows.slice(0, infP.count).map((p) => <tr key={p.key} className="pr-row"><td data-label="Product"><span className="pu-name plain"><PicLink name={p.name} pack={p.pack}><RowThumb name={p.name} pack={p.pack} /></PicLink><NameLink name={p.name} pack={p.pack} className="pu-title pr-name">{p.name} <span className="ix-pack">{p.pack}</span></NameLink></span><RowOpen name={p.name} pack={p.pack} /></td><td className="n" data-label="Delivered">{qty(p.delivered)}</td><td className={"n " + (p.transferredIn ? "" : "m0")} data-label="Transferred in">{qty(p.transferredIn)}</td><td className={"n " + (p.returned ? "" : "m0")} data-label="Returned">{qty(p.returned)}</td><td className={"n " + (p.movedOut ? "" : "m0")} data-label="Moved out">{qty(p.movedOut)}</td><td className="n strong tot" data-label="Counted">{qty(p.counted)}</td>{hasLeft && <td className="n m0" data-label="Left on last report">{p.left == null ? "—" : qty(p.left)}</td>}</tr>)}</tbody></table>{lst.length > 0 && <MoreRows inf={infP} />}</div>;
}
function RigsView({ ix }: { ix: Ix }) {
  const [sp, set] = useParam(); const w = ix.summary.wells;
  const q = sp.get("q") || ""; const chip = sp.get("chip") || "all"; const open = sp.get("rig") || ""; const left = sp.get("finished") === "1";
  const sort = readSort(sp);
  const onSort = (k: string, kind: SortKind) => set(k ? nextSort(sort, k, kind) : { sort: null, dir: null });
  const counted = ix.wells.filter((x) => x.role === "current"), finished = ix.wells.filter((x) => x.role === "finished");
  const words = q.split(/\s+/).map(normSearch).filter(Boolean);
  const matches = (x: Well) => { if (!words.length) return true; const hay = normSearch(x.name + " " + x.rig + " " + x.operator); return words.every((wd) => hay.includes(wd)) || matchScore(q, [x.name, x.rig, x.rig && "rig " + x.rig, x.operator, ...(x.alongside || [])]) != null; };
  const found = counted.filter((x) => !(chip === "active" && x.paused) && !(chip === "paused" && !x.paused) && matches(x));
  const filtered = sortRows(found, sort, { well: ["text", (x) => x.name], status: ["text", (x) => (x.paused ? "Paused" : "Active")], sentIn: ["num", (x) => x.sentIn], products: ["num", (x) => x.productCount], counted: ["num", (x) => x.counted] }, (a, b) => compareProductName(a.name, b.name));
  const infR = useInfinite("rigs", filtered.length, [q, chip, sort?.key, sort?.dir].join("|"), open ? filtered.findIndex((x) => x.id === open) : -1);
  const shown = filtered.slice(0, infR.count);
  return <>
    <div className="ix-asof"><div>What is on the rigs now · <b>Active wells</b> · {w.groups} rig groups ({w.active} active, {w.paused} paused) · {w.finished} likely finished, included in the rig count · test and completed wells not shown</div></div>
    <div className="ix-stats">
      <section><div className="ix-sub">Delivered from Xpress</div><div className="ix-big">{qty(w.delivered)}</div></section>
      <section><div className="ix-sub">Transferred in</div><div className="ix-big">{qty(w.transferredIn)}</div></section>
      <section><div className="ix-sub">Returned to Xpress</div><div className="ix-big neg">−{qty(w.returned)}</div></section>
      <section><div className="ix-sub">Moved out to other rigs</div><div className="ix-big neg">−{qty(w.movedOut)}</div></section>
      <section className="c3"><div className="ix-sub">Counted at wells</div><div className="ix-big">{qty(w.units)}</div></section></div>
    <p className="ix-note"><Info size={15} aria-hidden="true" /><span>The count sits on the newest well of each rig. Older wells whose product moved on are listed below and are not added again. A product line below zero is shown as zero, so delivered, transfers, returns, and moves can differ from the counted total by that amount.</span></p>
    <div className="ix-bar"><div><h2>Counted rigs</h2><p>Biggest count first. Open a rig to see its products.</p></div></div>
    <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null })} placeholder="Search well, rig or operator" /></div>
    <MobileSort cols={[["well", "Well"], ["status", "Status"], ["sentIn", "Sent in", "num"], ["products", "Products", "num"], ["counted", "Counted", "num"]]} sort={sort} onSort={onSort} />
    <div className="ib-chips" role="group" aria-label="Filter rigs">{([["all", "All", counted.length], ["active", "Active", counted.filter((x) => !x.paused).length], ["paused", "Paused", counted.filter((x) => x.paused).length]] as const).map(([id, label, n]) => <button key={id} type="button" className={"ib-chip" + (chip === id ? " on" : "")} onClick={() => set({ chip: id === "all" ? null : id })}>{label}<b>{n}</b></button>)}</div>
    <div className="ib-card ix-wells">
      <div className="ix-wrow head"><span /><HeadBtn label="Well" k="well" sort={sort} onSort={onSort} /><HeadBtn label="Status" k="status" sort={sort} onSort={onSort} /><HeadBtn label="Sent in" k="sentIn" kind="num" cls="num" sort={sort} onSort={onSort} /><HeadBtn label="Products" k="products" kind="num" cls="num" sort={sort} onSort={onSort} /><HeadBtn label="Counted" k="counted" kind="num" cls="num" sort={sort} onSort={onSort} /></div>
      {shown.map((x) => { const isOpen = open === x.id; const unit = x.products.filter((p) => !p.litre).sort((a, b) => compareProductName(a.name, b.name, a.pack, b.pack)); const hasLeft = unit.some((p) => p.left != null);
        return <Fragment key={x.id}>
          <button type="button" className={"ix-wrow" + (isOpen ? " open" : "")} aria-expanded={isOpen} onClick={() => { if (!isOpen) rememberScroll(); set({ rig: isOpen ? null : x.id }, !isOpen); }}>
            {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            <span className="ix-wn">{x.name}<small>{[x.rig && "Rig " + x.rig, x.operator, x.lastReport ? "last report " + day(x.lastReport) : "no report yet", x.alongside.length ? "also " + x.alongside.join(", ") : ""].filter(Boolean).join(" · ")}</small></span>
            <span><i className={x.paused ? "paused" : "active"}>{x.paused ? "Paused" : "Active"}</i></span>
            <span className="num">{qty(x.sentIn)}<small>sent in</small></span><span className="num">{x.productCount}<small>products</small></span><span className="num strong">{qty(x.counted)}<small>counted</small></span></button>
          {isOpen && <div className="ix-well-detail">{x.noReports && !unit.length ? <p>No copied reports yet. Nothing is counted on this rig until a report arrives.</p> : <RigProducts lst={unit} hasLeft={hasLeft} rig={x.id} />}
            <p className="ix-note">These figures are the whole rig group. Transfers between its wells are not listed as transferred in or moved out.</p></div>}
        </Fragment>; })}
    </div>
    <MoreRows inf={infR} noun="rigs" />
    {w.noReports > 0 && <p className="ix-note">{w.noReports} active {w.noReports === 1 ? "well has" : "wells have"} no reports yet.</p>}
    <div className="ix-quiet warn"><button type="button" aria-expanded={left} onClick={() => set({ finished: left ? null : "1" })}>Likely finished, status still active <span>· {finished.length} wells · included in the rig group count</span></button><span>{left ? "Hide" : "Show"}</span></div>
    {left && <div className="ix-left">{finished.map((x) => <div key={x.id} className="ix-left-row"><div><b>{x.name}</b><small>{[x.rig && "Rig " + x.rig, x.operator, x.paused ? "Paused" : "Active", x.firstReport && x.lastReport ? "reports " + day(x.firstReport) + " to " + day(x.lastReport) : ""].filter(Boolean).join(" · ")}</small></div><p>{x.reason.replace(/(\d{4}-\d{2}-\d{2})/g, (m) => day(m))}</p><span>Included in {x.includedIn}</span></div>)}{!finished.length && <p className="ix-note">No older wells look finished.</p>}</div>}
  </>;
}
export function OnRigsPage() {
  const { data, error, retry } = useLoad(loadOnRigs);
  const ix = data?.data;
  useRestoreScroll(!!ix);
  return <Frame><MainTabs on="rigs" />
    {error ? <Failed error={error} retry={retry} /> : !ix ? <BrandLoader label="Loading rigs…" /> : <RigsView ix={ix} />}
  </Frame>;
}
