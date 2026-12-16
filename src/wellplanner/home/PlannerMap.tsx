import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, Marker, StyleSpecification } from "maplibre-gl";
import { loadMaplibre } from "../../core/maplibre";
import type { HomeStatus } from "../api";
import { STATUS_COLOR } from "./state";

const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const REF = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";
/** Esri satellite with place names on top (the Wells look). */
const STYLE: StyleSpecification = {
  version: 8,
  sources: { sat: { type: "raster", tiles: [SAT], tileSize: 256, attribution: "Esri, Maxar, Earthstar Geographics" }, ref: { type: "raster", tiles: [REF], tileSize: 256 } },
  layers: [{ id: "sat", type: "raster", source: "sat" }, { id: "ref", type: "raster", source: "ref", paint: { "raster-opacity": 0.85 } }],
};

export type Layers = { lic: boolean; uniq: boolean; aer: boolean };
const LAYERS_KEY = "wp.layers";
export function loadLayers(): Layers {
  try { const v = JSON.parse(localStorage.getItem(LAYERS_KEY) || "null"); if (v && typeof v === "object") return { lic: v.lic !== false, uniq: v.uniq !== false, aer: v.aer !== false }; } catch { /* private */ }
  return { lic: true, uniq: true, aer: true };
}
export function saveLayers(l: Layers) { try { localStorage.setItem(LAYERS_KEY, JSON.stringify(l)); } catch { /* private */ } }

export type MapLicence = { licence: string; lat: number; lon: number; status: HomeStatus };
export type MapView = { center: [number, number]; zoom: number } | { bounds: [number, number, number, number] };
type Fc = GeoJSON.FeatureCollection<GeoJSON.Point>;
const fc = (features: Fc["features"]): Fc => ({ type: "FeatureCollection", features });
const pt = (lon: number, lat: number, properties: Record<string, unknown>) => ({ type: "Feature" as const, properties, geometry: { type: "Point" as const, coordinates: [lon, lat] } });
const short = (n: number) => (n >= 1000 ? (n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, "") + "k" : String(n));

/** A ring of radius km around a point (64 sides). */
function ring(lat: number, lon: number, km: number): GeoJSON.Feature<GeoJSON.LineString> {
  const out: [number, number][] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    out.push([lon + (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.sin(a), lat + (km / 110.57) * Math.cos(a)]);
  }
  return { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: out } };
}

/** The one Well Planner map (home and licence page): licences coloured by status, UniqEnergy wells as numbered clusters that open
 *  into single wells, AER wells as small dots, an optional radius ring and the picked spot as a red pin. No legend; the layer
 *  switches live with the page. */
