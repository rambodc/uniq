import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Map as MlMap } from "maplibre-gl";
import { ArrowUpRight, ChevronRight, Maximize2, Minimize2, Minus, Monitor, Plus, RotateCcw, X } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { aroundCache, errorText, licenceCache, loadAround, loadLicence, startDraft, type AroundData, type LicenceData } from "../api";
import { BASE, StatusChip, WpLoader, useIsDesktop } from "../ui";
import Formations from "../Formations";
import PlannerMap, { loadLayers, saveLayers, type Layers, type MapView } from "../home/PlannerMap";
import { niceDate } from "../home/state";

export const RADII = [2, 5, 10, 25];
const m0 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : Math.round(v).toLocaleString("en-US") + " m");
const m1 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m");
const kmTxt = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toString()) + " km";
/** Bounds that hold a radius ring around a point. */
export function ringBounds(lat: number, lon: number, km: number): [number, number, number, number] {
  const dLat = km / 110.57, dLon = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}
const wellHref = (id: string, from: string) => "/wells/" + encodeURIComponent(id) + "/info?from=" + encodeURIComponent(from);
const licHref = (id: string) => BASE + "/licence/" + encodeURIComponent(id);

export type LicencePanel = { onFull: () => void; onClose: () => void; onExpand: (r: number) => void };
export type LicenceMode = "full" | "panel" | "phone";

/** The licence page. One component in three frames: the full page, the right panel of the home (panel) and the phone page.
 *  r = map radius (2 / 5 / 10 / 25 km); expanded = the map fills the page (a page state, not a popup). */
