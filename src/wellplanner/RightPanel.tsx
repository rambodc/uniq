import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, ExternalLink, X } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { aroundCache, errorText, licenceCache, loadAround, loadLicence, loadWell, startDraft, wellCache, type AerWell, type HomeData, type LicenceData, type LicenceRow, type AroundData, type Spud, type Status, type WellSummary } from "./api";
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
  const [error, setError] = useState(""), [starting, setStarting] = useState(false);
  const navigate = useNavigate();
  const { can } = useAuth();
  useEffect(() => {
    let live = true;
    if (!lic) loadLicence(row.licence).then((d) => live && setLic(d)).catch((e) => live && setError(errorText(e, "Nearby data could not be loaded.")));
    if (!around) loadAround(row.licence).then((d) => live && setAround(d)).catch(() => live && setAround({ aer: [], formations: { well: null, avg: [] } }));
    return () => { live = false; };
  }, [row.licence]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    setStarting(true); setError("");
    try { await startDraft(row.licence, lic?.templates[0]?.id || "t1"); licenceCache.delete(row.licence); navigate(BASE + "/p/" + row.licence); } catch (e) { setError(errorText(e)); setStarting(false); }
  };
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
      <Link className="wp-btn" to={BASE + "/licence/" + row.licence}>Open licence<ChevronRight size={15} aria-hidden="true" /></Link>
      {status === "new" ? <button type="button" className="wp-btn is-primary" disabled={starting || !lic} onClick={start}>{starting ? "Starting…" : "Start draft"}</button> : <Link className="wp-btn is-primary" to={BASE + "/p/" + row.licence}>Open program</Link>}
    </div>
  </div>;
}

/** Read-only summary of a UniqEnergy well. The full well page opens in Wells, in a new tab. */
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
  return <div className="wp-panel">
    <div className="wp-panel-head"><div className="wp-row-text"><b>{w.name}</b><small>{[w.operator, w.licence && "Licence " + w.licence].filter(Boolean).join(" · ")}</small></div></div>
    <div className="wp-kpis">
      <div><b>{w.td ? qty(w.td) + " m" : "—"}</b><small>Total depth</small></div>
      <div><b>{w.reports}</b><small>Mud reports</small></div>
      <div><b>{w.lastReport ? fmtDate(w.lastReport) : "—"}</b><small>Last report</small></div>
    </div>
    <div className="wp-panel-sec"><dl className="wp-mini-kv">
      <dt>Spud</dt><dd>{w.spud ? fmtDate(w.spud) : "—"}</dd>
      <dt>Released</dt><dd>{w.released ? fmtDate(w.released) : "—"}</dd>
      <dt>Formation</dt><dd>{w.formation || "—"}</dd>
      <dt>Field</dt><dd>{w.field || "—"}</dd>
      {(w.contractor || w.rig) && <><dt>Drilled by</dt><dd>{[w.contractor, w.rig && "Rig " + w.rig].filter(Boolean).join(" · ")}</dd></>}
    </dl></div>
    <div className="wp-panel-sec"><p className="wp-card-title">Products used {w.showPricing && <span>with price</span>}</p>
      {!w.products.length && <p className="wp-muted">No products recorded.</p>}
      {w.products.length > 0 && <table className="wp-table"><thead><tr><th>Product</th><th className="is-num">Used</th>{w.showPricing && <th className="is-num">Price</th>}</tr></thead>
        <tbody>{w.products.map((p, i) => <tr key={p.name + i}><td>{p.name}<small className="wp-muted"> {p.unit}</small></td><td className="is-num">{qty(p.used)}</td>{w.showPricing && <td className="is-num">{p.price != null ? "$" + p.price.toFixed(2) : "—"}</td>}</tr>)}</tbody></table>}
    </div>
    {can("wells") && <div className="wp-panel-actions"><a className="wp-btn is-primary" href={"/wells/" + encodeURIComponent(id)} target="_blank" rel="noopener noreferrer">Open in Wells<ExternalLink size={15} aria-hidden="true" /></a></div>}
  </div>;
}

/** Short summary of an AER well (recent spud or near the selected licence). There is no AER well page, so no link. */
function AerPanel({ id, data }: { id: string; data: HomeData }) {
  let a: (AerWell | Spud) | undefined = (data.spuds || []).find((s) => s.licence === id);
  let km: number | null = null;
  if (!a) for (const [, v] of aroundCache) { const hit = v.aer.find((x) => x.licence === id); if (hit) { a = hit; km = hit.km; break; } }
  if (!a) return <p className="wp-empty">Details for this AER well are not loaded.</p>;
  return <div className="wp-panel">
    <div className="wp-panel-head"><div className="wp-row-text"><b>{a.name || "Licence " + a.licence}</b><small>{a.operator}</small></div></div>
    <div className="wp-panel-sec"><dl className="wp-mini-kv">
      <dt>Licence</dt><dd className="is-mono">{a.licence}</dd>
      <dt>Spud</dt><dd>{a.spud ? fmtDate(a.spud) : "—"}</dd>
      <dt>Depth</dt><dd>{a.td ? qty(a.td) + " m" : "—"}</dd>
      <dt>Formation</dt><dd>{a.formation || "—"}</dd>
      {km != null && <><dt>From licence</dt><dd>{km.toFixed(1)} km</dd></>}
    </dl></div>
  </div>;
}
