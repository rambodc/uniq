import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { Crosshair, Search, Settings } from "lucide-react";
import PageShell from "../auth/Shell";
import { loadMaplibre } from "../core/maplibre";
import { errorText, loadHome, type HomeData, type LicenceRow, type Status } from "./api";
import { BASE, Head, StatusChip, useIsDesktop, WpLoader } from "./ui";
import { SAT_STYLE, wellsArea } from "./map";

type Tab = "all" | Status;
const TABS: { id: Tab; label: string }[] = [{ id: "all", label: "All" }, { id: "new", label: "New" }, { id: "draft", label: "Draft" }, { id: "ready", label: "Ready" }];
const CAM_KEY = "wp.home.cam", SCROLL_KEY = "wp.home.scroll";
let memo: HomeData | null = null;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayHead = (s: string | null) => { if (!s) return "Older"; const d = new Date(s + "T12:00:00"); return DAY[d.getDay()] + ", " + MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear(); };
type Bounds = [number, number, number, number];
const inside = (r: LicenceRow, b: Bounds | null) => !b || (r.lat != null && r.lon != null && r.lon >= b[0] && r.lon <= b[2] && r.lat >= b[1] && r.lat <= b[3]);

export default function Home() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "all") as Tab;
  const q = params.get("q") || "";
  const [data, setData] = useState<HomeData | null>(memo);
  const [error, setError] = useState("");
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const desk = useIsDesktop();
  const navigate = useNavigate();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadHome().then((d) => { memo = d; if (live) setData(d); }).catch((e) => live && !memo && setError(errorText(e, "The licences could not be loaded. Try again.")));
    return () => { live = false; };
  }, []);

  const statusOf = (l: string): Status => data?.status[l]?.status || "new";
  const needle = q.trim().toLowerCase();
  const inArea = useMemo(() => (data?.licences || []).filter((r) => (data?.status[r.licence] || inside(r, bounds)) && (!needle || (r.name + " " + r.operator + " " + r.licence + " " + r.field + " " + r.zone).toLowerCase().includes(needle))), [data, bounds, needle]);
  const counts = useMemo(() => { const c = { all: inArea.length, new: 0, draft: 0, ready: 0 }; for (const r of inArea) c[statusOf(r.licence)]++; return c; }, [inArea, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = inArea.filter((r) => tab === "all" || statusOf(r.licence) === tab);

  // Restore the list's scroll once the rows are back.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !data || !bounds || !listRef.current) return;
    restored.current = true;
    const y = Number(sessionStorage.getItem(SCROLL_KEY) || 0);
    if (desk) listRef.current.scrollTop = y; else window.scrollTo(0, y);
  }, [data, bounds, desk]);
  useEffect(() => {
    const el = listRef.current;
    const save = () => { try { sessionStorage.setItem(SCROLL_KEY, String(desk ? el?.scrollTop || 0 : window.scrollY)); } catch { /* private */ } };
    el?.addEventListener("scroll", save, { passive: true }); window.addEventListener("scroll", save, { passive: true });
    return () => { el?.removeEventListener("scroll", save); window.removeEventListener("scroll", save); };
  }, [desk, data]);

  const setParam = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };
  const open = (r: LicenceRow) => {
    const s = statusOf(r.licence);
    navigate(s === "new" ? BASE + "/licence/" + r.licence : BASE + "/p/" + r.licence);
  };
  const hrefOf = (r: LicenceRow) => (statusOf(r.licence) === "new" ? BASE + "/licence/" + r.licence : BASE + "/p/" + r.licence);

  return <PageShell title="Well Planner" appId="wellPlanner" back hideHead>
    <div className="wp">
      <Head eyebrow="Mini app" title="Well Planner" actions={<Link className="wp-btn" to={BASE + "/settings"}><Settings size={17} aria-hidden="true" />Settings</Link>} />
      {error && <p className="wp-error">{error}</p>}
      {!data && !error && <div className="wp-home-wait"><WpLoader block label="Loading licences…" /></div>}
      {data && <div className="wp-home">
        <div className="wp-home-list">
          <div className="wp-home-tools">
            <label className="wp-search"><Search size={17} aria-hidden="true" /><input value={q} onChange={(e) => setParam("q", e.target.value)} placeholder="Search licences" aria-label="Search licences" /></label>
            <div className="wp-tabs" role="tablist">{TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setParam("tab", t.id === "all" ? "" : t.id)}>{t.label} <span>{counts[t.id]}</span></button>)}</div>
          </div>
          {!desk && <HomeMap data={data} statusOf={statusOf} onBounds={setBounds} onOpen={(l) => { const r = data.licences.find((x) => x.licence === l); if (r) open(r); }} />}
          <div className="wp-rows" ref={listRef}>
            {bounds && !rows.length && <p className="wp-empty">{tab === "new" || tab === "all" ? "No new licences here. Move the map or change the tab." : "None yet."}</p>}
            {rows.map((r, i) => {
              const head = dayHead(r.issued), show = i === 0 || dayHead(rows[i - 1].issued) !== head;
              return <div key={r.licence}>
                {show && <p className="wp-day">{head}</p>}
                <Link className="wp-row" to={hrefOf(r)}>
                  <span className="wp-row-text"><b>{r.name}</b><small>{r.operator}</small></span>
                  <StatusChip status={statusOf(r.licence)} />
                </Link>
              </div>;
            })}
          </div>
        </div>
        {desk && <HomeMap data={data} statusOf={statusOf} onBounds={setBounds} onOpen={(l) => { const r = data.licences.find((x) => x.licence === l); if (r) open(r); }} />}
      </div>}
    </div>
  </PageShell>;
}