export default function LicenceView({ licence, mode, panel, r, onRadius, expanded, onExpand, onAround }: {
  licence: string; mode: LicenceMode; panel?: LicencePanel; r: number; onRadius: (r: number) => void; expanded?: boolean; onExpand?: (on: boolean) => void; onAround?: (a: AroundData | null) => void;
}) {
  const [data, setData] = useState<LicenceData | null>(licenceCache.get(licence) || null);
  const [around, setAround] = useState<AroundData | null>(aroundCache.get(licence) || null);
  const [error, setError] = useState(""), [aroundError, setAroundError] = useState("");
  const [starting, setStarting] = useState(false), [startError, setStartError] = useState("");
  const [tab, setTab] = useState("overview");
  const [more, setMore] = useState<Record<string, boolean>>({});
  const [layers, setLayersState] = useState<Layers>(loadLayers);
  const setLayers = (l: Layers) => { setLayersState(l); saveLayers(l); };
  const desk = useIsDesktop();
  const navigate = useNavigate();
  const { can } = useAuth();
  const mapRef = useRef<MlMap | null>(null);
  const secs = useRef<Record<string, HTMLElement | null>>({});
  const cbAround = useRef(onAround);
  useEffect(() => { cbAround.current = onAround; });
  const compact = mode !== "full";
  const loc = useLocation();
  const printAsked = mode === "full" && new URLSearchParams(loc.search).get("print") === "1";

  useEffect(() => {
    let live = true;
    loadLicence(licence).then((d) => live && setData(d)).catch((e) => live && setError(errorText(e, "This licence could not be loaded.")));
    const cachedAround = aroundCache.get(licence);
    if (cachedAround) cbAround.current?.(cachedAround);
    else loadAround(licence).then((a) => { if (live) { setAround(a); cbAround.current?.(a); } }).catch((e) => live && setAroundError(errorText(e, "Nearby wells could not be loaded.")));
    return () => { live = false; };
  }, [licence]);
  useEffect(() => () => cbAround.current?.(null), []);

  // Report from the panel opens the full page with ?print=1: print once the page and its map have loaded, then drop
  // ?print=1 from the URL (same history entry) so Back, refresh or reopening the page never opens the print dialog again.
  const printed = useRef(false);
  useEffect(() => {
    if (!printAsked || printed.current || !data || !around) return;
    const strip = () => {
      const u = new URL(window.location.href);
      if (!u.searchParams.has("print")) return;
      u.searchParams.delete("print");
      window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    };
    const t = setTimeout(() => {
      printed.current = true;
      window.addEventListener("afterprint", strip, { once: true });
      window.print();
      strip();
    }, 2500);
    return () => clearTimeout(t);
  }, [printAsked, data, around]);
  const l = data?.licence;
  const status = data?.program?.status || "new";
  const homeRow = around?.licences.find((x) => x.licence === licence);
  const pin = useMemo(() => (l && l.lat != null && l.lon != null ? { lat: l.lat, lon: l.lon } : null), [l]);
  const within = useMemo(() => {
    const a = around;
    return {
      uniq: (a?.uniq || []).filter((w) => w.km <= r), aerCount: (a?.aerPoints || []).filter((p) => p[2] <= r).length, aer: (a?.aer || []).filter((w) => w.km <= r),
      lic: (a?.licences || []).filter((x) => x.km <= r),
    };
  }, [around, r]);
  const mapLic = useMemo(() => (around?.licences || []).map((x) => ({ licence: x.licence, lat: x.lat as number, lon: x.lon as number, status: x.status })), [around]);
  const mapWells = useMemo(() => (around?.uniq || []).map((w) => [w.id, w.name, w.lat, w.lon] as [string, string, number, number]), [around]);
  const mapAer = useMemo(() => (around?.aerPoints || []).map((p) => [p[0], p[1]] as [number, number]), [around]);
  const view: MapView = pin ? { bounds: ringBounds(pin.lat, pin.lon, r * 1.12) } : { center: [-113.5, 53.5], zoom: 6 };
  const fit = (radius = r) => { if (pin) mapRef.current?.fitBounds(ringBounds(pin.lat, pin.lon, radius * 1.12), { padding: 24, duration: 500 }); };
  const lastR = useRef(r);
  useEffect(() => { if (lastR.current !== r) { lastR.current = r; fit(r); } });

  const start = async () => {
    setStarting(true); setStartError("");
    try { await startDraft(licence, data?.templates[0]?.id || "t1"); licenceCache.delete(licence); navigate(BASE + "/p/" + licence); }
    catch (e) { setStartError(errorText(e)); setStarting(false); }
  };
  const here = typeof window === "undefined" ? BASE : window.location.pathname + window.location.search;
  const openWell = (id: string) => window.open(wellHref(id, here), "_blank", "noopener");
  const openLic = (id: string) => window.open(licHref(id), "_blank", "noopener");
  const jump = (k: string) => { setTab(k); secs.current[k]?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  const mapCard = (big: boolean) => <div className={"wpl-map" + (big ? " is-big" : "")}>
    {pin ? <PlannerMap licences={mapLic} wells={mapWells} aer={mapAer} layers={layers} selected={licence} pin={pin} radius={r} view={view}
      onPickLicence={(id) => id !== licence && openLic(id)} onPickWell={openWell} onReady={(m) => { mapRef.current = m; }} /> : <p className="wpl-nomap">No location for this licence yet.</p>}
    <div className="wpl-mtl">
      <div className="wpm-seg" role="group" aria-label="Radius">{!compact && <em>Radius</em>}{RADII.map((x) => <button key={x} type="button" className={x === r ? "on" : ""} aria-pressed={x === r} onClick={() => onRadius(x)}>{x} km</button>)}</div>
    </div>
    <div className="wpl-mtr">
      {compact && <button type="button" className="wpm-ib" aria-label="Reset view" onClick={() => fit()}><RotateCcw size={15} /></button>}
      {big ? null : compact ? <button type="button" className="wpm-ib" aria-label="Expand map" onClick={() => (panel ? panel.onExpand(r) : onExpand?.(true))}><Maximize2 size={15} /></button>
        : <button type="button" className="wpm-chip" onClick={() => onExpand?.(true)}><Maximize2 size={14} aria-hidden="true" />Expand</button>}
      <div className="wpm-zoom"><button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={15} /></button><button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={15} /></button></div>
    </div>
    <div className="wpl-mbl">
      <LayerChips layers={layers} onChange={setLayers} />
      {!compact && <button type="button" className="wpm-chip" onClick={() => fit()}><RotateCcw size={13} aria-hidden="true" />Reset view</button>}
    </div>
  </div>;

  if (expanded && l) return <div className="wpl-x">
    <div className="wpl-xbar">
      <button type="button" className="wpl-xback" onClick={() => onExpand?.(false)}><Minimize2 size={16} aria-hidden="true" />Collapse map</button>
      <div className="wpl-xt"><b>{l.name}</b><small>Licence {l.licence} · {r} km zone</small></div>
    </div>
    {mapCard(true)}
  </div>;

  const body = <div className={"wpl" + (compact ? " is-compact" : "") + (mode === "phone" ? " is-phone" : "")}>
    <div className="wpl-printhead"><img src="/brand/uniqenergy-logo-light-text.png" alt="UniqEnergy" /></div>
    {error && <p className="wp-error">{error}</p>}
    {!data && !error && <WpLoader block label="Loading licence…" />}
    {l && <>
      <header className="wpl-head">
        <div className="wpl-head-t">
          <p className="wpl-eyebrow">Well Planner · Licence {l.licence}</p>
          <h1>{l.name}</h1>
          <div className="wpl-sub"><StatusChip status={status === "new" && homeRow?.status === "spudded" ? "spudded" : status} /><span>{[l.operator, l.field && !/^undefined$/i.test(l.field) ? l.field : "", l.zone, l.issued ? "Issued " + niceDate(l.issued) : ""].filter(Boolean).join(" · ")}</span></div>
          {status === "new" && homeRow?.status === "spudded" && homeRow.spud && <p className="wpl-spud">Spudded {niceDate(homeRow.spud)}{homeRow.contractor ? " · " + homeRow.contractor : ""}{homeRow.rig ? " · Rig " + homeRow.rig : ""}</p>}
        </div>
        {mode !== "phone" && desk && <div className="wpl-acts">
          <button type="button" className="wp-btn" onClick={() => (panel ? navigate(licHref(licence) + "?print=1") : window.print())}>Report</button>
          {status === "new" ? <button type="button" className="wp-btn is-primary" disabled={starting} onClick={start}>{starting ? "Starting…" : "Start draft"}</button>
            : <Link className="wp-btn is-primary" to={BASE + "/p/" + l.licence}>Open draft</Link>}
        </div>}
      </header>
      {mode === "phone" && <p className="wpl-note"><Monitor size={15} aria-hidden="true" />View only on mobile. Open on desktop to start or edit a draft.</p>}
      {startError && <p className="wp-error">{startError}</p>}
      <nav className="wpl-tabs" aria-label="Licence sections">{[["overview", "Overview"], ["licence", "Licence"], ["nearby", "Nearby"], ["formations", "Formations"]].map(([k, t]) =>
        <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => jump(k)}>{t}</button>)}</nav>

      <section ref={(e) => { secs.current.overview = e; }} className="wpl-kpis" aria-label="Summary">
        <Kpi label="Projected depth" value={m0(l.md)} sub={l.zone || "—"} />
        <Kpi label="UniqEnergy wells" value={around ? String(within.uniq.length) : "…"} sub={"within " + r + " km"} />
        <Kpi label="AER wells" value={around ? within.aerCount.toLocaleString("en-US") : "…"} sub={"within " + r + " km"} />
        <Kpi label="Other licences" value={around ? String(within.lic.length) : "…"} sub={"within " + r + " km · last 100 days"} />
        <Kpi label="Pad / twin wells" value={around ? String(around.pad.length) : "…"} sub={l.surface ? "on " + l.surface : "same location"} />
      </section>
      {aroundError && <p className="wp-error">{aroundError}</p>}
      {mapCard(false)}

      <div className="wpl-grid">
        <section ref={(e) => { secs.current.licence = e; }} className="wpl-card">
          <h2>Licence details <small>As filed in the AER ST1 daily list</small></h2>
          <dl className="wpl-facts">
            <Fact k="Well name" v={l.name} /><Fact k="Licence number" v={l.licence} /><Fact k="Mineral rights" v={l.mineralRights} />
            <Fact k="Ground elevation" v={m1(l.elevation)} /><Fact k="Unique identifier" v={l.uwi} mono /><Fact k="Surface co-ordinates" v={l.surfaceOffsets} />
            <Fact k="AER field centre" v={l.fieldCentre} /><Fact k="Projected depth" v={m0(l.md)} /><Fact k="AER classification" v={l.aerClass} />
            <Fact k="Field" v={l.field} /><Fact k="Terminating zone" v={l.zone} /><Fact k="Drilling operation" v={l.drilling} />
            <Fact k="Well purpose" v={l.purpose} /><Fact k="Well type" v={l.type} /><Fact k="Substance" v={l.substance} />
            <Fact k="Licensee" v={l.operator} /><Fact k="Surface location" v={l.surface} mono /><Fact k="Issued" v={niceDate(l.issued)} />
          </dl>
        </section>
        <div className="wpl-col">
          <section className="wpl-card">
            <h2>Pad and twin wells {around && <small>{around.pad.length}</small>}</h2>
            {!around ? <WpLoader label="Loading…" /> : around.pad.length === 0 ? <p className="wpl-empty">No other licences on this pad.</p> :
              <ul className="wpl-rows">{around.pad.map((p) => <li key={p.licence}><button type="button" className="wpl-row" onClick={() => openLic(p.licence)}>
                <span className="wpl-row-m"><b>{p.name}</b><small>{p.operator} · Licence {p.licence}{p.issued ? " · Issued " + niceDate(p.issued) : ""}</small></span>
                <span className="wpl-row-r"><span className="wpl-tag">{p.twin ? "Twin" : "Same pad"}</span><StatusChip status={p.status} /></span><ChevronRight size={15} aria-hidden="true" className="wpl-go" /></button></li>)}</ul>}
          </section>
          <section ref={(e) => { secs.current.formations = e; }} className="wpl-card">
            <h2>Formations at this location <small>TVD · AGS picks</small></h2>
            <Formations data={around} zone={l.zone} max={14} />
          </section>
        </div>
      </div>

      <div ref={(e) => { secs.current.nearby = e; }} className="wpl-near">
        <NearList title="Nearby UniqEnergy wells" count={within.uniq.length} loading={!around} empty={"None within " + r + " km. Try a wider radius."} open={!!more.u} onMore={() => setMore({ ...more, u: true })}>
          {within.uniq.map((w) => <li key={w.id}><button type="button" className="wpl-row" disabled={!can("wells")} onClick={() => openWell(w.id)}>
            <span className="wpl-row-m"><b>{w.name}</b><small>{[w.operator, w.spud ? "Spud " + niceDate(w.spud) : "", w.systemName].filter(Boolean).join(" · ")}</small></span>
            <span className="wpl-row-r"><b>{kmTxt(w.km)}</b><small>{w.td ? "TD " + m0(w.td) : ""}</small></span><ArrowUpRight size={14} aria-hidden="true" className="wpl-go" /></button></li>)}
        </NearList>
        <NearList title="Nearby AER wells" count={within.aerCount} loading={!around} empty={"None within " + r + " km."} open={!!more.a} onMore={() => setMore({ ...more, a: true })}
          note={within.aerCount > within.aer.length ? "Showing the nearest " + within.aer.length + "." : ""}>
          {within.aer.map((w) => <li key={w.licence}><div className="wpl-row is-static">
            <span className="wpl-row-m"><b>{w.name}</b><small>{[w.operator, w.spud ? "Spud " + niceDate(w.spud) : ""].filter(Boolean).join(" · ")}</small></span>
            <span className="wpl-row-r"><b>{kmTxt(w.km)}</b><small>{w.td ? "TD " + m0(w.td) : ""}</small></span></div></li>)}
        </NearList>
        <NearList title="Nearby licences" count={within.lic.length} loading={!around} empty={"No other new licences within " + r + " km."} open={!!more.l} onMore={() => setMore({ ...more, l: true })}>
          {within.lic.map((x) => <li key={x.licence}><button type="button" className="wpl-row" onClick={() => openLic(x.licence)}>
            <span className="wpl-row-m"><b>{x.name}</b><small>{[x.operator, x.issued ? "Issued " + niceDate(x.issued) : ""].filter(Boolean).join(" · ")}</small></span>
            <span className="wpl-row-r"><b>{kmTxt(x.km)}</b><StatusChip status={x.status} /></span><ArrowUpRight size={14} aria-hidden="true" className="wpl-go" /></button></li>)}
        </NearList>
      </div>
    </>}
  </div>;

  if (!panel) return body;
  return <div className="wt-panel">
    <div className="wt-panelbar"><button type="button" className="wt-full" onClick={panel.onFull}><ArrowUpRight size={16} aria-hidden="true" /> Open full page</button>
      <button type="button" className="wt-x" aria-label="Close licence page" onClick={panel.onClose}><X size={18} /></button></div>
    <div className="wt-panelbody">{body}</div>
  </div>;
}

