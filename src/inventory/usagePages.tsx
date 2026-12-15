import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import { Failed, Frame, MainTabs, SearchBox, useLoad, useParam } from "./pages";
import { rememberScroll, useBackTo, useDetailLink, useRestoreScroll } from "./navState";
import { loadLowStock, loadOnRigs, loadUsage, type Ix, type LowData, type Lrow, type Pack, type Prow, type Pu, type Status, type Urow, type Well } from "./usageData";
import { ContainerIcon } from "./containers";
import { RowThumb } from "./Thumb";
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

const LABEL: Record<Status, string> = { order: "Order now", soon: "Order soon", ok: "Healthy", over: "Overstock", unstocked: "Not stocked in Xpress", idle: "No usage" };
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
function Panel({ row, pu }: { row: Urow; pu: Pu }) {
  const { months, partial, historyStart } = pu; const lastI = months.length - 1;
  return <div className="pu-panel">
    <div className="pu-detail-head"><ContainerIcon type={row.container} />
      <div><h2>{row.name} <span className="ix-pack">{row.pack}</span></h2><p>{row.uniquem ? <span className="pu-badge">Uniquem</span> : null} {row.uniquemLabel && row.uniquemLabel !== row.name ? row.uniquemLabel : "Past 12 months of daily-report usage"}</p></div>
      <Pill status={row.status} /></div>
    <div className="pu-stats">
      <section><span>On hand</span><b>{qty(row.onHand)}</b><small>Warehouses + active wells</small></section>
      <section><span>Next 30 days</span><b>{qty(row.forecast30)}</b><small>Forecast use</small></section>
      <section><span>Next 60 days</span><b>{qty(row.forecast60)}</b><small>Forecast use</small></section>
      <section className={"cv " + row.status}><span>Days of cover</span><b>{cover(row.days)}</b><small>{LABEL[row.status]}</small></section>
      <section><span>12-month total</span><b>{qty(row.total)}</b><small>Average {qty(row.average)} / month</small></section>
    </div>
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
    <p className="ib-foot">{pu.method} On hand is the Inventory Xpress count as of {day(pu.stockDate)}.</p>
  </div>;
}
function UsageTable({ pu, rows, sort, onSort, openKey, toggle, caption }: { pu: Pu; rows: Urow[]; sort: { key: SK; dir: "asc" | "desc" }; onSort: (k: SK) => void; openKey: string; toggle: (k: string) => void; caption?: string }) {
  return <div className="ib-card ib-tablecard"><div className="ib-scroll"><table className="ib-table pu-table">
    <thead><tr><SortTh label="Product" k="name" sort={sort} onSort={onSort} /><SortTh label="12-month use" k="total" sort={sort} onSort={onSort} cls="n" /><SortTh label="On hand" k="onHand" sort={sort} onSort={onSort} cls="n" /><SortTh label="Next 30 days" k="forecast30" sort={sort} onSort={onSort} cls="n pu-opt" /><SortTh label="Cover" k="days" sort={sort} onSort={onSort} cls="n" /><SortTh label="Status" k="status" sort={sort} onSort={onSort} /></tr></thead>
    <tbody>{rows.map((row) => { const open = openKey === row.key; return <Fragment key={row.key}>
      <tr className={"ib-rowbtn" + (open ? " is-open" : "")}>
        <td data-label="Product"><button type="button" className="pu-name" aria-expanded={open} onClick={() => toggle(row.key)}>{open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}<RowThumb name={row.name} pack={row.pack} /><span className="pu-title">{row.name} <span className="ix-pack">{row.pack}</span></span>{row.uniquem && <span className="pu-badge">Uniquem</span>}</button></td>
        <td className="n strong" data-label="12-month use">{qty(row.total)}</td><td className="n strong" data-label="On hand">{qty(row.onHand)}</td><td className="n pu-opt" data-label="Next 30 days">{qty(row.forecast30)}</td><td className="n" data-label="Cover">{cover(row.days)}</td><td data-label="Status"><Pill status={row.status} /></td></tr>
      {open && <tr className="pu-expand"><td colSpan={6}><Panel row={row} pu={pu} /></td></tr>}</Fragment>; })}</tbody></table></div>{caption && <p className="ib-foot pu-cap">{caption}</p>}</div>;
}
const WSTAT: Record<string, string> = { out: "Out of stock", low: "Under 1 month", soon: "1 to 2 months", ok: "OK", high: "Over 6 months", idle: "No pulls" };
const WRANK: Record<string, number> = { out: 0, low: 1, soon: 2, ok: 3, high: 4, idle: 5 };

