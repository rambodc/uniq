// Full-stage MapLibre GL satellite view (Esri World Imagery) for the 3D Map tab.
// Always loads MapLibre via loadMaplibre() + dynamic CSS import (required by core/maplibre.test.ts).
import { useEffect, useRef, useState } from "react";
import type { Map as MlMap, Marker as MlMarker } from "maplibre-gl";
import { loadMaplibre } from "../core/maplibre";
import { BrandLoader } from "../core/loaders";
import type { MapWell } from "./wellData";

const SAT_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const LABELS_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";

export function MapStage({
  wells,
  flyingWell,
  selectedId,
  onPickWell,
  onLanded,
}: {
  wells: MapWell[];
  flyingWell: MapWell | null;
  selectedId: string | null;
  onPickWell: (w: MapWell) => void;
  onLanded: (w: MapWell) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markersRef = useRef<MlMarker[]>([]);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const onPickRef = useRef(onPickWell);
  const onLandedRef = useRef(onLanded);
  useEffect(() => { onPickRef.current = onPickWell; onLandedRef.current = onLanded; });

  useEffect(() => {
    let disposed = false;
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")])
      .then(([ml]) => {
        if (disposed || !hostRef.current) return;
        mlRef.current = ml;
        const map = new ml.Map({
          container: hostRef.current,
          style: {
            version: 8,
            sources: {
              sat: { type: "raster", tiles: [SAT_TILES], tileSize: 256, maxzoom: 18, attribution: "Esri World Imagery" },
              labels: { type: "raster", tiles: [LABELS_TILES], tileSize: 256, maxzoom: 16 },
            },
            layers: [
              { id: "sat", type: "raster", source: "sat" },
              { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": 0.78 } },
            ],
          },
          center: [-116.5, 54.4],
          zoom: 5.4,
          pitch: 18,
          bearing: 0,
          attributionControl: false,
        });
        map.addControl(new ml.AttributionControl({ compact: true }), "bottom-right");
        map.on("load", () => { if (!disposed) setMapReady(true); });
        map.on("error", () => { /* keep map usable if a single tile fails */ });
        mapRef.current = map;
      })
      .catch((err) => { if (!disposed) setMapError(err instanceof Error ? err.message : String(err)); });

    return () => {
      disposed = true;
      for (const mk of markersRef.current) mk.remove();
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // Sync markers for up to 160 wells (prioritising active/selected) so DOM markers stay snappy
  useEffect(() => {
    const map = mapRef.current, ml = mlRef.current;
    if (!map || !ml || !mapReady) return;
    for (const mk of markersRef.current) mk.remove();
    markersRef.current = [];
    const shown = wells.slice(0, 160);
    for (const w of shown) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v3d-mwell" + (w.id === selectedId ? " is-sel" : "") + (w.status.toLowerCase().startsWith("active") ? " is-active" : "");
      btn.title = w.name + (w.uwi ? " · " + w.uwi : "");
      btn.setAttribute("aria-label", "Fly to " + w.name);
      btn.onclick = (e) => { e.stopPropagation(); onPickRef.current(w); };
      const mk = new ml.Marker({ element: btn }).setLngLat([w.lon, w.lat]).addTo(map);
      markersRef.current.push(mk);
    }
  }, [wells, selectedId, mapReady]);

  // Smooth cinematic fly-in onto the selected well's GPS pad, then hand off to the 3D rig
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !flyingWell) return;
    let done = false;
    const finish = () => { if (done) return; done = true; onLandedRef.current(flyingWell); };
    const timer = setTimeout(finish, 2600);
    map.once("moveend", () => { clearTimeout(timer); setTimeout(finish, 250); });
    map.flyTo({
      center: [flyingWell.lon, flyingWell.lat],
      zoom: 17.2,
      pitch: 58,
      bearing: 0,
      speed: 1.4,
      curve: 1.35,
      essential: true,
    });
    return () => { clearTimeout(timer); done = true; };
  }, [flyingWell, mapReady]);

  return <div className="v3d-mapstage" aria-label="Satellite map of Uniq Wells">
    <div ref={hostRef} className="v3d-mapcanvas" />
    {!mapReady && !mapError && <div className="v3d-loading"><BrandLoader label="Loading satellite map…" small /></div>}
    {mapError && <p className="v3d-msg">Could not load the satellite map. ({mapError})</p>}
    {flyingWell && <div className="v3d-badge is-flyin" role="status">Flying to {flyingWell.name}…</div>}
  </div>;
}
