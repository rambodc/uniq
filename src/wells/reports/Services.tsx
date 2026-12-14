import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Coins, FileText, PencilLine, Truck, Wrench } from "lucide-react";
import { usedProducts } from "./model";
import type { WellPricing } from "../../core/api";
import { loadGroup, type DocMap } from "../data";
import { anyDay, anyWhen, money } from "../usePricing";
import { useFromHere } from "../nav";

type Doc = Record<string, unknown>;
type Other = { key?: string; name?: string; description?: string; descriptionConsultant?: string; quantity?: number | string; quantityConsultant?: number | string; ticketNumber?: string; date?: string; itemKey?: string };
const str = (v: unknown) => (v == null ? "" : String(v).trim());
const PLATFORM: Record<string, string> = { web_pc: "web", pc_: "desktop app", ios: "iPhone", android: "Android" };

/** "Open for editing · Ashley Hartman · web · since Jul 13, 2026, 12:04 PM" — the mud man app's report lock (inUse). */
export function InUseChip({ report }: { report: Doc }) {
  const u = (report.inUse || null) as { by?: string; name?: string; platform?: string; since?: number } | null;
  if (!u || !(u.name || u.by)) return null;
  const when = anyWhen(u.since);
  return <span className="rp-m2 rp-inuse" title="The mud man app still marks this report as open for editing"><PencilLine size={13} aria-hidden="true" /><b>Open for editing</b> {u.name || u.by}{u.platform ? ` · ${PLATFORM[u.platform] || u.platform}` : ""}{when ? ` · since ${when}` : ""}</span>;
}

/** Report page: the daily service charge and extra service lines (trucking, tests…), with descriptions, quantities and ticket numbers.
 *  Prices and the day's costs only for people with Show pricing on and only when this well has its own pricing copy. */
export function ReportServices({ report, reportId, pricing }: { report: Doc; reportId: string; pricing: WellPricing | null | undefined }) {
  const svc = (report.services || null) as Doc | null;
  const others = (Array.isArray(report.otherServices) ? report.otherServices : []) as Other[];
  const p = pricing?.reports?.[reportId];
  const costs = p?.costs || {};
  if (!svc && !others.length && !p) return null;
  const showMoney = !!p;
  return <section className="wx-card rp-svc">
    <div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#f59e0b" } as CSSProperties}><Wrench size={17} aria-hidden="true" /></span>Services</h2><span className="wx-note">{others.length} extra service line{others.length === 1 ? "" : "s"}{showMoney ? ` · prices from ${(pricing?.pricelist || "the well's price list").replace(/_/g, " ")}` : ""}</span></div>
    {svc && <div className="rp-svcday"><div><small>Daily service</small><b>{str(svc.description) || "—"}</b>{str(svc.descriptionConsultant) && str(svc.descriptionConsultant) !== str(svc.description) ? <small>Consultant: {str(svc.descriptionConsultant)}</small> : null}{str(svc.firstname) ? <small>By {str(svc.firstname)}</small> : null}</div><span>{anyDay(svc.date)}</span>{showMoney && <em>{money(p?.services?.price)}{Number(p?.services?.priceConsultant) > 0 ? <small> + consultant {money(p?.services?.priceConsultant)}</small> : null}</em>}</div>}
    {others.length > 0 && <div className="wx-scroll"><table className="wx-table rp-svct"><thead><tr><th>Date</th><th>Service</th><th>Description</th><th className="r">Qty</th><th>Ticket #</th>{showMoney && <><th className="r">Each</th><th className="r">Total</th></>}</tr></thead><tbody>
      {others.map((o, i) => { const m = p?.otherServices?.[str(o.key)] || {}; return <tr key={o.key || i}><td data-l="Date">{anyDay(o.date)}</td><td data-l="Service">{str(o.name) || "Service"}</td><td data-l="Description">{str(o.description) || "—"}{str(o.descriptionConsultant) ? <small className="rp-sub"> · {str(o.descriptionConsultant)}</small> : null}</td><td className="r" data-l="Qty">{str(o.quantity) || "—"}</td><td className="wt-mono" data-l="Ticket #">{str(o.ticketNumber) || "—"}</td>{showMoney && <><td className="r" data-l="Each">{money(m.priceEach)}</td><td className="r" data-l="Total"><b>{money(m.price)}</b></td></>}</tr>; })}
    </tbody></table></div>}
    {showMoney && <div className="rp-kv four rp-costs"><div><small>Products today</small><b>{money(costs.dailyProductCost)}</b></div><div><small>Services today</small><b>{money(costs.dailyServiceCost)}</b></div><div><small>Day total</small><b>{money(costs.dailyTotalCost)}</b></div><div><small>Well to date</small><b>{money(costs.totalDailyCosts)}</b></div></div>}
  </section>;
}

