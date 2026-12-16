import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, ExternalLink, X } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { aroundCache, errorText, licenceCache, loadAround, loadLicence, loadWell, wellCache, type AerWell, type HomeData, type LicenceData, type LicenceRow, type AroundData, type Spud, type Status, type WellSummary, type AerWellDetail } from "./api";
import { aerWellCache, loadAerWell } from "./api";
import { BASE, StatusChip, fmtDate, qty, WpLoader } from "./ui";
import Formations from "./Formations";
import type { Pick } from "./HomeMap";

export function RightPanel({ pick, data, statusOf, licenceRow, onClose, onPick }: { pick: NonNullable<Pick>; data: HomeData; statusOf: (l: string) => Status; licenceRow?: LicenceRow; onClose: () => void; onPick: (p: Pick) => void }) {
  return <div className="wp-right-in">
    <div className="wp-right-top"><span className="wp-right-kind">{pick.kind === "lic" ? "Licence" : pick.kind === "well" ? "UniqEnergy well" : "AER well"}</span><button type="button" className="wp-icon-btn" aria-label="Close" title="Close" onClick={onClose}><X size={18} aria-hidden="true" /></button></div>
    {pick.kind === "lic" && (licenceRow ? <LicencePanel key={pick.id} row={licenceRow} status={statusOf(pick.id)} onPick={onPick} /> : <p className="wp-empty">This licence is not in the current list.</p>)}
    {pick.kind === "well" && <WellPanel key={pick.id} id={pick.id} />}
    {pick.kind === "aer" && <AerPanel key={pick.id} id={pick.id} data={data} />}
  </div>;
}

/** What is around the selected licence: loaded only now (nearby AER wells, formations, the closest UniqEnergy wells). */
function LicencePanel({ row, status, onPick }: { row: LicenceRow; status: Status; onPick: (p: Pick) => void }) {
  const [lic, setLic] = useState<LicenceData | null>(licenceCache.get(row.licence) || null);
  const [around, setAround] = useState<AroundData | null>(aroundCache.get(row.licence) || null);
  const [error, setError] = useState("");
  const { can } = useAuth();
  useEffect(() => {
    let live = true;
    if (!lic) loadLicence(row.licence).then((d) => live && setLic(d)).catch((e) => live && setError(errorText(e, "Nearby data could not be loaded.")));
    if (!around) loadAround(row.licence).then((d) => live && setAround(d)).catch(() => live && setAround({ aer: [], formations: { well: null, avg: [] } }));
    return () => { live = false; };
  }, [row.licence]); // eslint-disable-line react-hooks/exhaustive-deps
  const f = lic?.licence;
  const systems = new Map<string, number>();
  for (const w of lic?.nearby || []) if (w.systemName) systems.set(w.systemName, (systems.get(w.systemName) || 0) + 1);
  const top = [...systems.entries()].sort((a, b) => b[1] - a[1])[0];
  const aer5 = around ? around.aer.filter((w) => w.km <= 5).length : null;
  return <div className="wp-panel">
    <div className="wp-panel-head"><div className="wp-row-text"><b>{row.name}</b><small>{row.operator} · Issued {fmtDate(row.issued)}{row.approx && <span className="wp-approx"> · approx. location</span>}</small></div><StatusChip status={status} /></div>
    {error && <p className="wp-error">{error}</p>}
    <div className="wp-kpis">
      <div><b>{lic ? lic.nearbyCount : "…"}</b><small>UniqEnergy wells ≤5 km</small></div>
      <div><b>{aer5 == null ? "…" : aer5 >= 80 ? "80+" : aer5}</b><small>AER wells ≤5 km</small></div>
      <div><b>{f?.md ? qty(f.md) + " m" : "—"}</b><small>Projected MD</small></div>
    </div>
    <div className="wp-panel-sec"><p className="wp-card-title">Target <span>{[row.zone, f?.wellType].filter(Boolean).join(" · ")}</span></p>
      <dl className="wp-mini-kv"><dt>Surface</dt><dd>{f?.lsd || "—"}</dd><dt>Field</dt><dd>{row.field || "—"}</dd>{top && <><dt>Nearby ran</dt><dd><span className="wp-tag">{top[0]}</span> on {top[1]} of {lic?.nearby.length}</dd></>}</dl></div>
    <div className="wp-panel-sec"><p className="wp-card-title">Formations here <span>AGS, TVD</span></p><Formations data={around} zone={row.zone} max={7} /></div>
    {lic && lic.nearby.length > 0 && <div className="wp-panel-sec"><p className="wp-card-title">Closest UniqEnergy wells</p>
      {lic.nearby.slice(0, 3).map((w) => <button key={w.id} type="button" className="wp-mini-row wp-mini-btn" onClick={() => onPick({ kind: "well", id: w.id })}><b>{w.name}</b><span>{w.km.toFixed(1)} km{w.td ? " · TD " + qty(w.td) + " m" : ""}</span></button>)}
      {!can("wells") && null}</div>}
    {around && around.aer.length > 0 && <div className="wp-panel-sec"><p className="wp-card-title">Nearest AER wells</p>
      {around.aer.slice(0, 3).map((w) => <button key={w.licence} type="button" className="wp-mini-row wp-mini-btn" onClick={() => onPick({ kind: "aer", id: w.licence })}><b>{w.name || "Licence " + w.licence}</b><span>{w.km.toFixed(1)} km{w.td ? " · TD " + qty(w.td) + " m" : ""}</span></button>)}</div>}
    {!lic && !error && <WpLoader label="Loading nearby data…" />}
    <div className="wp-panel-actions">
      <Link className="wp-btn is-primary" to={BASE + "/licence/" + row.licence}>Open licence<ChevronRight size={15} aria-hidden="true" /></Link>
    </div>
  </div>;
}