export default function PlannerMap({ licences, wells, aer, layers, selected, pin, radius, view, onPickLicence, onPickWell, onMove, onReady }: {
  licences: MapLicence[]; wells: [string, string, number, number][]; aer: [number, number][]; layers: Layers; selected?: string;
  pin?: { lat: number; lon: number } | null; radius?: number; view: MapView; onPickLicence?: (id: string) => void; onPickWell?: (id: string) => void;
  onMove?: (v: { center: [number, number]; zoom: number }) => void; onReady?: (m: MlMap | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const cb = useRef({ onPickLicence, onPickWell, onMove, onReady });
  useEffect(() => { cb.current = { onPickLicence, onPickWell, onMove, onReady }; });
  const first = useRef(view);
  const clusterSync = useRef<() => void>(() => undefined);
  const ringMark = useRef<Marker | null>(null);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);

  useEffect(() => {
    let gone = false;
    const marks = new Map<number, Marker>();
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]).then(([ml]) => {
      if (gone || !box.current) return;
      mlRef.current = ml;
      const v = first.current;
      const m = new ml.Map({ container: box.current, style: STYLE, attributionControl: { compact: true }, ...("bounds" in v ? { bounds: v.bounds, fitBoundsOptions: { padding: 40 } } : { center: v.center, zoom: v.zoom }), maxZoom: 17, dragRotate: false, pitchWithRotate: false });
      m.touchZoomRotate.disableRotation();
      map.current = m;
      m.on("load", () => {
        if (gone) return;
        m.addSource("aer", { type: "geojson", data: fc([]) });
        m.addLayer({ id: "aer", type: "circle", source: "aer", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 1.6, 11, 3.2, 14, 4.5], "circle-color": "#c9d3d8", "circle-opacity": 0.85, "circle-stroke-color": "#24313a", "circle-stroke-width": 0.6 } });
        m.addSource("uniq", { type: "geojson", data: fc([]), cluster: true, clusterRadius: 46, clusterMaxZoom: 12 });
        m.addLayer({ id: "uniq-pt", type: "circle", source: "uniq", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": 6, "circle-color": "#1ce7be", "circle-stroke-color": "#03301f", "circle-stroke-width": 1.5 } });
        m.addSource("lic", { type: "geojson", data: fc([]) });
        m.addLayer({ id: "lic", type: "circle", source: "lic", paint: {
          "circle-radius": ["case", ["get", "x"], 8, 5.5], "circle-color": ["get", "c"], "circle-stroke-color": "#24313a", "circle-stroke-width": 1.4 } });
        m.addSource("ring", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({ id: "ring", type: "line", source: "ring", paint: { "line-color": "#ffffff", "line-width": 1.6, "line-dasharray": [3, 2], "line-opacity": 0.9 } });
        m.addSource("pin", { type: "geojson", data: fc([]) });
        m.addLayer({ id: "pin-halo", type: "circle", source: "pin", paint: { "circle-radius": 13, "circle-color": "#ff3b3b", "circle-opacity": 0.25 } });
        m.addLayer({ id: "pin", type: "circle", source: "pin", paint: { "circle-radius": 7, "circle-color": "#ff3b3b", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
        for (const id of ["lic", "uniq-pt"]) {
          m.on("mouseenter", id, () => { m.getCanvas().style.cursor = "pointer"; });
          m.on("mouseleave", id, () => { m.getCanvas().style.cursor = ""; });
        }
        m.on("click", "lic", (e) => { const id = e.features?.[0]?.properties?.l; if (id) cb.current.onPickLicence?.(String(id)); });
        m.on("click", "uniq-pt", (e) => { const id = e.features?.[0]?.properties?.id; if (id) cb.current.onPickWell?.(String(id)); });
        // Cluster bubbles are small HTML buttons (no glyph server): one per visible cluster, kept in step with the map.
        clusterSync.current = () => {
          const src = m.getSource("uniq") as GeoJSONSource | undefined;
          const on = m.getLayoutProperty("uniq-pt", "visibility") !== "none";
          const seen = new Set<number>();
          if (src && on) for (const f of m.querySourceFeatures("uniq", { filter: ["has", "point_count"] })) {
            const id = Number(f.properties?.cluster_id);
            if (seen.has(id)) continue;
            seen.add(id);
            const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates;
            let mk = marks.get(id);
            if (!mk) {
              const el = document.createElement("button");
              el.type = "button"; el.className = "wpm-cl";
              el.addEventListener("click", (ev) => { ev.stopPropagation(); void src.getClusterExpansionZoom(id).then((z) => m.easeTo({ center: [lon, lat], zoom: Math.min(z + 0.3, 16), duration: 450 })); });
              mk = new ml.Marker({ element: el }).setLngLat([lon, lat]).addTo(m);
              marks.set(id, mk);
            }
            const n = Number(f.properties?.point_count) || 0;
            const el = mk.getElement();
            el.textContent = short(n);
            el.setAttribute("aria-label", n + " UniqEnergy wells, zoom in");
            el.style.setProperty("--s", String(Math.round(Math.min(46, 26 + Math.log10(n + 1) * 8))) + "px");
          }
          for (const [id, mk] of marks) if (!seen.has(id)) { mk.remove(); marks.delete(id); }
        };
        m.on("moveend", () => { clusterSync.current(); const c = m.getCenter(); cb.current.onMove?.({ center: [c.lng, c.lat], zoom: m.getZoom() }); });
        m.on("sourcedata", (e) => { if (e.sourceId === "uniq" && e.isSourceLoaded) clusterSync.current(); });
        setReady(true);
        cb.current.onReady?.(m);
      });
    });
    return () => { gone = true; for (const mk of marks.values()) mk.remove(); ringMark.current?.remove(); map.current?.remove(); map.current = null; cb.current.onReady?.(null); };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    (m.getSource("lic") as GeoJSONSource).setData(fc(licences.map((l) => pt(l.lon, l.lat, { l: l.licence, c: STATUS_COLOR[l.status], x: l.licence === selected }))));
  }, [ready, licences, selected]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    (m.getSource("uniq") as GeoJSONSource).setData(fc(wells.map(([id, name, lat, lon]) => pt(lon, lat, { id, name }))));
  }, [ready, wells]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    (m.getSource("aer") as GeoJSONSource).setData(fc(aer.map(([lat, lon]) => pt(lon, lat, {}))));
  }, [ready, aer]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.setLayoutProperty("lic", "visibility", layers.lic ? "visible" : "none");
    m.setLayoutProperty("uniq-pt", "visibility", layers.uniq ? "visible" : "none");
    m.setLayoutProperty("aer", "visibility", layers.aer ? "visible" : "none");
    clusterSync.current();
  }, [ready, layers]);
  useEffect(() => {
    const m = map.current, ml = mlRef.current;
    if (!ready || !m || !ml) return;
    (m.getSource("pin") as GeoJSONSource).setData(fc(pin ? [pt(pin.lon, pin.lat, {})] : []));
    (m.getSource("ring") as GeoJSONSource).setData({ type: "FeatureCollection", features: pin && radius ? [ring(pin.lat, pin.lon, radius)] : [] });
    ringMark.current?.remove(); ringMark.current = null;
    if (pin && radius) {
      const el = document.createElement("span"); el.className = "wpm-ringlbl"; el.textContent = radius + " km";
      ringMark.current = new ml.Marker({ element: el }).setLngLat([pin.lon + radius / (111.32 * Math.cos((pin.lat * Math.PI) / 180)), pin.lat]).addTo(m);
    }
  }, [ready, pin, radius]);

  return <div className="wpm-map" ref={box} />;
}