function LowStockView({ low, sp, set }: { low: LowData; sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) {
  const wh = sp.get("wh") || "all"; const st = sp.get("st") || "attention"; const q = sp.get("q") || ""; const all = sp.get("all") === "1";
  const hideZero = sp.get("z") === "1"; const sort = readSort(sp);
  const onSort = (k: string, kind: SortKind) => set(k ? nextSort(sort, k, kind) : { sort: null, dir: null });
  const rows: Lrow[] = useMemo(() => [...low.rows, ...low.mim.rows].filter((r) => r.status !== "idle"), [low]);
  const whs = [...low.warehouses.filter((w) => rows.some((r) => r.wh === w.code)), { code: "MIM", name: "MIM (PR Premium)" }];
  const byWh = rows.filter((r) => wh === "all" || r.wh === wh);
  const bad = (r: Lrow) => ["out", "low", "soon"].includes(r.status);
  const inFilter = byWh.filter((r) => (st === "attention" ? bad(r) : st === "all" ? true : r.status === st));
  const zeros = inFilter.filter((r) => isZeroStock(r.inStock)).length;
  const found = searchRows(inFilter.filter((r) => !hideZero || !isZeroStock(r.inStock)), q, (r) => [r.name, r.name + " " + r.pack]);
  const list = sort ? sortRows(found, sort, {
    wh: ["text", (r) => (r.wh === "MIM" ? "MIM" : warehouseLabel(r.wh, low.warehouses.find((w) => w.code === r.wh)?.name))], product: ["text", (r) => r.name], inStock: ["num", (r) => r.inStock],
    pulled: ["num", (r) => (r.wh === "MIM" ? r.last6 : r.pulled6) ?? null], perMonth: ["num", (r) => r.perMonth], cover: ["num", (r) => r.cover], status: ["num", (r) => WRANK[r.status]],
  }, (a, b) => compareProductName(a.name, b.name)) : q.trim() ? found : found.slice().sort((a, b) => WRANK[a.status] - WRANK[b.status] || (a.cover ?? 99) - (b.cover ?? 99) || compareProductName(a.name, b.name));
  const shown = all ? list : list.slice(0, 25);
  const cnt = (s: string) => byWh.filter((r) => (s === "attention" ? bad(r) : s === "all" ? true : r.status === s)).length;
  return <>
    <div className="ix-asof"><div><b>Low and high stock by warehouse</b> · stock as of {day(low.stockDate)} · pulls are Xpress delivery tickets since {day(low.from6)} (last 6 months) less credits</div><div>MIM has no tickets yet, so it is measured against company-wide usage</div></div>
    <div className="ib-chips" role="group" aria-label="Warehouse">
      <button type="button" className={"ib-chip" + (wh === "all" ? " on" : "")} onClick={() => set({ wh: null, all: null })}>All warehouses<b>{rows.filter(bad).length}</b></button>
      {whs.map((w) => <button key={w.code} type="button" className={"ib-chip" + (wh === w.code ? " on" : "")} title={warehouseLabel(w.code, w.name)} onClick={() => set({ wh: w.code, all: null })}>{w.code}<b>{rows.filter((r) => r.wh === w.code && bad(r)).length}</b></button>)}
    </div>
    <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null, all: null })} placeholder="Search product" />
      <div className="ib-chips" role="group" aria-label="Status">
        <ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1", all: null })} />
        {([["attention", "Needs attention"], ["out", "Out of stock"], ["low", "Under 1 month"], ["soon", "1 to 2 months"], ["high", "Over 6 months"], ["all", "Everything"]] as const).map(([id, label]) => <button key={id} type="button" className={"ib-chip" + (id === "out" || id === "low" ? " warn" : "") + (st === id ? " on" : "")} onClick={() => set({ st: id === "attention" ? null : id, all: null })}>{label}<b>{cnt(id)}</b></button>)}
      </div></div>
    <MobileSort cols={[["wh", "Warehouse"], ["product", "Product"], ["inStock", "In stock", "num"], ["pulled", "Pulled, 6 mo", "num"], ["perMonth", "Per month", "num"], ["cover", "Months left", "num"], ["status", "Status", "num"]]} sort={sort} onSort={onSort} />
    <div className="ib-card ib-tablecard"><div className="ib-scroll"><table className="ib-table pu-table ls-table">
      <thead><tr><ColTh label="Warehouse" k="wh" sort={sort} onSort={onSort} /><ColTh label="Product" k="product" sort={sort} onSort={onSort} /><ColTh label="In stock" k="inStock" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Pulled, 6 mo" k="pulled" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Per month" k="perMonth" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Months left" k="cover" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Status" k="status" kind="num" sort={sort} onSort={onSort} /></tr></thead>
      <tbody>{shown.map((r) => <tr key={r.wh + r.key}>
        <td data-label="Warehouse"><b>{r.wh}</b>{r.wh !== "MIM" && <small>{warehouseLabel(r.wh, low.warehouses.find((w) => w.code === r.wh)?.name)}</small>}</td>
        <td data-label="Product"><span className="pu-name plain"><RowThumb name={r.name} pack={r.pack} /><span className="pu-title">{r.name} <span className="ix-pack">{r.pack}</span></span>{r.uniquem && <span className="pu-badge">Uniquem</span>}</span></td>
        <td className={"n strong " + neg(r.inStock)} data-label="In stock">{qty(r.inStock)}</td>
        <td className="n" data-label="Pulled, 6 mo">{r.wh === "MIM" ? <>{qty(r.last6 || 0)}<small>company usage</small></> : qty(r.pulled6 || 0)}</td>
        <td className="n" data-label="Per month">{qty(r.perMonth)}</td>
        <td className="n" data-label="Months left">{r.cover == null ? "—" : r.cover.toLocaleString("en-US", { maximumFractionDigits: 1 })}</td>
        <td data-label="Status"><span className={"pu-status w-" + r.status}>{WSTAT[r.status]}</span></td></tr>)}</tbody></table></div>
      {!list.length && <p className="ib-empty">Nothing to flag here.</p>}
      {list.length > 25 && <div className="ib-pager"><span>Showing {all ? nf(list.length) : 25} of {nf(list.length)}</span><span className="ib-pgbtns"><button type="button" onClick={() => set({ all: all ? null : "1" })}>{all ? "Show the first 25" : "Show all"}</button></span></div>}
    </div>
    <p className="ib-foot">Months left = in stock ÷ average monthly pull. Under 1 month is red, 1 to 2 months amber, over 6 months is flagged as high. No prices are shown.</p>
  </>;
}

