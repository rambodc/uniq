import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import PageShell from "../auth/Shell";
import { useAuth } from "../auth/AuthContext";
import { errorText, loadLicence, startDraft, type LicenceData } from "./api";
import { BASE, Head, StatusChip, fmtDate, qty, useBack, useScrollMemory, WpLoader } from "./ui";
import MiniMap from "./MiniMap";

const memo = new Map<string, LicenceData>();

export default function LicencePage() {
  const { licence = "" } = useParams();
  const [data, setData] = useState<LicenceData | null>(memo.get(licence) || null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false), [ran, setRan] = useState(false);
  const [starting, setStarting] = useState(false), [startError, setStartError] = useState("");
  const back = useBack(BASE);
  const navigate = useNavigate();
  const { can } = useAuth();
  useScrollMemory("licence." + licence, !!data);

  useEffect(() => {
    let live = true;
    loadLicence(licence).then((d) => { memo.set(licence, d); if (live) setData(d); }).catch((e) => live && setError(errorText(e, "This licence could not be loaded.")));
    return () => { live = false; };
  }, [licence]);

  const start = async () => {
    setStarting(true); setStartError("");
    try { await startDraft(licence, data?.templates[0]?.id || "t1"); memo.delete(licence); navigate(BASE + "/p/" + licence, { replace: false }); }
    catch (e) { setStartError(errorText(e)); setStarting(false); }
  };

  const l = data?.licence;
  const status = data?.program?.status || "new";
  const basis = (data?.nearby || []).slice(0, 6);
  const systems = new Map<string, number>();
  for (const w of basis) if (w.systemName) systems.set(w.systemName, (systems.get(w.systemName) || 0) + 1);
  return <PageShell title={l?.name || "Licence"} appId="wellPlanner" back onBack={back} hideHead>
    <div className="wp">
      {error && <p className="wp-error">{error}</p>}
      {!data && !error && <WpLoader block label="Loading licence…" />}
      {l && data && <>
        <Head eyebrow={"Well Planner · Licence " + l.licence} title={l.name} chip={<StatusChip status={status} />} />
        <div className="wp-two">
          <div className="wp-col">
            <section className="wp-card">
              <p className="wp-card-title">Drilling fluid program</p>
              {data.templates.slice(0, 1).map((t) => <Link key={t.id} className="wp-pick" to={BASE + "/settings/templates/" + t.id}><span className="wp-pick-icon"><FileText size={16} aria-hidden="true" /></span><span>{t.name} · {t.title}</span><ChevronRight size={17} aria-hidden="true" /></Link>)}
              {status === "new"
                ? <button type="button" className="wp-btn is-primary is-big" disabled={starting} onClick={start}>{starting ? "Starting…" : "Start draft"}</button>
                : <Link className="wp-btn is-primary is-big" to={BASE + "/p/" + l.licence}>Open program</Link>}
              {startError && <p className="wp-error">{startError}</p>}
            </section>
            <section className="wp-card wp-facts">
              <dl>
                <Fact k="Operator" v={l.operator} />
                <Fact k="Licence" v={l.licence} mono />
                <Fact k="UWI" v={l.uwi} mono />
                <Fact k="Issued" v={fmtDate(l.issued)} />
                <Fact k="Field" v={l.field} />
                <Fact k="Target" v={l.zone} />
                <Fact k="Well type" v={l.wellType} />
                <Fact k="Projected depth" v={l.md ? qty(l.md) + " m MD" : "—"} />
                {more && <>
                  <Fact k="Surface location" v={l.lsd} mono />
                  <Fact k="Surface offsets" v={l.surfaceOffsets} />
                  <Fact k="Substance" v={l.substance} />
                  <Fact k="Purpose" v={l.purpose} />
                  <Fact k="AER class" v={l.aerClass} />
                  <Fact k="Mineral rights" v={l.mineralRights} />
                  <Fact k="Field centre" v={l.fieldCentre} />
                  <Fact k="Latitude, longitude" v={l.lat != null ? l.lat.toFixed(5) + ", " + (l.lon ?? 0).toFixed(5) : "—"} mono />
                </>}
              </dl>
              <button type="button" className="wp-expand" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Fewer licence details" : "More licence details"}<ChevronDown size={16} aria-hidden="true" /></button>
            </section>
          </div>
          <div className="wp-col">
            {l.lat != null && l.lon != null && <section className="wp-card is-flush"><MiniMap center={{ lat: l.lat, lon: l.lon }} wells={data.nearby} /></section>}
            <section className="wp-card is-list">
              <p className="wp-card-title">Nearby UniqEnergy wells</p>
              {!data.nearby.length && <p className="wp-muted">None within 5 km.</p>}
              {data.nearby.map((w) => {
                const inner = <><span className="wp-row-text"><b>{w.name}</b></span><span className="wp-km">{w.km.toFixed(2)} km</span>{can("wells") && <ChevronRight size={17} aria-hidden="true" />}</>;
                return can("wells") ? <a key={w.id} className="wp-row" href={"/wells/" + encodeURIComponent(w.id)} target="_blank" rel="noopener noreferrer">{inner}</a> : <div key={w.id} className="wp-row">{inner}</div>;
              })}
              {basis.length > 0 && <>
                <button type="button" className="wp-expand is-row" aria-expanded={ran} onClick={() => setRan(!ran)}>What the {basis.length} closest ran<ChevronDown size={16} aria-hidden="true" /></button>
                {ran && <div className="wp-ran">
                  {[...systems.entries()].map(([name, n]) => <p key={name}><b>{name}</b> · {n} of {basis.length} wells</p>)}
                  <table className="wp-table">
                    <thead><tr><th>Well</th><th>System</th><th>Top products</th></tr></thead>
                    <tbody>{basis.map((w) => <tr key={w.id}><td>{w.name}</td><td>{w.systemName || "—"}</td><td>{w.products.slice(0, 4).map((p) => p.name + " " + qty(p.used)).join(" · ") || "—"}</td></tr>)}</tbody>
                  </table>
                </div>}
              </>}
            </section>
          </div>
        </div>
      </>}
    </div>
  </PageShell>;
}

function Fact({ k, v, mono }: { k: string; v: string | null | undefined; mono?: boolean }) {
  return <div className="wp-fact"><dt>{k}</dt><dd className={mono ? "is-mono" : ""}>{v || "—"}</dd></div>;
}
