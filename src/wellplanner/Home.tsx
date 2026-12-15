import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import { ArrowLeft, ChevronRight, Monitor, Search, Settings } from "lucide-react";
import PageShell from "../auth/Shell";
import { useAuth } from "../auth/AuthContext";
import { loadMaplibre } from "../core/maplibre";
import { AppIcon } from "../auth/AppIcon";
import { ICONS, miniAppById } from "../auth/miniApps";
import { aroundCache, errorText, licenceCache, loadAround, loadHome, loadLicence, startDraft, type AroundData, type HomeData, type LicenceData, type LicenceRow, type Status } from "./api";
import { BASE, Head, StatusChip, fmtDate, qty, useIsDesktop, WpLoader } from "./ui";
import { SAT_STYLE, wellsArea } from "./map";
import Formations from "./Formations";

type Tab = "all" | Status;
const TABS: { id: Tab; label: string }[] = [{ id: "all", label: "All" }, { id: "new", label: "New" }, { id: "draft", label: "Draft" }, { id: "ready", label: "Ready" }];
const CAM_KEY = "wp.home.cam", SCROLL_KEY = "wp.home.scroll";
let memo: HomeData | null = null;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayHead = (s: string | null) => { if (!s) return "Older"; const d = new Date(s + "T12:00:00"); return DAY[d.getDay()] + ", " + MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear(); };
type Bounds = [number, number, number, number];
const inside = (r: LicenceRow, b: Bounds | null) => !b || (r.lat != null && r.lon != null && r.lon >= b[0] && r.lon <= b[2] && r.lat >= b[1] && r.lat <= b[3]);
const PANEL = 430;

export default function Home() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "all") as Tab;
  const q = params.get("q") || "";
  const sel = params.get("sel") || "";
  const [data, setData] = useState<HomeData | null>(memo);
  const [error, setError] = useState("");
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [note, setNote] = useState("");
  const desk = useIsDesktop();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadHome().then((d) => { memo = d; if (live) setData(d); }).catch((e) => live && !memo && setError(errorText(e, "The licences could not be loaded. Try again.")));
    return () => { live = false; };
  }, []);

  const statusOf = (l: string): Status => data?.status[l]?.status || "new";
  const needle = q.trim().toLowerCase();
  // Drafts and Ready programs are always listed; the map area only narrows New licences.
  const inArea = useMemo(() => (data?.licences || []).filter((r) => (data?.status[r.licence] || !desk || inside(r, bounds)) && (!needle || (r.name + " " + r.operator + " " + r.licence + " " + r.field + " " + r.zone).toLowerCase().includes(needle))), [data, bounds, needle, desk]);
  const counts = useMemo(() => { const c = { all: inArea.length, new: 0, draft: 0, ready: 0 }; for (const r of inArea) c[statusOf(r.licence)]++; return c; }, [inArea, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = inArea.filter((r) => tab === "all" || statusOf(r.licence) === tab);

  // Restore the list's scroll once the rows are back (desktop list, or the page on a phone).
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !data || (desk && (!bounds || sel)) || (desk && !listRef.current)) return;
    restored.current = true;
    const y = Number(sessionStorage.getItem(SCROLL_KEY) || 0);
    if (desk && listRef.current) listRef.current.scrollTop = y; else if (!desk) window.scrollTo(0, y);
  }, [data, bounds, desk, sel]);
  useEffect(() => {
    const el = listRef.current;
    const save = () => { try { sessionStorage.setItem(SCROLL_KEY, String(desk ? el?.scrollTop || 0 : window.scrollY)); } catch { /* private */ } };
    el?.addEventListener("scroll", save, { passive: true }); window.addEventListener("scroll", save, { passive: true });
    return () => { el?.removeEventListener("scroll", save); window.removeEventListener("scroll", save); };
  }, [desk, data, sel]);

  const setParam = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };

  const list = <>
    <div className="wp-home-tools">
      <label className="wp-search"><Search size={17} aria-hidden="true" /><input value={q} onChange={(e) => setParam("q", e.target.value)} placeholder="Search licences" aria-label="Search licences" /></label>
      <div className="wp-tabs" role="tablist">{TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setParam("tab", t.id === "all" ? "" : t.id)}>{t.label} <span>{counts[t.id]}</span></button>)}</div>
    </div>
    <div className="wp-rows" ref={listRef}>
      {!rows.length && <p className="wp-empty">{tab === "all" || tab === "new" ? "No new licences here. Move the map or change the tab." : "None yet."}</p>}
      {rows.map((r, i) => {
        const head = dayHead(r.issued), show = i === 0 || dayHead(rows[i - 1].issued) !== head;
        const inner = <><span className="wp-row-text"><b>{r.name}</b><small>{r.operator}{r.approx && <span className="wp-approx"> approx.</span>}</small></span><StatusChip status={statusOf(r.licence)} /></>;
        return <div key={r.licence}>
          {show && <p className="wp-day">{head}</p>}
          {desk
            ? <button type="button" className={"wp-row" + (sel === r.licence ? " is-on" : "")} onClick={() => setParam("sel", r.licence)}>{inner}</button>
            : <button type="button" className={"wp-row" + (note === r.licence ? " is-on" : "")} aria-expanded={note === r.licence} onClick={() => setNote(note === r.licence ? "" : r.licence)}>{inner}</button>}
          {!desk && note === r.licence && <p className="wp-desktop-note wp-note-inline"><Monitor size={16} aria-hidden="true" />Well Planner needs a desktop. Open uniqenergy.com/well-planner on your computer to plan this well.</p>}
        </div>;
      })}
    </div>
  </>;

  return <PageShell title="Well Planner" appId="wellPlanner" back hideHead>
    <div className="wp">
      {error && <p className="wp-error">{error}</p>}
      {!data && !error && <div className="wp-home-wait"><WpLoader block label="Loading licences…" /></div>}
      {data && !desk && <>
        <Head eyebrow="Mini app" title="Well Planner" />
        <section className="wp-card is-list wp-mlist">{list}</section>
      </>}
      {data && desk && <div className="wp-home is-full">
        <HomeMap data={data} statusOf={statusOf} sel={sel} onBounds={setBounds} onSelect={(l) => setParam("sel", l)} />
        <div className="wp-home-col">
          {sel && data.licences.some((r) => r.licence === sel)
            ? <Panel key={sel} row={data.licences.find((r) => r.licence === sel)!} status={statusOf(sel)} onClose={() => setParam("sel", "")} />
            : <>
              <div className="wp-home-title"><AppIcon icon={ICONS[miniAppById("wellPlanner").icon]} /><h1>Well Planner</h1><Link className="wp-btn is-small" to={BASE + "/settings"}><Settings size={15} aria-hidden="true" />Settings</Link></div>
              {list}
            </>}
        </div>
      </div>}
    </div>
  </PageShell>;
}