function UsageList({ pu, sp, set }: { pu: Pu; sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) {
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
  const order = (list: Urow[]) => { const f = searchRows(list.filter(keep), q, (r) => [r.name, r.name + " " + r.pack]); return needle && !chosen ? f : f.sort((a, b) => cmp(a, b, sort.key, sort.dir)); };
  const rows = order(units); const litreRows = order(litres);
  const c = (s: Status) => units.filter((r) => r.status === s).length;
  const lastM = pu.months[pu.months.length - 1]; const partial = pu.partial ? mon(lastM) + " is partial" : "The latest month is complete";
    return <>
      <div className="ix-asof"><div><b>Updated {stamp(pu.generatedAt)}</b> · past 12 months · {partial} · {nf(pu.summary.reports)} daily reports · {nf(pu.summary.wells)} wells</div><div>Units only · litres are listed below</div></div>
      <div className="pu-cards">
        <section className="pu-card order"><span>Order now</span><b>{c("order")}</b><small>Under 30 days of cover</small></section>
        <section className="pu-card soon"><span>Order soon</span><b>{c("soon")}</b><small>30 to 59 days of cover</small></section>
        <section className="pu-card ok"><span>Healthy</span><b>{c("ok")}</b><small>60 to 180 days of cover</small></section>
        <section className="pu-card over"><span>Overstock</span><b>{c("over")}</b><small>More than 6 months on hand</small></section>
        <section className="pu-card unstocked"><span>Not stocked</span><b>{c("unstocked")}</b><small>Usage, nothing in Xpress</small></section>
      </div>
      <div className="ix-bar"><div><h2>By product</h2><p>Usage is what the mud men entered as used in the daily reports. On hand is the Xpress count, warehouses plus active wells, and only drives the warnings. Click a product to open its chart here.</p></div></div>
      <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null })} placeholder="Search product" /></div>
      <div className="ib-chips" role="group" aria-label="Filter products">
        {([["all", "All", units.length], ["order", "Order now", c("order")], ["soon", "Order soon", c("soon")], ["ok", "Healthy", c("ok")], ["over", "Overstock", c("over")], ["unstocked", "Not stocked in Xpress", c("unstocked")], ["idle", "No usage", c("idle")]] as const).map(([id, label, n]) => <button key={id} type="button" className={"ib-chip" + (id === "order" ? " warn" : "") + (chip === id ? " on" : "")} aria-pressed={chip === id} onClick={() => set({ chip: id === "all" ? null : id })}>{label}<b>{n}</b></button>)}
        <button type="button" className={"ib-chip pu-uniq" + (uq ? " on" : "")} aria-pressed={uq} onClick={() => set({ uniq: uq ? null : "1" })}>Uniquem only<b>{units.filter((r) => r.uniquem).length}</b></button>
        <ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1" })} />
      </div>
      <MobileSort cols={[["name", "Product"], ["total", "12-month use", "num"], ["onHand", "On hand", "num"], ["forecast30", "Next 30 days", "num"], ["days", "Cover", "num"], ["status", "Status"]]} sort={chosen} onSort={mobileSort} />
      <UsageTable pu={pu} rows={rows} sort={sort} onSort={onSort} openKey={open} toggle={toggle} caption={partial + ". No prices are shown."} />
      {!rows.length && <p className="ib-foot">No products match.</p>}
      {litreRows.length > 0 && <section className="ix-litre"><h2>Litre products (not in the unit counts)</h2><p>Pack 1 L stays on its own lines. These litres are not added to the counts above.</p>
        <UsageTable pu={pu} rows={litreRows} sort={sort} onSort={onSort} openKey={open} toggle={toggle} caption="Litres follow the same forecast as packs." /></section>}
  </>;
}

