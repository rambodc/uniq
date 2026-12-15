import type { StyleSpecification } from "maplibre-gl";

const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const REF = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";
/** Esri satellite with place names on top. */
export const SAT_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    sat: { type: "raster", tiles: [SAT], tileSize: 256, attribution: "Esri, Maxar, Earthstar Geographics" },
    ref: { type: "raster", tiles: [REF], tileSize: 256 },
  },
  layers: [{ id: "sat", type: "raster", source: "sat" }, { id: "ref", type: "raster", source: "ref", paint: { "raster-opacity": 0.85 } }],
};

/** The area around UniqEnergy wells: the middle 80% of their longitudes and latitudes (ignores far-away strays). */
export function wellsArea(wells: [string, string, number, number][]): [number, number, number, number] {
  if (!wells.length) return [-115.5, 49, -109.5, 55.5];
  const lats = wells.map((w) => w[2]).sort((a, b) => a - b), lons = wells.map((w) => w[3]).sort((a, b) => a - b);
  const at = (a: number[], p: number) => a[Math.min(a.length - 1, Math.max(0, Math.floor(a.length * p)))];
  return [at(lons, 0.1), at(lats, 0.1), at(lons, 0.9), at(lats, 0.9)];
}
