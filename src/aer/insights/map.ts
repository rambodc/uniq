/* MapLibre maps for AER Insights. Loaded lazily (only when a tab with a map opens). Esri tiles, like the Wells pages. */
import { loadMaplibre } from "../../core/maplibre";
import type { Map as MlMap, Marker } from "maplibre-gl";
import { fc } from "./render";
import type { Insights, Point } from "./types";

const TILES = {
  dark: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
  darkref: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
  voy: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
  sat: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
};
export type Base = "voy" | "sat" | "dark";
export type MapOpts = { tiles?: Base; center?: [number, number]; zoom?: number; pitch?: number; bearing?: number; extrude?: boolean; pins?: boolean; our?: boolean; spuds?: boolean; interactive?: boolean; cooperative?: boolean; padRight?: number; H?: number; onPin?: (lic: string) => void };
export type AerMap = { map: MlMap; setBase: (b: Base) => void; setVisible: (layer: "pins" | "spuds" | "our" | "towers", on: boolean) => void; setPins: (pts: Point[]) => void; focus: (p: Point) => void; set3d: (on: boolean) => void; destroy: () => void };

const fcol = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
const pinFeatures = (pts: Point[]) => fcol(pts.filter((p) => p.lat != null && p.lon != null).map((p) => ({ type: "Feature", properties: { c: fc(p.z), lic: p.lic }, geometry: { type: "Point", coordinates: [p.lon!, p.lat!] } })));
const dropSvg = (c: string) => `<svg width="26" height="36" viewBox="0 0 26 36" aria-hidden="true"><path d="M13 35C13 35 25 21.5 25 13A12 12 0 0 0 1 13c0 8.5 12 22 12 22z" fill="${c}" stroke="#fff" stroke-width="2"/><circle cx="13" cy="13" r="4.5" fill="#fff"/></svg>`;