export function UsagePage() {
  const [sp, set] = useParam();
  const view = sp.get("view") === "low" ? "low" : "list";
  const { data: loaded, error, retry } = useLoad(loadUsage);
  useRestoreScroll(view === "list" && !!loaded);
  const lowCount = loaded?.meta.attention;
  return <Frame>
    <MainTabs on="usage" />
    <div className="ib-sub" role="tablist" aria-label="Product Usage">
      <Link role="tab" aria-selected={view === "list"} to="/inventory-bot/usage" className={view === "list" ? "on" : ""}>By product</Link>
      <Link role="tab" aria-selected={view === "low"} to="/inventory-bot/usage?view=low" className={view === "low" ? "on" : ""}>Low stock by warehouse{lowCount != null && <b>{nf(lowCount)}</b>}</Link>
    </div>
    {view === "low" ? <LowStock sp={sp} set={set} /> : error ? <Failed error={error} retry={retry} /> : !loaded ? <BrandLoader label="Loading product usage…" /> : <UsageList pu={loaded.data} sp={sp} set={set} />}
  </Frame>;
}

function LowStock({ sp, set }: { sp: URLSearchParams; set: (p: Record<string, string | null>, push?: boolean) => void }) {
  const { data, error, retry } = useLoad(loadLowStock);
  useRestoreScroll(!!data);
  if (error) return <Failed error={error} retry={retry} />;
  if (!data) return <BrandLoader label="Loading low stock…" />;
  return <LowStockView low={data.data} sp={sp} set={set} />;
}

/* ================= On Rigs ================= */
const Svg = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const WarehouseIcon = () => <Svg><path d="M3 21V8l9-5 9 5v13" /><path d="M7 21v-8h10v8" /><path d="M7 17h10" /></Svg>;
const DerrickIcon = () => <Svg><path d="M12 2 7 22" /><path d="M12 2l5 20" /><path d="M8.6 15h6.8" /><path d="M9.8 10h4.4" /><path d="M4 22h16" /></Svg>;
const StackIcon = () => <Svg><path d="m12 2 9 5-9 5-9-5 9-5z" /><path d="m3 12 9 5 9-5" /><path d="m3 17 9 5 9-5" /></Svg>;
const TruckIcon = () => <Svg><path d="M3 6h11v10H3z" /><path d="M14 9h4l3 3v4h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></Svg>;
type RK = "name" | "warehouses" | "wells" | "total" | "committed" | "available";

