import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import { loadMaplibre } from "../core/maplibre";
import { SAT_STYLE } from "./map";
import { loadLayers, type Layers, type Pick } from "./HomeMap";

export type MiniPoint = { lat: number; lon: number; label?: string; id?: string };
const ring = (lat: number, lon: number, km: number) => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 64; i++) { const a = (i / 64) * 2 * Math.PI; pts.push([lon + (km / (111.32 * Math.cos(lat * Math.PI / 180))) * Math.sin(a), lat + (km / 110.57) * Math.cos(a)]); }
  return pts;
};

/** Satellite map of a licence: the surface location, a ring of ringKm, clustered UniqEnergy wells and the nearest AER wells. Wells are clickable. */
export default function MiniMap({ center, wells, aer = [], ringKm = 5, interactive = true, pick = null, onPick, hereLicence }: { center: MiniPoint; wells: MiniPoint[]; aer?: MiniPoint[]; ringKm?: number; interactive?: boolean; pick?: Pick; onPick?: (p: Pick) => void; hereLicence?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [show, setShow] = useState<Layers>(loadLayers);
  const cb = useRef(onPick);
  useEffect(() => { cb.current = onPick; });
  useEffect(() => {
    let disposed = false, remove = () => {};
    const clusters = new Map<number, { marker: Marker; el: HTMLButtonElement }>();
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]).then(([ml]) => {
      if (disposed || !el.current) return;
      const r = ring(center.lat, center.lon, ringKm);
      const lons = r.map((p) => p[0]), lats = r.map((p) => p[1]);
      const m = new ml.Map({ container: el.current, style: SAT_STYLE, bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], fitBoundsOptions: { padding: 12 }, interactive, attributionControl: { compact: true }, dragRotate: false });
      map.current = m;
      const ro = new ResizeObserver(() => { try { m.resize(); } catch { /* gone */ } });
      ro.observe(el.current);
      remove = () => { ro.disconnect(); clusters.forEach((c) => c.marker.remove()); m.remove(); };
      if (interactive) m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.on("load", () => {
        m.addSource("ring", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: r } } });
        m.addLayer({ id: "ring", type: "line", source: "ring", paint: { "line-color": "#ffffff", "line-width": 1.4, "line-dasharray": [3, 3], "line-opacity": 0.85 } });
        m.addSource("aer", { type: "geojson", data: { type: "FeatureCollection", features: aer.map((w) => ({ type: "Feature", properties: { l: w.id || "" }, geometry: { type: "Point", coordinates: [w.lon, w.lat] } })) } });
        m.addLayer({ id: "aer", type: "circle", source: "aer", paint: { "circle-radius": 4.2, "circle-color": "#d9dee3", "circle-stroke-color": "#3b4650", "circle-stroke-width": 1.2, "circle-opacity": 0.9 } });
        m.addSource("wells", { type: "geojson", cluster: true, clusterRadius: 40, clusterMaxZoom: 12, data: { type: "FeatureCollection", features: wells.map((w) => ({ type: "Feature", properties: { id: w.id || "" }, geometry: { type: "Point", coordinates: [w.lon, w.lat] } })) } });
        m.addLayer({ id: "clusters", type: "circle", source: "wells", filter: ["has", "point_count"], paint: { "circle-color": "#1ce7be", "circle-opacity": 0.88, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2, "circle-radius": ["step", ["get", "point_count"], 14, 25, 18, 100, 23] } });
        m.addLayer({ id: "wells", type: "circle", source: "wells", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": 5.5, "circle-color": "#1ce7be", "circle-stroke-color": "#04302a", "circle-stroke-width": 1.2 } });
        m.addSource("here", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [center.lon, center.lat] } } });
        m.addLayer({ id: "here", type: "circle", source: "here", paint: { "circle-radius": 8, "circle-color": "#ffffff", "circle-stroke-color": "#06202b", "circle-stroke-width": 2.2 } });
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
              const b = document.createElement("button"); b.type = "button"; b.className = "wp-cluster"; b.textContent = String(n);
              b.setAttribute("aria-label", n + " UniqEnergy wells, zoom in");
              b.addEventListener("click", (ev) => { ev.stopPropagation(); const cc = clusters.get(id); void (m.getSource("wells") as GeoJSONSource).getClusterExpansionZoom(id).then((z) => m.easeTo({ center: cc ? cc.marker.getLngLat() : at, zoom: Math.min(z + 0.3, 17), duration: 600 })); });
              c = { marker: new ml.Marker({ element: b }).setLngLat(at).addTo(m), el: b };
              clusters.set(id, c);
            } else c.marker.setLngLat(at);
            c.el.style.display = vis ? "" : "none";
          }
          for (const [id, c] of clusters) if (!seen.has(id)) { c.marker.remove(); clusters.delete(id); }
        };
        m.on("render", () => { if (m.isSourceLoaded("wells")) syncClusters(); });
        m.on("click", "wells", (e) => { const id = e.features?.[0]?.properties?.id; if (id) cb.current?.({ kind: "well", id: String(id) }); });
        m.on("click", "aer", (e) => { const l = e.features?.[0]?.properties?.l; if (l) cb.current?.({ kind: "aer", id: String(l) }); });
        m.on("click", "here", () => { if (hereLicence) cb.current?.({ kind: "lic", id: hereLicence }); });
        for (const layer of ["wells", "aer", "here", "clusters"]) { m.on("mouseenter", layer, () => { m.getCanvas().style.cursor = "pointer"; }); m.on("mouseleave", layer, () => { m.getCanvas().style.cursor = ""; }); }
        setReady(true);
      });
    });
    return () => { disposed = true; remove(); map.current = null; setReady(false); };
  }, [center.lat, center.lon, ringKm, interactive, wells, aer, hereLicence]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const vis = (on: boolean) => (on ? "visible" : "none");
    for (const id of ["wells", "clusters"]) m.setLayoutProperty(id, "visibility", vis(show.uniq));
    m.setLayoutProperty("aer", "visibility", vis(show.aer));
    try { localStorage.setItem("wp.layers", JSON.stringify(show)); } catch { /* private */ }
    m.triggerRepaint();
  }, [show, ready]);
  void pick;
  if (!interactive) return <div ref={el} className="wp-minimap" />;
  const toggle = (k: keyof Layers, label: string, cls: string) => <button type="button" role="switch" aria-checked={show[k]} className={"wp-switch" + (show[k] ? " is-on" : "")} onClick={() => setShow({ ...show, [k]: !show[k] })}><i className={"wp-dot " + cls} aria-hidden="true" />{label}<span className="wp-switch-track" aria-hidden="true"><span /></span></button>;
  return <div className="wp-minimap-wrap">
    <div ref={el} className="wp-minimap" />
    <div className="wp-layers" role="group" aria-label="Map layers">{toggle("uniq", "UniqEnergy wells", "is-well")}{toggle("aer", "AER wells", "is-aer")}</div>
  </div>;
}