export function LayerChips({ layers, onChange }: { layers: Layers; onChange: (l: Layers) => void }) {
  const chip = (k: keyof Layers, label: string) => <button type="button" className={"wpm-chip" + (layers[k] ? " on" : "")} aria-pressed={layers[k]} onClick={() => onChange({ ...layers, [k]: !layers[k] })}><i className={"wpm-k " + k} />{label}</button>;
  return <>{chip("lic", "Licences")}{chip("uniq", "UniqEnergy wells")}{chip("aer", "AER wells")}</>;
}
function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="wpl-kpi"><small>{label}</small><b>{value}</b><span>{sub}</span></div>;
}
function Fact({ k, v, mono }: { k: string; v: string | null | undefined; mono?: boolean }) {
  return <div className="wpl-fact"><dt>{k}</dt><dd className={mono ? "is-mono" : ""}>{v || "—"}</dd></div>;
}
function NearList({ title, count, loading, empty, open, onMore, note, children }: { title: string; count: number; loading: boolean; empty: string; open: boolean; onMore: () => void; note?: string; children: ReactNode[] }) {
  const shown = open ? children.slice(0, 300) : children.slice(0, 6);
  return <section className="wpl-card">
    <h2>{title} {!loading && <small>{count.toLocaleString("en-US")}</small>}</h2>
    {loading ? <WpLoader label="Loading…" /> : children.length === 0 ? <p className="wpl-empty">{empty}</p> : <>
      <ul className="wpl-rows">{shown}</ul>
      {!open && children.length > 6 && <button type="button" className="wpl-more" onClick={onMore}>Show all {Math.min(children.length, 300).toLocaleString("en-US")}</button>}
      {open && note && <p className="wpl-empty">{note}</p>}
    </>}
  </section>;
}