/** What is around the selected licence: loaded only now (nearby AER wells, formations, the closest UniqEnergy wells). */
function Panel({ row, status, onClose }: { row: LicenceRow; status: Status; onClose: () => void }) {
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
    <button type="button" className="wp-expand wp-panel-back" onClick={onClose}><ArrowLeft size={15} aria-hidden="true" />All licences</button>
    <div className="wp-panel-head"><div className="wp-row-text"><b>{row.name}</b><small>{row.operator} · Issued {fmtDate(row.issued)}{row.approx && <span className="wp-approx"> · approx. location</span>}</small></div><StatusChip status={status} /></div>
    {error && <p className="wp-error">{error}</p>}
    <div className="wp-kpis">
      <div><b>{lic ? lic.nearbyCount : "…"}</b><small>UniqEnergy wells ≤5 km</small></div>
      <div><b>{aer5 == null ? "…" : aer5 >= 80 ? "80+" : aer5}</b><small>AER wells ≤5 km</small></div>
      <div><b>{f?.md ? qty(f.md) + " m" : row.zone ? "—" : "—"}</b><small>Projected MD</small></div>
    </div>
    <div className="wp-panel-sec"><p className="wp-card-title">Target <span>{[row.zone, f?.wellType].filter(Boolean).join(" · ")}</span></p>
      <dl className="wp-mini-kv"><dt>Surface</dt><dd>{f?.lsd || "—"}</dd><dt>Field</dt><dd>{row.field || "—"}</dd>{top && <><dt>Nearby ran</dt><dd><span className="wp-tag">{top[0]}</span> on {top[1]} of {lic?.nearby.length}</dd></>}</dl></div>
    <div className="wp-panel-sec"><p className="wp-card-title">Formations here <span>AGS, TVD</span></p><Formations data={around} zone={row.zone} max={7} /></div>
    {lic && lic.nearby.length > 0 && <div className="wp-panel-sec"><p className="wp-card-title">Closest UniqEnergy wells</p>
      {lic.nearby.slice(0, 3).map((w) => can("wells")
        ? <a key={w.id} className="wp-mini-row" href={"/wells/" + encodeURIComponent(w.id)} target="_blank" rel="noopener noreferrer"><b>{w.name}</b><span>{w.km.toFixed(1)} km{w.td ? " · TD " + qty(w.td) + " m" : ""}</span></a>
        : <div key={w.id} className="wp-mini-row"><b>{w.name}</b><span>{w.km.toFixed(1)} km{w.td ? " · TD " + qty(w.td) + " m" : ""}</span></div>)}</div>}
    {!lic && !error && <WpLoader label="Loading nearby data…" />}
    <div className="wp-panel-actions">
      <Link className="wp-btn" to={BASE + "/licence/" + row.licence}>Open licence<ChevronRight size={15} aria-hidden="true" /></Link>
      {status === "new" ? <button type="button" className="wp-btn is-primary" disabled={starting || !lic} onClick={start}>{starting ? "Starting…" : "Start draft"}</button> : <Link className="wp-btn is-primary" to={BASE + "/p/" + row.licence}>Open program</Link>}
    </div>
  </div>;
}