export async function makeMap(el: HTMLElement, D: Insights, o: MapOpts): Promise<AerMap> {
  const [ml] = await Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]);
  const tiles = o.tiles || "dark", H = o.H || 7000;
  const paint = (t: Base) => (t === "dark" ? { "raster-hue-rotate": 180, "raster-saturation": 0.35, "raster-brightness-max": 0.75 } : { "raster-hue-rotate": 0, "raster-saturation": 0, "raster-brightness-max": 1 });
  const map = new ml.Map({
    container: el, attributionControl: { compact: true, customAttribution: "Esri" }, interactive: o.interactive ?? false, cooperativeGestures: !!o.cooperative, center: o.center || [-114.6, 54.6], zoom: o.zoom ?? 5.3, pitch: o.pitch ?? 55, bearing: o.bearing ?? -12, maxPitch: 70,
    style: { version: 8, sources: { base: { type: "raster", tiles: [TILES[tiles]], tileSize: 256, maxzoom: 18 }, ref: { type: "raster", tiles: [TILES.darkref], tileSize: 256 } }, layers: [{ id: "base", type: "raster", source: "base", paint: paint(tiles) }, { id: "ref", type: "raster", source: "ref", paint: { "raster-opacity": tiles === "dark" ? 0.8 : 0 } }] },
  });
  // Keep the canvas matched to its card (grid layouts settle after the map is created).
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => map.resize()) : null;
  ro?.observe(el);
  if (o.interactive) map.addControl(new ml.NavigationControl({ visualizePitch: true }), "bottom-right");
  let markers: Marker[] = [];
  let current = tiles;
  const newestFrom = new Date(new Date(D.meta.asof + "T12:00:00").getTime() - 6 * 864e5).toISOString().slice(0, 10);
  const drawMarkers = (pts: Point[]) => {
    markers.forEach((m) => m.remove());
    markers = pts.filter((p) => p.lat != null && p.d >= newestFrom).map((p) => {
      const node = document.createElement("button");
      node.type = "button"; node.className = "aeri-pinmark"; node.setAttribute("aria-label", `Licence ${p.lic}`);
      node.style.cssText = "border:0;background:none;padding:0";
      node.innerHTML = dropSvg(fc(p.z));
      node.addEventListener("click", (e) => { e.stopPropagation(); o.onPin?.(p.lic); });
      return new ml.Marker({ element: node, anchor: "bottom" }).setLngLat([p.lon!, p.lat!]).addTo(map);
    });
  };
  const ready = new Promise<void>((resolve) => map.on("load", () => {
    map.resize();
    if (o.padRight) map.setPadding({ top: 0, bottom: 0, left: 0, right: o.padRight });
    map.addSource("tw", { type: "geojson", data: fcol(D.twps.map((t) => { const [w, s, e, n] = t.poly; return { type: "Feature", properties: { n: t.n }, geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }; })) });
    map.addLayer({ id: "tw", type: "fill-extrusion", source: "tw", layout: { visibility: o.extrude === false ? "none" : "visible" }, paint: { "fill-extrusion-color": ["interpolate", ["linear"], ["get", "n"], 1, "#0e7c86", 4, "#1ce7be", 10, "#f5b942", 22, "#ff7a59", 45, "#f472b6"], "fill-extrusion-height": ["*", ["sqrt", ["get", "n"]], H], "fill-extrusion-opacity": 0.88 } }, "ref");
    map.addSource("our", { type: "geojson", data: fcol(D.our.map(([lon, lat]) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lon, lat] } }))) });
    map.addLayer({ id: "our", type: "circle", source: "our", layout: { visibility: o.our ? "visible" : "none" }, paint: { "circle-radius": 3.2, "circle-color": "#ffffff", "circle-stroke-color": "#0c2430", "circle-stroke-width": 1.2, "circle-opacity": 0.9 } });
    map.addSource("sp", { type: "geojson", data: fcol(D.spuds.filter((s) => s.lat != null && s.lon != null).map((s) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [s.lon!, s.lat!] } }))) });
    for (const [id, p] of [["spg", { "circle-radius": 11, "circle-color": "#f5b942", "circle-opacity": 0.18, "circle-blur": 0.6 }], ["sp", { "circle-radius": 4.5, "circle-color": "#f5b942", "circle-stroke-color": "#3a2600", "circle-stroke-width": 1.5 }]] as const)
      map.addLayer({ id, type: "circle", source: "sp", layout: { visibility: o.spuds ? "visible" : "none" }, paint: p });
    map.addSource("pts", { type: "geojson", data: pinFeatures(D.pts) });
    map.addLayer({ id: "ptg", type: "circle", source: "pts", layout: { visibility: o.pins === false ? "none" : "visible" }, paint: { "circle-radius": 9, "circle-color": ["get", "c"], "circle-opacity": 0.22, "circle-blur": 0.7 } });
    map.addLayer({ id: "pt", type: "circle", source: "pts", layout: { visibility: o.pins === false ? "none" : "visible" }, paint: { "circle-radius": 3.6, "circle-color": ["get", "c"], "circle-stroke-color": tiles === "dark" ? "#03131d" : "#ffffff", "circle-stroke-width": 1.2 } });
    if (o.onPin) {
      map.on("click", "pt", (e) => { const lic = e.features?.[0]?.properties?.lic; if (lic) o.onPin!(String(lic)); });
      map.on("mouseenter", "pt", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "pt", () => { map.getCanvas().style.cursor = ""; });
      drawMarkers(D.pts);
    }
    resolve();
  }));
  const after = (fn: () => void) => { void ready.then(fn); };
  return {
    map,
    setBase: (b) => after(() => {
      if (b === current) return; current = b;
      (map.getSource("base") as unknown as { setTiles: (t: string[]) => void }).setTiles([TILES[b]]);
      for (const [k, v] of Object.entries(paint(b))) map.setPaintProperty("base", k, v);
      map.setPaintProperty("ref", "raster-opacity", b === "dark" ? 0.8 : 0);
      map.setPaintProperty("pt", "circle-stroke-color", b === "dark" ? "#03131d" : "#ffffff");
    }),
    setVisible: (layer, on) => after(() => {
      const ids = { pins: ["pt", "ptg"], spuds: ["sp", "spg"], our: ["our"], towers: ["tw"] }[layer];
      for (const id of ids) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      if (layer === "pins") markers.forEach((m) => { m.getElement().style.display = on ? "" : "none"; });
    }),
    setPins: (pts) => after(() => { (map.getSource("pts") as unknown as { setData: (d: GeoJSON.FeatureCollection) => void }).setData(pinFeatures(pts)); if (o.onPin) drawMarkers(pts); }),
    focus: (p) => after(() => { if (p.lat != null && p.lon != null) map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 8.5), duration: 900 }); }),
    set3d: (on) => after(() => { map.easeTo({ pitch: on ? 45 : 0, bearing: on ? -8 : 0, duration: 600 }); }),
    destroy: () => { ro?.disconnect(); markers.forEach((m) => m.remove()); map.remove(); },
  };
}
