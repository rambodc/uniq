/* Map-first Wells home: MapLibre over Esri satellite (or street / dark gray), clustered pins coloured by status, search
 * fly-to, the selected well's legs in per-leg colours (other wells' legs in their status colour), an inline well card
 * (part of the layout, never an overlay), full-page mode and a Google Maps directions link. Loaded lazily with maplibre. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import { ChevronLeft, Crosshair, Expand, ListIcon, Minimize2, Minus, Navigation, Plus, Search, X } from "lucide-react";
import { usePortalTheme } from "../../auth/Theme";
import { dayLabel, type WellRow } from "../data";
import { legColor } from "../overview/model";
import { loadGeo, mapPosition, STATUS_COLORS, STATUS_LABELS, statusKey, toLngLat, type GeoIndex, type GeoLeg, type StatusKey } from "../geo";
import "./wellsMap.css";

const TILES = {
  sat: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  satref: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
  street: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
  dark: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
  darkref: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
};
const BASE_KEY = "uniqenergy-wells-map-base";
const LEGS_MIN_ZOOM = 9.5;
const LABEL_MIN_ZOOM = 11.6;
type Base = "sat" | "map";
type Placed = { row: WellRow; lat: number; lon: number; s: StatusKey };
type View = { w: number; s: number; e: number; n: number; z: number };

export type MapFilters = { q: string; op: string; ctr: string };
export type WellsMapProps = {
  rows: WellRow[]; // already filtered (segment, search, operator, contractor/rig)
  allRows: WellRow[];
  filters: MapFilters;
  setFilter: (next: Partial<MapFilters>) => void;
  draft: string;
  setDraft: (value: string) => void;
  operators: string[];
  contractors: string[];
  selectedId: string;
  onSelect: (id: string) => void;
  full: boolean;
  fullHref: string;
  mapHref: string;
  listHref: string;
  head?: ReactNode;
};

const readBase = (): Base => { try { return localStorage.getItem(BASE_KEY) === "map" ? "map" : "sat"; } catch { return "sat"; } };
const fcol = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
const directions = (p: { lat: number; lon: number }) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
const short = (name: string) => name.replace(/\s+\d{1,3}-\d{1,2}-\d{2,3}-\d{1,2}.*$/, "").slice(0, 28);
const coarse = () => { try { return globalThis.matchMedia?.("(pointer: coarse)").matches === true; } catch { return false; } };
const legLines = (p: { lat: number; lon: number }, legs: GeoLeg[]) => legs.map((l) => l.pts.map((pt) => toLngLat(p.lat, p.lon, pt)));
const pinSvg = '<svg width="32" height="43" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 1C7 1 1 7 1 15c0 10 14 24 14 24s14-14 14-24C29 7 23 1 15 1z" fill="#ea4335" stroke="#fff" stroke-width="1.6"/><circle cx="15" cy="15" r="5.5" fill="#7a1a12"/></svg>';

export default function WellsMap(props: WellsMapProps) {
  const { rows, allRows, filters, setFilter, draft, setDraft, operators, contractors, selectedId, onSelect, full, fullHref, mapHref, listHref, head } = props;
  const theme = usePortalTheme();
  const [base, setBase] = useState<Base>(readBase);
  const [showLegs, setShowLegs] = useState(true);
  const [geo, setGeo] = useState<GeoIndex | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const selectRef = useRef(onSelect);
  useEffect(() => { selectRef.current = onSelect; }, [onSelect]);

  const placed = useMemo<Placed[]>(() => rows.flatMap((row) => { const p = mapPosition(row); return p ? [{ row, ...p, s: statusKey(row.status) }] : []; }), [rows]);
  const allPlaced = useMemo(() => new Map(allRows.flatMap((row) => { const p = mapPosition(row); return p ? [[row.id, { row, ...p, s: statusKey(row.status) }] as const] : []; })), [allRows]);
  const selected = selectedId ? allPlaced.get(selectedId) || null : null;
  const selectedRow = selectedId ? allRows.find((r) => r.id === selectedId) || null : null;
  const padMates = useMemo(() => selected ? [...allPlaced.values()].filter((p) => p.row.id !== selected.row.id && Math.abs(p.lat - selected.lat) < 1e-4 && Math.abs(p.lon - selected.lon) < 1e-4) : [], [selected, allPlaced]);
  const selLegs = useMemo(() => (selected && geo ? geo.get(selected.row.id) || [] : []), [selected, geo]);

  // ---- create the map once
  useEffect(() => {
    if (!box.current) return;
    let cancelled = false; let map: MlMap | null = null; let ro: ResizeObserver | null = null;
    (async () => {
      const [ml] = await Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]);
      if (cancelled || !box.current) return;
      mlRef.current = ml;
      map = new ml.Map({
        container: box.current, attributionControl: { compact: true, customAttribution: "Esri, Maxar, Earthstar Geographics" },
        cooperativeGestures: !full && coarse(), center: [-110.8, 53.6], zoom: 4.6, maxZoom: 17.5, minZoom: 2.5, dragRotate: false, pitchWithRotate: false, fadeDuration: 0,
        style: { version: 8, sources: {
          sat: { type: "raster", tiles: [TILES.sat], tileSize: 256, maxzoom: 18 }, satref: { type: "raster", tiles: [TILES.satref], tileSize: 256, maxzoom: 13 },
          street: { type: "raster", tiles: [TILES.street], tileSize: 256, maxzoom: 18 }, dark: { type: "raster", tiles: [TILES.dark], tileSize: 256, maxzoom: 16 }, darkref: { type: "raster", tiles: [TILES.darkref], tileSize: 256, maxzoom: 16 },
        }, layers: [
          { id: "sat", type: "raster", source: "sat" }, { id: "satref", type: "raster", source: "satref", paint: { "raster-opacity": 0.85 } },
          { id: "street", type: "raster", source: "street", layout: { visibility: "none" } },
          { id: "dark", type: "raster", source: "dark", layout: { visibility: "none" }, paint: { "raster-hue-rotate": 180, "raster-saturation": 0.35, "raster-brightness-max": 0.8 } },
          { id: "darkref", type: "raster", source: "darkref", layout: { visibility: "none" }, paint: { "raster-opacity": 0.8 } },
        ] },
      });
      mapRef.current = map;
      ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => map?.resize()) : null;
      ro?.observe(box.current);
      map.on("error", (e) => { if (!map?.loaded() && /style|webgl/i.test(String(e.error?.message || ""))) setFailed(true); });
      map.on("load", () => {
        const m = map as MlMap;
        const dot = ["match", ["get", "s"], "active", STATUS_COLORS.active, "paused", STATUS_COLORS.paused, "completed", STATUS_COLORS.completed, STATUS_COLORS.other];
        m.addSource("wells", { type: "geojson", data: fcol([]), cluster: true, clusterRadius: 40, clusterMaxZoom: 10, clusterProperties: { live: ["+", ["case", ["any", ["==", ["get", "s"], "active"], ["==", ["get", "s"], "paused"]], 1, 0]] } });
        m.addSource("legs", { type: "geojson", data: fcol([]) });
        m.addSource("sel-legs", { type: "geojson", data: fcol([]) });
        m.addSource("sel-ends", { type: "geojson", data: fcol([]) });
        m.addLayer({ id: "legs-case", type: "line", source: "legs", minzoom: LEGS_MIN_ZOOM, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#04121a", "line-opacity": 0.55, "line-width": ["interpolate", ["linear"], ["zoom"], 9.5, 1.6, 13, 4.2, 16, 8] } });
        m.addLayer({ id: "legs", type: "line", source: "legs", minzoom: LEGS_MIN_ZOOM, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": dot as never, "line-opacity": 0.75, "line-width": ["interpolate", ["linear"], ["zoom"], 9.5, 0.8, 13, 2.2, 16, 4.5] } });
        m.addLayer({ id: "clq", type: "circle", source: "wells", filter: ["has", "point_count"], paint: { "circle-radius": 16, "circle-opacity": 0 } });
        m.addLayer({ id: "pg", type: "circle", source: "wells", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 7, 11, 12, 15, 16], "circle-color": dot as never, "circle-opacity": ["match", ["get", "s"], "completed", 0.14, 0.3], "circle-blur": 0.7 } });
        m.addLayer({ id: "pd", type: "circle", source: "wells", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, ["match", ["get", "s"], "completed", 3.2, 5.2], 11, ["match", ["get", "s"], "completed", 4.4, 7], 15, ["match", ["get", "s"], "completed", 5.5, 8.5]], "circle-color": dot as never, "circle-stroke-color": "#ffffff", "circle-stroke-width": ["match", ["get", "s"], "completed", 1, 1.8] } });
        m.addLayer({ id: "sel-case", type: "line", source: "sel-legs", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#04121a", "line-opacity": 0.8, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 13, 7, 16, 12] } });
        m.addLayer({ id: "sel-legs", type: "line", source: "sel-legs", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.8, 13, 4, 16, 7] } });
        m.addLayer({ id: "sel-ends", type: "circle", source: "sel-ends", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2, 15, 5.5], "circle-color": "#06202a", "circle-stroke-color": ["get", "c"], "circle-stroke-width": 2 } });
        m.on("click", "pd", (e) => { const id = e.features?.[0]?.properties?.id; if (typeof id === "string") selectRef.current(id); });
        m.on("mouseenter", "pd", () => { m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", "pd", () => { m.getCanvas().style.cursor = ""; });
        const sync = () => { const b = m.getBounds(); setView({ w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth(), z: m.getZoom() }); };
        // Keep the "wells in view" list in step with the map: after every move, and whenever the map settles (load, resize,
        // data or tile changes) so the first load is right without a pan or zoom.
        m.on("moveend", sync); m.on("idle", sync); m.on("resize", sync); sync();
        setReady(true);
      });
    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; ro?.disconnect(); map?.remove(); mapRef.current = null; setReady(false); };
    // The map is made once per mount; full-page mode remounts it (touch gestures differ).
  }, [full]);

  // ---- base layers (Satellite / Map; the Map style follows the theme)
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready) return;
    const on: Record<string, boolean> = { sat: base === "sat", satref: base === "sat", street: base === "map" && theme === "light", dark: base === "map" && theme === "dark", darkref: base === "map" && theme === "dark" };
    for (const [id, v] of Object.entries(on)) m.setLayoutProperty(id, "visibility", v ? "visible" : "none");
    try { localStorage.setItem(BASE_KEY, base); } catch { /* private mode */ }
  }, [base, theme, ready]);

  // ---- the wells (points + clusters)
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready) return;
    (m.getSource("wells") as GeoJSONSource).setData(fcol(placed.map((p) => ({ type: "Feature", properties: { id: p.row.id, s: p.s }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } }))));
  }, [placed, ready]);

  // ---- legs: load the geo pages once the map is zoomed in or a well is picked
  const wantGeo = !!selectedId || (view?.z ?? 0) >= LEGS_MIN_ZOOM - 1;
  useEffect(() => {
    if (!wantGeo || geo) return;
    let active = true;
    loadGeo().then((g) => { if (active) setGeo(g); }).catch(() => undefined);
    return () => { active = false; };
  }, [wantGeo, geo]);
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready) return;
    const others: GeoJSON.Feature[] = [];
    if (geo && showLegs) for (const p of placed) {
      if (p.row.id === selectedId) continue;
      const legs = geo.get(p.row.id); if (!legs) continue;
      for (const line of legLines(p, legs)) others.push({ type: "Feature", properties: { s: p.s }, geometry: { type: "LineString", coordinates: line } });
    }
    (m.getSource("legs") as GeoJSONSource).setData(fcol(others));
  }, [geo, placed, selectedId, showLegs, ready]);
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready) return;
    const lines: GeoJSON.Feature[] = []; const ends: GeoJSON.Feature[] = [];
    if (selected && showLegs) selLegs.forEach((leg) => {
      const c = legColor(leg.i); const coords = leg.pts.map((pt) => toLngLat(selected.lat, selected.lon, pt));
      lines.push({ type: "Feature", properties: { c }, geometry: { type: "LineString", coordinates: coords } });
      ends.push({ type: "Feature", properties: { c }, geometry: { type: "Point", coordinates: coords[coords.length - 1] } });
    });
    (m.getSource("sel-legs") as GeoJSONSource).setData(fcol(lines));
    (m.getSource("sel-ends") as GeoJSONSource).setData(fcol(ends));
  }, [selected, selLegs, showLegs, ready]);

  // ---- the red pin on the selected well
  useEffect(() => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !ready || !selected) return;
    const el = document.createElement("div"); el.className = "wm-selpin"; el.innerHTML = pinSvg;
    const mk = new ml.Marker({ element: el, anchor: "bottom" }).setLngLat([selected.lon, selected.lat]).addTo(m);
    return () => { mk.remove(); };
  }, [selected, ready]);

  // ---- cluster bubbles (DOM, with a count and a teal badge for active wells) and well labels when zoomed in
  useEffect(() => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !ready) return;
    const bubbles = new Map<number, Marker>(); let labels: Marker[] = [];
    const draw = () => {
      const seen = new Set<number>();
      for (const f of m.queryRenderedFeatures({ layers: ["clq"] })) {
        const id = Number(f.properties?.cluster_id); if (seen.has(id)) continue; seen.add(id);
        if (bubbles.has(id)) continue;
        const n = Number(f.properties?.point_count) || 0, live = Number(f.properties?.live) || 0;
        const d = Math.round(Math.min(62, 30 + Math.sqrt(n) * 3.2));
        const el = document.createElement("button"); el.type = "button"; el.className = `wm-cluster${live ? " live" : ""}`;
        el.style.width = el.style.height = `${d}px`;
        el.setAttribute("aria-label", `${n} wells${live ? `, ${live} active` : ""}. Zoom in`);
        el.innerHTML = `<span>${n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n}</span>${live && live < n ? `<em>${live}</em>` : ""}`;
        const at = (f.geometry as GeoJSON.Point).coordinates as [number, number];
        el.addEventListener("click", (ev) => { ev.stopPropagation(); (m.getSource("wells") as GeoJSONSource).getClusterExpansionZoom(id).then((z) => m.easeTo({ center: at, zoom: Math.min(z + 0.3, 14) })).catch(() => m.easeTo({ center: at, zoom: m.getZoom() + 2 })); });
        bubbles.set(id, new ml.Marker({ element: el }).setLngLat(at).addTo(m));
      }
      for (const [id, mk] of bubbles) if (!seen.has(id)) { mk.remove(); bubbles.delete(id); }
      labels.forEach((l) => l.remove()); labels = [];
      if (m.getZoom() < LABEL_MIN_ZOOM) return;
      const b = m.getBounds(); const W = m.getCanvas().clientWidth, H = m.getCanvas().clientHeight;
      const inView = placed.filter((p) => b.contains([p.lon, p.lat])).sort((a, z) => (a.row.id === selectedId ? -1 : z.row.id === selectedId ? 1 : 0) || Number(a.s === "completed") - Number(z.s === "completed"));
      const pads = new Set<string>(); const boxes: { x: number; y: number }[] = [];
      for (const p of inView) {
        if (labels.length >= (W < 600 ? 4 : 8)) break;
        const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`; if (pads.has(key)) continue;
        const pt = m.project([p.lon, p.lat]);
        if (pt.x < 90 || pt.x > W - 90 || pt.y < 50 || pt.y > H - 50 || boxes.some((q) => Math.abs(q.x - pt.x) < 150 && Math.abs(q.y - pt.y) < 30)) continue;
        boxes.push(pt); pads.add(key);
        const n = placed.filter((q) => Math.abs(q.lat - p.lat) < 1e-4 && Math.abs(q.lon - p.lon) < 1e-4).length;
        const el = document.createElement("div"); el.className = `wm-label${p.row.id === selectedId ? " sel" : ""}`;
        el.textContent = short(p.row.name);
        const tag = document.createElement("span"); tag.textContent = n > 1 ? `${n} wells` : p.row.rig ? `Rig ${p.row.rig}` : ""; if (tag.textContent) el.append(tag);
        labels.push(new ml.Marker({ element: el, anchor: "top", offset: [0, 10] }).setLngLat([p.lon, p.lat]).addTo(m));
      }
    };
    m.on("idle", draw); m.on("moveend", draw); draw();
    return () => { m.off("idle", draw); m.off("moveend", draw); bubbles.forEach((b) => b.remove()); labels.forEach((l) => l.remove()); };
  }, [placed, selectedId, ready]);

  // ---- search / filters fly to the matches
  const filterKey = `${filters.q}|${filters.op}|${filters.ctr}`;
  const fittedKey = useRef<string | null>(null);
  const placedReady = placed.length > 0;
  const firstFit = useRef(true);
  useEffect(() => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !ready || !placedReady) return;
    // Fit once the map is ready and the wells are loaded (whichever comes last), and again when the filters change.
    if (fittedKey.current === filterKey) return;
    if (fittedKey.current === null && selectedId) { fittedKey.current = filterKey; return; } // returning to a picked well: stay on it
    fittedKey.current = filterKey;
    if (!placed.length) return;
    // The first fit jumps straight there, so the first view (and "wells in view") is right without waiting for an animation.
    if (!filters.q && !filters.op && !filters.ctr && !selectedId) { fitAll(m, ml, placed, 9, firstFit.current ? 0 : 700); firstFit.current = false; return; }
    if (selectedId && !filters.q && !filters.op && !filters.ctr) return;
    fitAll(m, ml, placed, 12.5);
  }, [filterKey, ready, placedReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- fly to a well picked from the list (map clicks stay where they are)
  const flyTo = (id: string) => {
    const p = allPlaced.get(id); const m = mapRef.current;
    onSelect(id);
    if (p && m) m.flyTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 13), speed: 1.6 });
  };
  const fitLegs = () => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !selected) return;
    const b = new ml.LngLatBounds([selected.lon, selected.lat], [selected.lon, selected.lat]);
    selLegs.forEach((l) => l.pts.forEach((pt) => b.extend(toLngLat(selected.lat, selected.lon, pt))));
    m.fitBounds(b, { padding: 70, maxZoom: 15.5 });
  };
  // a selection that came from the URL (Back from a well page) centres on that well once
  const centred = useRef("");
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready || !selected || centred.current) return;
    centred.current = selected.row.id;
    if (!m.getBounds().contains([selected.lon, selected.lat]) || m.getZoom() < 10) m.jumpTo({ center: [selected.lon, selected.lat], zoom: 13 });
  }, [selected, ready]);

  const inView = useMemo(() => {
    if (!view) return placed;
    return placed.filter((p) => p.lon >= view.w && p.lon <= view.e && p.lat >= view.s && p.lat <= view.n)
      .sort((a, b) => Number(a.s === "completed") - Number(b.s === "completed") || a.row.name.localeCompare(b.row.name));
  }, [placed, view]);
  const moreKey = `${filterKey}|${view ? `${view.w},${view.s},${view.e},${view.n}` : ""}`;
  const [moreState, setMoreState] = useState({ key: "", n: 60 });
  const more = moreState.key === moreKey ? moreState.n : 60;
  const setMore = (n: number) => setMoreState({ key: moreKey, n });
  const searching = !!(filters.q || filters.op || filters.ctr);
  const unplaced = rows.length - placed.length;

  const searchBox = <label className="wm-search">
    <Search size={18} aria-hidden="true" />
    <input type="search" aria-label="Search wells" placeholder="Search name, UWI, operator or rig…" value={draft} onChange={(e) => setDraft(e.target.value)} />
    {draft && <button type="button" className="wm-clear" aria-label="Clear search" onClick={() => { setDraft(""); setFilter({ q: "" }); }}><X size={15} /></button>}
  </label>;
  const selects = <>
    <select aria-label="Operator" className={filters.op ? "on" : ""} value={filters.op} onChange={(e) => setFilter({ op: e.target.value })}><option value="">All operators</option>{operators.map((o) => <option key={o} value={o}>{o}</option>)}</select>
    <select aria-label="Contractor or rig" className={filters.ctr ? "on" : ""} value={filters.ctr} onChange={(e) => setFilter({ ctr: e.target.value })}><option value="">All contractors / rigs</option>{contractors.map((o) => <option key={o} value={o}>{o}</option>)}</select>
  </>;
  const chips = searching && <div className="wm-chips">
    {filters.q && <button type="button" className="wm-chip" onClick={() => { setDraft(""); setFilter({ q: "" }); }}>“{filters.q}” <X size={13} aria-label="Remove" /></button>}
    {filters.op && <button type="button" className="wm-chip" onClick={() => setFilter({ op: "" })}>{filters.op} <X size={13} aria-label="Remove" /></button>}
    {filters.ctr && <button type="button" className="wm-chip" onClick={() => setFilter({ ctr: "" })}>{filters.ctr} <X size={13} aria-label="Remove" /></button>}
  </div>;
  const listItem = (p: Placed | { row: WellRow; s: StatusKey }, on = false) => <li key={p.row.id}>
    <button type="button" className={`wm-li${on ? " on" : ""}`} onClick={() => flyTo(p.row.id)}>
      <i className="wm-dot" style={{ background: STATUS_COLORS[p.s] }} aria-label={STATUS_LABELS[p.s]} />
      <span className="wm-li-main"><strong>{p.row.name}</strong><small>{[p.row.operator || "—", p.row.lsd || "no UWI", p.row.contractor].filter(Boolean).join(" · ")}</small></span>
      {p.row.rig ? <span className="wm-rig">Rig {p.row.rig}</span> : <span />}
    </button>
  </li>;
  const list = <>
    <div className="wm-count">
      <span>{searching ? <><b>{rows.length.toLocaleString()}</b> match{rows.length === 1 ? "" : "es"} · {inView.length.toLocaleString()} in view</> : <><b>{inView.length.toLocaleString()}</b> {inView.length === 1 ? "well" : "wells"} in view</>}</span>
      {searching ? <button type="button" className="wm-link" onClick={() => { const m = mapRef.current, ml = mlRef.current; if (m && ml) fitAll(m, ml, placed, 12.5); }}>Show all matches</button> : <span>active first</span>}
    </div>
    {inView.length ? <ul className="wm-list">{inView.slice(0, more).map((p) => listItem(p, p.row.id === selectedId))}
      {inView.length > more && <li><button type="button" className="wm-li wm-more" onClick={() => setMore(more + 120)}>Show more ({(inView.length - more).toLocaleString()} left)</button></li>}
    </ul> : <p className="wm-empty">{placed.length ? "No wells in this part of the map. Zoom out or search." : "No wells with map coordinates match."}</p>}
    {unplaced > 0 && <p className="wm-foot">{unplaced.toLocaleString()} matching {unplaced === 1 ? "well has" : "wells have"} no usable coordinates. <Link to={listHref}>See them in the list</Link>.</p>}
  </>;

  const card = selectedRow && <WellCard row={selectedRow} pos={selected} legs={selLegs} geoLoaded={!!geo} pad={padMates} compact={full && !!coarseNarrow()}
    onBack={() => onSelect("")} onPick={flyTo} onFit={fitLegs} />;

  const mapBox = <div className="wm-mapwrap">
    <div ref={box} className="wm-map" role="region" aria-label="Wells map" />
    {failed && <p className="wm-fail">The map could not load on this device.</p>}
    <div className="wm-tl">
      <div className="wm-seg2" role="group" aria-label="Map style">
        <button type="button" className={base === "sat" ? "on" : ""} aria-pressed={base === "sat"} onClick={() => setBase("sat")}>Satellite</button>
        <button type="button" className={base === "map" ? "on" : ""} aria-pressed={base === "map"} onClick={() => setBase("map")}>Map</button>
      </div>
      <button type="button" className={`wm-seg2 wm-toggle${showLegs ? " on" : ""}`} aria-pressed={showLegs} onClick={() => setShowLegs((v) => !v)}><span>{showLegs ? "● " : "○ "}Legs</span></button>
    </div>
    <div className="wm-tr">
      <Link className="wm-fab wm-fab-txt" to={full ? mapHref : fullHref} aria-label={full ? "Exit full page" : "Full page map"}>{full ? <Minimize2 size={17} /> : <Expand size={17} />}<span>{full ? "Exit full page" : "Full page"}</span></Link>
      <div className="wm-zoom">
        <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={18} /></button>
        <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={18} /></button>
      </div>
      <button type="button" className="wm-fab" aria-label="Show all wells" title="Show all wells" onClick={() => { const m = mapRef.current, ml = mlRef.current; if (m && ml) fitAll(m, ml, placed); }}><Crosshair size={17} /></button>
    </div>
    <div className="wm-legend" aria-label="Legend">
      {(["active", "paused", "completed"] as StatusKey[]).map((k) => <span key={k}><i style={{ background: STATUS_COLORS[k] }} />{STATUS_LABELS[k]}</span>)}
      <span><span className="wm-legline"><s style={{ background: legColor(0) }} /><s style={{ background: legColor(1) }} /><s style={{ background: legColor(2) }} /></span>Legs of the picked well</span>
    </div>
    {showLegs && (view?.z ?? 0) < LEGS_MIN_ZOOM && !selected && <div className="wm-hint">Zoom in to see wellbore legs</div>}
  </div>;

  if (full) return <div className="wm wm-full">
    <div className="wm-ftool">
      <Link className="portal-back-link" to={mapHref}><ChevronLeft size={18} aria-hidden="true" /> Wells</Link>
      {searchBox}
      <div className="wm-fsel">{selects}</div>
      {head}
    </div>
    {chips}
    <section className={`wm-fgrid${card ? " has-card" : ""}`}>{mapBox}{card && <aside className="wm-panel">{card}</aside>}</section>
  </div>;

  return <div className="wm">
    <section className={`wm-grid${card ? " has-card" : ""}`}>
      <aside className="wm-panel wm-side">
        {card || <>{searchBox}<div className="wm-filters">{selects}</div>{chips}{list}</>}
      </aside>
      {mapBox}
      {card && <div className="wm-panel wm-under">{card}</div>}
    </section>
    {!card && <div className="wm-panel wm-mlist"><div className="wm-msearch">{searchBox}<div className="wm-filters">{selects}</div>{chips}</div>{list}</div>}
    <p className="wm-note"><ListIcon size={14} aria-hidden="true" /> Prefer rows? <Link to={listHref}>Open the list view</Link>.</p>
  </div>;
}

function coarseNarrow() { try { return globalThis.matchMedia?.("(max-width: 700px)").matches === true; } catch { return false; } }

function fitAll(m: MlMap, ml: typeof import("maplibre-gl"), placed: Placed[], maxZoom = 9, duration = 700) {
  if (!placed.length) return;
  const b = new ml.LngLatBounds([placed[0].lon, placed[0].lat], [placed[0].lon, placed[0].lat]);
  for (const p of placed) b.extend([p.lon, p.lat]);
  m.fitBounds(b, { padding: { top: 70, bottom: 70, left: 50, right: 70 }, maxZoom, duration });
}

function WellCard({ row, pos, legs, geoLoaded, pad, compact, onBack, onPick, onFit }: { row: WellRow; pos: { lat: number; lon: number } | null; legs: GeoLeg[]; geoLoaded: boolean; pad: Placed[]; compact: boolean; onBack: () => void; onPick: (id: string) => void; onFit: () => void }) {
  const s = statusKey(row.status);
  const open = <Link className="wx-btn wm-primary" to={`/wells/${encodeURIComponent(row.id)}`}>Open well →</Link>;
  const dir = pos ? <a className="wx-btn" href={directions(pos)} target="_blank" rel="noreferrer"><Navigation size={16} aria-hidden="true" /> Directions in Google Maps</a> : null;
  if (compact) return <div className="wm-card wm-dock">
    <div className="wm-dock-top"><i className="wm-dot" style={{ background: STATUS_COLORS[s] }} /><div><strong>{row.name}</strong><small>{[row.operator, row.lsd, row.rig ? `Rig ${row.rig}` : "", legs.length ? `${legs.length} leg${legs.length === 1 ? "" : "s"}` : "", `${row.reports} reports`].filter(Boolean).join(" · ")}</small></div>
      <button type="button" className="wm-x" aria-label="Close well" onClick={onBack}><X size={16} /></button></div>
    <div className="wm-row2">{open}{pos && <a className="wx-btn" href={directions(pos)} target="_blank" rel="noreferrer"><Navigation size={16} aria-hidden="true" /> Directions</a>}</div>
  </div>;
  return <div className="wm-card">
    <div className="wm-card-top"><button type="button" className="wm-backin" onClick={onBack}><ChevronLeft size={16} aria-hidden="true" /> Wells in view</button><span className={`wx-pill${s === "active" || s === "paused" ? " on" : ""}`}>{row.status || "—"}</span></div>
    <div className="wm-card-body">
      <h2>{row.name}</h2>
      <p className="wm-uwi">{row.lsd || "No UWI recorded"}{row.licence ? ` · Licence ${row.licence}` : ""}</p>
      <div className="wm-act">{open}<div className="wm-row2 r21">{dir}{legs.length > 0 && <button type="button" className="wx-btn" onClick={onFit}>Fit legs</button>}</div></div>
      <div className="wm-facts">
        <div><small>Operator</small><b>{row.operator || "—"}</b></div>
        <div><small>Contractor · rig</small><b>{row.contractor || "—"}{row.rig ? ` · ${row.rig}` : ""}</b></div>
        <div><small>Spud → release</small><b>{row.spud ? dayLabel(row.spud) : "—"} → {row.released ? dayLabel(row.released) : "—"}</b></div>
        <div><small>Formation · field</small><b>{[row.formation, row.field].filter(Boolean).join(" · ") || "—"}</b></div>
        <div><small>Daily reports</small><b>{row.reports}{row.lastReport ? ` · last ${dayLabel(row.lastReport)}` : ""}</b></div>
        <div><small>Surface location</small><b className="wm-mono">{pos ? `${pos.lat.toFixed(4)}, ${pos.lon.toFixed(4)}` : "No usable coordinates"}</b></div>
      </div>
      {legs.length > 0 ? <div className="wm-legs">
        <small>{legs.length} wellbore leg{legs.length === 1 ? "" : "s"} on the map</small>
        {legs.slice(0, 6).map((l) => <div key={l.i} className="wm-leg"><i style={{ background: legColor(l.i) }} /><b>Leg {l.i + 1}</b><span>{l.md ? `TD ${l.md.toLocaleString("en-CA")} m` : ""}</span></div>)}
        {legs.length > 6 && <div className="wm-leg wm-more">+ {legs.length - 6} more legs (all drawn)</div>}
      </div> : <p className="wm-muted">{geoLoaded ? "No wellbore legs recorded for this well yet." : "Loading wellbore legs…"}</p>}
      {pad.length > 0 && <div className="wm-pad"><small>Also on this pad · {pad.length} well{pad.length === 1 ? "" : "s"}</small>
        <ul>{pad.slice(0, 6).map((p) => <li key={p.row.id}><button type="button" className="wm-li" onClick={() => onPick(p.row.id)}><i className="wm-dot" style={{ background: STATUS_COLORS[p.s] }} /><span className="wm-li-main"><strong>{p.row.name}</strong></span>{p.row.rig ? <span className="wm-rig">Rig {p.row.rig}</span> : <span />}</button></li>)}</ul>
      </div>}
    </div>
  </div>;
}