/** Read-only, condensed version of the Wells well view for the right panel. The full well page opens in Wells, in a new tab. */
function WellPanel({ id }: { id: string }) {
  const [w, setW] = useState<WellSummary | null>(wellCache.get(id) || null);
  const [error, setError] = useState("");
  const { can } = useAuth();
  useEffect(() => {
    let live = true;
    if (!w) loadWell(id).then((d) => live && setW(d)).catch((e) => live && setError(errorText(e, "This well could not be loaded.")));
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <p className="wp-error">{error}</p>;
  if (!w) return <WpLoader label="Loading well…" />;
  const reports = w.reportList || [], docs = w.documents || [];
  return <div className="wp-panel wp-wv">
    <div className="wp-wv-head">
      <p className="wp-wv-op">{w.operator || "Operator not recorded"}</p>
      <h2>{w.name}</h2>
      <p className="wp-wv-sub">{[w.licence && "Licence " + w.licence, w.location, w.province].filter(Boolean).join(" · ")}</p>
      {w.status && <span className="wp-wv-status">{w.status}</span>}
    </div>
    {(w.contractor || w.rig) && <div className="wp-wv-card is-drill"><small>Drilling company</small><b>{w.contractor || "Not recorded"}</b>{w.rig && <span>Rig {w.rig}</span>}</div>}
    <div className="wp-wv-facts">
      <div className="wp-wv-card"><small>Spud → Released</small><b>{w.spud ? fmtDate(w.spud) : "—"} → {w.released ? fmtDate(w.released) : "—"}</b><span>{w.reports} mud report{w.reports === 1 ? "" : "s"}</span></div>
      <div className="wp-wv-card"><small>Total depth</small><b>{w.td ? qty(w.td) + " m MD" : "—"}</b></div>
      <div className="wp-wv-card"><small>Formation · Field</small><b>{w.formation || "—"}</b>{w.field && <span>{w.field} field</span>}</div>
      <div className="wp-wv-card"><small>Last report</small><b>{w.lastReport ? fmtDate(w.lastReport) : "—"}</b></div>
    </div>
    <div className="wp-panel-sec"><p className="wp-card-title">Products used {w.showPricing && <span>with price</span>}</p>
      {!w.products.length && <p className="wp-muted">No products recorded.</p>}
      {w.products.length > 0 && <table className="wp-table"><thead><tr><th>Product</th><th className="is-num">Used</th>{w.showPricing && <th className="is-num">Price</th>}</tr></thead>
        <tbody>{w.products.map((p, i) => <tr key={p.name + i}><td>{p.name}<small className="wp-muted"> {p.unit}</small></td><td className="is-num">{qty(p.used)}</td>{w.showPricing && <td className="is-num">{p.price != null ? "$" + p.price.toFixed(2) : "—"}</td>}</tr>)}</tbody></table>}
    </div>
    <div className="wp-panel-sec"><p className="wp-card-title">Recent mud reports <span>{w.reports}</span></p>
      {!reports.length && <p className="wp-muted">No mud reports recorded.</p>}
      {reports.map((r) => can("wells")
        ? <a key={r.id} className="wp-mini-row" href={"/wells/" + encodeURIComponent(id) + "/fluids/reports/" + encodeURIComponent(r.id)} target="_blank" rel="noopener noreferrer"><b>{r.n ? "Report " + r.n : "Report"}{r.date ? " · " + fmtDate(r.date) : ""}</b><span>{[r.section, r.mud].filter(Boolean).join(" · ")}</span></a>
        : <p key={r.id} className="wp-mini-row"><b>{r.n ? "Report " + r.n : "Report"}{r.date ? " · " + fmtDate(r.date) : ""}</b><span>{[r.section, r.mud].filter(Boolean).join(" · ")}</span></p>)}
    </div>
    {docs.length > 0 && <div className="wp-panel-sec"><p className="wp-card-title">Documents</p>
      {docs.map((d, i) => <a key={i} className="wp-mini-row" href={d.url} target="_blank" rel="noopener noreferrer"><b>{d.name}</b><span>{[d.kind, d.date ? fmtDate(d.date) : ""].filter(Boolean).join(" · ")}</span></a>)}</div>}
    {can("wells") && <div className="wp-panel-actions"><a className="wp-btn is-primary" href={"/wells/" + encodeURIComponent(id)} target="_blank" rel="noopener noreferrer">Open in Wells<ExternalLink size={15} aria-hidden="true" /></a></div>}
  </div>;
}

const MON_S = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (m: string) => { const [y, mm] = m.split("-"); return MON_S[Number(mm) - 1] + " " + y; };

/** Small monthly production chart: oil, gas and water bars side by side, oldest on the left. */
function ProductionChart({ rows }: { rows: AerWellDetail["production"] }) {
  const W = 320, H = 120, pad = 4, n = rows.length, gw = (W - pad * 2) / Math.max(1, n);
  const max = Math.max(1, ...rows.flatMap((r) => [r.oil, r.gas, r.water]));
  const colors = { oil: "#2f9e6b", gas: "#e0524a", water: "#3b82c4" } as const;
  const bw = Math.max(1.5, (gw - 2) / 3);
  return <div className="wp-prod">
    <svg viewBox={"0 0 " + W + " " + H} role="img" aria-label="Monthly production" preserveAspectRatio="none">
      {rows.map((r, i) => (["oil", "gas", "water"] as const).map((k, j) => { const h = (r[k] / max) * (H - 8); return <rect key={r.m + k} x={pad + i * gw + 1 + j * bw} y={H - 4 - h} width={bw} height={h} fill={colors[k]} rx={0.5} />; }))}
      <line x1={0} x2={W} y1={H - 4} y2={H - 4} className="wp-prod-axis" />
    </svg>
    <div className="wp-prod-x"><span>{monthLabel(rows[0].m)}</span><span>{monthLabel(rows[n - 1].m)}</span></div>
    <div className="wp-prod-legend"><span><i style={{ background: colors.oil }} />Oil (m³)</span><span><i style={{ background: colors.gas }} />Gas (10³ m³)</span><span><i style={{ background: colors.water }} />Water (m³)</span></div>
  </div>;
}

/** Summary of an AER well (recent spud or near the selected licence), plus details loaded only when it is opened. There is no AER well page, so no link. */
function AerPanel({ id, data }: { id: string; data: HomeData }) {
  let a: (AerWell | Spud) | undefined = (data.spuds || []).find((s) => s.licence === id);
  let km: number | null = null;
  if (!a) for (const [, v] of aroundCache) { const hit = v.aer.find((x) => x.licence === id); if (hit) { a = hit; km = hit.km; break; } }
  const [d, setD] = useState<AerWellDetail | null>(aerWellCache.get(id) || null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    if (!d) loadAerWell(id).then((x) => live && setD(x)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!a && !d && failed) return <p className="wp-empty">Details for this AER well are not loaded.</p>;
  const name = a?.name || d?.name || "Licence " + id;
  const operator = a?.operator || d?.operator || "";
  const spud = a?.spud || d?.spud || null;
  const td = d?.td ?? a?.td ?? null;
  const formation = d?.formation || a?.formation || "";
  return <div className="wp-panel">
    <div className="wp-panel-head"><div className="wp-row-text"><b>{name}</b><small>{operator}</small></div></div>
    <div className="wp-panel-sec"><dl className="wp-mini-kv">
      <dt>Licence</dt><dd className="is-mono">{id}</dd>
      <dt>Spud</dt><dd>{spud ? fmtDate(spud) : "—"}</dd>
      <dt>Total depth</dt><dd>{td ? qty(td) + " m" : "—"}{d?.tvd ? <small className="wp-muted"> · TVD {qty(d.tvd)} m</small> : null}</dd>
      <dt>Formation</dt><dd>{formation || (d || failed ? "—" : "…")}</dd>
      {d && <><dt>Status</dt><dd>{d.status || "—"}{d.statusDate && d.status ? <small className="wp-muted"> · {fmtDate(d.statusDate)}</small> : null}</dd>
      <dt>Fluid</dt><dd>{d.fluid || "—"}</dd>
      <dt>Well type</dt><dd>{d.wellType || "—"}</dd></>}
      {km != null && <><dt>From licence</dt><dd>{km.toFixed(1)} km</dd></>}
    </dl></div>
    {!d && !failed && <WpLoader label="Loading well details…" />}
    {d && <div className="wp-panel-sec"><p className="wp-card-title">Production <span>monthly</span></p>
      {d.production.length ? <ProductionChart rows={d.production} /> : <p className="wp-muted">No production reported</p>}</div>}
    {d?.frac && <div className="wp-panel-sec"><p className="wp-card-title">Frac</p>
      {d.frac.jobs.slice(0, 4).map((j, i) => <p key={i} className="wp-mini-row"><b>{j.start ? fmtDate(j.start) : "—"}{j.end && j.end !== j.start ? " – " + fmtDate(j.end) : ""}</b><span>{[j.stages ? j.stages + " stages" : "", j.water ? qty(j.water) + " m³ water" : ""].filter(Boolean).join(" · ")}</span></p>)}
      {d.frac.purposes.length > 0 && <p className="wp-muted">Main additives: {d.frac.purposes.join(", ")}</p>}</div>}
    {d && d.pressureTests.length > 0 && <div className="wp-panel-sec"><p className="wp-card-title">Pressure tests</p>
      {d.pressureTests.map((t, i) => <p key={i} className="wp-mini-row"><b>{t.date ? fmtDate(t.date) : "—"}</b><span>{[t.kind, t.kpa ? qty(t.kpa) + " kPa" : "", t.depth ? "at " + qty(t.depth) + " m" : ""].filter(Boolean).join(" · ")}</span></p>)}</div>}
  </div>;
}
