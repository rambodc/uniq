import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Link, useNavigate, useParams } from "react-router-dom";
import PageShell from "../auth/Shell";
import { useAuth } from "../auth/AuthContext";
import { aroundCache, errorText, licenceCache, loadAround, loadLicence, startDraft, type AroundData, type LicenceData } from "./api";
import { BASE, DesktopNote, Head, StatusChip, fmtDate, qty, useBack, useIsDesktop, useScrollMemory, WpLoader } from "./ui";
import MiniMap from "./MiniMap";
import Formations from "./Formations";
import { RightPanel } from "./RightPanel";
import type { Pick } from "./HomeMap";
import type { HomeData } from "./api";

export default function LicencePage() {
  const { licence = "" } = useParams();
  const [data, setData] = useState<LicenceData | null>(licenceCache.get(licence) || null);
  const [around, setAround] = useState<AroundData | null>(aroundCache.get(licence) || null);
  const [error, setError] = useState("");
  const [params, setParams] = useSearchParams();
  const sel = params.get("sel") || "", wellId = params.get("well") || "", aerId = params.get("aer") || "";
  const pick: Pick = sel ? { kind: "lic", id: sel } : wellId ? { kind: "well", id: wellId } : aerId ? { kind: "aer", id: aerId } : null;
  const setPick = (p: Pick) => { const n = new URLSearchParams(params); n.delete("sel"); n.delete("well"); n.delete("aer"); if (p) n.set(p.kind === "lic" ? "sel" : p.kind === "well" ? "well" : "aer", p.id); setParams(n, { replace: true }); };
  const [tab, setTab] = useState<"uniq" | "aer">("uniq");
  const [starting, setStarting] = useState(false), [startError, setStartError] = useState("");
  const back = useBack(BASE);
  const navigate = useNavigate();
  const desk = useIsDesktop();
  const { can } = useAuth();
  useScrollMemory("licence." + licence, !!data);

  useEffect(() => {
    let live = true;
    loadLicence(licence).then((d) => live && setData(d)).catch((e) => live && setError(errorText(e, "This licence could not be loaded.")));
    loadAround(licence).then((d) => live && setAround(d)).catch(() => live && setAround({ aer: [], formations: { well: null, avg: [] } }));
    return () => { live = false; };
  }, [licence]);

  const start = async () => {
    setStarting(true); setStartError("");
    try { await startDraft(licence, data?.templates[0]?.id || "t1"); licenceCache.delete(licence); navigate(BASE + "/p/" + licence); }
    catch (e) { setStartError(errorText(e)); setStarting(false); }
  };

  const l = data?.licence;
  const status = data?.program?.status || "new";
  const systems = new Map<string, number>();
  for (const w of data?.nearby || []) if (w.systemName) systems.set(w.systemName, (systems.get(w.systemName) || 0) + 1);
  const products = new Map<string, number>();
  for (const w of data?.nearby || []) for (const p of w.products.slice(0, 8)) products.set(p.name, (products.get(p.name) || 0) + 1);
  const topProducts = [...products.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x[0]);
  const aerNear = (around?.aer || []).filter((w) => w.km <= 5);
  return <PageShell title={l?.name || "Licence"} appId="wellPlanner" back onBack={(e) => { if (pick) { e?.preventDefault(); setPick(null); return; } back(e); }} hideHead>
    <div className="wp">
      {error && <p className="wp-error">{error}</p>}
      {!data && !error && <WpLoader block label="Loading licence…" />}
      {l && data && <>
        <Head eyebrow={"Well Planner · Licence " + l.licence} title={l.name} chip={<StatusChip status={status} />}
          actions={desk ? (status === "new" ? <button type="button" className="wp-btn is-primary" disabled={starting} onClick={start}>{starting ? "Starting…" : "Start draft"}</button> : <Link className="wp-btn is-primary" to={BASE + "/p/" + l.licence}>Open program</Link>) : undefined} />
        <p className="wp-muted">{[l.operator, l.field, l.zone, "Issued " + fmtDate(l.issued)].filter(Boolean).join(" · ")}</p>
        {startError && <p className="wp-error">{startError}</p>}
        {!desk && <DesktopNote what="plan this well" />}
        {desk && <div className="wp-lwrap"><div className="wp-lgrid">
          <section className="wp-card">
            <p className="wp-card-title">The well</p>
            <dl className="wp-mini-kv">
              <dt>Licence</dt><dd className="is-mono">{l.licence}</dd><dt>UWI</dt><dd className="is-mono">{l.uwi || "—"}</dd><dt>Type</dt><dd>{l.wellType || "—"}</dd>
              <dt>Projected MD</dt><dd>{l.md ? qty(l.md) + " m" : "—"}</dd><dt>Target</dt><dd>{l.zone || "—"}</dd><dt>Surface</dt><dd className="is-mono">{l.lsd || "—"}</dd>
              <dt>Offsets</dt><dd>{l.surfaceOffsets || "—"}</dd><dt>Location</dt><dd>{l.lat == null ? "—" : l.approx ? "Approximate (from the survey location)" : l.lat.toFixed(5) + ", " + (l.lon ?? 0).toFixed(5)}</dd>
            </dl>
            <p className="wp-card-title">Formations at this location <span>AGS, TVD</span></p>
            <Formations data={around} zone={l.zone} max={12} />
          </section>
          <section className="wp-card is-flush wp-lmap">
            {l.lat != null && l.lon != null ? <MiniMap center={{ lat: l.lat, lon: l.lon }} wells={data.nearby.map((w) => ({ ...w, id: w.id }))} aer={aerNear.map((w) => ({ ...w, id: w.licence }))} pick={pick} onPick={setPick} hereLicence={l.licence} /> : <p className="wp-empty">This licence has no location yet.</p>}
          </section>
          <section className="wp-card">
            <p className="wp-card-title">What nearby UniqEnergy wells ran</p>
            {!systems.size && <p className="wp-muted">No nearby UniqEnergy wells.</p>}
            {[...systems.entries()].map(([name, n]) => <p key={name} className="wp-mini-row"><b>{name}</b><span>{n} wells</span></p>)}
            {topProducts.length > 0 && <p className="wp-muted">Top products: {topProducts.join(", ")}</p>}
            <p className="wp-card-title">Nearby wells</p>
            <div className="wp-seg" role="tablist"><button type="button" role="tab" aria-selected={tab === "uniq"} className={tab === "uniq" ? "is-on" : ""} onClick={() => setTab("uniq")}>UniqEnergy {data.nearbyCount}</button><button type="button" role="tab" aria-selected={tab === "aer"} className={tab === "aer" ? "is-on" : ""} onClick={() => setTab("aer")}>AER {around ? (aerNear.length >= 80 ? "80+" : aerNear.length) + " within 5 km" : "…"}</button></div>
            <div className="wp-scroll-x"><table className="wp-table">
              <thead><tr><th>Well</th><th className="is-num">km</th><th className="is-num">TD m</th><th>Spud</th></tr></thead>
              <tbody>
                {tab === "uniq" && data.nearby.map((w) => <tr key={w.id}><td>{can("wells") ? <a href={"/wells/" + encodeURIComponent(w.id)} target="_blank" rel="noopener noreferrer">{w.name}</a> : w.name}</td><td className="is-num">{w.km.toFixed(1)}</td><td className="is-num">{w.td ? qty(w.td) : "—"}</td><td>{w.spud ? fmtDate(w.spud) : "—"}</td></tr>)}
                {tab === "aer" && (around?.aer || []).slice(0, 40).map((w) => <tr key={w.licence}><td>{w.name}<small className="wp-muted"> {w.operator}</small></td><td className="is-num">{w.km.toFixed(1)}</td><td className="is-num">{w.td ? qty(w.td) : "—"}</td><td>{w.spud ? fmtDate(w.spud) : "—"}</td></tr>)}
              </tbody>
            </table></div>
            {tab === "aer" && !around && <WpLoader label="Loading AER wells…" />}
          </section>
        </div>
        {pick && <aside className="wp-right wp-lright" aria-label="Details"><RightPanel pick={pick} data={miniHome()} statusOf={() => status} licenceRow={l} onClose={() => setPick(null)} onPick={setPick} /></aside>}
        </div>}
      </>}
    </div>
  </PageShell>;
}

/** The licence page has no home data; the AER panel finds nearby AER wells in the around cache, and spuds are not needed here. */
function miniHome(): HomeData { return { days: 45, licences: [], status: {}, wells: [], spuds: [] }; }
