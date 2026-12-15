import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowUpRight, Boxes, Building2, Clock3, FileText, Layers, Receipt } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import { Failed, Frame, MainTabs, useLoad } from "./pages";
import { useBackTo, useDetailLink } from "./navState";
import { fmtDate, loadMimInventory, loadXpressInventory, nf, qty } from "./data";
import { loadUsage, type Urow } from "./usageData";
import { loadProductTickets, nameKey, palletFor, productFor, useCatalog, type MiniTicket } from "./catalog";
import { Thumb, packLabel } from "./Thumb";
import { warehouseLabel } from "./warehouseNames";

const STATUS: Record<string, string> = { order: "Order now", soon: "Order soon", ok: "Healthy", over: "Overstock", unstocked: "Not stocked", idle: "No usage" };
const monthLabel = (m: string) => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const city = (code: string, name: string) => warehouseLabel(code, name).split(" – ")[0];

/** Product page (mockup): the pallet picture big, every name the product goes by, stock by warehouse, usage, and its latest Xpress tickets. No prices. */
export default function ProductPage() {
  const { id = "" } = useParams();
  const cat = useCatalog();
  const { to: back, onBack } = useBackTo("/inventory-bot");
  const dl = useDetailLink();
  const xp = useLoad(loadXpressInventory);
  const mim = useLoad(loadMimInventory);
  const use = useLoad(loadUsage);
  const [tickets, setTickets] = useState<MiniTicket[] | null>(null);
  useEffect(() => { loadProductTickets().then(setTickets); }, []);

  const product = cat.byId.get(id);
  const slug = id.startsWith("n-") ? id.slice(2) : "";
  const mine = (name: string) => (product ? productFor(cat, name)?.id === product.id : !!slug && nameKey(name) === slug);
  const xrows = useMemo(() => (xp.data?.rows || []).filter((r) => mine(r.name)).sort((a, b) => b.total - a.total), [xp.data, cat, id]);
  const mrows = useMemo(() => (mim.data?.rows || []).filter((r) => mine(r.name)).sort((a, b) => b.total - a.total), [mim.data, cat, id]);
  const urows = useMemo(() => (use.data?.data.products || []).filter((u) => (product ? (u as Urow & { productId?: string }).productId === product.id : nameKey(u.name) === slug)).sort((a, b) => b.total - a.total), [use.data, id, cat]);
  const mytickets = useMemo(() => (tickets || []).filter((t) => t.lines.some((l) => (product ? l.productId === product.id : nameKey(l.name) === slug))).sort((a, b) => (a.date < b.date ? 1 : -1)), [tickets, id, cat]);

  const [sp, setSp] = useSearchParams();
  const loading = !cat.products.length || !xp.data || !mim.data || !use.data || !tickets;
  const title = product?.name || xrows[0]?.name || mrows[0]?.name || "Product";
  type Pkg = { key: string; src: "Xpress" | "MIM"; name: string; unit: string; total: number; committed: number; available: number; wh: { code: string; name: string; onHand: number; committed: number; available: number }[] };
  const pkgs: Pkg[] = [
    ...xrows.map((r) => ({ key: "x|" + r.name, src: "Xpress" as const, name: r.name, unit: r.unit, total: r.total, committed: r.committed, available: r.available, wh: r.wh })),
    ...mrows.map((r) => ({ key: "m|" + r.name, src: "MIM" as const, name: r.name, unit: r.pack, total: r.total, committed: r.committed, available: r.available, wh: [] })),
  ];
  const sel = pkgs.find((p) => p.key === sp.get("pk")) || pkgs[0];
  const heroPick = sel ? palletFor(cat, sel.name, sel.unit) : palletFor(cat, title, product?.unit || "");
  const variants = [...new Set([...(product?.xpressNames || []), ...(product?.mimNames || []), ...pkgs.map((r) => r.name)])];
  const whList = (sel?.wh || []).map((w) => ({ code: w.code, label: warehouseLabel(w.code, w.name), onHand: w.onHand, committed: w.committed, available: w.available })).sort((a, b) => b.onHand - a.onHand);
  const maxWh = Math.max(1, ...whList.map((w) => w.onHand));
  const pkn = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const u = urows.find((x) => sel && sel.unit && pkn(x.pack) === pkn(sel.unit)) || urows[0];
  const total = sel?.total ?? 0, committed = sel?.committed ?? 0, available = sel?.available ?? 0;
  return <Frame backTo={back} onBack={onBack} title={loading ? "Product" : title} eyebrow="Inventory Bot · Product">
    <MainTabs on="xpress" />
    {xp.error || mim.error ? <Failed error={xp.error || mim.error} retry={() => { xp.retry(); mim.retry(); }} /> : loading ? <BrandLoader label="Loading product…" /> : !xrows.length && !mrows.length && !product ? <p className="ib-empty">This product is not in the latest stock pulls.</p> : <>
      <section className="ib-card ib-hero">
        <div className="ib-hero-img"><Thumb pick={heroPick} name={title} size="lg" /><p>{heroPick.kind === "icon" ? "Not a chemical, so it shows an icon instead of a pallet." : "Picture of the package type. Not the exact product."}</p></div>
        <div className="ib-hero-body">
          <p className="ib-eyebrow">{packLabel(heroPick, sel?.unit || product?.unit || "")}</p>
          {sel && sel.name.toLowerCase() !== title.toLowerCase() && <h2>{sel.name}</h2>}
          <div className="ib-numbers">
            <div className="main"><span>Total in stock</span><b className={total < 0 ? "neg" : total === 0 ? "zero" : ""}>{qty(total)}</b></div>
            <div><span>Available</span><b className={available < 0 ? "neg" : ""}>{qty(available)}</b></div>
            <div><span>Committed</span><b>{qty(committed)}</b></div>
            <div><span>Warehouses</span><b>{sel?.src === "MIM" ? 1 : whList.length}</b></div>
          </div>
          {u && <p className="ib-herostatus"><span className={"pu-status " + u.status}>{STATUS[u.status]}</span>{u.days != null && <span>About {nf(Math.round(u.days))} days of cover at current use</span>}</p>}
          {variants.length > 0 && <div className="ib-variants"><h3>Also called</h3><ul>{variants.map((v) => <li key={v}>{v}</li>)}</ul></div>}
        </div>
      </section>

      {pkgs.length > 1 && <section className="ib-card"><h3 className="ib-h"><Layers size={18} aria-hidden="true" />Packages<small>{pkgs.length} sizes and sources</small></h3>
        <ul className="ib-pk">{pkgs.map((r) => { const pick = palletFor(cat, r.name, r.unit); return <li key={r.key} className={r.key === sel?.key ? "on" : ""}><Link to={"?pk=" + encodeURIComponent(r.key)} replace aria-current={r.key === sel?.key ? "true" : undefined}><Thumb pick={pick} name={r.name} /><span className="tx"><b>{r.name}</b><small>{packLabel(pick, r.unit)} · {r.src}</small></span><em className={r.total < 0 ? "neg" : r.total === 0 ? "zero" : ""}>{qty(r.total)}</em></Link></li>; })}</ul></section>}

      <div className="ib-two">
        <section className="ib-card"><h3 className="ib-h"><Building2 size={18} aria-hidden="true" />Stock by warehouse</h3>
          {whList.length || sel?.src === "MIM" ? <ul className="ib-whs">
            {whList.map((w) => <li key={w.code}><div className="top"><Link to={"/inventory-bot/usage?view=low&wh=" + encodeURIComponent(w.code)} state={dl.state} onClick={dl.onClick}>{w.label}<ArrowUpRight size={14} aria-hidden="true" /></Link><b>{qty(w.onHand)}</b></div>
              <i className="ib-bar"><b style={{ width: Math.max(2, (w.onHand / maxWh) * 100) + "%" }} /></i><small>{qty(w.committed)} committed · {qty(w.available)} available</small></li>)}
            {sel?.src === "MIM" && [sel].map((r) => <li key={"m" + r.name}><div className="top"><Link to={"/inventory-bot/mim"} state={dl.state} onClick={dl.onClick}>MIM · PR Premium<ArrowUpRight size={14} aria-hidden="true" /></Link><b>{qty(r.total)}</b></div><i className="ib-bar"><b style={{ width: "100%" }} /></i><small>{qty(r.committed)} committed · {qty(r.available)} available</small></li>)}
          </ul> : <p className="ib-hint">None of the warehouses has this product in the latest pull.</p>}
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

      <section className="ib-card"><h3 className="ib-h"><Receipt size={18} aria-hidden="true" />Recent Xpress tickets<small>{mytickets.length ? nf(mytickets.length) + " in total" : ""}</small></h3>
        {mytickets.length ? <><ul className="ib-tks">{mytickets.slice(0, 8).map((t) => { const l = t.lines.filter((x) => (product ? x.productId === product.id : nameKey(x.name) === slug)); return <li key={t.id}>
          <Link to={"/inventory-bot/tickets/" + encodeURIComponent(t.id)} state={dl.state} onClick={dl.onClick} className="ib-tno">{t.number}</Link>
          <span className="ib-type">{t.typeLabel}</span>
          <span className="who">{t.customer || "—"}<small>{fmtDate(t.date)} · {city(t.warehouseCode, t.warehouseName)}</small></span>
          <b>{l.map((x) => qty(x.qty) + (x.unit ? " × " + x.unit : "")).join(", ")}</b>{t.hasPdf && <FileText size={16} aria-label="Has a PDF" />}</li>; })}</ul>
          <Link className="ib-link" to={"/inventory-bot/tickets?q=" + encodeURIComponent(title)} state={dl.state} onClick={dl.onClick}>See all tickets for this product<ArrowUpRight size={14} aria-hidden="true" /></Link></>
          : <p className="ib-hint">No Xpress ticket lists this product yet.</p>}
      </section>
      <p className="ib-foot"><Boxes size={14} aria-hidden="true" /> Stock is the latest Xpress and MIM pull. Names come from Xpress, MIM and the app.</p>
    </>}
  </Frame>;
}
