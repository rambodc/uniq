import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Coins, FileText, Package, Receipt, Truck } from "lucide-react";
import { SkelCard } from "../../core/loaders";
import { useFromHere } from "../nav";
import { loadGroup, type DocMap } from "../data";
import { anyDay, money, useWellPricing } from "../usePricing";
import { useTabsData } from "../tabs/useTabs";
import { priceProds } from "../tabs/model";
import { fmt } from "../overview/charts";
import { Card, Fact } from "../tabs/ui";
import { WellServices } from "../reports/Services";
import "../reports/reports.css";

/** Well › Pricing tab (only for people whose Show pricing switch is on). Everything about money for this well, from its own
 *  locked pricing copy (getWellPricing): product prices and the used value, service amounts with ticket numbers, the daily and
 *  total costs per report, and the Cost Summary PDFs. Nothing is estimated; a product without a list price shows "no price". */
export default function PricingTab({ id, version }: { id: string; version: string }) {
  const pricing = useWellPricing(id, true);
  const data = useTabsData(id, version);
  const fromHere = useFromHere();
  const [reports, setReports] = useState<{ key: string; docs: DocMap } | null>(null);
  const key = id + ":" + version;
  useEffect(() => { let active = true; loadGroup(id, "reports").then((docs) => { if (active) setReports({ key, docs }); }).catch(() => { if (active) setReports({ key, docs: {} }); }); return () => { active = false; }; }, [id, key]);
  if (pricing === undefined || !data || reports?.key !== key) return <SkelCard label="Loading pricing…" cards={2} lines={4} />;
  if (pricing === null) return <p className="portal-empty">No prices have been copied for this well yet.</p>;
  const list = (pricing.pricelist || "").replace(/_/g, " ");
  const priced = priceProds(data.model.prods, Object.values(pricing.products || {}).map((p) => ({ name: p.name, unit: p.unit, price: p.price })));
  const usedOk = priced.filter((p) => p.used > 0 && p.cost != null);
  const usedTotal = usedOk.reduce((a, p) => a + (p.cost as number), 0), usedCount = priced.filter((p) => p.used > 0).length;
  const days = Object.entries(pricing.reports || {}).map(([rid, P]) => ({ rid, n: reports.docs[rid]?.reportNumber as number | undefined, day: String(reports.docs[rid]?.reportDay || rid.slice(0, 10)), c: P.costs || {} }))
    .filter((r) => Object.keys(r.c).length).sort((a, b) => a.rid.localeCompare(b.rid));
  const last = days.length ? days[days.length - 1].c : {};
  const pdfs = pricing.moneyDocs || [];
  const link = (rid: string) => fromHere("/wells/" + encodeURIComponent(id) + "/fluids/reports/" + encodeURIComponent(rid) + "?view=pricing");
  return <div className="wo-grid wt-tab">
    <div className="wt-kpis wo-s12">
      <Fact color="#22c55e" label="Well to date" value={money(last.totalDailyCosts, 0)} sub={days.length + " reports with costs"} icon={<Receipt size={22} />} />
      <Fact color="#1ce7be" label="Products to date" value={money(last.totalProductCost, 0)} sub={"Used at the well's prices: " + money(usedTotal, 0)} icon={<Package size={22} />} />
      <Fact color="#f59e0b" label="Services to date" value={money(last.totalServiceCost, 0)} sub="Daily service + extra lines" icon={<Truck size={22} />} />
      <Fact color="#6f8dff" label="Price list" value={list || "—"} sub={Object.keys(pricing.products || {}).length + " products priced"} icon={<Coins size={22} />} />
    </div>
    <Card span="wo-s12" color="#1ce7be" title="Product prices" icon={<Coins size={15} />} hint={"This well's own prices" + (list ? " · " + list : "") + " · " + usedOk.length + " of " + usedCount + " used products priced"}>
      <div className="wx-scroll"><table className="wx-table wt-table rp-svct"><thead><tr><th>Product</th><th>Pack</th><th className="r">Price each</th><th className="r">Used</th><th className="r">Left</th><th className="r">Used value</th></tr></thead><tbody>
        {[...priced].sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || a.name.localeCompare(b.name)).map((p) => <tr key={p.name + "|" + p.unit}><td data-l="Product"><b>{p.name}</b></td><td data-l="Pack">{p.unit || "—"}</td><td className="r" data-l="Price each">{p.unitPrice != null ? money(p.unitPrice) : "no price"}</td><td className="r" data-l="Used">{fmt(p.used, 0)}</td><td className="r" data-l="Left">{fmt(p.left, 0)}</td><td className="r" data-l="Used value"><b>{p.cost != null ? money(p.cost) : "—"}</b></td></tr>)}
      </tbody></table></div>
    </Card>
    <div className="wo-s12"><WellServices id={id} version={version} pricing={pricing} /></div>
    <Card span="wo-s12" color="#22c55e" title="Daily and total costs" icon={<CalendarDays size={15} />} hint="From each submitted report · open a report for its own Pricing tab">
      <div className="wx-scroll"><table className="wx-table wt-table rp-svct"><thead><tr><th>Report</th><th>Date</th><th className="r">Products</th><th className="r">Services</th><th className="r">Day total</th><th className="r">Well to date</th></tr></thead><tbody>
        {[...days].reverse().map((r) => <tr key={r.rid}><td data-l="Report"><Link to={link(r.rid)}>{"#" + (r.n ?? "—")}</Link></td><td data-l="Date">{anyDay(r.day)}</td><td className="r" data-l="Products">{money(r.c.dailyProductCost)}</td><td className="r" data-l="Services">{money(r.c.dailyServiceCost)}</td><td className="r" data-l="Day total"><b>{money(r.c.dailyTotalCost)}</b></td><td className="r" data-l="Well to date">{money(r.c.totalDailyCosts)}</td></tr>)}
      </tbody></table></div>
    </Card>
    <Card span="wo-s12" color="#6f8dff" title="Cost Summary PDFs" icon={<FileText size={15} />} hint={pdfs.length + " from the mud man app"}>
      {pdfs.length ? pdfs.map((d) => <div className="wx-rep wx-doc" key={d.source + d.key}><span className="wx-docicon"><FileText size={17} aria-hidden="true" /></span><span>{anyDay(String(d.date).slice(0, 10))}</span><span>{d.name || d.key}</span>{d.pdfUrl ? <a className="pdf" href={d.pdfUrl} target="_blank" rel="noreferrer"><FileText size={15} aria-hidden="true" /> Open</a> : <span />}</div>) : <p className="wx-note">No Cost Summary PDFs on this well.</p>}
    </Card>
  </div>;
}