function HomeMap({ data, statusOf, onBounds, onOpen }: { data: HomeData; statusOf: (l: string) => Status; onBounds: (b: Bounds) => void; onOpen: (licence: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const cb = useRef({ onBounds, onOpen });
  useEffect(() => { cb.current = { onBounds, onOpen }; });
  const area = useMemo(() => wellsArea(data.wells), [data.wells]);
  const licGeo = useMemo(() => ({ type: "FeatureCollection" as const, features: data.licences.filter((r) => r.lat != null && r.lon != null).map((r) => ({ type: "Feature" as const, properties: { l: r.licence, n: r.name, s: statusOf(r.licence) }, geometry: { type: "Point" as const, coordinates: [r.lon as number, r.lat as number] } })) }), [data, statusOf]);

  useEffect(() => {
    let disposed = false;
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]).then(([ml]) => {
      if (disposed || !el.current) return;
      let cam: { c: [number, number]; z: number } | null = null;
      try { cam = JSON.parse(sessionStorage.getItem(CAM_KEY) || "null"); } catch { cam = null; }
      const m = new ml.Map({ container: el.current, style: SAT_STYLE, ...(cam ? { center: cam.c, zoom: cam.z } : { bounds: area, fitBoundsOptions: { padding: 30 } }), attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
      m.touchZoomRotate.disableRotation();
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      map.current = m;
      const report = () => { const b = m.getBounds(); cb.current.onBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); try { const c = m.getCenter(); sessionStorage.setItem(CAM_KEY, JSON.stringify({ c: [c.lng, c.lat], z: m.getZoom() })); } catch { /* private */ } };
      m.on("load", () => {
        m.addSource("wells", { type: "geojson", data: { type: "FeatureCollection", features: data.wells.map(([id, name, lat, lon]) => ({ type: "Feature", properties: { id, name }, geometry: { type: "Point", coordinates: [lon, lat] } })) } });
        m.addLayer({ id: "wells", type: "circle", source: "wells", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 1.6, 10, 3.5], "circle-color": "#1ce7be", "circle-opacity": 0.85 } });
        m.addSource("lic", { type: "geojson", data: licGeo });
        m.addLayer({ id: "lic", type: "circle", source: "lic", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 4, 10, 7], "circle-color": ["match", ["get", "s"], "draft", "#f5a524", "ready", "#0c9a78", "#ffffff"], "circle-stroke-color": ["match", ["get", "s"], "new", "#06202b", "#ffffff"], "circle-stroke-width": 1.6 } });
        m.on("click", "lic", (e) => { const l = e.features?.[0]?.properties?.l; if (l) cb.current.onOpen(String(l)); });
        m.on("mouseenter", "lic", () => { m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", "lic", () => { m.getCanvas().style.cursor = ""; });
        report();
      });
      m.on("moveend", report);
    });
    return () => { disposed = true; map.current?.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { (map.current?.getSource("lic") as GeoJSONSource | undefined)?.setData(licGeo); }, [licGeo]);

  const reset = () => map.current?.fitBounds(area, { padding: 30 });
  return <div className="wp-home-map" style={{ "--h": "100%" } as CSSProperties}>
    <div ref={el} className="wp-map" />
    <button type="button" className="wp-map-reset" onClick={reset}><Crosshair size={15} aria-hidden="true" />Around UniqEnergy wells</button>
    <div className="wp-legend"><span><i className="is-new" />New</span><span><i className="is-draft" />Draft</span><span><i className="is-ready" />Ready</span><span><i className="is-well" />UniqEnergy wells</span></div>
  </div>;
}
