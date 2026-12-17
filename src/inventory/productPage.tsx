import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ArrowUpRight, Boxes, Building2, Clock3, FileText, Layers, Receipt } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import { Failed, Frame, MainTabs, useLoad } from "./pages";
import { useBackTo, useDetailLink } from "./navState";
import { fmtDate, loadMimInventory, loadXpressInventory, nf, qty } from "./data";
import { loadInventoryCount, loadUsage, type Urow } from "./usageData";
import { SplitBar, SplitPanel, fmtQty } from "./stockSplit";
import { imageKeyFor, looseName, nameKey, palletFor, productFor, useCatalog } from "./catalog";
import { pickPallet } from "./packaging";
import { PhotoEditor } from "./photoEditor";
import { Thumb, packLabel } from "./Thumb";
import { warehouseLabel } from "./warehouseNames";

const norm = (x: string) => (x || "").toLowerCase().replace(/[^a-z0-9.]/g, "");
/** The pack row a list row belongs to: the row whose Xpress or MIM names include the tapped name (narrowed by pack size when the
 *  name is shared by several packs), else the row with the same pack size, else the only row that pack size fits. */
function fromRow<T extends { key: string; name: string; pack: string; xpressNames?: string[]; mimRows?: { name: string }[] }>(rows: T[], row: string | null, pack: string | null, src: string | null = null): T | undefined {
  if (!row && !pack) return undefined;
  const pk = norm(pack || "");
  const samePack = (r: T) => !!pk && norm(r.pack) === pk;
  if (row) {
    const n = row.trim().toUpperCase();
    const listed = (r: T) => r.name.trim().toUpperCase() === n || (r.xpressNames || []).some((x) => x.trim().toUpperCase() === n) || (r.mimRows || []).some((m) => m.name.trim().toUpperCase() === n);
    // A MIM-only pack can list the Xpress name too (DISPERSE 72L (20L) sits on both 19 L and the MIM 72 L row): prefer the pack Xpress itself lists.
    const xp = rows.filter((r) => (r.xpressNames || []).some((x) => x.trim().toUpperCase() === n));
    const mim = rows.filter((r) => (r.mimRows || []).some((m) => m.name.trim().toUpperCase() === n));
    const named = src === "mim" && mim.length ? mim : xp.length ? xp : rows.filter(listed);
    if (named.length === 1) return named[0];
    const both = named.filter(samePack);
    if (both.length) return both[0];
    if (named.length > 1) return named[0];
  }
  return rows.find(samePack);
}

const STATUS: Record<string, string> = { order: "Order now", soon: "Order soon", ok: "Healthy", over: "Overstock", unstocked: "Not stocked", idle: "No usage" };
const monthLabel = (m: string) => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const city = (code: string, name: string) => warehouseLabel(code, name).split(" – ")[0];

