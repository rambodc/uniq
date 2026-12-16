import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import { loadMaplibre } from "../core/maplibre";
import { aroundCache, type AerWell, type HomeData, type Spud, type Status } from "./api";
import { SAT_STYLE, wellsArea } from "./map";

type Bounds = [number, number, number, number];
export type Pick = { kind: "lic"; id: string } | { kind: "well"; id: string } | { kind: "aer"; id: string } | null;
export type Layers = { lic: boolean; uniq: boolean; aer: boolean };
const CAM_KEY = "wp.home.cam", LAYERS_KEY = "wp.layers";
export const loadLayers = (): Layers => { try { const v = JSON.parse(localStorage.getItem(LAYERS_KEY) || "null"); if (v && typeof v === "object") return { lic: v.lic !== false, uniq: v.uniq !== false, aer: v.aer !== false }; } catch { /* private */ } return { lic: true, uniq: true, aer: true }; };

/** Cluster count labels: HTML markers, so no glyph server is needed. */
type ClusterMark = { marker: Marker; el: HTMLButtonElement };

export default function HomeMap({ data, statusOf, pick, onBounds, onPick, matches, aroundFor, restoreViewRef, restoreTo }: {
  data: HomeData; statusOf: (l: string) => Status; pick: Pick; onBounds: (b: Bounds) => void; onPick: (p: Pick) => void;
  matches: Set<string> | null; aroundFor: string; restoreViewRef: { current: boolean }; restoreTo: Bounds | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [show, setShow] = useState<Layers>(loadLayers);
  const cb = useRef({ onBounds, onPick });
  useEffect(() => { cb.current = { onBounds, onPick }; });
  const area = useMemo(() => wellsArea(data.wells), [data.wells]);
  const selLic = pick?.kind === "lic" ? pick.id : "";
  const selRow = data.licences.find((r) => r.licence === selLic);
  const licGeo = useMemo(() => ({ type: "FeatureCollection" as const, features: data.licences.filter((r) => r.lat != null && r.lon != null).map((r) => ({ type: "Feature" as const, properties: { l: r.licence, s: statusOf(r.licence), x: r.licence === selLic ? 1 : 0, m: !matches || matches.has(r.licence) ? 1 : 0 }, geometry: { type: "Point" as const, coordinates: [r.lon as number, r.lat as number] } })) }), [data, statusOf, selLic, matches]);
  const [aroundTick, setAroundTick] = useState(0);
  useEffect(() => { // pick up the nearby AER wells once the licence panel has loaded them
    if (!aroundFor || aroundCache.has(aroundFor)) return;
    const t = setInterval(() => { if (aroundCache.has(aroundFor)) { setAroundTick((n) => n + 1); clearInterval(t); } }, 300);
    return () => clearInterval(t);
  }, [aroundFor]);
  const first = useRef(true);
  const fitKey = useRef("");
  useEffect(() => {
    const m = map.current;
    if (!restoreTo || !m) return;
    restoreViewRef.current = true;
    m.fitBounds([[restoreTo[0], restoreTo[1]], [restoreTo[2], restoreTo[3]]], { duration: 600 });
    const t = setTimeout(() => { restoreViewRef.current = false; }, 1500);
    return () => clearTimeout(t);
  }, [restoreTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const preSearch = useRef<{ c: [number, number]; z: number } | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !matches) {
      if (!matches) { fitKey.current = ""; if (preSearch.current && m) { m.flyTo({ center: preSearch.current.c, zoom: preSearch.current.z, duration: 700 }); preSearch.current = null; } }
      return;
    }
    if (!fitKey.current && !preSearch.current) { const c = m.getCenter(); preSearch.current = { c: [c.lng, c.lat], z: m.getZoom() }; }
    const k = [...matches].sort().join(",");
    if (k === fitKey.current) return;
    fitKey.current = k;
    const pts = data.licences.filter((r) => matches.has(r.licence) && r.lat != null && r.lon != null);
    if (!pts.length) return;
    const lons = pts.map((r) => r.lon as number), lats = pts.map((r) => r.lat as number);
    m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 70, maxZoom: 11, duration: 700 });
  }, [matches, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickRef = useRef(pick);
  useEffect(() => { pickRef.current = pick; });
  useEffect(() => {
    let disposed = false;
    const markers: Marker[] = [];
    const clusters = new Map<number, ClusterMark>();
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]).then(([ml]) => {
      if (disposed || !el.current) return;
      let cam: { c: [number, number]; z: number } | null = null;
      try { cam = JSON.parse(sessionStorage.getItem(CAM_KEY) || "null"); } catch { cam = null; }
      const p0 = pickRef.current;
      const here = p0?.kind === "lic" ? data.licences.find((r) => r.licence === p0.id && r.lat != null) : undefined;
      const start = cam ? { center: cam.c, zoom: cam.z } : here ? { center: [here.lon as number, here.lat as number] as [number, number], zoom: 11.2 } : { bounds: area, fitBoundsOptions: { padding: 40 } };
      const m = new ml.Map({ container: el.current, style: SAT_STYLE, ...start, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
      m.touchZoomRotate.disableRotation();
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      map.current = m;
      m.resize();
      const ro = new ResizeObserver(() => { try { m.resize(); } catch { /* gone */ } });
      if (el.current) ro.observe(el.current);
      (m as unknown as { __ro?: ResizeObserver }).__ro = ro;
      const report = () => { const b = m.getBounds(); cb.current.onBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); try { const c = m.getCenter(); sessionStorage.setItem(CAM_KEY, JSON.stringify({ c: [c.lng, c.lat], z: m.getZoom() })); } catch { /* private */ } };
      m.on("load", () => {
        const empty = { type: "FeatureCollection" as const, features: [] };
        // UniqEnergy wells: one clustered source, clustered inside MapLibre (no re-fetching when panning).
        m.addSource("wells", { type: "geojson", cluster: true, clusterRadius: 46, clusterMaxZoom: 10, data: { type: "FeatureCollection", features: data.wells.map(([id, name, lat, lon]) => ({ type: "Feature", properties: { id, name }, geometry: { type: "Point", coordinates: [lon, lat] } })) } });
        m.addLayer({ id: "clusters", type: "circle", source: "wells", filter: ["has", "point_count"], paint: {
          "circle-color": "#1ce7be", "circle-opacity": 0.88, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2,
          "circle-radius": ["step", ["get", "point_count"], 15, 25, 19, 100, 24, 500, 30] } });
        m.addLayer({ id: "wells", type: "circle", source: "wells", filter: ["!", ["has", "point_count"]], paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 13, 6.5], "circle-color": "#1ce7be", "circle-stroke-color": "#04302a", "circle-stroke-width": 1.4,
          "circle-opacity": ["case", ["==", ["get", "x"], 1], 1, 0.92] } });
        const spuds: Spud[] = data.spuds || [];
        m.addSource("spuds", { type: "geojson", data: { type: "FeatureCollection", features: spuds.map((s) => ({ type: "Feature", properties: { l: s.licence }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } })) } });
        m.addLayer({ id: "spuds", type: "circle", source: "spuds", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 3, 10, 4.2, 13, 5.5], "circle-color": "#d9dee3", "circle-stroke-color": "#3b4650", "circle-stroke-width": 1.2, "circle-opacity": 0.9 } });
        m.addSource("aer", { type: "geojson", data: empty });
        m.addLayer({ id: "aer", type: "circle", source: "aer", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 3.2, 13, 5.5], "circle-color": "#d9dee3", "circle-stroke-color": "#3b4650", "circle-stroke-width": 1.2, "circle-opacity": 0.9 } });
        m.addSource("ring", { type: "geojson", data: empty });
        m.addLayer({ id: "ring", type: "line", source: "ring", paint: { "line-color": "#ffffff", "line-width": 1.5, "line-dasharray": [3, 2] } });
        m.addSource("lic", { type: "geojson", data: licGeo });
        m.addLayer({ id: "lic", type: "circle", source: "lic", paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, ["case", ["==", ["get", "x"], 1], 10, 5], 10, ["case", ["==", ["get", "x"], 1], 10, 7]],
          "circle-opacity": ["case", ["==", ["get", "m"], 0], 0.25, 1],
          "circle-color": ["case", ["==", ["get", "x"], 1], "#f05a3c", ["match", ["get", "s"], "draft", "#f5a524", "ready", "#0c9a78", "#ffffff"]],
          "circle-stroke-color": ["case", ["==", ["get", "x"], 1], "#ffffff", ["match", ["get", "s"], "new", "#06202b", "#ffffff"]], "circle-stroke-width": ["case", ["==", ["get", "x"], 1], 3, 1.8] } });

        // Cluster count bubbles.
        const syncClusters = () => {
          if (!m.getSource("wells")) return;
          const seen = new Set<number>();
          const vis = m.getLayoutProperty("clusters", "visibility") !== "none";
          for (const f of m.querySourceFeatures("wells", { filter: ["has", "point_count"] })) {
            const id = Number(f.properties?.cluster_id), n = Number(f.properties?.point_count);
            if (!Number.isFinite(id) || seen.has(id) || f.geometry.type !== "Point") continue;
            seen.add(id);
            const at = f.geometry.coordinates as [number, number];
            let c = clusters.get(id);
            if (!c) {
              const b = document.createElement("button"); b.type = "button"; b.className = "wp-cluster"; b.textContent = n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n);
              b.setAttribute("aria-label", n + " UniqEnergy wells, zoom in");
              b.addEventListener("click", (ev) => {
                ev.stopPropagation();
                const src = m.getSource("wells") as GeoJSONSource;
                void src.getClusterExpansionZoom(id).then((z) => m.easeTo({ center: (c?.marker.getLngLat()) || at, zoom: Math.min(z + 0.3, 16), duration: 600 }));
              });
              c = { marker: new ml.Marker({ element: b }).setLngLat(at).addTo(m), el: b };
              clusters.set(id, c);
            } else c.marker.setLngLat(at);
            c.el.style.display = vis ? "" : "none";
          }
          for (const [id, c] of clusters) if (!seen.has(id)) { c.marker.remove(); clusters.delete(id); }
        };
        m.on("render", () => { if (m.isSourceLoaded("wells")) syncClusters(); });

        m.on("click", "lic", (e) => { const l = e.features?.[0]?.properties?.l; if (l) cb.current.onPick({ kind: "lic", id: String(l) }); });
        m.on("click", "wells", (e) => { const id = e.features?.[0]?.properties?.id; if (id) cb.current.onPick({ kind: "well", id: String(id) }); });
        for (const layer of ["spuds", "aer"]) m.on("click", layer, (e) => { const l = e.features?.[0]?.properties?.l; if (l) cb.current.onPick({ kind: "aer", id: String(l) }); });
        m.on("click", "clusters", (e) => {
          const f = e.features?.[0]; const id = Number(f?.properties?.cluster_id);
          if (!f || !Number.isFinite(id) || f.geometry.type !== "Point") return;
          const at = f.geometry.coordinates as [number, number];
          void (m.getSource("wells") as GeoJSONSource).getClusterExpansionZoom(id).then((z) => m.easeTo({ center: at, zoom: Math.min(z + 0.3, 16), duration: 600 }));
        });
        for (const layer of ["lic", "wells", "spuds", "aer", "clusters"]) {
          m.on("mouseenter", layer, () => { m.getCanvas().style.cursor = "pointer"; });
          m.on("mouseleave", layer, () => { m.getCanvas().style.cursor = ""; });
        }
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
      (m as unknown as { __clusters?: Map<number, ClusterMark> }).__clusters = clusters;
    });
    return () => { disposed = true; markers.forEach((k) => k.remove()); clusters.forEach((c) => c.marker.remove()); (map.current as unknown as { __ro?: ResizeObserver } | null)?.__ro?.disconnect(); map.current?.remove(); map.current = null; setReady(false); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (ready) (map.current?.getSource("lic") as GeoJSONSource | undefined)?.setData(licGeo); }, [licGeo, ready]);
  // Highlight the selected single well / AER well.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    for (const f of m.querySourceFeatures("wells")) { const id = f.properties?.id; if (id != null && f.id != null) m.setFeatureState({ source: "wells", id: f.id }, { sel: false }); }
    m.setPaintProperty("wells", "circle-stroke-color", "#04302a");
  }, [ready, pick]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const m = map.current;
    const a = aroundFor ? aroundCache.get(aroundFor) : null;
    const feats = (a?.aer || []).map((w: AerWell) => ({ type: "Feature" as const, properties: { l: w.licence }, geometry: { type: "Point" as const, coordinates: [w.lon, w.lat] } }));
    (m.getSource("aer") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: feats });
    let ring: [number, number][] = [];
    const around = aroundFor ? data.licences.find((r) => r.licence === aroundFor) : null;
    if (around?.lat != null && around.lon != null) { const k = Math.cos(around.lat * Math.PI / 180); ring = Array.from({ length: 65 }, (_, i) => { const t = (i / 64) * 2 * Math.PI; return [around.lon! + (5 / (111.32 * k)) * Math.cos(t), around.lat! + (5 / 110.57) * Math.sin(t)] as [number, number]; }); }
    (m.getSource("ring") as GeoJSONSource | undefined)?.setData(ring.length ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring } } : { type: "FeatureCollection", features: [] });
  }, [ready, aroundFor, selRow, aroundTick, data]);
  // Selecting a licence zooms to it.
  useEffect(() => {
    if (!ready || !map.current) return;
    if (first.current) { first.current = false; return; }
    if (restoreViewRef.current) { restoreViewRef.current = false; return; }
    if (selRow?.lat != null && selRow.lon != null) map.current.flyTo({ center: [selRow.lon, selRow.lat], zoom: Math.max(map.current.getZoom(), 11.2), duration: 900 });
  }, [selLic, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || !map.current) return;
    const m = map.current;
    const vis = (on: boolean) => (on ? "visible" : "none");
    for (const id of ["wells", "clusters"]) m.setLayoutProperty(id, "visibility", vis(show.uniq));
    for (const id of ["spuds", "aer"]) m.setLayoutProperty(id, "visibility", vis(show.aer));
    m.setLayoutProperty("lic", "visibility", vis(show.lic));
    el.current?.parentElement?.classList.toggle("hide-lic", !show.lic);
    try { localStorage.setItem(LAYERS_KEY, JSON.stringify(show)); } catch { /* private */ }
    m.triggerRepaint();
  }, [show, ready]);

  const reset = () => map.current?.fitBounds(area, { padding: 40 });
  const toggle = (k: keyof Layers, label: string, cls: string) => <button type="button" role="switch" aria-checked={show[k]} className={"wp-switch" + (show[k] ? " is-on" : "")} onClick={() => setShow({ ...show, [k]: !show[k] })}><i className={"wp-dot " + cls} aria-hidden="true" />{label}<span className="wp-switch-track" aria-hidden="true"><span /></span></button>;
  return <div className="wp-home-map">
    <div ref={el} className="wp-map" />
    <div className="wp-layers" role="group" aria-label="Map layers">{toggle("lic", "Licences", "is-new")}{toggle("uniq", "UniqEnergy wells", "is-well")}{toggle("aer", "AER wells", "is-aer")}<button type="button" className="wp-reset" onClick={reset}>Reset view</button></div>
    <div className="wp-legend"><span><i className="is-new" />New</span><span><i className="is-draft" />Draft</span><span><i className="is-ready" />Ready</span><span><i className="is-well" />UniqEnergy wells</span><span><i className="is-aer" />AER wells (recent spuds, and near a selected licence)</span></div>
  </div>;
}