function RigsTabs({ on, groups }: { on: "count" | "rigs"; groups?: number }) {
  const rigsTab = useDetailLink();
  return <div className="ib-sub" role="tablist" aria-label="On Rigs">
    <Link role="tab" aria-selected={on === "count"} to="/inventory-bot/rigs" className={on === "count" ? "on" : ""}>Inventory count</Link>
    <Link role="tab" aria-selected={on === "rigs"} to="/inventory-bot/rigs/list" state={on === "count" ? rigsTab.state : undefined} onClick={on === "count" ? rigsTab.onClick : undefined} className={on === "rigs" ? "on" : ""}>Rigs{groups != null && <b>{groups}</b>}</Link>
  </div>;
}
function ProductRows({ row, open, wellsOpen, showCommitted, onToggle, onWells }: { row: Pack; open: boolean; wellsOpen: boolean; showCommitted: boolean; onToggle: () => void; onWells: () => void }) {
  const wells = wellsOpen ? row.byWell : row.byWell.slice(0, 5);
  return <>
    <tr className={"ib-rowbtn" + (open ? " is-open" : "")}>
      <td data-label="Product"><button type="button" className="pu-name" aria-expanded={open} onClick={onToggle}>{open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}<RowThumb name={row.name} pack={row.pack} /><span className="pu-title">{row.name} <span className="ix-pack">{row.pack}</span></span></button></td>
      <td className={"n strong " + neg(row.warehouses)} data-label="Warehouses">{qty(row.warehouses)}</td>
      {showCommitted && <td className="n" data-label="Committed">{qty(row.committed)}</td>}{showCommitted && <td className={"n " + neg(row.available)} data-label="Available">{qty(row.available)}</td>}
      <td className="n strong" data-label="Active wells">{qty(row.wells)}</td><td className={"n strong tot " + neg(row.total)} data-label="Total">{qty(row.total)}</td></tr>
    {open && <tr className="ix-detail"><td colSpan={showCommitted ? 6 : 4}><div className="ix-split">
      <div><h4><WarehouseIcon /> In Xpress warehouses · <span className={neg(row.warehouses)}>{qty(row.warehouses)}</span></h4>
        {row.byWarehouse.map((h) => { const v = h.signedInStock ?? h.units; return <div key={h.code} className="ix-li"><span>{warehouseLabel(h.code)}</span><b className={v < 0 ? "ix-neg" : ""}>{qty(v)}</b></div>; })}
        {!row.byWarehouse.length && <div className="ix-li"><span className="m">None in stock</span><span className="m">0</span></div>}
        <div className="ix-li"><span className="m">Committed to orders (still in the warehouse)</span><span className="m">{qty(row.committed)}</span></div>
        <div className="ix-li"><span className="m">On the way in (not counted)</span><span className="m">{qty(row.inTransit)}</span></div>
        {row.xpressNames.length > 0 && <div className="ix-li"><span className="m">Xpress name</span><span className="m">{row.xpressNames.join(", ")}</span></div>}</div>
      <div><h4><DerrickIcon /> At active wells · {qty(row.wells)} on {row.byWell.length} {row.byWell.length === 1 ? "rig" : "rigs"}</h4>
        {wells.map((w) => <div key={w.id} className="ix-li"><span className="wl">{w.name} {w.rig && <span className="m">· rig {w.rig}</span>}</span><b>{qty(w.units)}</b></div>)}
        {!row.byWell.length && <div className="ix-li"><span className="m">None at active wells</span><span className="m">0</span></div>}
        {row.byWell.length > 5 && <button className="ix-more" type="button" onClick={onWells}>{wellsOpen ? "Show the first 5" : "Show all " + row.byWell.length + " rigs"}</button>}</div>
    </div></td></tr>}
  </>;
}
function PackTable({ rows, showCommitted, sort, onSort, openKey, toggle, litre }: { rows: Pack[]; showCommitted: boolean; sort: { key: RK; dir: "asc" | "desc" }; onSort: (k: RK) => void; openKey: string; toggle: (k: string) => void; litre?: boolean }) {
  const [wo, setWo] = useState<Record<string, boolean>>({});
  const th = (label: string, k: RK, icon?: ReactNode) => { const on = sort.key === k; return <th key={k} className={k === "name" ? "" : "n"} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}><button type="button" onClick={() => onSort(k)}>{icon}{label}{on && <span className="ix-sort-arrow">{sort.dir === "asc" ? "↑" : "↓"}</span>}</button></th>; };
  return <div className="ib-card ib-tablecard"><div className="ib-scroll"><table className="ib-table pu-table"><thead><tr>{th("Product", "name")}{th("Warehouses", "warehouses", <WarehouseIcon />)}{showCommitted && th("Committed", "committed")}{showCommitted && th("Available", "available")}{th("Active wells", "wells", <DerrickIcon />)}{th(litre ? "Litres" : "Total", "total", <StackIcon />)}</tr></thead>
    <tbody>{rows.map((r) => <ProductRows key={r.key} row={r} open={openKey === r.key} showCommitted={showCommitted} wellsOpen={Boolean(wo[r.key])} onToggle={() => toggle(r.key)} onWells={() => setWo((v) => ({ ...v, [r.key]: !v[r.key] }))} />)}</tbody></table></div></div>;
}
function CountView({ ix }: { ix: Ix }) {
  const [sp, set] = useParam();
  const q = sp.get("q") || ""; const chip = sp.get("chip") || "all"; const open = sp.get("open") || ""; const all = sp.get("all") === "1"; const names = sp.get("names") === "1";
  const rigsLink = useDetailLink();
  const chosen = readSort(sp); const hideZero = sp.get("z") === "1";
  const sort = { key: (chosen?.key || "name") as RK, dir: (chosen?.dir || "asc") as "asc" | "desc" };
  const onSort = (k: RK) => { const d = sort.key !== k ? (k === "name" ? "asc" : "desc") : sort.dir === "asc" ? "desc" : "asc"; set({ sort: k, dir: d }); };
  const mobileSort = (k: string, kind: SortKind) => set(k ? nextSort(chosen, k, kind) : { sort: null, dir: null });
  const units = ix.products.filter((r) => !r.litre), litres = ix.products.filter((r) => r.litre);
  const inWh = (r: Pack) => r.byWarehouse.length > 0; const needle = q.trim();
  const inChip = (r: Pack) => { if (chip === "both") return inWh(r) && r.wells > 0; if (chip === "warehouses") return inWh(r); if (chip === "wells") return r.wells > 0 && !inWh(r); return true; };
  const zeros = units.filter((r) => inChip(r) && isZeroStock(r.total)).length;
  const filtered = searchRows(units.filter((r) => inChip(r) && (!hideZero || !isZeroStock(r.total))), q, (r) => [r.name, r.name + " " + r.pack, ...r.xpressNames]);
  const bySort = (a: Pack, b: Pack) => { const s = sort.dir === "asc" ? 1 : -1; const byName = compareProductName(a.name, b.name, a.pack, b.pack); if (sort.key === "name") return byName * s; const d = (a[sort.key] || 0) - (b[sort.key] || 0); return d !== 0 ? d * s : byName; };
  const ordered = needle && !chosen ? filtered : filtered.slice().sort(bySort);
  const shown = all || needle || chosen ? ordered : ordered.slice(0, 12);
  const litreRows = searchRows(litres.filter((r) => !hideZero || !isZeroStock(r.total)), q, (r) => [r.name, r.name + " " + r.pack, ...r.xpressNames]);
  const { warehouses: wh, wells, total } = ix.summary;
  const both = units.filter((r) => inWh(r) && r.wells > 0).length, onlyWh = units.filter(inWh).length, onlyW = units.filter((r) => r.wells > 0 && !inWh(r)).length;
  const toggle = (k: string) => { const opening = open !== k; if (opening) rememberScroll(); set({ open: opening ? k : null }, opening); };
  const clock = (v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { timeZone: "America/Edmonton", hour: "numeric", minute: "2-digit" }); };
  return <>
    <div className="ix-asof"><div>Chemical inventory count as of <b>{day(ix.stockDate)}</b>{clock(ix.stockAsOf) ? <> · Xpress stock {clock(ix.stockAsOf)} MT</> : null} · rigs counted from the main wells, {day(ix.computedAt)}</div><div>Units = packs (sacks, pails, drums, totes)</div></div>
    <div className="ix-cards">
      <section className="ix-card c1"><div className="ix-hd"><span className="ix-bub"><WarehouseIcon /></span> Xpress warehouses</div>
        <div className="ix-big"><span className={neg(wh.units)}>{qty(wh.units)}</span><span> units</span></div><div className="ix-sub">In stock · {wh.productCount} products · {wh.warehouseCount} warehouses</div>
        <div className="ix-kv"><div>In stock<b>{qty(wh.units)}</b></div><div>Committed<b>{qty(wh.committed)}</b></div><div>Available<b>{qty(wh.available)}</b></div></div>
        <div className="ix-transit"><TruckIcon /><div>On the way in (In Transit): <b>{qty(wh.inTransit)} units</b> · not counted until it arrives</div></div></section>
      <section className="ix-card c2"><Link className="ix-go" to="/inventory-bot/rigs/list" {...rigsLink}>Rigs <ChevronRight size={14} aria-hidden="true" /></Link><div className="ix-hd"><span className="ix-bub"><DerrickIcon /></span> Active wells</div>
        <div className="ix-big">{qty(wells.units)}<span> units</span></div><div className="ix-sub">Sent to location, used or not · {wells.productCount} products</div>
        <div className="ix-kv"><div>Rig groups<b>{wells.groups}</b></div><div>Active / paused<b>{wells.active} / {wells.paused}</b></div><div>Likely finished<b>{wells.finished}</b></div></div>
        <div className="ix-transit warn"><Info size={16} aria-hidden="true" /><div>{wells.finished} older wells look finished (rig moved on). Their deliveries stay in the rig group count.</div></div></section>
      <section className="ix-card c3"><div className="ix-hd"><span className="ix-bub"><StackIcon /></span> Total chemical inventory</div>
        <div className="ix-big"><span className={neg(total.units)}>{qty(total.units)}</span><span> units</span></div><div className="ix-sub">Warehouses + active wells · {total.productCount} products</div>
        <div className="ix-eq"><span>{qty(wh.units)} in warehouses</span>+<span>{qty(wells.units)} at wells</span></div>
        <p className="ib-foot">Each product is counted per pack size. 40 kg Barite and 25 kg Barite stay separate. 18 L pails count as 19 L.</p></section>
    </div>
    <p className="ix-note"><Info size={15} aria-hidden="true" /><span>Counted at a well = Xpress deliveries to that rig’s active wells + transfers in from outside the rig − returns to Xpress − transfers out to other rigs. Usage is not subtracted. Transfers between wells on the same rig cancel. A product line below zero is shown as zero. A warehouse below zero is listed in red and is subtracted from the warehouse total.</span></p>
    <div className="ix-bar"><div><h2>By product</h2><p>Units in each product’s pack size. Click a column title to sort.</p></div></div>
    <div className="ib-tools"><SearchBox value={q} onChange={(v) => set({ q: v || null })} placeholder="Search product" /></div>
    <div className="ib-chips" role="group" aria-label="Filter products">
      {([["all", "All", units.length], ["both", "In Warehouse & Wells", both], ["warehouses", "Only in warehouses", onlyWh], ["wells", "Only at wells", onlyW]] as const).map(([id, label, n]) => <button key={id} type="button" className={"ib-chip" + (chip === id ? " on" : "")} aria-pressed={chip === id} onClick={() => set({ chip: id === "all" ? null : id, sort: null, dir: null })}>{label}<b>{n}</b></button>)}
      <ZeroChip on={hideZero} count={zeros} onToggle={() => set({ z: hideZero ? null : "1" })} /></div>
    <MobileSort cols={[["name", "Product"], ["warehouses", "Warehouses", "num"], ["wells", "Active wells", "num"], ["total", "Total", "num"]]} sort={chosen} onSort={mobileSort} />
    <PackTable rows={shown} showCommitted={chip === "warehouses"} sort={sort} onSort={onSort} openKey={open} toggle={toggle} />
    {filtered.length > 12 && !needle && !chosen && <button className="ix-more" type="button" onClick={() => set({ all: all ? null : "1" })}>{all ? "Show the first 12" : "Showing 12 of " + filtered.length + " · Show all"}</button>}
    {litres.length > 0 && <section className="ix-litre"><h2>Litre products (not in unit total)</h2><p>Pack 1 L stays on its own lines. These litres are not added to the unit headlines above.</p>
      <PackTable rows={needle && !chosen ? litreRows : litreRows.slice().sort(bySort)} showCommitted={false} sort={sort} onSort={onSort} openKey={open} toggle={toggle} litre /></section>}
    <div className="ix-quiet"><button type="button" aria-expanded={names} onClick={() => set({ names: names ? null : "1" })}>{ix.unlinked.length} Xpress names not linked to an app product <span>· they show as their own rows, so the same product can appear twice until linked</span></button><span>{names ? "Hide" : "Review"}</span></div>
    {names && <div className="ix-names">{ix.unlinked.slice().sort((a, b) => compareProductName(a.name, b.name, a.pack, b.pack)).map((r) => <div key={r.name + r.pack}><span>{r.name}</span><b className={neg(r.units)}>{qty(r.units)}</b></div>)}</div>}
  </>;
}
/** Clickable header for the rig list grid (divs, not a table). */
function HeadBtn({ label, k, kind = "text", sort, onSort, cls = "" }: { label: string; k: string; kind?: SortKind; sort: SortState; onSort: (k: string, kind: SortKind) => void; cls?: string }) {
  const on = sort?.key === k;
  return <span className={cls} aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}><button type="button" className="ib-sortbtn" onClick={() => onSort(k, kind)}>{label}{on && <span className="ix-sort-arrow" aria-hidden="true">{sort!.dir === "asc" ? "↑" : "↓"}</span>}</button></span>;
}
/** Products of one open rig, with sortable headers (kept while the page is open). */
function RigProducts({ lst, hasLeft }: { lst: Prow[]; hasLeft: boolean }) {
  const [sort, setSort] = useState<SortState>(null);
  const onSort = (k: string, kind: SortKind) => { if (!k) { setSort(null); return; } const n = nextSort(sort, k, kind); setSort({ key: n.sort, dir: n.dir }); };
  const rows = sort ? sortRows(lst, sort, { name: ["text", (p) => p.name], delivered: ["num", (p) => p.delivered], tin: ["num", (p) => p.transferredIn], returned: ["num", (p) => p.returned], movedOut: ["num", (p) => p.movedOut], counted: ["num", (p) => p.counted], left: ["num", (p) => p.left] }, (a, b) => compareProductName(a.name, b.name, a.pack, b.pack)) : lst;
  return <div className="ib-scroll"><table className="ib-table pu-table rg-table"><thead><tr><ColTh label="Product" k="name" sort={sort} onSort={onSort} /><ColTh label="Delivered" k="delivered" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Transferred in" k="tin" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Returned" k="returned" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Moved out" k="movedOut" kind="num" cls="n" sort={sort} onSort={onSort} /><ColTh label="Counted" k="counted" kind="num" cls="n" sort={sort} onSort={onSort} />{hasLeft && <ColTh label="Left on last report" k="left" kind="num" cls="n" sort={sort} onSort={onSort} />}</tr></thead>
    <tbody>{rows.map((p) => <tr key={p.key}><td data-label="Product"><span className="pu-name plain"><RowThumb name={p.name} pack={p.pack} /><span className="pu-title">{p.name} <span className="ix-pack">{p.pack}</span></span></span></td><td className="n" data-label="Delivered">{qty(p.delivered)}</td><td className={"n " + (p.transferredIn ? "" : "m0")} data-label="Transferred in">{qty(p.transferredIn)}</td><td className={"n " + (p.returned ? "" : "m0")} data-label="Returned">{qty(p.returned)}</td><td className={"n " + (p.movedOut ? "" : "m0")} data-label="Moved out">{qty(p.movedOut)}</td><td className="n strong tot" data-label="Counted">{qty(p.counted)}</td>{hasLeft && <td className="n m0" data-label="Left on last report">{p.left == null ? "—" : qty(p.left)}</td>}</tr>)}</tbody></table></div>;
}
function RigsView({ ix }: { ix: Ix }) {
  const [sp, set] = useParam(); const w = ix.summary.wells;
  const { to: countBack, onBack: onCountBack } = useBackTo("/inventory-bot/rigs", false);
  const q = sp.get("q") || ""; const chip = sp.get("chip") || "all"; const open = sp.get("rig") || ""; const all = sp.get("all") === "1"; const left = sp.get("finished") === "1"; const po = sp.get("products") === "1";
  const sort = readSort(sp);
  const onSort = (k: string, kind: SortKind) => set(k ? nextSort(sort, k, kind) : { sort: null, dir: null });
  const counted = ix.wells.filter((x) => x.role === "current"), finished = ix.wells.filter((x) => x.role === "finished");
  const needle = q.trim();
  const words = q.split(/\s+/).map(normSearch).filter(Boolean);
  const matches = (x: Well) => { if (!words.length) return true; const hay = normSearch(x.name + " " + x.rig + " " + x.operator); return words.every((wd) => hay.includes(wd)) || matchScore(q, [x.name, x.rig, x.operator]) != null; };
  const found = counted.filter((x) => !(chip === "active" && x.paused) && !(chip === "paused" && !x.paused) && matches(x));
  const filtered = sortRows(found, sort, { well: ["text", (x) => x.name], status: ["text", (x) => (x.paused ? "Paused" : "Active")], sentIn: ["num", (x) => x.sentIn], products: ["num", (x) => x.productCount], counted: ["num", (x) => x.counted] }, (a, b) => compareProductName(a.name, b.name));
  const shown = all || needle || sort ? filtered : filtered.slice(0, 8);
  return <>
    <div className="ix-asof"><div><b>Active wells</b> · {w.groups} rig groups ({w.active} active, {w.paused} paused) · {w.finished} likely finished, included in the rig count · test and completed wells not shown</div><Link to={countBack} onClick={onCountBack}>← Back to all</Link></div>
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
      {shown.map((x) => { const isOpen = open === x.id; const unit = x.products.filter((p) => !p.litre).sort((a, b) => compareProductName(a.name, b.name, a.pack, b.pack)); const lst = po ? unit : unit.slice(0, 8); const hasLeft = unit.some((p) => p.left != null);
        return <Fragment key={x.id}>
          <button type="button" className={"ix-wrow" + (isOpen ? " open" : "")} aria-expanded={isOpen} onClick={() => { if (!isOpen) rememberScroll(); set({ rig: isOpen ? null : x.id, products: null }, !isOpen); }}>
            {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            <span className="ix-wn">{x.name}<small>{[x.rig && "Rig " + x.rig, x.operator, x.lastReport ? "last report " + day(x.lastReport) : "no report yet", x.alongside.length ? "also " + x.alongside.join(", ") : ""].filter(Boolean).join(" · ")}</small></span>
            <span><i className={x.paused ? "paused" : "active"}>{x.paused ? "Paused" : "Active"}</i></span>
            <span className="num">{qty(x.sentIn)}<small>sent in</small></span><span className="num">{x.productCount}<small>products</small></span><span className="num strong">{qty(x.counted)}<small>counted</small></span></button>
          {isOpen && <div className="ix-well-detail">{x.noReports && !unit.length ? <p>No copied reports yet. Nothing is counted on this rig until a report arrives.</p> : <RigProducts lst={lst} hasLeft={hasLeft} />}
            {unit.length > 8 && <button className="ix-more" type="button" onClick={() => set({ products: po ? null : "1" })}>{po ? "Show the first 8" : "All " + unit.length + " products"}</button>}
            <p className="ix-note">These figures are the whole rig group. Transfers between its wells are not listed as transferred in or moved out.</p></div>}
        </Fragment>; })}
    </div>
    {filtered.length > 8 && !needle && !sort && <button className="ix-more" type="button" onClick={() => set({ all: all ? null : "1" })}>{all ? "Show the first 8" : "Showing 8 of " + filtered.length}</button>}
    {w.noReports > 0 && <p className="ix-note">{w.noReports} active {w.noReports === 1 ? "well has" : "wells have"} no reports yet.</p>}
    <div className="ix-quiet warn"><button type="button" aria-expanded={left} onClick={() => set({ finished: left ? null : "1" })}>Likely finished, status still active <span>· {finished.length} wells · included in the rig group count</span></button><span>{left ? "Hide" : "Show"}</span></div>
    {left && <div className="ix-left">{finished.map((x) => <div key={x.id} className="ix-left-row"><div><b>{x.name}</b><small>{[x.rig && "Rig " + x.rig, x.operator, x.paused ? "Paused" : "Active", x.firstReport && x.lastReport ? "reports " + day(x.firstReport) + " to " + day(x.lastReport) : ""].filter(Boolean).join(" · ")}</small></div><p>{x.reason.replace(/(\d{4}-\d{2}-\d{2})/g, (m) => day(m))}</p><span>Included in {x.includedIn}</span></div>)}{!finished.length && <p className="ix-note">No older wells look finished.</p>}</div>}
  </>;
}
export function OnRigsPage({ view }: { view: "count" | "rigs" }) {
  const { data, error, retry } = useLoad(loadOnRigs);
  const ix = data?.data;
  useRestoreScroll(!!ix);
  return <Frame><MainTabs on="rigs" /><RigsTabs on={view} groups={ix?.summary.wells.groups} />
    {error ? <Failed error={error} retry={retry} /> : !ix ? <BrandLoader label="Loading rigs…" /> : view === "rigs" ? <RigsView ix={ix} /> : <CountView ix={ix} />}
  </Frame>;
}
