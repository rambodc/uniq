import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Coins, FileText, Package, PencilLine, Truck, Wrench } from "lucide-react";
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
  return <span className="rp2-chip rp-inuse" title="The mud man app still marks this report as open for editing"><PencilLine size={12} aria-hidden="true" /><b>Open for editing</b> {u.name || u.by}{u.platform ? ` · ${PLATFORM[u.platform] || u.platform}` : ""}{when ? ` · since ${when}` : ""}</span>;
}

/** Report page: compact daily service + extra service lines (no money on the Report tab). */
export function ReportServices({ report, reportId, pricing }: { report: Doc; reportId: string; pricing: WellPricing | null | undefined }) {
  const svc = (report.services || null) as Doc | null;
  const others = (Array.isArray(report.otherServices) ? report.otherServices : []) as Other[];
  const p = pricing?.reports?.[reportId];
  const costs = p?.costs || {};
  if (!svc && !others.length && !p) return null;
  const showMoney = !!p;
  return (
    <section className="wx-card rp2-card">
      <div className="rp2-sechd">
        <h2><Wrench size={15} aria-hidden="true" /> Services</h2>
        <span className="wx-note">
          {svc ? "Daily service" : ""}{svc && others.length ? " · " : ""}{others.length > 0 ? `${others.length} extra line${others.length === 1 ? "" : "s"}` : ""}
        </span>
      </div>
      {svc && (
        <div className="rp2-svcday">
          <div>
            <b>{str(svc.description) || "Daily mud engineering service"}</b>
            {str(svc.descriptionConsultant) && str(svc.descriptionConsultant) !== str(svc.description) ? <small> · {str(svc.descriptionConsultant)}</small> : null}
            {str(svc.firstname) ? <small> · {str(svc.firstname)}</small> : null}
          </div>
          <span className="muted">{anyDay(svc.date)}</span>
          {showMoney && <b className="num">{money(p?.services?.price)}</b>}
        </div>
      )}
      {others.length > 0 && (
        <div className="wx-scroll">
          <table className="wx-table rp2-table compact">
            <thead>
              <tr>
                <th>Date</th>
                <th>Service</th>
                <th>Description</th>
                <th className="r">Qty</th>
                <th>Ticket #</th>
                {showMoney && <><th className="r">Each</th><th className="r">Total</th></>}
              </tr>
            </thead>
            <tbody>
              {others.map((o, i) => {
                const m = p?.otherServices?.[str(o.key)] || {};
                return (
                  <tr key={o.key || i}>
                    <td className="num">{anyDay(o.date)}</td>
                    <td><b>{str(o.name) || "Service"}</b></td>
                    <td className="muted">{str(o.description) || "—"}{str(o.descriptionConsultant) ? ` · ${str(o.descriptionConsultant)}` : ""}</td>
                    <td className="r num">{str(o.quantity) || "—"}</td>
                    <td className="wt-mono">{str(o.ticketNumber) || "—"}</td>
                    {showMoney && <><td className="r num">{money(m.priceEach)}</td><td className="r num"><b>{money(m.price)}</b></td></>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {showMoney && (
        <div className="rp2-kvgrid four" style={{ marginTop: 8 }}>
          <div className="rp2-kvcell"><small>Products today</small><b>{money(costs.dailyProductCost)}</b></div>
          <div className="rp2-kvcell"><small>Services today</small><b>{money(costs.dailyServiceCost)}</b></div>
          <div className="rp2-kvcell"><small>Day total</small><b>{money(costs.dailyTotalCost)}</b></div>
          <div className="rp2-kvcell"><small>Well to date</small><b>{money(costs.totalDailyCosts)}</b></div>
        </div>
      )}
    </section>
  );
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
    <div className="rp-hd"><h2><span className="rp-ic" style={{ "--c": "#f59e0b" } as CSSProperties}><Truck size={17} aria-hidden="true" /></span>Services &amp; tickets</h2><span className="wx-note">{rows.length} extra service line{rows.length === 1 ? "" : "s"} · daily service on {daily} report{daily === 1 ? "" : "s"}</span></div>
    {showMoney && <div className="rp-kv four rp-costs"><div><small>Extra services</small><b>{money(total)}</b></div><div><small>Daily services</small><b>{money(svcTotal)}</b></div><div><small>Price list</small><b>{(pricing?.pricelist || "—").replace(/_/g, " ")}</b></div><div><small><Coins size={12} aria-hidden="true" /> Pricing</small><b>Well&apos;s own</b></div></div>}
    {rows.length > 0 && <div className="wx-scroll"><table className="wx-table rp-svct"><thead><tr><th>Date</th><th>Report</th><th>Description</th><th className="r">Qty</th><th>Ticket #</th>{showMoney && <th className="r">Total</th>}</tr></thead><tbody>
      {rows.map(({ rid, n, o }, i) => <tr key={`${rid}${o.key || i}`}><td data-l="Date">{anyDay(o.date)}</td><td data-l="Report"><Link to={fromHere(`/wells/${encodeURIComponent(id)}/fluids/reports/${encodeURIComponent(rid)}`)}>#{n ?? "—"}</Link></td><td data-l="Description">{str(o.description) || str(o.name) || "—"}</td><td className="r" data-l="Qty">{str(o.quantity) || "—"}</td><td className="wt-mono" data-l="Ticket #">{str(o.ticketNumber) || "—"}</td>{showMoney && <td className="r" data-l="Total"><b>{money(pricing?.reports?.[rid]?.otherServices?.[str(o.key)]?.price)}</b></td>}</tr>)}
    </tbody></table></div>}
  </section>;
}

/** Report page › Pricing tab (Show pricing users, only when this report has pricing data): sharp executive cost breakdown. */
export function ReportPricing({ report, reportId, pricing, inventory }: { report: Doc; reportId: string; pricing: WellPricing | null; inventory: DocMap }) {
  const p = pricing?.reports?.[reportId];
  if (!pricing || !p) return null;
  const costs = p.costs || {};
  const own = new Map((p.used || []).map(([n, u, v]) => [n + "|" + u, v]));
  const lines = usedProducts(inventory).map((l) => {
    const k = l.name + "|" + l.unit;
    const each = own.get(k) ?? pricing.products?.[k]?.price ?? null;
    return { ...l, each, cost: each != null ? Math.round(each * l.used * 100) / 100 : null };
  }).sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1));

  const svc = (report.services || null) as Doc | null;
  const others = (Array.isArray(report.otherServices) ? report.otherServices : []) as Other[];
  const day = str(report.reportDay).slice(0, 10), made = reportId.slice(0, 10);
  const pdfs = (pricing.moneyDocs || []).filter((d) => { const dd = String(d.date || "").slice(0, 10); return dd && (dd === day || dd === made); });
  const list = (pricing.pricelist || "Well price list").replace(/_/g, " ");

  const prodCost = Number(costs.dailyProductCost) || 0;
  const svcCost = Number(costs.dailyServiceCost) || 0;
  const dayTotal = Number(costs.dailyTotalCost) || (prodCost + svcCost);
  const prodPct = dayTotal > 0 ? Math.round((prodCost / dayTotal) * 100) : 0;
  const svcPct = dayTotal > 0 ? 100 - prodPct : 0;

  const prodLinesTotal = lines.reduce((s, l) => s + (l.cost ?? 0), 0);
  // priceConsultant is the consultant's own rate, not billed on the report: across all preview wells, dailyServiceCost always
  // equals services.price + other services, never adding priceConsultant (so the line total must not add it either).
  const dailySvcPrice = Number(p.services?.price) || 0;
  const otherSvcTotal = others.reduce((s, o) => s + (Number(p.otherServices?.[str(o.key)]?.price) || 0), 0);
  const svcLinesTotal = dailySvcPrice + otherSvcTotal;

  return (
    <div className="rp2-pricing">
      {/* Executive 4-Card KPI Strip */}
      <div className="rp2-pkpis">
        <div className="rp2-pkpi primary">
          <small>Report Total</small>
          <b>{money(costs.dailyTotalCost ?? dayTotal)}</b>
          <span>Price list · {list}</span>
        </div>
        <div className="rp2-pkpi" style={{ "--c": "#1ce7be" } as CSSProperties}>
          <small>Products Cost</small>
          <b>{money(costs.dailyProductCost)}</b>
          <span>{dayTotal > 0 ? `${prodPct}% of daily cost · ${lines.length} item${lines.length === 1 ? "" : "s"}` : `${lines.length} item${lines.length === 1 ? "" : "s"}`}</span>
        </div>
        <div className="rp2-pkpi" style={{ "--c": "#f5b942" } as CSSProperties}>
          <small>Services Cost</small>
          <b>{money(costs.dailyServiceCost)}</b>
          <span>{dayTotal > 0 ? `${svcPct}% of daily cost` : "Daily & extra services"}</span>
        </div>
        <div className="rp2-pkpi" style={{ "--c": "#5cb3ff" } as CSSProperties}>
          <small>Cumulative Well Cost</small>
          <b>{money(costs.totalDailyCosts)}</b>
          <span>Through this report</span>
        </div>
      </div>

      {/* Subtle Daily Cost Split Bar */}
      {dayTotal > 0 && (prodCost > 0 || svcCost > 0) && (
        <div className="rp2-psplit">
          <div className="rp2-vbar">
            {prodCost > 0 && <i style={{ flex: prodCost, background: "#1ce7be" }} title={`Products: ${money(prodCost)} (${prodPct}%)`} />}
            {svcCost > 0 && <i style={{ flex: svcCost, background: "#f5b942" }} title={`Services: ${money(svcCost)} (${svcPct}%)`} />}
          </div>
          <div className="rp2-vlegend">
            <span><i style={{ background: "#1ce7be" }} />Products <b>{prodPct}%</b> ({money(prodCost)})</span>
            <span><i style={{ background: "#f5b942" }} />Services <b>{svcPct}%</b> ({money(svcCost)})</span>
          </div>
        </div>
      )}

      {/* Itemized Product Costs Table */}
      <section className="wx-card rp2-card">
        <div className="rp2-sechd">
          <h2><Package size={15} aria-hidden="true" /> Products Cost Breakdown <span className="rp2-cnt">{lines.length}</span></h2>
          <span className="wx-note">Sorted by highest line total</span>
        </div>
        {lines.length > 0 ? (
          <div className="wx-scroll">
            <table className="wx-table rp2-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Pack</th>
                  <th className="r">Qty</th>
                  <th className="r">Unit Price</th>
                  <th className="r">Line Total</th>
                  <th className="r rp2-barcol">% of Day</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const share = dayTotal > 0 && l.cost != null ? Math.round((l.cost / dayTotal) * 100) : 0;
                  return (
                    <tr key={l.name + "|" + l.unit}>
                      <td><b>{l.name}</b></td>
                      <td className="muted">{l.unit || "—"}</td>
                      <td className="r num">{l.used}</td>
                      <td className="r num muted">{l.each != null ? money(l.each) : "No price"}</td>
                      <td className="r num"><b>{money(l.cost)}</b></td>
                      <td className="r num rp2-barcol">
                        {l.cost != null && dayTotal > 0 ? (
                          <span className="rp2-pctcell">
                            <span className="rp2-minibar"><i style={{ width: `${Math.max(4, share)}%` }} /></span>
                            <small>{share}%</small>
                          </span>
                        ) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}><b>Products Subtotal</b></td>
                  <td className="r num"><b>{money(costs.dailyProductCost ?? prodLinesTotal)}</b></td>
                  <td className="r num muted rp2-barcol">{dayTotal > 0 ? `${prodPct}%` : ""}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="wx-note" style={{ margin: 0 }}>No products were used on this report.</p>
        )}
      </section>

      {/* Unified Services Cost Table */}
      {(svc || others.length > 0) && (
        <section className="wx-card rp2-card">
          <div className="rp2-sechd">
            <h2><Wrench size={15} aria-hidden="true" /> Services Cost Breakdown</h2>
            <span className="wx-note">{(svc ? 1 : 0) + others.length} line{(svc ? 1 : 0) + others.length === 1 ? "" : "s"}</span>
          </div>
          <div className="wx-scroll">
            <table className="wx-table rp2-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Service</th>
                  <th>Ticket #</th>
                  <th className="r">Qty</th>
                  <th className="r">Unit Price</th>
                  <th className="r">Line Total</th>
                </tr>
              </thead>
              <tbody>
                {svc && (
                  <tr>
                    <td className="num">{anyDay(svc.date || day)}</td>
                    <td>
                      <b>Daily Service</b>
                      {str(svc.description) ? <span className="muted"> · {str(svc.description)}</span> : null}
                      {Number(p.services?.priceConsultant) > 0 ? <small className="muted"> · consultant rate {money(p.services?.priceConsultant)} (not charged)</small> : null}
                    </td>
                    <td className="wt-mono muted">—</td>
                    <td className="r num">1</td>
                    <td className="r num muted">{money(p.services?.price)}</td>
                    <td className="r num"><b>{money(dailySvcPrice)}</b></td>
                  </tr>
                )}
                {others.map((o, i) => {
                  const m = p.otherServices?.[str(o.key)] || {};
                  return (
                    <tr key={o.key || i}>
                      <td className="num">{anyDay(o.date)}</td>
                      <td><b>{str(o.description) || str(o.name) || "Service"}</b></td>
                      <td className="wt-mono muted">{str(o.ticketNumber) || "—"}</td>
                      <td className="r num">{str(o.quantity) || "—"}</td>
                      <td className="r num muted">{money(m.priceEach)}</td>
                      <td className="r num"><b>{money(m.price)}</b></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}><b>Services Subtotal</b></td>
                  <td className="r num"><b>{money(costs.dailyServiceCost ?? svcLinesTotal)}</b></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* Cost Summary PDFs (compact) */}
      {pdfs.length > 0 && (
        <section className="wx-card rp2-card">
          <div className="rp2-sechd">
            <h2><FileText size={15} aria-hidden="true" /> Cost Summary PDF</h2>
            <span className="wx-note">Submitted {anyDay(day || made)}</span>
          </div>
          {pdfs.map((d) => (
            <div className="rp2-pdfrow" key={d.source + d.key}>
              <span className="rp2-pdfname"><FileText size={15} aria-hidden="true" /> <b>{d.name || d.key}</b> <small className="muted">{anyDay(String(d.date).slice(0, 10))}</small></span>
              {d.pdfUrl ? <a className="rp2-pdfbtn" href={d.pdfUrl} target="_blank" rel="noreferrer">Open PDF <ArrowUpRight size={13} aria-hidden="true" /></a> : null}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