/** Product page: the pallet picture big, every name the product goes by, stock by warehouse, usage, and its latest Xpress tickets. No prices. */
export default function ProductPage() {
  const { id = "" } = useParams();
  const cat = useCatalog();
  const { to: back, onBack } = useBackTo("/inventory-bot/usage", true, true);
  const dl = useDetailLink();
  const xp = useLoad(loadXpressInventory);
  const mim = useLoad(loadMimInventory);
  const use = useLoad(loadUsage);
  const cnt = useLoad(loadInventoryCount);

  const product = cat.byId.get(id);
  const slug = id.startsWith("n-") ? id.slice(2) : "";
  const mine = (name: string) => (product ? productFor(cat, name)?.id === product.id : !!slug && nameKey(name) === slug);
  const xrows = ((xp.data?.rows || []).filter((r) => mine(r.name)).sort((a, b) => b.total - a.total));
  const mrows = ((mim.data?.rows || []).filter((r) => mine(r.name)).sort((a, b) => b.total - a.total));
  const urows = ((use.data?.data.products || []).filter((u) => (product ? (u as Urow & { productId?: string }).productId === product.id : nameKey(u.name) === slug)).sort((a, b) => b.total - a.total));
  const recent = cat.recent[product?.id || id];
  const mytickets = recent?.tickets || [];

  const [sp] = useSearchParams();
  const here = useLocation().state; // keep the remembered origin (ibFrom) when a pack tab replaces the address
  const loading = !cat.ready || !xp.data || !mim.data || !use.data || !cnt.data;
  const title = product?.name || xrows[0]?.name || mrows[0]?.name || urows[0]?.name || sp.get("row") || "Product";
  type Pkg = { key: string; src: "Xpress" | "MIM"; name: string; unit: string; total: number; committed: number; available: number; wh: { code: string; name: string; onHand: number; committed: number; available: number }[] };
  const pkgs: Pkg[] = [
    ...xrows.map((r) => ({ key: "x|" + r.name, src: "Xpress" as const, name: r.name, unit: r.unit, total: r.total, committed: r.committed, available: r.available, wh: r.wh })),
    ...mrows.map((r) => ({ key: "m|" + r.name, src: "MIM" as const, name: r.name, unit: r.pack, total: r.total, committed: r.committed, available: r.available, wh: [] })),
  ];
  /* One row per pack from the shared stock model (Xpress + MIM + Rigs), the same rows Inventory Count and Product Usage show. */
  const crows = (cnt.data?.data.rows || []).filter((c) => (product ? c.productId === product.id || c.key.split("|")[0] === product.id || productFor(cat, c.name)?.id === product.id : nameKey(c.name) === slug || looseName(c.name) === slug)).sort((a, b) => b.total - a.total);
  /* Pack tab: ?pk= (a tab picked on this page), else the list row he tapped (?row= its name, ?pack= its pack size), else the first tab. */
  const sel = crows.find((c) => c.key === sp.get("pk")) || fromRow(crows, sp.get("row"), sp.get("pack"), sp.get("src")) || crows[0];
  const uOnly = !sel ? (urows.find((x) => sp.get("pack") && x.pack.toLowerCase().replace(/[^a-z0-9]/g, "") === sp.get("pack")!.toLowerCase().replace(/[^a-z0-9]/g, "")) || urows[0]) : undefined;
  const heroPick = sel ? palletFor(cat, sel.name, sel.pack) : palletFor(cat, title, uOnly?.pack || product?.unit || xrows[0]?.unit || mrows[0]?.pack || "");
  const variants = [...new Set([...(product?.xpressNames || []), ...(product?.mimNames || []), ...pkgs.map((r) => r.name)])];
  const pkn = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const xp1 = xrows.filter((r) => sel && pkn(r.unit) === pkn(sel.pack)); const xCommitted = xp1.reduce((a, r) => a + r.committed, 0), xAvailable = xp1.reduce((a, r) => a + r.available, 0);
  const u = sel ? (urows.find((x) => pkn(x.pack) === pkn(sel.pack)) || urows[0]) : uOnly;
  return <Frame backTo={back} onBack={onBack} title="Inventory" eyebrow="Mini app · Product">
    <MainTabs title={loading ? "Product" : title} notes={false} />
    {xp.error || mim.error ? <Failed error={xp.error || mim.error} retry={() => { xp.retry(); mim.retry(); }} /> : loading ? <BrandLoader label="Loading product…" /> : !crows.length && !product && !urows.length && !xrows.length && !mrows.length ? <p className="ib-empty">This product is not in the latest stock pulls.</p> : <>
      <section className="ib-card ib-hero">
        <div className="ib-hero-img"><Thumb pick={heroPick} name={title} size="lg" /><p>{heroPick.kind === "icon" ? "Not a chemical, so it shows an icon instead of a pallet." : "Picture of the package type. Not the exact product."}</p>
          {heroPick.kind !== "icon" && (() => { const nm = sel?.name || title; const unit = (sel?.pack || "").trim() ? sel!.pack : product?.unit || ""; return <PhotoEditor photoKey={imageKeyFor(cat, nm)} auto={pickPallet(imageKeyFor(cat, nm), nm, unit)} current={heroPick} />; })()}</div>
        <div className="ib-hero-body">
          <p className="ib-eyebrow">{packLabel(heroPick, sel?.pack || uOnly?.pack || product?.unit || "")}</p>
          
          {sel ? <SplitPanel s={sel} mimNegative={sel.mimNegative} title="Total on hand" note={"Xpress " + fmtQty(sel.xpress) + " + MIM " + fmtQty(sel.mim) + " + Rigs " + fmtQty(sel.rigs) + (xp1.length ? ". Xpress alone: " + fmtQty(xCommitted) + " committed, " + fmtQty(xAvailable) + " available." : ".")} /> : <p className="ib-hint">No stock of this pack in Xpress, MIM or on rigs.</p>}
          {u && <p className="ib-herostatus"><span className={"pu-status " + u.status}>{STATUS[u.status]}</span>{u.days != null && <span>About {nf(Math.round(u.days))} days of cover at current use</span>}</p>}
          {variants.length > 0 && <div className="ib-variants"><h3>Also called</h3><ul>{variants.map((v) => <li key={v}>{v}</li>)}</ul></div>}
        </div>
      </section>

      {crows.length > 1 && <section className="ib-card"><h3 className="ib-h"><Layers size={18} aria-hidden="true" />Packs<small>{crows.length} sizes · each is Xpress + MIM + Rigs</small></h3>
        <ul className="ib-pk">{crows.map((r) => { const pick = palletFor(cat, r.name, r.pack); return <li key={r.key} className={r.key === sel?.key ? "on" : ""}><Link to={"?pk=" + encodeURIComponent(r.key)} replace state={here} aria-current={r.key === sel?.key ? "true" : undefined}><Thumb pick={pick} name={r.name} /><span className="tx"><b>{r.name}</b><small>{packLabel(pick, r.pack)}</small></span><span className="sp-pk"><b className={r.total < 0 ? "ix-neg" : r.total === 0 ? "sp-zero" : ""}>{fmtQty(r.total)}</b><SplitBar s={r} /></span></Link></li>; })}</ul></section>}

      <div className="ib-two">
        <section className="ib-card"><h3 className="ib-h"><Building2 size={18} aria-hidden="true" />Where it is<small>{sel ? fmtQty(sel.total) + " in all" : ""}</small></h3>
          {sel ? <ul className="ib-whs">
            <li className="ib-grp"><span><i className="sp-xpress" />Xpress warehouses</span><b>{fmtQty(sel.xpress)}</b></li>
            {sel.byWarehouse.map((w) => { const v = w.signedInStock ?? w.units; return <li key={w.code}><div className="top"><Link to={"/inventory-bot/count?view=low&wh=" + encodeURIComponent(w.code)} state={dl.state} onClick={dl.onClick}>{warehouseLabel(w.code)}<ArrowUpRight size={14} aria-hidden="true" /></Link><b>{qty(v)}</b></div><i className="ib-bar"><b style={{ width: Math.max(2, (v / Math.max(1, sel.byWarehouse[0]?.signedInStock ?? sel.byWarehouse[0]?.units ?? 1)) * 100) + "%" }} /></i></li>; })}
            <li className="ib-grp"><span><i className="sp-mim" />MIM · PR Premium</span><b>{fmtQty(sel.mim)}</b></li>
            {sel.mimRows.map((m, i) => <li key={"m" + i}><div className="top"><Link to="/inventory-bot/mim" state={dl.state} onClick={dl.onClick}>{m.name}<ArrowUpRight size={14} aria-hidden="true" /></Link><b>{qty(m.qty)}</b></div></li>)}
            <li className="ib-grp"><span><i className="sp-rigs" />On rigs · {sel.wellCount} {sel.wellCount === 1 ? "rig" : "rigs"}</span><b>{fmtQty(sel.rigs)}</b></li>
            {sel.byWell.slice(0, 5).map((w) => <li key={w.id}><div className="top"><Link to="/inventory-bot/rigs" state={dl.state} onClick={dl.onClick}>{w.name}{w.rig ? " · rig " + w.rig : ""}<ArrowUpRight size={14} aria-hidden="true" /></Link><b>{qty(w.units)}</b></div></li>)}
          </ul> : <p className="ib-hint">None in the latest pulls.</p>}
        </section>

        <section className="ib-card"><h3 className="ib-h"><Clock3 size={18} aria-hidden="true" />Usage</h3>
          {u ? <><div className="ib-usage">
            <div><span>Last 12 months</span><b>{qty(u.total)}</b></div><div><span>Per month</span><b>{qty(Math.round(u.average))}</b></div><div><span>Next 30 days</span><b>{qty(Math.round(u.forecast30))}</b></div></div>
            <div className="ib-spark" role="img" aria-label="Monthly use">{u.months.map((m, i) => { const max = Math.max(1, ...u.months.map((x) => x || 0)); return <div key={i} title={monthLabel(use.data!.data.months[i]) + ": " + qty(m)}><i style={{ height: Math.max(3, ((m || 0) / max) * 100) + "%" }} /><span>{monthLabel(use.data!.data.months[i]).slice(0, 3)}</span></div>; })}</div>
            <p className="ib-hint">Months are {use.data!.data.months[0] && monthLabel(use.data!.data.months[0])} to {monthLabel(use.data!.data.months[use.data!.data.months.length - 1])}; the last month is partial.</p>
            <Link className="ib-link" to="/inventory-bot/usage" state={dl.state} onClick={dl.onClick}>Open Product Usage<ArrowUpRight size={14} aria-hidden="true" /></Link></>
            : <p className="ib-hint">No usage is recorded for this product in well reports yet.</p>}
        </section>
      </div>

      <section className="ib-card"><h3 className="ib-h"><Receipt size={18} aria-hidden="true" />Recent Xpress tickets<small>{recent?.total ? nf(recent.total) + " in total" : ""}</small></h3>
        {mytickets.length ? <><ul className="ib-tks">{mytickets.slice(0, 8).map((t) => { const l = t.lines; return <li key={t.id}>
          <Link to={"/inventory-bot/tickets/" + encodeURIComponent(t.id)} state={dl.state} onClick={dl.onClick} className="ib-tno">{t.number}</Link>
          <span className="ib-type">{t.typeLabel}</span>
          <span className="who">{t.customer || "—"}<small>{fmtDate(t.date)} · {city(t.warehouseCode, t.warehouseName)}</small></span>
          <b>{l.map((x) => qty(x.qty) + (x.unit ? " × " + x.unit : "")).join(", ")}</b>{t.hasPdf && <FileText size={16} aria-label="Has a PDF" />}</li>; })}</ul>
          <Link className="ib-link" to={"/inventory-bot/tickets?q=" + encodeURIComponent(title)} state={dl.state} onClick={dl.onClick}>See all tickets for this product<ArrowUpRight size={14} aria-hidden="true" /></Link></>
          : <p className="ib-hint">No Xpress ticket lists this product yet.</p>}
      </section>
      <p className="ib-foot"><Boxes size={14} aria-hidden="true" /> On hand is Xpress ({fmtDate(cnt.data?.data.places?.xpress || cnt.data?.data.stockDate || "")}) + MIM ({fmtDate(cnt.data?.data.places?.mim || "")}) + rigs ({fmtDate(cnt.data?.data.places?.rigs || "")}), the same rows as Inventory Count. Names come from Xpress, MIM and the daily reports. Names come from Xpress, MIM and the app.</p>
    </>}
  </Frame>;
}
