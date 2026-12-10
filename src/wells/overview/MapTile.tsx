import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Leg } from "./model";
import { wellOnMapUrl } from "../mapLink";

/** Small satellite map (Esri World Imagery via Leaflet, loaded only when shown) with a pin at the well's coordinates and each
 *  lateral drawn in its leg colour from the report-based trajectory. */
export default function MapTile({ id, lat, lon, legs, label }: { id: string; lat: number | null; lon: number | null; legs: Leg[]; label: string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const hasPos = lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0);
  useEffect(() => {
    if (!hasPos || !box.current) return;
    let map: import("leaflet").Map | null = null; let cancelled = false;
    (async () => {
      const [{ default: L }] = await Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")]);
      if (cancelled || !box.current) return;
      map = L.map(box.current, { zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false });
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Esri", maxZoom: 18 }).addTo(map);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, opacity: 0.9 }).addTo(map);
      const ll = (n: number, e: number): [number, number] => [(lat as number) + n / 111320, (lon as number) + e / (111320 * Math.cos(((lat as number) * Math.PI) / 180))];
      const all: [number, number][] = [[lat as number, lon as number]];
      for (const leg of legs) {
        if (leg.path.length < 2) continue;
        const pts = leg.path.map((p) => ll(p.n, p.e)); all.push(...pts);
        L.polyline(pts, { color: leg.color, weight: leg.index === 0 ? 4 : 3, opacity: 0.95 }).addTo(map);
        L.circleMarker(pts[pts.length - 1], { radius: 3.5, color: leg.color, fillColor: "#06202a", fillOpacity: 1, weight: 2 }).addTo(map);
      }
      const pin = L.divIcon({ className: "wo-pin", iconSize: [30, 40], iconAnchor: [15, 38], html: '<svg width="30" height="40" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 1C7 1 1 7 1 15c0 10 14 24 14 24s14-14 14-24C29 7 23 1 15 1z" fill="#ea4335" stroke="#7a1a12" stroke-width="1"/><circle cx="15" cy="15" r="5.5" fill="#7a1a12"/></svg>' });
      L.marker([lat as number, lon as number], { icon: pin, keyboard: false, interactive: false }).addTo(map);
      map.fitBounds(L.latLngBounds(all), { paddingTopLeft: [24, 44], paddingBottomRight: [24, 14], maxZoom: 14 });
    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; map?.remove(); };
  }, [hasPos, lat, lon, legs]);
  if (!hasPos) return <div className="wo-maptile wo-maptile-empty"><p>No coordinates for this well in the mud man app.</p></div>;
  return <div className="wo-maptile">
    <div ref={box} className="wo-map" aria-label={`Satellite map of ${label}`} role="img" />
    {failed && <p className="wo-map-fail">Map could not load.</p>}
    <Link className="wo-map-hit" to={wellOnMapUrl(id)} aria-label={`Show ${label} on the Wells map`} title="Show on the Wells map" />
    <a className="wo-map-dir" href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`} target="_blank" rel="noreferrer" aria-label={`Driving directions to ${label} in Google Maps (new tab)`}>Directions ↗</a>
    <div className="wo-map-cap"><b>{label}</b><span>{(lat as number).toFixed(5)}, {(lon as number).toFixed(5)}</span></div>
  </div>;
}