function HomeMap({ data, statusOf, sel, onBounds, onSelect }: { data: HomeData; statusOf: (l: string) => Status; sel: string; onBounds: (b: Bounds) => void; onSelect: (licence: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [show, setShow] = useState({ uniq: true, aer: true });
  const cb = useRef({ onBounds, onSelect });
  useEffect(() => { cb.current = { onBounds, onSelect }; });
  const area = useMemo(() => wellsArea(data.wells), [data.wells]);
  const selRow = data.licences.find((r) => r.licence === sel);
  const licGeo = useMemo(() => ({ type: "FeatureCollection" as const, features: data.licences.filter((r) => r.lat != null && r.lon != null).map((r) => ({ type: "Feature" as const, properties: { l: r.licence, s: statusOf(r.licence), x: r.licence === sel ? 1 : 0 }, geometry: { type: "Point" as const, coordinates: [r.lon as number, r.lat as number] } })) }), [data, statusOf, sel]);
  const around = sel ? aroundCache.get(sel) : null;
  const [aroundTick, setAroundTick] = useState(0);
  useEffect(() => { // pick up the nearby AER wells once the panel has loaded them
    if (!sel || aroundCache.has(sel)) return;
    const t = setInterval(() => { if (aroundCache.has(sel)) { setAroundTick((n) => n + 1); clearInterval(t); } }, 300);
    return () => clearInterval(t);
  }, [sel]);
  const first = useRef(true);

  useEffect(() => {
    let disposed = false;
    const markers: Marker[] = [];
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]).then(([ml]) => {
      if (disposed || !el.current) return;
      let cam: { c: [number, number]; z: number } | null = null;
      try { cam = JSON.parse(sessionStorage.getItem(CAM_KEY) || "null"); } catch { cam = null; }
      const here = data.licences.find((r) => r.licence === sel && r.lat != null);
      const start = cam ? { center: cam.c, zoom: cam.z } : here ? { center: [here.lon as number, here.lat as number] as [number, number], zoom: 11.2 } : { bounds: area, fitBoundsOptions: { padding: { left: PANEL + 40, top: 40, right: 40, bottom: 40 } } };
      const m = new ml.Map({ container: el.current, style: SAT_STYLE, ...start, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
      m.touchZoomRotate.disableRotation();
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      map.current = m;
      const report = () => { const b = m.getBounds(); cb.current.onBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); try { const c = m.getCenter(); sessionStorage.setItem(CAM_KEY, JSON.stringify({ c: [c.lng, c.lat], z: m.getZoom() })); } catch { /* private */ } };
      m.on("load", () => {
        const empty = { type: "FeatureCollection" as const, features: [] };
        const pts = (a: [number, number][]) => ({ type: "FeatureCollection" as const, features: a.map(([lat, lon]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: [lon, lat] } })) });
        m.addSource("wells", { type: "geojson", data: { type: "FeatureCollection", features: data.wells.map(([id, name, lat, lon]) => ({ type: "Feature", properties: { id, name }, geometry: { type: "Point", coordinates: [lon, lat] } })) } });
        m.addLayer({ id: "wells", type: "circle", source: "wells", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 1.6, 10, 3.5, 13, 5], "circle-color": "#1ce7be", "circle-opacity": 0.85 } });
        m.addSource("spuds", { type: "geojson", data: pts(data.spuds || []) });
        m.addLayer({ id: "spuds", type: "circle", source: "spuds", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2, 10, 3.2, 13, 4.5], "circle-color": "#ffffff", "circle-opacity": 0.6 } });
        m.addSource("aer", { type: "geojson", data: empty });
        m.addLayer({ id: "aer", type: "circle", source: "aer", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 2.4, 13, 5], "circle-color": "#ffffff", "circle-opacity": 0.7 } });
        m.addSource("ring", { type: "geojson", data: empty });
        m.addLayer({ id: "ring", type: "line", source: "ring", paint: { "line-color": "#ffffff", "line-width": 1.5, "line-dasharray": [3, 2] } });
        m.addSource("lic", { type: "geojson", data: licGeo });
        m.addLayer({ id: "lic", type: "circle", source: "lic", paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, ["case", ["==", ["get", "x"], 1], 9, 4], 10, ["case", ["==", ["get", "x"], 1], 9, 6.5]],
          "circle-color": ["case", ["==", ["get", "x"], 1], "#f05a3c", ["match", ["get", "s"], "draft", "#f5a524", "ready", "#0c9a78", "#ffffff"]],
          "circle-stroke-color": ["case", ["==", ["get", "x"], 1], "#ffffff", ["match", ["get", "s"], "new", "#06202b", "#ffffff"]], "circle-stroke-width": ["case", ["==", ["get", "x"], 1], 3, 1.6] } });
        m.on("click", "lic", (e) => { const l = e.features?.[0]?.properties?.l; if (l) cb.current.onSelect(String(l)); });
        m.on("mouseenter", "lic", () => { m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", "lic", () => { m.getCanvas().style.cursor = ""; });
        // Licences placed from their survey location only get a small "approx." tag.
        for (const r of data.licences) {
          if (!r.approx || r.lat == null || r.lon == null) continue;
          const tag = document.createElement("span"); tag.className = "wp-approx-pin"; tag.textContent = "approx.";
          markers.push(new ml.Marker({ element: tag, anchor: "left", offset: [10, -12] }).setLngLat([r.lon, r.lat]).addTo(m));
        }
        const zoomClass = () => el.current?.classList.toggle("is-far", m.getZoom() < 8);
        m.on("zoom", zoomClass); zoomClass();
        report(); setReady(true);
      });
      m.on("moveend", report);
    });
    return () => { disposed = true; markers.forEach((k) => k.remove()); map.current?.remove(); map.current = null; setReady(false); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (ready) (map.current?.getSource("lic") as GeoJSONSource | undefined)?.setData(licGeo); }, [licGeo, ready]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const m = map.current;
    const a = sel ? aroundCache.get(sel) : null;
    (m.getSource("aer") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: (a?.aer || []).map((w) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [w.lon, w.lat] } })) });
    let ring: [number, number][] = [];
    if (selRow?.lat != null && selRow.lon != null) { const k = Math.cos(selRow.lat * Math.PI / 180); ring = Array.from({ length: 65 }, (_, i) => { const t = (i / 64) * 2 * Math.PI; return [selRow.lon! + (5 / (111.32 * k)) * Math.cos(t), selRow.lat! + (5 / 110.57) * Math.sin(t)] as [number, number]; }); }
    (m.getSource("ring") as GeoJSONSource | undefined)?.setData(ring.length ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring } } : { type: "FeatureCollection", features: [] });
  }, [ready, sel, selRow, aroundTick, around]);
  // Selecting a licence zooms to it (the panel covers the left side of the map).
  useEffect(() => {
    if (!ready || !map.current) return;
    if (first.current) { first.current = false; return; }
    if (selRow?.lat != null && selRow.lon != null) map.current.flyTo({ center: [selRow.lon, selRow.lat], zoom: Math.max(map.current.getZoom(), 11.2), padding: { left: PANEL, top: 0, right: 0, bottom: 0 }, duration: 900 });
  }, [sel, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || !map.current) return;
    const m = map.current;
    m.setLayoutProperty("wells", "visibility", show.uniq ? "visible" : "none");
    for (const id of ["spuds", "aer"]) m.setLayoutProperty(id, "visibility", show.aer ? "visible" : "none");
  }, [show, ready]);

  const reset = () => map.current?.fitBounds(area, { padding: { left: PANEL + 40, top: 40, right: 40, bottom: 40 } });
  return <div className="wp-home-map">
    <div ref={el} className="wp-map" />
    <div className="wp-layers"><button type="button" className={show.uniq ? "is-on" : ""} aria-pressed={show.uniq} onClick={() => setShow({ ...show, uniq: !show.uniq })}>UniqEnergy wells</button><button type="button" className={show.aer ? "is-on" : ""} aria-pressed={show.aer} onClick={() => setShow({ ...show, aer: !show.aer })}>AER wells</button><button type="button" onClick={reset}>Reset view</button></div>
    <div className="wp-legend"><span><i className="is-new" />New</span><span><i className="is-draft" />Draft</span><span><i className="is-ready" />Ready</span><span><i className="is-well" />UniqEnergy wells</span><span><i className="is-aer" />AER wells spudded in the last 120 days</span></div>
  </div>;
}
