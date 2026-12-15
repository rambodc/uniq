import { useEffect, useRef } from "react";
import { loadMaplibre } from "../core/maplibre";
import { SAT_STYLE } from "./map";

export type MiniPoint = { lat: number; lon: number; label?: string };
const ring = (lat: number, lon: number, km: number) => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 64; i++) { const a = (i / 64) * 2 * Math.PI; pts.push([lon + (km / (111.32 * Math.cos(lat * Math.PI / 180))) * Math.sin(a), lat + (km / 110.57) * Math.cos(a)]); }
  return pts;
};

/** Satellite map of a licence: the surface location, a ring of ringKm and the UniqEnergy wells around it. */
export default function MiniMap({ center, wells, aer = [], ringKm = 5, interactive = true }: { center: MiniPoint; wells: MiniPoint[]; aer?: MiniPoint[]; ringKm?: number; interactive?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false, remove = () => {};
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]).then(([ml]) => {
      if (disposed || !el.current) return;
      const r = ring(center.lat, center.lon, ringKm);
      const lons = r.map((p) => p[0]), lats = r.map((p) => p[1]);
      const m = new ml.Map({ container: el.current, style: SAT_STYLE, bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], fitBoundsOptions: { padding: 12 }, interactive, attributionControl: { compact: true }, dragRotate: false });
      remove = () => m.remove();
      m.on("load", () => {
        m.addSource("ring", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: r } } });
        m.addLayer({ id: "ring", type: "line", source: "ring", paint: { "line-color": "#ffffff", "line-width": 1.4, "line-dasharray": [3, 3], "line-opacity": 0.85 } });
        m.addSource("aer", { type: "geojson", data: { type: "FeatureCollection", features: aer.map((w) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [w.lon, w.lat] } })) } });
        m.addLayer({ id: "aer", type: "circle", source: "aer", paint: { "circle-radius": 3.4, "circle-color": "#ffffff", "circle-opacity": 0.7 } });
        m.addSource("wells", { type: "geojson", data: { type: "FeatureCollection", features: wells.map((w) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [w.lon, w.lat] } })) } });
        m.addLayer({ id: "wells", type: "circle", source: "wells", paint: { "circle-radius": 4.5, "circle-color": "#1ce7be", "circle-stroke-color": "#06202b", "circle-stroke-width": 1 } });
        m.addSource("here", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [center.lon, center.lat] } } });
        m.addLayer({ id: "here", type: "circle", source: "here", paint: { "circle-radius": 7, "circle-color": "#ffffff", "circle-stroke-color": "#06202b", "circle-stroke-width": 2 } });
      });
    });
    return () => { disposed = true; remove(); };
  }, [center.lat, center.lon, ringKm, interactive, wells, aer]);
  return <div ref={el} className="wp-minimap" />;
}