/** Reports tab: every extra service line on the well (newest first), each linked to its report. Prices only with Show pricing. */
export function WellServices({ id, version, pricing }: { id: string; version: string; pricing: WellPricing | null | undefined }) {
  const fromHere = useFromHere();
  const [reports, setReports] = useState<{ key: string; docs: DocMap } | null>(null);
  const key = `${id}:${version}`;
  useEffect(() => { let active = true; loadGroup(id, "reports").then((docs) => { if (active) setReports({ key, docs }); }).catch(() => { if (active) setReports({ key, docs: {} }); }); return () => { active = false; }; }, [id, key]);
  if (reports?.key !== key) return null;
  const rows = Object.entries(reports.docs).flatMap(([rid, r]) => ((Array.isArray(r.otherServices) ? r.otherServices : []) as Other[]).map((o) => ({ rid, n: r.reportNumber as number, o })))
    .sort((a, b) => b.rid.localeCompare(a.rid));
  const daily = Object.values(reports.docs).filter((r) => r.services).length;
  if (!rows.length && !daily) return null;
  const showMoney = !!pricing;
  const total = showMoney ? rows.reduce((a, { rid, o }) => a + (Number(pricing?.reports?.[rid]?.otherServices?.[str(o.key)]?.price) || 0), 0) : 0;
  const svcTotal = showMoney ? Object.values(pricing?.reports || {}).reduce((a, r) => a + (Number(r.services?.price) || 0) + (Number(r.services?.priceConsultant) || 0), 0) : 0;
  return <section className="wx-card rp-svc">
    <div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#f59e0b" } as CSSProperties}><Truck size={17} aria-hidden="true" /></span>Services & tickets</h2><span className="wx-note">{rows.length} extra service line{rows.length === 1 ? "" : "s"} · daily service on {daily} report{daily === 1 ? "" : "s"}</span></div>
    {showMoney && <div className="rp-kv four rp-costs"><div><small>Extra services</small><b>{money(total)}</b></div><div><small>Daily services</small><b>{money(svcTotal)}</b></div><div><small>Price list</small><b>{(pricing?.pricelist || "—").replace(/_/g, " ")}</b></div><div><small><Coins size={12} aria-hidden="true" /> Pricing</small><b>Well&apos;s own</b></div></div>}
    {rows.length > 0 && <div className="wx-scroll"><table className="wx-table rp-svct"><thead><tr><th>Date</th><th>Report</th><th>Description</th><th className="r">Qty</th><th>Ticket #</th>{showMoney && <th className="r">Total</th>}</tr></thead><tbody>
      {rows.map(({ rid, n, o }, i) => <tr key={`${rid}${o.key || i}`}><td data-l="Date">{anyDay(o.date)}</td><td data-l="Report"><Link to={fromHere(`/wells/${encodeURIComponent(id)}/fluids/reports/${encodeURIComponent(rid)}`)}>#{n ?? "—"}</Link></td><td data-l="Description">{str(o.description) || str(o.name) || "—"}</td><td className="r" data-l="Qty">{str(o.quantity) || "—"}</td><td className="wt-mono" data-l="Ticket #">{str(o.ticketNumber) || "—"}</td>{showMoney && <td className="r" data-l="Total"><b>{money(pricing?.reports?.[rid]?.otherServices?.[str(o.key)]?.price)}</b></td>}</tr>)}
    </tbody></table></div>}
  </section>;
}

/** Report page › Pricing tab (Show pricing users, only when this report has pricing data): this report's money only. */
export function ReportPricing({ report, reportId, pricing, inventory }: { report: Doc; reportId: string; pricing: WellPricing | null; inventory: DocMap }) {
  const p = pricing?.reports?.[reportId];
  if (!pricing || !p) return null;
  const costs = p.costs || {};
  const own = new Map((p.used || []).map(([n, u, v]) => [n + "|" + u, v]));
  const lines = usedProducts(inventory).map((l) => { const k = l.name + "|" + l.unit; const each = own.get(k) ?? pricing.products?.[k]?.price ?? null; return { ...l, each, cost: each != null ? Math.round(each * l.used * 100) / 100 : null }; });
  const svc = (report.services || null) as Doc | null;
  const others = (Array.isArray(report.otherServices) ? report.otherServices : []) as Other[];
  const day = str(report.reportDay).slice(0, 10), made = reportId.slice(0, 10);
  const pdfs = (pricing.moneyDocs || []).filter((d) => { const dd = String(d.date || "").slice(0, 10); return dd && (dd === day || dd === made); });
  const list = (pricing.pricelist || "the well's price list").replace(/_/g, " ");
  return <>
    <section className="wx-card rp-svc">
      <div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#22c55e" } as CSSProperties}><Coins size={17} aria-hidden="true" /></span>Costs</h2><span className="wx-note">{"Prices from " + list}</span></div>
      <div className="rp-kv four rp-costs"><div><small>Products today</small><b>{money(costs.dailyProductCost)}</b></div><div><small>Services today</small><b>{money(costs.dailyServiceCost)}</b></div><div><small>Day total</small><b>{money(costs.dailyTotalCost)}</b></div><div><small>Well to date</small><b>{money(costs.totalDailyCosts)}</b></div></div>
    </section>
    <section className="wx-card rp-svc">
      <div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#1ce7be" } as CSSProperties}><Coins size={17} aria-hidden="true" /></span>Product prices</h2><span className="wx-note">{lines.length + " products used on this report"}</span></div>
      {lines.length ? <div className="wx-scroll"><table className="wx-table rp-svct"><thead><tr><th>Product</th><th>Pack</th><th className="r">Used</th><th className="r">Each</th><th className="r">Cost</th></tr></thead><tbody>
        {lines.map((l) => <tr key={l.name + "|" + l.unit}><td data-l="Product"><b>{l.name}</b></td><td data-l="Pack">{l.unit || "—"}</td><td className="r" data-l="Used">{l.used}</td><td className="r" data-l="Each">{l.each != null ? money(l.each) : "no price"}</td><td className="r" data-l="Cost"><b>{money(l.cost)}</b></td></tr>)}
      </tbody></table></div> : <p className="wx-note">No products were used on this report.</p>}
    </section>
    <section className="wx-card rp-svc">
      <div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#f59e0b" } as CSSProperties}><Wrench size={17} aria-hidden="true" /></span>Services</h2><span className="wx-note">{others.length + " extra service line" + (others.length === 1 ? "" : "s")}</span></div>
      {svc && <div className="rp-svcday"><div><small>Daily service</small><b>{str(svc.description) || "—"}</b></div><span>{anyDay(svc.date)}</span><em>{money(p.services?.price)}{Number(p.services?.priceConsultant) > 0 ? <small>{" + consultant " + money(p.services?.priceConsultant)}</small> : null}</em></div>}
      {others.length > 0 && <div className="wx-scroll"><table className="wx-table rp-svct"><thead><tr><th>Date</th><th>Service</th><th className="r">Qty</th><th>Ticket #</th><th className="r">Each</th><th className="r">Total</th></tr></thead><tbody>
        {others.map((o, i) => { const m = p.otherServices?.[str(o.key)] || {}; return <tr key={o.key || i}><td data-l="Date">{anyDay(o.date)}</td><td data-l="Service">{str(o.description) || str(o.name) || "Service"}</td><td className="r" data-l="Qty">{str(o.quantity) || "—"}</td><td className="wt-mono" data-l="Ticket #">{str(o.ticketNumber) || "—"}</td><td className="r" data-l="Each">{money(m.priceEach)}</td><td className="r" data-l="Total"><b>{money(m.price)}</b></td></tr>; })}
      </tbody></table></div>}
    </section>
    {pdfs.length > 0 && <section className="wx-card rp-svc">
      <div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#6f8dff" } as CSSProperties}><FileText size={17} aria-hidden="true" /></span>Cost Summary PDF</h2><span className="wx-note">{"Submitted " + anyDay(day || made)}</span></div>
      {pdfs.map((d) => <div className="wx-rep wx-doc" key={d.source + d.key}><span className="wx-docicon"><FileText size={17} aria-hidden="true" /></span><span>{anyDay(String(d.date).slice(0, 10))}</span><span>{d.name || d.key}</span>{d.pdfUrl ? <a className="pdf" href={d.pdfUrl} target="_blank" rel="noreferrer"><FileText size={15} aria-hidden="true" /> Open</a> : <span />}</div>)}
    </section>}
  </>;
}
