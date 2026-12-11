/* The Wells page: one full-page map (no top bar). Desktop: a slim left panel (Back to Home, logo + theme, search with inline
 * results, Recently viewed, status tabs, then filters + stats + map key, or the picked well's summary) and the map edge to edge.
 * Phone: a compact header, the map, and a bottom section in the page flow. No overlays, modals or drawers.
 * The component stays mounted while a well is open (WellsApp keeps it), so Close brings back the same map instance. */
import { loadMaplibre } from "../../core/maplibre";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject, type MouseEvent as ReactMouseEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Crosshair, Layers, Minus, Navigation, Plus, Search, X } from "lucide-react";
import WellIcon from "../../auth/WellIcon";
import { ThemeToggle, usePortalTheme } from "../../auth/Theme";
import { useAuth } from "../../auth/AuthContext";
import { cachedIndex, dayLabel, loadWellAer, inSegment, loadIndex, matches, whenLabel, type IndexMeta, type WellRow } from "../data";
import { legColor } from "../overview/model";
import { loadGeo, mapPosition, STATUS_COLORS, STATUS_LABELS, statusKey, toLngLat, type GeoIndex, type GeoLeg, type StatusKey } from "../geo";
import { agoLabel, clearRecent, touchRecent, useRecentWells, type RecentItem } from "../recent/recent";
import { captureMapThumb, pushTempOrigin } from "../../portal/useRestorableView";
import { fromSearch, initialState, sameFilters, saveState, toSearch, type HomeState, type MapSeg } from "./state";
import { BrandLoader, InlineLoading } from "../../core/loaders";
import WellView from "../WellView";
import "./wellsHome.css";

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
const SEGS: { id: MapSeg; label: string }[] = [{ id: "active", label: "Active" }, { id: "all", label: "All" }, { id: "completed", label: "Completed" }];
type Base = "sat" | "map";
type Placed = { row: WellRow; lat: number; lon: number; s: StatusKey };
type Bounds = { w: number; s: number; e: number; n: number; z: number };

const readBase = (): Base => { try { return localStorage.getItem(BASE_KEY) === "map" ? "map" : "sat"; } catch { return "sat"; } };
const fcol = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
const directions = (p: { lat: number; lon: number }) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
const short = (name: string) => name.replace(/\s+\d{1,3}-\d{1,2}-\d{2,3}-\d{1,2}.*$/, "").slice(0, 26);
const coarse = () => { try { return globalThis.matchMedia?.("(pointer: coarse)").matches === true; } catch { return false; } };
const narrow = () => { try { return globalThis.matchMedia?.("(max-width: 760px)").matches === true; } catch { return false; } };
/** Desktop (wider than the phone layout): a picked well opens as a docked page on the right instead of the on-map card. */
function useDesktop() {
  const [desk, setDesk] = useState(() => !narrow());
  useEffect(() => { const q = globalThis.matchMedia?.("(max-width: 760px)"); if (!q) return; const on = () => setDesk(!q.matches); on(); q.addEventListener("change", on); return () => q.removeEventListener("change", on); }, []);
  return desk;
}
const legLines = (p: { lat: number; lon: number }, legs: GeoLeg[]) => legs.map((l) => l.pts.map((pt) => toLngLat(p.lat, p.lon, pt)));
const pinSvg = '<svg width="32" height="43" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 1C7 1 1 7 1 15c0 10 14 24 14 24s14-14 14-24C29 7 23 1 15 1z" fill="#ea4335" stroke="#fff" stroke-width="1.6"/><circle cx="15" cy="15" r="5.5" fill="#7a1a12"/></svg>';
const inSeg = (row: WellRow, seg: MapSeg) => inSegment(row, seg);
/** "103/05-32-060-03W4/00" → "5-32-60-3W4" (the LSD part of a DLS UWI). Anything else is returned as is. */
const shortLsd = (uwi: string) => {
  const m = uwi.match(/\/(\d{2})-(\d{2})-(\d{3})-(\d{2})(W\d)\//i);
  if (!m) return uwi;
  const n = (v: string) => String(Number(v));
  return `${n(m[1])}-${n(m[2])}-${n(m[3])}-${n(m[4])}${m[5].toUpperCase()}`;
};
const compactCount = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
// ---- left panel width (desktop): 408 px is the minimum and the default; up to 520 px, never more than 40% of the window
const SIDE_MIN = 408, SIDE_MAX = 520;
const sideMax = () => Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.floor(globalThis.innerWidth * 0.4)));
const clampSide = (w: number) => Math.round(Math.min(Math.max(w, SIDE_MIN), sideMax()));
const sideKey = (uid: string | undefined) => `uniqenergy-wells-panel-w:${uid || "anon"}`;
const readSide = (uid: string | undefined) => { try { const w = Number(localStorage.getItem(sideKey(uid))); return Number.isFinite(w) && w > 0 ? clampSide(w) : SIDE_MIN; } catch { return SIDE_MIN; } };
type CallSide = "dock" | "top" | "bottom" | "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
const CALL_SIDES: CallSide[] = ["top", "right", "left", "bottom", "top-right", "top-left", "bottom-right", "bottom-left"];
const placeOf = (row: WellRow): Placed | null => { const p = mapPosition(row); return p ? { row, ...p, s: statusKey(row.status) } : null; };

export default function WellsHome({ active = true }: { active?: boolean }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const search = params.toString();
  const { user } = useAuth();
  const uid = user?.uid;
  const theme = usePortalTheme();

  // ---- state: URL + sessionStorage (see ./state). Restored exactly on Close; old list links land on the closest tab.
  const [st, setSt] = useState<HomeState>(() => initialState(search));
  const [seenSearch, setSeenSearch] = useState(search);
  // "Show on the Wells map" links carry ?focus=1: centre + zoom on the picked well and open its on-map card once the map is ready
  const [focusWant, setFocusWant] = useState(() => (new URLSearchParams(search).get("focus") ? fromSearch(search)?.sel || "" : ""));
  if (active && search !== seenSearch) {
    setSeenSearch(search);
    const f = new URLSearchParams(search).get("focus");
    if (f) setFocusWant(fromSearch(search)?.sel || "");
    const fromUrl = fromSearch(search);
    if (fromUrl && !sameFilters(fromUrl, st)) setSt((cur) => ({ ...cur, ...fromUrl, c: cur.c, z: cur.z }));
  }
  const [draft, setDraft] = useState(st.q);
  const [draftFor, setDraftFor] = useState(st.q);
  if (st.q !== draftFor) { setDraftFor(st.q); setDraft(st.q); }
  const [results, setResults] = useState(false);
  const [moreRecent, setMoreRecent] = useState(false);
  type Snap = "hidden" | "peek" | "half" | "full";
  const [snap, setSnap] = useState<Snap>("peek");
  const [dragging2, setDragging2] = useState(false);
  const [vp, setVp] = useState(() => ({ h: typeof window === "undefined" ? 800 : (window.visualViewport?.height ?? window.innerHeight), kb: 0, top: 0 }));
  const sheetRef = useRef<HTMLElement | null>(null);
  const geomRef = useRef({ h: vp.h, kb: vp.kb });
  const snapRef = useRef<Snap>("peek");
  // phone: search is its own page state (full screen, input at the top); the map and the sheet are not touched while typing
  const [psOpen, setPsOpen] = useState(false);
  const [pq, setPq] = useState("");
  const psInput = useRef<HTMLInputElement | null>(null);
  const [optsOpen, setOptsOpen] = useState(false); // phone: the round options chip expands the map controls

  const [cached] = useState(cachedIndex);
  const [rows, setRows] = useState<WellRow[] | null>(cached?.rows ?? null);
  const [meta, setMeta] = useState<IndexMeta | null>(cached?.meta ?? null);
  const [error, setError] = useState("");
  const [loadTry, setLoadTry] = useState(0);
  useEffect(() => {
    let on = true;
    loadIndex().then((r) => { if (on) { setRows(r.rows); setMeta(r.meta); setError(""); } }).catch(() => { if (on && !cached) setError("The wells could not be loaded."); });
    return () => { on = false; };
  }, [cached, loadTry]);
  // The list failed to load: try again when the phone is back online or the app is brought back to the front.
  useEffect(() => {
    if (!error) return;
    const again = () => { if (document.visibilityState === "visible") { setError(""); setLoadTry((n) => n + 1); } };
    document.addEventListener("visibilitychange", again); window.addEventListener("online", again);
    return () => { document.removeEventListener("visibilitychange", again); window.removeEventListener("online", again); };
  }, [error]);

  const recent = useRecentWells(uid);
  const [base, setBase] = useState<Base>(readBase);
  const [showLegs, setShowLegs] = useState(true);
  const [geo, setGeo] = useState<GeoIndex | null>(null);
  const [geoFailed, setGeoFailed] = useState(false);
  const [geoTry, setGeoTry] = useState(0);
  const [view, setView] = useState<Bounds | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const stRef = useRef(st);
  const fitPending = useRef(!(st.c && st.z != null));
  const firstFit = useRef(true);
  const [callout, setCallout] = useState("");
  const desk = useDesktop();
  const [panelTab, setPanelTab] = useState("overview");
  const calloutRef = useRef("");
  useEffect(() => { calloutRef.current = callout; });
  const [sideW, setSideW] = useState<number>(() => readSide(uid));
  const [sideFor, setSideFor] = useState(uid);
  if (uid !== sideFor) { setSideFor(uid); setSideW(readSide(uid)); }
  const [dragging, setDragging] = useState(false);

  // keep URL + sessionStorage in step with the state (only while the map page is showing)
  useEffect(() => {
    stRef.current = st;
    saveState(st);
    if (!active || psOpen) return;
    const want = toSearch(st);
    if (want !== search) setParams(new URLSearchParams(want), { replace: true });
  }, [st, active, psOpen, search, setParams]);
  // debounce the search box into the state
  useEffect(() => {
    if (draft === st.q) return;
    const t = setTimeout(() => { fitPending.current = true; setSt((c) => ({ ...c, q: draft, sel: "" })); }, 250);
    return () => clearTimeout(t);
  }, [draft, st.q]);

  const all = useMemo(() => rows || [], [rows]);
  const counts = useMemo(() => Object.fromEntries(SEGS.map((s) => [s.id, all.filter((r) => inSeg(r, s.id)).length])) as Record<MapSeg, number>, [all]);
  const segRows = useMemo(() => all.filter((r) => inSeg(r, st.seg)), [all, st.seg]);
  const shown = useMemo(() => segRows.filter((r) => (!st.op || r.operator === st.op) && (!st.ctr || r.contractor === st.ctr || r.rig === st.ctr) && matches(r, st.q)), [segRows, st.op, st.ctr, st.q]);
  const placed = useMemo(() => shown.flatMap((r) => { const p = placeOf(r); return p ? [p] : []; }), [shown]);
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);
  const operators = useMemo(() => [...new Set(segRows.map((r) => r.operator).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [segRows]);
  const contractors = useMemo(() => [...new Set(segRows.map((r) => r.contractor).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [segRows]);
  const selRow = st.sel ? byId.get(st.sel) || null : null;
  const selected = useMemo(() => (selRow ? placeOf(selRow) : null), [selRow]);
  const padMates = useMemo(() => selected ? all.flatMap((r) => { if (r.id === selected.row.id) return []; const p = placeOf(r); return p && Math.abs(p.lat - selected.lat) < 1e-4 && Math.abs(p.lon - selected.lon) < 1e-4 ? [p] : []; }) : [], [selected, all]);
  const selLegs = useMemo(() => (selected && geo ? geo.get(selected.row.id) || [] : []), [selected, geo]);
  const placedTotal = useMemo(() => all.filter((r) => mapPosition(r)).length, [all]);

  // ---- actions
  const update = (patch: Partial<HomeState>, fit = false) => { if (fit) fitPending.current = true; setSt((c) => ({ ...c, ...patch })); };
  const pick = (id: string, fly: boolean) => {
    const row = byId.get(id);
    setResults(false);
    touchRecent(uid, id, false);
    setSt((c) => {
      const next = { ...c, sel: id };
      if (row && !inSeg(row, c.seg)) { next.seg = statusKey(row.status) === "completed" ? "completed" : "active"; next.op = ""; next.ctr = ""; next.q = ""; }
      else if (row && ((c.op && row.operator !== c.op) || (c.ctr && row.contractor !== c.ctr && row.rig !== c.ctr) || !matches(row, c.q))) { next.op = ""; next.ctr = ""; next.q = ""; }
      return next;
    });
    const phone = narrow();
    if (phone) { setSnap("peek"); (document.activeElement as HTMLElement | null)?.blur?.(); } // phone: the sheet drops to its peek
    const p = row ? placeOf(row) : null; const m = mapRef.current;
    const flying = !!(p && m && (fly || m.getZoom() < 10 || !m.getBounds().contains([p.lon, p.lat])));
    if (flying && p && m) m.flyTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 13), speed: 1.6 });
    // phone: the card sits on the map; open it when the fly ends (its own pan would otherwise cut the zoom short)
    setPanelTab("overview");
    if (flying && m) m.once("moveend", () => setCallout(id)); else setCallout(id);
  };
  const openWell = (id: string, tab = "overview") => {
    const m = mapRef.current;
    if (m) { const c = m.getCenter(); stRef.current = { ...stRef.current, c: [c.lng, c.lat], z: m.getZoom() }; saveState(stRef.current); }
    touchRecent(uid, id, true);
    const go = (thumb: string) => {
      const q = toSearch(stRef.current);
      pushTempOrigin({ to: `/wells${q ? `?${q}` : ""}`, label: "Wells map", thumb, key: "wells.map" });
      navigate(`/wells/${encodeURIComponent(id)}/${tab}`);
    };
    if (!m) { go(""); return; }
    // WebGL clears the canvas after each frame: grab the thumbnail right after a fresh render (or give up after 200 ms).
    let done = false;
    const finish = () => { if (done) return; done = true; go(captureMapThumb(m.getCanvas())); };
    m.once("render", finish); m.triggerRepaint(); setTimeout(finish, 200);
  };
  const fitAll = (list: Placed[], maxZoom: number, duration: number) => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !list.length) return;
    const b = new ml.LngLatBounds([list[0].lon, list[0].lat], [list[0].lon, list[0].lat]);
    for (const p of list) b.extend([p.lon, p.lat]);
    m.fitBounds(b, { padding: narrow() ? { top: 60, bottom: 30, left: 30, right: 60 } : { top: 80, bottom: 70, left: 60, right: 80 }, maxZoom, duration });
  };
  const fitLegs = () => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !selected) return;
    const b = new ml.LngLatBounds([selected.lon, selected.lat], [selected.lon, selected.lat]);
    for (const line of legLines(selected, selLegs)) for (const pt of line) b.extend(pt);
    m.fitBounds(b, { padding: { top: 90, bottom: 80, left: 70, right: 90 }, maxZoom: 15.5, duration: 700 });
  };

  const pickRef = useRef(pick);
  const tapAtRef = useRef<((pt: { x: number; y: number }, touch: boolean) => void) | null>(null);
  const lastTap = useRef<{ id: string; t: number }>({ id: "", t: 0 });
  // Touch fallback (phones): iOS Safari does not always deliver MapLibre's synthetic "click" for a finger tap, so a
  // single-finger tap is detected from touchstart/touchend and runs the same pick. If the click did arrive, it is skipped.
  useEffect(() => {
    const el = box.current; if (!el) return;
    let sx = 0, sy = 0, st0 = 0, multi = false, moved = false;
    const down = (e: TouchEvent) => { multi = e.touches.length !== 1; moved = false; if (!multi) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; st0 = performance.now(); } };
    const move = (e: TouchEvent) => { if (e.touches.length !== 1 || Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 12) moved = true; };
    const up = (e: TouchEvent) => {
      if (multi || moved || e.touches.length !== 0 || performance.now() - st0 > 600) return;
      const tgt = e.target as HTMLElement | null;
      if (tgt?.closest(".wh-cluster, .wh-callout, .wh-fback, .wh-opt, .wh-tl, .wh-tr, .wh-sheet, .wh-selpin, .wh-label")) return;
      const c = mapRef.current; if (!c) return;
      const r = c.getCanvas().getBoundingClientRect();
      const pt = { x: sx - r.left, y: sy - r.top };
      // give MapLibre's own click a moment; only act if it did not
      const before = lastTap.current.t;
      setTimeout(() => { if (lastTap.current.t === before) tapAtRef.current?.(pt, true); }, 60);
    };
    el.addEventListener("touchstart", down, { passive: true }); el.addEventListener("touchmove", move, { passive: true }); el.addEventListener("touchend", up, { passive: true });
    return () => { el.removeEventListener("touchstart", down); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", up); };
  }, []);
  useEffect(() => { pickRef.current = pick; });
  useEffect(() => {
    if (!focusWant || !active || !ready || !rows) return;
    const t = setTimeout(() => {
      const row = byId.get(focusWant); const p = row ? placeOf(row) : null; const m = mapRef.current;
      if (p && m) { m.jumpTo({ center: [p.lon, p.lat], zoom: 14 }); setCallout(focusWant); }
      setFocusWant("");
    }, 0);
    return () => clearTimeout(t);
  }, [focusWant, active, ready, rows, byId]);

  // ---- the map (made once; the component is kept mounted while a well is open)
  useEffect(() => {
    if (!box.current) return;
    let cancelled = false; let map: MlMap | null = null; let ro: ResizeObserver | null = null;
    (async () => {
      const [ml] = await Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]);
      if (cancelled || !box.current) return;
      mlRef.current = ml;
      const s0 = stRef.current;
      map = new ml.Map({
        container: box.current, attributionControl: { compact: true, customAttribution: "Esri, Maxar, Earthstar Geographics" },
        cooperativeGestures: false, center: s0.c || [-110.8, 53.6], zoom: s0.z ?? 4.6, maxZoom: 17.5, minZoom: 2.5, dragRotate: false, pitchWithRotate: false, fadeDuration: 0,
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
      if (coarse()) map.touchZoomRotate.disableRotation();
      mapRef.current = map;
      if (import.meta.env.DEV) (globalThis as { __wellsMap?: MlMap }).__wellsMap = map;
      const el = box.current;
      ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { if (el.clientWidth > 0 && el.clientHeight > 0) map?.resize(); }) : null;
      ro?.observe(el);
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
        // invisible, generous hit area so one tap on a small dot (phone) picks the well
        m.addLayer({ id: "hit", type: "circle", source: "wells", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 11, 11, 15, 15, 18], "circle-opacity": 0 } });
        m.addLayer({ id: "clq", type: "circle", source: "wells", filter: ["has", "point_count"], paint: { "circle-radius": 16, "circle-opacity": 0 } });
        m.addLayer({ id: "pg", type: "circle", source: "wells", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 7, 11, 12, 15, 16], "circle-color": dot as never, "circle-opacity": ["match", ["get", "s"], "completed", 0.14, 0.3], "circle-blur": 0.7 } });
        m.addLayer({ id: "pd", type: "circle", source: "wells", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, ["match", ["get", "s"], "completed", 3.2, 5.2], 11, ["match", ["get", "s"], "completed", 4.4, 7], 15, ["match", ["get", "s"], "completed", 5.5, 8.5]], "circle-color": dot as never, "circle-stroke-color": "#ffffff", "circle-stroke-width": ["match", ["get", "s"], "completed", 1, 1.8] } });
        m.addLayer({ id: "sel-case", type: "line", source: "sel-legs", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#04121a", "line-opacity": 0.8, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 13, 7, 16, 12] } });
        m.addLayer({ id: "sel-legs", type: "line", source: "sel-legs", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.8, 13, 4, 16, 7] } });
        m.addLayer({ id: "sel-ends", type: "circle", source: "sel-ends", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2, 15, 5.5], "circle-color": "#06202a", "circle-stroke-color": ["get", "c"], "circle-stroke-width": 2 } });
        const pickAt = (pt: { x: number; y: number }, r: number) => {
          const feats = m.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]], { layers: ["hit", "pd"] });
          let best = "", bestD = Infinity;
          for (const f of feats) { const id = f.properties?.id; if (typeof id !== "string" || f.geometry.type !== "Point") continue; const q = m.project(f.geometry.coordinates as [number, number]); const d = (q.x - pt.x) ** 2 + (q.y - pt.y) ** 2; if (d < bestD) { bestD = d; best = id; } }
          return best;
        };
        const tapAt = (pt: { x: number; y: number }, touch: boolean) => {
          let id = pickAt(pt, touch ? 14 : 3);
          // no dot: a leg line (the picked well's, or any other well's) selects that well
          if (!id) {
            const r = touch ? 12 : 4; const box: [[number, number], [number, number]] = [[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]];
            if (stRef.current.sel && m.queryRenderedFeatures(box, { layers: ["sel-legs", "sel-case", "sel-ends"] }).length) id = stRef.current.sel;
            else { const f = m.queryRenderedFeatures(box, { layers: ["legs"] }).find((x) => typeof x.properties?.id === "string"); if (f) id = f.properties!.id as string; }
          }
          if (id) { pickRef.current(id, false); setCallout(id); lastTap.current = { id, t: performance.now() }; }
          else lastTap.current = { id: "", t: performance.now() }; // the card (phone) and the docked page (desktop) close only with their X
        };
        tapAtRef.current = tapAt;
        m.on("click", (e) => {
          const t = e.originalEvent as Event | undefined;
          const touch = !!t && (("pointerType" in t && (t as PointerEvent).pointerType === "touch") || t.type.startsWith("touch") || coarse());
          tapAt(e.point, touch);
        });
        m.on("mousemove", (e) => { m.getCanvas().style.cursor = pickAt(e.point, 3) ? "pointer" : ""; });
        const sync = () => {
          const el2 = m.getContainer(); if (!el2.clientWidth || !el2.clientHeight) return; // hidden while a well is open
          const b = m.getBounds(); setView({ w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth(), z: m.getZoom() });
        };
        const keep = () => {
          const el2 = m.getContainer(); if (!el2.clientWidth || !el2.clientHeight) return;
          const c = m.getCenter(); const next = { ...stRef.current, c: [c.lng, c.lat] as [number, number], z: m.getZoom() };
          stRef.current = next; setSt(next);
        };
        m.on("moveend", () => { sync(); keep(); }); m.on("idle", sync); m.on("resize", sync); sync();
        setReady(true);
      });
    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; ro?.disconnect(); map?.remove(); mapRef.current = null; setReady(false); };
  }, []);

  // base layers (Satellite / Map; Map follows the theme)
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready) return;
    const on: Record<string, boolean> = { sat: base === "sat", satref: base === "sat", street: base === "map" && theme === "light", dark: base === "map" && theme === "dark", darkref: base === "map" && theme === "dark" };
    for (const [id, v] of Object.entries(on)) m.setLayoutProperty(id, "visibility", v ? "visible" : "none");
    try { localStorage.setItem(BASE_KEY, base); } catch { /* private mode */ }
  }, [base, theme, ready]);
  // the wells, and the fit when a filter / tab / search asked for it (never on a restore)
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready) return;
    (m.getSource("wells") as GeoJSONSource).setData(fcol(placed.map((p) => ({ type: "Feature", properties: { id: p.row.id, s: p.s }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } }))));
    if (fitPending.current && rows) {
      fitPending.current = false;
      const cur = stRef.current; const now = firstFit.current; firstFit.current = false;
      const selP = now && cur.sel ? placed.find((p) => p.row.id === cur.sel) || (byId.get(cur.sel) ? placeOf(byId.get(cur.sel) as WellRow) : null) : null;
      // first paint jumps (no animation) so the first view and its "in view" count are right at once
      if (selP) m.jumpTo({ center: [selP.lon, selP.lat], zoom: 13 });
      else fitAll(placed, cur.q || cur.op || cur.ctr ? 12.5 : 9, now ? 0 : 700);
    }
  }, [placed, ready, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  // legs: load once zoomed in, a well is picked, or for the Recently viewed thumbnails (after first paint)
  const wantGeo = !!st.sel || (view?.z ?? 0) >= LEGS_MIN_ZOOM - 1 || recent.length > 0;
  useEffect(() => {
    if (!wantGeo || geo) return;
    let on = true;
    const t = setTimeout(() => {
      const attempt = (left: number): Promise<GeoIndex> => loadGeo().catch((e: unknown) => left > 0 ? new Promise<void>((r) => setTimeout(r, 1500)).then(() => attempt(left - 1)) : Promise.reject(e));
      attempt(2).then((g) => { if (on) { setGeo(g); setGeoFailed(false); } }).catch(() => { if (on) setGeoFailed(true); });
    }, st.sel || (view?.z ?? 0) >= LEGS_MIN_ZOOM - 1 ? 0 : 1500);
    return () => { on = false; clearTimeout(t); };
  }, [wantGeo, geo, st.sel, view?.z, geoTry]);
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready) return;
    const others: GeoJSON.Feature[] = [];
    if (geo && showLegs) for (const p of placed) {
      if (p.row.id === st.sel) continue;
      const legs = geo.get(p.row.id); if (!legs) continue;
      for (const line of legLines(p, legs)) others.push({ type: "Feature", properties: { s: p.s, id: p.row.id }, geometry: { type: "LineString", coordinates: line } });
    }
    (m.getSource("legs") as GeoJSONSource).setData(fcol(others));
  }, [geo, placed, st.sel, showLegs, ready]);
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
  }, [selected?.row.id, selLegs, showLegs, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // red pin on the picked well
  const selKey = selected ? `${selected.lon},${selected.lat}` : "";
  useEffect(() => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !ready || !selKey) return;
    const [lon, lat] = selKey.split(",").map(Number);
    const el = document.createElement("div"); el.className = "wh-selpin"; el.innerHTML = pinSvg;
    const reopen = (e: Event) => { e.stopPropagation(); setCallout(stRef.current.sel); };
    el.addEventListener("click", reopen);
    let px = 0, py = 0;
    const pdown = (e: TouchEvent) => { const t = e.touches[0]; if (t) { px = t.clientX; py = t.clientY; } };
    const pup = (e: TouchEvent) => { const t = e.changedTouches[0]; if (t && Math.hypot(t.clientX - px, t.clientY - py) < 12) { e.preventDefault(); reopen(e); } };
    el.addEventListener("touchstart", pdown, { passive: true }); el.addEventListener("touchend", pup, { passive: false });
    el.setAttribute("role", "button"); el.setAttribute("aria-label", "Show this well's info");
    const mk = new ml.Marker({ element: el, anchor: "bottom" }).setLngLat([lon, lat]).addTo(m);
    return () => { el.removeEventListener("click", reopen); el.removeEventListener("touchstart", pdown); el.removeEventListener("touchend", pup); mk.remove(); };
  }, [selKey, ready]);
  // coming back to the map (or restoring ?sel / ?focus) with a picked well shows its card (phone) or docked page (desktop) again
  useEffect(() => {
    if (!active || !ready) return;
    const t = setTimeout(() => { const id = stRef.current.sel; if (id) setCallout(id); }, 0);
    return () => clearTimeout(t);
  }, [active, ready]);
  // phone: the page is fully static (fixed, no document scroll); only the sheet follows the keyboard (visualViewport)
  useEffect(() => {
    if (!active || !narrow()) return;
    const root = document.documentElement; root.classList.add("wh-lock");
    const vv = window.visualViewport;
    // Layout height is stable (the page is fixed); only the keyboard overlap changes. Updates are coalesced into one rAF
    // and written straight to CSS variables, so React never re-renders mid keyboard animation and the sheet moves in one motion.
    let layoutH = window.innerHeight;
    let frame = 0;
    const apply = () => {
      frame = 0;
      if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
      const ih = window.innerHeight;
      if (ih > layoutH || (!vv && ih !== layoutH)) layoutH = ih;
      const kb = vv ? Math.max(0, Math.round(ih - vv.height - vv.offsetTop)) : 0;
      const top = vv ? Math.round(vv.offsetTop) : 0;
      root.style.setProperty("--wh-kb", `${kb}px`);
      root.classList.toggle("wh-kb", kb > 0);
      root.style.setProperty("--wh-vt", `${top}px`);
      root.style.setProperty("--wh-safe", kb ? "0px" : "env(safe-area-inset-bottom)");
      setVp((p) => (p.h === layoutH ? p : { h: layoutH, kb: 0, top: 0 }));
    };
    const onOrient = () => { layoutH = window.innerHeight; upd(); };
    const upd = () => { if (!frame) frame = requestAnimationFrame(apply); };
    upd();
    vv?.addEventListener("resize", upd); vv?.addEventListener("scroll", upd); window.addEventListener("scroll", upd); window.addEventListener("orientationchange", onOrient);
    return () => { cancelAnimationFrame(frame); root.classList.remove("wh-lock", "wh-kb"); root.style.removeProperty("--wh-kb"); root.style.removeProperty("--wh-vt"); root.style.removeProperty("--wh-safe"); vv?.removeEventListener("resize", upd); vv?.removeEventListener("scroll", upd); window.removeEventListener("scroll", upd); window.removeEventListener("orientationchange", onOrient); };
  }, [active]);
  // cluster bubbles + labels (DOM markers)
  useEffect(() => {
    const m = mapRef.current, ml = mlRef.current; if (!m || !ml || !ready) return;
    const bubbles = new Map<number, Marker>(); let labels: Marker[] = [];
    const draw = () => {
      const seen = new Set<number>();
      for (const f of m.queryRenderedFeatures({ layers: ["clq"] })) {
        const id = Number(f.properties?.cluster_id); if (seen.has(id)) continue; seen.add(id);
        if (bubbles.has(id)) continue;
        const n = Number(f.properties?.point_count) || 0, live = Number(f.properties?.live) || 0;
        const d = Math.round(Math.min(64, 32 + Math.sqrt(n) * 3.3));
        const el = document.createElement("button"); el.type = "button"; el.className = `wh-cluster${live ? " live" : ""}`;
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
      const sel = stRef.current.sel;
      // the picked well's info card replaces its small label
      const hide = calloutRef.current && calloutRef.current === sel ? sel : "";
      const inView = placed.filter((p) => p.row.id !== hide && b.contains([p.lon, p.lat])).sort((a, z) => (a.row.id === sel ? -1 : z.row.id === sel ? 1 : 0) || Number(a.s === "completed") - Number(z.s === "completed"));
      const pads = new Set<string>(); const boxes: { x: number; y: number }[] = [];
      for (const p of inView) {
        if (labels.length >= (W < 600 ? 4 : 8)) break;
        const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`; if (pads.has(key)) continue;
        const pt = m.project([p.lon, p.lat]);
        if (pt.x < 90 || pt.x > W - 90 || pt.y < 70 || pt.y > H - 50 || boxes.some((q) => Math.abs(q.x - pt.x) < 190 && Math.abs(q.y - pt.y) < 36)) continue;
        boxes.push(pt); pads.add(key);
        const n = placed.filter((q) => Math.abs(q.lat - p.lat) < 1e-4 && Math.abs(q.lon - p.lon) < 1e-4).length;
        const el = document.createElement("div"); el.className = `wh-label${p.row.id === sel ? " sel" : ""}`;
        el.textContent = short(p.row.name);
        const tag = document.createElement("span"); tag.textContent = n > 1 ? `${n} wells` : p.row.rig ? `Rig ${p.row.rig}` : ""; if (tag.textContent) el.append(tag);
        {
          // every name label opens (or switches to) that well's info card, on click and on a finger tap
          const id = p.row.id; el.classList.add("click"); el.setAttribute("role", "button");
          const open = (e: Event) => { e.stopPropagation(); pickRef.current(id, false); setCallout(id); lastTap.current = { id, t: performance.now() }; };
          el.addEventListener("click", open);
          let lx = 0, ly = 0, lt = 0;
          el.addEventListener("touchstart", (e) => { const t = (e as TouchEvent).touches[0]; if (t) { lx = t.clientX; ly = t.clientY; lt = performance.now(); } }, { passive: true });
          el.addEventListener("touchend", (e) => { const t = (e as TouchEvent).changedTouches[0]; if (t && Math.hypot(t.clientX - lx, t.clientY - ly) < 12 && performance.now() - lt < 600) { e.preventDefault(); open(e); } }, { passive: false });
        }
        labels.push(new ml.Marker({ element: el, anchor: "top", offset: [0, 10] }).setLngLat([p.lon, p.lat]).addTo(m));
      }
    };
    m.on("idle", draw); m.on("moveend", draw); draw();
    return () => { m.off("idle", draw); m.off("moveend", draw); bubbles.forEach((b) => b.remove()); labels.forEach((l) => l.remove()); };
  }, [placed, st.sel, ready, callout]);
  // returning from a well: the container was hidden; give the map its size back and refresh the thumbnail later
  useEffect(() => {
    const m = mapRef.current; if (!m || !ready || !active) return;
    m.resize();
  }, [active, ready]);
  // "/" focuses search (desktop)
  const searchRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target as HTMLElement | null)?.closest?.("input, textarea, select")) { e.preventDefault(); searchRef.current?.focus(); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  // Esc closes the on-map info card
  useEffect(() => {
    if (!active || !callout) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setCallout(""); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [active, callout]);
  // the window got narrower: keep the panel within 40% of it
  useEffect(() => {
    const onResize = () => setSideW((w) => clampSide(w));
    window.addEventListener("resize", onResize); return () => window.removeEventListener("resize", onResize);
  }, []);
  const saveSide = (w: number) => { try { if (w <= SIDE_MIN) localStorage.removeItem(sideKey(uid)); else localStorage.setItem(sideKey(uid), String(w)); } catch { /* private mode */ } };
  const onHandleDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX, startW = sideW; let last = startW;
    setDragging(true);
    const move = (ev: PointerEvent) => { last = clampSide(startW + ev.clientX - startX); setSideW(last); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); setDragging(false); saveSide(last); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };
  const onHandleKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home") return;
    e.preventDefault();
    const w = e.key === "Home" ? SIDE_MIN : clampSide(sideW + (e.key === "ArrowRight" ? 16 : -16));
    setSideW(w); saveSide(w);
  };
  const resetSide = () => { setSideW(SIDE_MIN); saveSide(SIDE_MIN); };

  const calloutRow = callout && callout === st.sel ? byId.get(callout) || null : null;
  const panelRow = desk ? calloutRow : null; // desktop: the docked well page; otherwise the on-map card
  useEffect(() => { // the map column changed width: resize it, and keep the picked well in view
    const m = mapRef.current; if (!m) return;
    const t = setTimeout(() => { m.resize(); const p = calloutRow ? placeOf(calloutRow) : null; if (p && desk && !m.getBounds().contains([p.lon, p.lat])) m.easeTo({ center: [p.lon, p.lat] }); }, 60);
    return () => clearTimeout(t);
  }, [panelRow?.id, desk]); // eslint-disable-line react-hooks/exhaustive-deps
  const callPos = useMemo(() => (calloutRow ? placeOf(calloutRow) : null), [calloutRow]);
  const calloutLegs = useMemo(() => (calloutRow && geo ? geo.get(calloutRow.id) || [] : []), [calloutRow, geo]);
  const inView = useMemo(() => view ? placed.filter((p) => p.lon >= view.w && p.lon <= view.e && p.lat >= view.s && p.lat <= view.n) : placed, [placed, view]);
  const searching = !!(st.q || st.op || st.ctr);
  const unplaced = shown.length - placed.length;
  const segLabel = SEGS.find((s) => s.id === st.seg)?.label || "";

  // ---- pieces
  // ---- phone bottom sheet: transform-only, snap points, drag on the handle / header
  const HEAD_PX = 136; // handle + status tabs + search
  const sheetH = Math.round(vp.h * 0.92);
  const visFor = (sn: Snap) => (sn === "hidden" ? 34 : sn === "peek" ? HEAD_PX : sn === "half" ? Math.round(vp.h * 0.5) : sheetH);
  const offFor = (sn: Snap, h: number) => { const hh = Math.round(h * 0.92); const vis = sn === "hidden" ? 34 : sn === "peek" ? HEAD_PX : sn === "half" ? Math.round(h * 0.5) : hh; return hh - vis; };
  const sheetOff = sheetH - visFor(snap);
  const drag = useRef<{ y: number; off: number; last: number; t: number; v: number; id: number; grab: boolean; moved: number } | null>(null);
  useEffect(() => { geomRef.current = { h: vp.h, kb: vp.kb }; snapRef.current = snap; });
  const onSheetDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("input,button,select,a,label")) return;
    const g = geomRef.current; const hh = Math.round(g.h * 0.92); const cur = hh - (snap === "hidden" ? 34 : snap === "peek" ? HEAD_PX : snap === "half" ? Math.round(g.h * 0.5) : hh);
    drag.current = { y: e.clientY, off: cur, last: e.clientY, t: performance.now(), v: 0, id: e.pointerId, grab: !!(e.target as HTMLElement).closest(".wh-grab"), moved: 0 };
    e.currentTarget.setPointerCapture(e.pointerId); setDragging2(true);
  };
  const onSheetMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current; const el = sheetRef.current; if (!d || !el) return;
    const g = geomRef.current; const hh = Math.round(g.h * 0.92);
    const now = performance.now(); const dt = Math.max(1, now - d.t); d.v = (e.clientY - d.last) / dt; d.moved = Math.max(d.moved, Math.abs(e.clientY - d.y)); d.last = e.clientY; d.t = now;
    const off = Math.min(hh - 34, Math.max(0, d.off + (e.clientY - d.y)));
    el.style.setProperty("--wh-off", `${off}px`); el.dataset.off = String(off);
  };
  const onSheetUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current; const el = sheetRef.current; drag.current = null; setDragging2(false);
    if (!d || !el) return;
    const g = geomRef.current; const hh = Math.round(g.h * 0.92);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (d.moved < 6) { if (d.grab) setSnap((c) => (c === "peek" ? "half" : "peek")); return; }
    const off = Number(el.dataset.off ?? d.off);
    const vis = hh - (off + d.v * 180); // project the fling a little
    const pts: [Snap, number][] = [["hidden", 34], ["peek", HEAD_PX], ["half", Math.round(g.h * 0.5)], ["full", hh]];
    const next = pts.reduce((b, c) => (Math.abs(c[1] - vis) < Math.abs(b[1] - vis) ? c : b))[0];
    el.style.setProperty("--wh-off", `${offFor(next, g.h)}px`); delete el.dataset.off; setSnap(next);
  };
  // phone search page: open straight from the tap (flushSync keeps the focus inside the gesture, so the keyboard opens at once)
  // The page owns one history entry (same URL, marked whSearch), so the Android Back button / browser Back closes it. The URL sync is
  // paused while it is open, so going back never restores an older URL over the state.
  const openSearch = () => {
    flushSync(() => { setPq(st.q); setPsOpen(true); });
    psInput.current?.focus({ preventScroll: true });
    window.history.pushState({ ...(window.history.state || {}), whSearch: true }, "");
  };
  // Leave through history.back() so the entry is removed, then run what the tap wanted (pick a well, show on the map) once it has closed.
  const leaveSearch = (then?: () => void) => {
    if (!psOpen) { then?.(); return; }
    if (window.history.state?.whSearch) {
      const done = () => { window.removeEventListener("popstate", done); then?.(); };
      window.addEventListener("popstate", done); window.history.back();
    } else { setPsOpen(false); (document.activeElement as HTMLElement | null)?.blur?.(); then?.(); }
  };
  const showOnMap = () => { const q = pq.trim(); leaveSearch(() => { setDraft(q); fitPending.current = true; setSt((c) => ({ ...c, q, sel: "" })); }); };
  useEffect(() => {
    if (!psOpen) return;
    const onPop = () => { if (!window.history.state?.whSearch) { setPsOpen(false); (document.activeElement as HTMLElement | null)?.blur?.(); } };
    window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop);
  }, [psOpen]);
  const searchBox = (id: string, placeholder: string) => <label className={`wh-search${draft ? " on" : ""}`} htmlFor={id}>
    <Search size={18} aria-hidden="true" />
    <input id={id} ref={searchRef} type="search" autoComplete="off" aria-label="Search wells" placeholder={placeholder} value={draft}
      onChange={(e) => { setDraft(e.target.value); setResults(true); }}
      onFocus={() => { if (draft) setResults(true); }}
      onKeyDown={(e) => { if (e.key === "Enter") { setResults(false); fitPending.current = true; setSt((c) => ({ ...c, q: draft, sel: "" })); } if (e.key === "Escape") { setDraft(""); setResults(false); update({ q: "" }, true); } }} />
    {draft ? <button type="button" className="wh-clr" aria-label="Clear search" onClick={() => { setDraft(""); setResults(false); update({ q: "" }, true); }}><X size={14} /></button> : <span className="wh-kbd" aria-hidden="true">/</span>}
  </label>;

  const resultList = (n: number) => {
    if (!results || !st.q || draft !== st.q) return null;
    const list = shown.slice().sort((a, b) => Number(statusKey(a.status) === "completed") - Number(statusKey(b.status) === "completed") || a.name.localeCompare(b.name));
    if (!list.length) return <div className="wh-results" role="status"><div className="wh-res-foot"><span>No wells match “{st.q}” in {segLabel}.</span>{st.seg !== "all" && <button type="button" onClick={() => update({ seg: "all" }, true)}>Search all</button>}</div></div>;
    return <div className="wh-results">
      <ul>{list.slice(0, n).map((r) => { const s = statusKey(r.status); return <li key={r.id}><button type="button" className="wh-res" onClick={() => pick(r.id, true)}>
        <i className="wh-dot" style={{ color: STATUS_COLORS[s] }} /><span className="wh-res-main"><strong>{r.name}</strong><small>{r.operator || "—"} · {r.lsd || "no UWI"}</small></span>{r.rig ? <span className="wh-rig">Rig {r.rig}</span> : <span />}
      </button></li>; })}</ul>
      <div className="wh-res-foot"><span><b>{Math.min(n, list.length)}</b> of {list.length.toLocaleString()} match{list.length === 1 ? "" : "es"}</span><button type="button" onClick={() => setResults(false)}>Show all on map</button></div>
    </div>;
  };

  const recentRows = recent.map((x) => ({ x, r: byId.get(x.id) })).filter((y): y is { x: RecentItem; r: WellRow } => !!y.r);
  const recentBlock = (compact: boolean, max: number) => {
    if (!recentRows.length) return null;
    const head = <div className="wh-h"><span>Recently viewed <i className="wh-cnt">{recentRows.length}</i></span><button type="button" onClick={() => clearRecent(uid)}>Clear</button></div>;
    if (compact) return <section className="wh-recent compact" aria-label="Recently viewed">{head}<div className="wh-rchips">
      {recentRows.map(({ x, r }) => <button key={x.id} type="button" className={`wh-rchip${x.id === st.sel ? " on" : ""}`} onClick={() => pick(x.id, true)}>
        <i className="wh-dot" style={{ color: STATUS_COLORS[statusKey(r.status)] }} />{short(r.name)}<time>{agoLabel(x.at).replace(" ago", "")}</time></button>)}
    </div></section>;
    const n = moreRecent ? recentRows.length : max;
    return <section className="wh-recent" aria-label="Recently viewed">{head}<ul className="wh-rbox">
      {recentRows.slice(0, n).map(({ x, r }) => <li key={x.id}><button type="button" className={`wh-rrow${x.id === st.sel ? " on" : ""}`} onClick={() => pick(x.id, true)}>
        <i className="wh-dot" style={{ color: STATUS_COLORS[statusKey(r.status)] }} />
        <span className="wh-rm"><strong>{r.name}</strong><small>{r.operator || "—"}{r.rig ? ` · Rig ${r.rig}` : ""}</small><em>{r.lastReport ? `Report ${dayLabel(r.lastReport)}` : "No reports yet"}{r.td ? <span>{r.td.toLocaleString("en-CA")} m TD</span> : null}</em></span>
        <span className="wh-rr"><LegThumb legs={geo?.get(r.id) || null} color={STATUS_COLORS[statusKey(r.status)]} /><time>{x.opened && <ArrowUpRight size={12} aria-label="Opened" />}{agoLabel(x.at)}</time></span>
      </button></li>)}
      {recentRows.length > max && <li><button type="button" className="wh-rmore" onClick={() => setMoreRecent(!moreRecent)}>{moreRecent ? "Show fewer" : `Show ${recentRows.length - max} more`}</button></li>}
    </ul></section>;
  };

  const loadNote = rows ? null : error
    ? <div className="wh-loaderr" role="alert"><span>{error}</span><button type="button" onClick={() => { setError(""); setLoadTry((n) => n + 1); }}>Try again</button></div>
    : <p className="wh-loadnote" role="status">Loading wells…</p>;
  const tabs = <nav className="wh-tabs" aria-label="Well status">{SEGS.map((s) => <button key={s.id} type="button" className={st.seg === s.id ? "on" : ""} aria-pressed={st.seg === s.id} onClick={() => update({ seg: s.id, sel: "", op: "", ctr: "" }, true)}><span className="wh-tab-l">{s.label}</span>{rows ? <><b>{counts[s.id].toLocaleString()}</b><b className="wh-tab-k" aria-hidden="true">{compactCount(counts[s.id])}</b></> : <b>…</b>}</button>)}</nav>;
  const selects = <>
    <div className="wh-sel"><select aria-label="Operator" className={st.op ? "on" : ""} value={st.op} onChange={(e) => update({ op: e.target.value, sel: "" }, true)}><option value="">All operators</option>{operators.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
    <div className="wh-sel"><select aria-label="Contractor or rig" className={st.ctr ? "on" : ""} value={st.ctr} onChange={(e) => update({ ctr: e.target.value, sel: "" }, true)}><option value="">All contractors / rigs</option>{contractors.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
  </>;
  const chips = (st.q || st.op || st.ctr) ? <div className="wh-chips">
    {st.q && <button type="button" className="wh-chip" onClick={() => { setDraft(""); update({ q: "" }, true); }}>“{st.q}” <X size={12} aria-label="Remove" /></button>}
    {st.op && <button type="button" className="wh-chip" onClick={() => update({ op: "" }, true)}>{st.op} <X size={12} aria-label="Remove" /></button>}
    {st.ctr && <button type="button" className="wh-chip" onClick={() => update({ ctr: "" }, true)}>{st.ctr} <X size={12} aria-label="Remove" /></button>}
  </div> : null;

  // ---- phone search page
  const words = pq.toLowerCase().split(/\s+/).filter(Boolean);
  const hl = (text: string) => {
    if (!words.length || !text) return text;
    const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
    return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
  };
  const psList = useMemo(() => (pq.trim() ? segRows.filter((r) => (!st.op || r.operator === st.op) && (!st.ctr || r.contractor === st.ctr || r.rig === st.ctr) && matches(r, pq))
    .sort((a, b) => Number(statusKey(a.status) === "completed") - Number(statusKey(b.status) === "completed") || a.name.localeCompare(b.name)) : []), [segRows, st.op, st.ctr, pq]);
  const PS_MAX = 40;
  const psRow = (r: WellRow, sub: string) => { const sk = statusKey(r.status); return <li key={r.id}><button type="button" className="wh-psr" onClick={() => leaveSearch(() => pick(r.id, true))}>
    <i className="wh-dot" style={{ color: STATUS_COLORS[sk] }} />
    <span className="wh-psr-main"><strong>{hl(r.name)}</strong><small>{hl(r.operator || "—")} · {hl(r.lsd || "no UWI")}</small><em>{sub}</em></span>
    {r.rig ? <span className="wh-rig">Rig {hl(r.rig)}</span> : null}<ChevronRight size={16} aria-hidden="true" className="wh-psr-go" />
  </button></li>; };
  const searchPage = <section className="wh-ps" aria-label="Search wells">
    <div className="wh-ps-top">
      <button type="button" className="wh-ps-back" aria-label="Back to the map" onClick={() => leaveSearch()}><ArrowLeft size={20} aria-hidden="true" /></button>
      <label className="wh-search on" htmlFor="wh-ps-q"><Search size={18} aria-hidden="true" />
        <input id="wh-ps-q" ref={psInput} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} aria-label="Search wells" placeholder="Name, UWI, operator or rig" value={pq}
          onChange={(e) => setPq(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && psList.length) showOnMap(); if (e.key === "Escape") leaveSearch(); }} />
        {pq && <button type="button" className="wh-clr" aria-label="Clear" onClick={() => { setPq(""); psInput.current?.focus({ preventScroll: true }); }}><X size={14} /></button>}
      </label>
    </div>
    <div className="wh-ps-tabs">{tabs}</div>
    <div className="wh-ps-body">
      {!pq.trim() ? <>
        {recentRows.length > 0 && <><div className="wh-ps-h"><span>Recently viewed</span></div>
          <ul className="wh-pslist">{recentRows.slice(0, 5).map(({ x, r }) => psRow(r, `Opened ${agoLabel(x.at)}`))}</ul></>}
        <div className="wh-ps-h"><span>Try an operator</span></div>
        <div className="wh-ps-chips">{operators.slice(0, 8).map((o) => <button key={o} type="button" onClick={() => { setPq(o); psInput.current?.focus({ preventScroll: true }); }}>{o}</button>)}</div>
        <p className="wh-ps-hint">Search {all.length.toLocaleString()} wells by name, UWI, licence, operator, rig or field.</p>
      </> : psList.length === 0 ? <div className="wh-ps-empty" role="status"><b>No wells match “{pq.trim()}”</b><span>in {segLabel}.</span>{st.seg !== "all" && <button type="button" onClick={() => update({ seg: "all", sel: "", op: "", ctr: "" }, true)}>Search all wells</button>}</div> : <>
        <div className="wh-ps-h"><span><b>{psList.length.toLocaleString()}</b> well{psList.length === 1 ? "" : "s"} · {segLabel}</span></div>
        <ul className="wh-pslist">{psList.slice(0, PS_MAX).map((r) => psRow(r, `${STATUS_LABELS[statusKey(r.status)]} · ${r.lastReport ? `Last report ${dayLabel(r.lastReport)}` : "No reports yet"}`))}</ul>
        {psList.length > PS_MAX && <p className="wh-ps-hint">Showing the first {PS_MAX}. Type more to narrow it down.</p>}
      </>}
    </div>
    {psList.length > 1 && <div className="wh-ps-foot"><button type="button" onClick={showOnMap}><Crosshair size={16} aria-hidden="true" /> Show all {psList.length.toLocaleString()} on the map</button></div>}
  </section>;

  const split = { active: 0, paused: 0, completed: 0, other: 0 } as Record<StatusKey, number>;
  for (const r of shown) split[statusKey(r.status)]++;
  const opsCount: Record<string, number> = {}; for (const r of shown) if (r.operator) opsCount[r.operator] = (opsCount[r.operator] || 0) + 1;
  const topOps = Object.entries(opsCount).sort((a, b) => b[1] - a[1]).slice(0, 5); const topMax = topOps[0]?.[1] || 1;
  const rigs = new Set(shown.filter((r) => statusKey(r.status) !== "completed").map((r) => r.rig).filter(Boolean));
  const stats = <>
    <section className="wh-stats" aria-label="Counts">
      <div className="wh-stat hot"><small>{st.seg === "all" ? "Wells" : `${segLabel} wells`}</small><b>{rows ? shown.length.toLocaleString() : "…"}</b><em>{placed.length.toLocaleString()} on the map</em></div>
      <div className="wh-stat"><small>In the current view</small><b>{inView.length.toLocaleString()}</b><em>pan or zoom to update</em></div>
      <div className="wh-stat"><small>Operators</small><b>{Object.keys(opsCount).length}</b><em>{st.op ? "filtered" : "in this tab"}</em></div>
      <div className="wh-stat"><small>Rigs working</small><b>{rigs.size}</b><em>{split.paused ? `${split.paused} paused` : "none paused"}</em></div>
    </section>
    <section className="wh-sect" aria-label="Map key"><div className="wh-h"><span>Map key</span></div><div className="wh-key">
      <div className="wh-split">{(["active", "paused", "completed"] as StatusKey[]).filter((k) => split[k]).map((k) => <i key={k} style={{ flex: split[k], background: STATUS_COLORS[k] }} />)}</div>
      <div className="wh-keyrows">{(["active", "paused", "completed"] as StatusKey[]).map((k) => <span key={k} className={split[k] ? "" : "dim"}><i className="wh-dot" style={{ color: STATUS_COLORS[k] }} />{STATUS_LABELS[k]}<b>{split[k].toLocaleString()}</b></span>)}
        <span><span className="wh-legline"><s style={{ background: legColor(0) }} /><s style={{ background: legColor(1) }} /><s style={{ background: legColor(2) }} /></span>Legs<small>picked well</small></span></div>
      <p>Bubbles count the wells inside; the teal badge counts the active ones. Other wells draw their legs in one status colour.</p>
    </div></section>
    {topOps.length > 1 && <section className="wh-sect" aria-label="Top operators"><div className="wh-h"><span>Top operators</span>{st.op ? <button type="button" onClick={() => update({ op: "" }, true)}>Clear</button> : <span className="wh-hint2">tap to filter</span>}</div>
      <div className="wh-bars">{topOps.map(([o, c]) => <button key={o} type="button" className="wh-bar" onClick={() => update({ op: o, sel: "" }, true)}><span>{o}</span><b>{c.toLocaleString()}</b><u><i style={{ width: `${Math.max(4, (c / topMax) * 100)}%` }} /></u></button>)}</div></section>}
    <p className="wh-foot">{unplaced > 0 ? `${unplaced.toLocaleString()} matching well${unplaced === 1 ? " has" : "s have"} no usable coordinates, so ${unplaced === 1 ? "it is" : "they are"} not on the map. ` : ""}{meta ? `Updated ${whenLabel(meta.lastDailyAt || meta.builtAt)}.` : ""}</p>
  </>;

  const card = (compact: boolean) => selRow ? <WellCard row={selRow} pos={selected} legs={selLegs} geoLoaded={!!geo} pad={padMates} compact={compact}
    onBack={() => update({ sel: "" })} onPick={(id) => pick(id, true)} onFit={fitLegs} onOpen={() => openWell(selRow.id)} /> : null;

  const mapBox = <section className={`wh-mapwrap${optsOpen ? " opts" : ""}`} aria-label="Wells map">
    <div className="wh-map" ref={box} />
    <Link className="wh-fback" to="/dashboard" aria-label="Back to Home"><ArrowLeft size={20} aria-hidden="true" /></Link>
    <button type="button" className={`wh-opt${optsOpen ? " on" : ""}`} aria-label={optsOpen ? "Hide map options" : "Map options"} aria-expanded={optsOpen} onClick={() => setOptsOpen(!optsOpen)}>{optsOpen ? <X size={20} aria-hidden="true" /> : <Layers size={20} aria-hidden="true" />}</button>
    {failed && <p className="wh-fail">The map could not start in this browser.</p>}
    {error && !rows && <div className="wh-maperr">{loadNote}</div>}
    {!failed && geoFailed && <p className="wh-fail wh-geofail" role="status">Well paths could not be loaded. <button type="button" onClick={() => { setGeoFailed(false); setGeoTry((n) => n + 1); }}>Try again</button></p>}
    <div className="wh-tl">
      <span className="wh-count wh-glass"><i className="wh-live" /><b>{inView.length.toLocaleString()}</b><span className="wh-inview">in view</span><span className="wh-sep" /><span className="wh-seglbl">{segLabel}</span></span>
      <span className="wh-seg2 wh-glass" role="group" aria-label="Base map"><button type="button" className={base === "sat" ? "on" : ""} aria-pressed={base === "sat"} onClick={() => setBase("sat")}>Satellite</button><button type="button" className={base === "map" ? "on" : ""} aria-pressed={base === "map"} onClick={() => setBase("map")}>Map</button></span>
      <button type="button" className={`wh-toggle wh-glass${showLegs ? " on" : ""}`} aria-pressed={showLegs} onClick={() => setShowLegs(!showLegs)}><i />Legs</button>
    </div>
    <div className="wh-tr">
      <div className="wh-zoom wh-glass"><button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={18} /></button><button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={18} /></button></div>
      <button type="button" className="wh-fab wh-glass" aria-label="Show all wells" title="Show all wells" onClick={() => fitAll(placed, searching ? 12.5 : 9, 700)}><Crosshair size={18} /></button>
    </div>
    {!rows && !error && <div className="wh-brandload"><BrandLoader label="Loading wells…" sub="Getting every well, its legs and the map" /></div>}
    {!desk && calloutRow && callPos && <MapCallout map={mapRef} pos={callPos} row={calloutRow} legs={calloutLegs} geoLoaded={!!geo} onOpenTab={(tab) => openWell(calloutRow.id, tab)} onClose={() => setCallout("")} onFit={fitLegs} />}
  </section>;

  return <div className={`wh${dragging ? " dragging" : ""}${panelRow ? " has-right" : ""}`} data-active={active ? "1" : "0"} style={{ "--wh-sidew": `${sideW}px` } as CSSProperties}>
    <aside className="wh-side" aria-label="Wells">
      <button type="button" className="wh-handle" aria-label="Resize panel (drag, or double-click to reset)"
        title="Drag to widen the panel · double-click to reset" onPointerDown={onHandleDown} onDoubleClick={resetSide} onKeyDown={onHandleKey}><i /></button>
      <div className="wh-top">
        <Link className="wh-back" to="/dashboard"><ArrowLeft size={18} aria-hidden="true" /><span>Back</span></Link>
        <Link className="wh-brand" to="/dashboard" aria-label="UniqEnergy home"><img src="/brand/uniqenergy-mark-64.png" alt="" width={22} height={22} /><span>UniqEnergy</span></Link>
        <ThemeToggle />
      </div>
      <div className="wh-scroll">
        <div className="wh-tabs-top">{tabs}</div>
        {error && !rows && loadNote}
        <div className="wh-hero"><span className="wh-appicon"><WellIcon size={28} aria-hidden="true" /></span><div><p className="wh-eyebrow">Wells</p><h1>Wells map</h1><p className="wh-sub">{rows ? `${placedTotal.toLocaleString()} of ${all.length.toLocaleString()} wells on the map` : error ? "Could not load" : "Loading wells…"}</p></div></div>
        {searchBox("wh-q", "Search name, UWI, operator or rig…")}
        {resultList(6)}
        {recentBlock(!!(st.sel || draft), 3)}
        {selRow ? <div className="wh-cardwrap">{card(false)}</div> : <>
          <section className="wh-sect" aria-label="Filters"><div className="wh-h"><span>Filters</span>{searching && <button type="button" onClick={() => { setDraft(""); update({ q: "", op: "", ctr: "" }, true); }}>Clear all</button>}</div><div className="wh-filters">{selects}</div>{chips}</section>
          {stats}
        </>}
      </div>
    </aside>
    {mapBox}
    {panelRow && <aside className="wh-right" aria-label={`${panelRow.name} well page`}>
      <WellView panel={{ id: panelRow.id, tab: panelTab, onTab: setPanelTab, onClose: () => setCallout(""), onFull: () => openWell(panelRow.id, panelTab) }} />
    </aside>}
    {psOpen && searchPage}
    <section ref={sheetRef} className={`wh-sheet${dragging2 ? " drag" : ""}`} aria-label="Search and filters" data-snap={snap}
      style={{ height: sheetH, "--wh-off": `${offFor(snap, vp.h)}px` } as CSSProperties}>
      <div className="wh-sheet-head" onPointerDown={onSheetDown} onPointerMove={onSheetMove} onPointerUp={onSheetUp} onPointerCancel={onSheetUp}>
        <div className="wh-grab" role="presentation"><i /></div>
        <div className="wh-mtabs">{tabs}</div>
        <div className={`wh-sbtn${st.q ? " on" : ""}`}>
          <button type="button" className="wh-sbtn-main" onClick={openSearch} aria-label="Search wells by name, UWI, operator or rig"><Search size={18} aria-hidden="true" /><span>{st.q || "Search name, UWI, operator or rig…"}</span></button>
          {st.q && <button type="button" className="wh-clr" aria-label="Clear search" onClick={() => { setDraft(""); update({ q: "" }, true); }}><X size={14} /></button>}
        </div>
      </div>
      <div className="wh-sheet-body" style={{ paddingBottom: `calc(${sheetOff + 20}px + env(safe-area-inset-bottom))` }}>
        {recentBlock(true, 3)}
        <div className="wh-mfilt">{selects}</div>
        <div className="wh-mview"><b>{inView.length.toLocaleString()}</b> in view · {segLabel}</div>
        {chips}
      </div>
    </section>
  </div>;
}

function LegThumb({ legs, color }: { legs: GeoLeg[] | null; color: string }) {
  const W = 52, H = 32;
  if (!legs || !legs.length) return <svg className="wh-th" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><circle cx={W / 2} cy={H / 2} r={4} fill={color} /><circle cx={W / 2} cy={H / 2} r={9} fill="none" stroke={color} strokeOpacity={0.35} /></svg>;
  let a = 0, b = 0, c = 0, d = 0;
  for (const l of legs) for (const [n, e] of l.pts) { a = Math.min(a, e); b = Math.max(b, e); c = Math.min(c, -n); d = Math.max(d, -n); }
  const sc = Math.min((W - 8) / Math.max(b - a, 1), (H - 8) / Math.max(d - c, 1));
  const ox = (W - (b - a) * sc) / 2 - a * sc, oy = (H - (d - c) * sc) / 2 - c * sc;
  return <svg className="wh-th" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
    {legs.map((l) => <polyline key={l.i} fill="none" stroke={legColor(l.i)} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" points={l.pts.map(([n, e]) => `${(e * sc + ox).toFixed(1)},${(-n * sc + oy).toFixed(1)}`).join(" ")} />)}
    <circle cx={ox} cy={oy} r={2.2} fill={color} stroke="#fff" strokeWidth={0.8} />
  </svg>;
}

function WellCard({ row, pos, legs, geoLoaded, pad, compact, onBack, onPick, onFit, onOpen }: { row: WellRow; pos: { lat: number; lon: number } | null; legs: GeoLeg[]; geoLoaded: boolean; pad: Placed[]; compact: boolean; onBack: () => void; onPick: (id: string) => void; onFit: () => void; onOpen: () => void }) {
  const s = statusKey(row.status);
  const pill = <span className={`wh-pill ${s}`}><i />{row.status || STATUS_LABELS[s]}</span>;
  const acts = <div className="wh-acts">
    <a className="wh-btn pri" href={`/wells/${encodeURIComponent(row.id)}/overview`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); onOpen(); }}>Open well <ArrowRight size={17} aria-hidden="true" /></a>
    {pos ? <a className="wh-btn" href={directions(pos)} target="_blank" rel="noreferrer"><Navigation size={16} aria-hidden="true" /> Directions</a> : <span className="wh-btn off">No location</span>}
    <button type="button" className="wh-btn" onClick={onFit} disabled={!legs.length}><Crosshair size={16} aria-hidden="true" /> Fit legs</button>
  </div>;
  const top = <div className="wh-card-top"><button type="button" className="wh-linkback" onClick={onBack}><ChevronLeft size={16} aria-hidden="true" /> All wells</button>{pill}</div>;
  if (compact) return <div className="wh-card compact">{top}<h2 className="wh-wname">{row.name}</h2><p className="wh-uwi">{row.lsd || "No UWI"}{row.operator ? ` · ${row.operator}` : ""}</p>{acts}
    <div className="wh-facts three"><div><small>Rig</small><b>{row.rig ? `Rig ${row.rig}` : "—"}</b></div><div><small>Last report</small><b>{row.lastReport ? dayLabel(row.lastReport) : "—"}</b></div><div><small>TD</small><b>{row.td ? `${row.td.toLocaleString("en-CA")} m` : "—"}</b></div></div>
    {legs.length > 0 && <div className="wh-mlegs">{legs.slice(0, 5).map((l) => <span key={l.i}><i style={{ background: legColor(l.i) }} />Leg {l.i + 1}{l.md ? <em>{l.md.toLocaleString("en-CA")} m</em> : null}</span>)}{legs.length > 5 && <span>+{legs.length - 5}</span>}</div>}
  </div>;
  return <div className="wh-card">{top}<h2 className="wh-wname">{row.name}</h2><p className="wh-uwi">{row.lsd || "No UWI recorded"}{row.licence ? ` · Licence ${row.licence}` : ""}</p>{acts}
    <div className="wh-facts">
      <div><small>Operator</small><b>{row.operator || "—"}</b></div>
      <div><small>Contractor · rig</small><b>{row.contractor || "—"}{row.rig ? ` · ${row.rig}` : ""}</b></div>
      <div><small>Spud → release</small><b>{row.spud ? dayLabel(row.spud) : "—"} → {row.released ? dayLabel(row.released) : "—"}</b></div>
      <div><small>Formation · field</small><b>{[row.formation, row.field].filter(Boolean).join(" · ") || "—"}</b></div>
      <div><small>Daily reports</small><b>{row.reports}{row.lastReport ? ` · last ${dayLabel(row.lastReport)}` : ""}</b></div>
      <div><small>Surface location</small><b className="wh-mono">{pos ? `${pos.lat.toFixed(4)}, ${pos.lon.toFixed(4)}` : "No usable coordinates"}</b></div>
    </div>
    {legs.length > 0 ? <div className="wh-legs"><div className="wh-h"><span>{legs.length} wellbore leg{legs.length === 1 ? "" : "s"}</span><button type="button" onClick={onFit}>Fit legs</button></div>
      <ul>{legs.map((l) => <li key={l.i}><i style={{ background: legColor(l.i) }} /><b>Leg {l.i + 1}</b><span>{l.md ? `TD ${l.md.toLocaleString("en-CA")} m` : ""}</span></li>)}</ul></div>
      : <p className="wh-muted">{geoLoaded ? "No wellbore legs recorded for this well yet." : <InlineLoading>Loading wellbore legs…</InlineLoading>}</p>}
    {pad.length > 0 && <div className="wh-pad"><div className="wh-h"><span>Also on this pad · {pad.length}</span></div>
      <ul>{pad.slice(0, 6).map((p) => <li key={p.row.id}><button type="button" className="wh-res" onClick={() => onPick(p.row.id)}><i className="wh-dot" style={{ color: STATUS_COLORS[p.s] }} /><span className="wh-res-main"><strong>{p.row.name}</strong><small>{p.row.operator} · {p.row.lsd}</small></span>{p.row.rig ? <span className="wh-rig">Rig {p.row.rig}</span> : <span />}</button></li>)}</ul></div>}
  </div>;
}

type Box = { x: number; y: number; w: number; h: number };
type Seg = { a: { x: number; y: number }; b: { x: number; y: number } };
const hitsSegment = (r: Box, s: Seg) => {
  // Liang–Barsky: does segment a→b cross the rectangle?
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y; let t0 = 0, t1 = 1;
  const clip = (p: number, q: number) => { if (p === 0) return q >= 0; const t = q / p; if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } return true; };
  return clip(-dx, s.a.x - r.x) && clip(dx, r.x + r.w - s.a.x) && clip(-dy, s.a.y - r.y) && clip(dy, r.y + r.h - s.a.y);
};
const overlapArea = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** On-map info card anchored to the picked well's pin (a MapLibre marker, so it moves with the map). It picks the side of the
 *  pin with the fewest wellbore legs and the most room, and re-checks while the map moves. */
function MapCallout({ map, pos, row, legs, geoLoaded, onOpenTab, onClose, onFit }: { map: RefObject<MlMap | null>; pos: Placed; row: WellRow; legs: GeoLeg[]; geoLoaded: boolean; onOpenTab: (tab: "overview" | "aer") => void; onClose: () => void; onFit: () => void }) {
  const [host] = useState(() => { const d = document.createElement("div"); d.className = "wh-callout-host"; return d; });
  const cardRef = useRef<HTMLDivElement | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const frameRef = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);
  const replaceRef = useRef<(() => void) | null>(null);
  const [side, setSide] = useState<CallSide>(() => (narrow() ? "dock" : "top"));
  const legsRef = useRef(legs);
  useEffect(() => { legsRef.current = legs; });
  const key = `${pos.lon},${pos.lat}`;
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (narrow()) {
      // Phone: a static card under the Back button / options chip (no marker, nothing to jitter while the map moves). The camera
      // gets top padding so the pin stays visible below the card, and bottom padding for the sheet's peek.
      const wrap = m.getContainer().parentElement; if (!wrap) return;
      const [lon, lat] = key.split(",").map(Number);
      host.classList.add("static"); wrap.appendChild(host);
      let raf = 0;
      const fit = () => {
        raf = 0; const card = cardRef.current; if (!card) return;
        const top = Math.round(card.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top + 16);
        const cur = m.getPadding();
        if (Math.abs((cur.top || 0) - top) > 2 || cur.bottom !== 100) m.easeTo({ center: [lon, lat], padding: { top, bottom: 100, left: 0, right: 0 }, duration: 350 });
      };
      raf = requestAnimationFrame(fit);
      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(fit); }) : null;
      if (cardRef.current) ro?.observe(cardRef.current);
      return () => { cancelAnimationFrame(raf); ro?.disconnect(); host.remove(); host.classList.remove("static"); m.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 }); };
    }
    let cancelled = false;
    (async () => {
      const ml = await loadMaplibre();
      if (cancelled) return;
      const [lon, lat] = key.split(",").map(Number);
      markerRef.current = new ml.Marker({ element: host, anchor: "center" }).setLngLat([lon, lat]).addTo(m);
      const place = () => {
        frameRef.current = 0;
        const card = cardRef.current; if (!card || !markerRef.current) return;
        const c = m.getContainer(); const W = c.clientWidth, H = c.clientHeight;
        const P = m.project([lon, lat]); const cw = card.offsetWidth, ch = card.offsetHeight;
        const segs: Seg[] = [];
        const addLine = (pts: [number, number][]) => { for (let i = 1; i < pts.length; i++) segs.push({ a: m.project(pts[i - 1]), b: m.project(pts[i]) }); };
        for (const l of legsRef.current) addLine(l.pts.map((pt) => toLngLat(lat, lon, pt)));
        for (const f of m.queryRenderedFeatures({ layers: ["legs"] })) { const g = f.geometry; if (g.type === "LineString") addLine(g.coordinates as [number, number][]); else if (g.type === "MultiLineString") for (const line of g.coordinates) addLine(line as [number, number][]); }
        const obstacles: Box[] = [".wh-tl > *", ".wh-tr > *", ".wh-fback", ".wh-opt"].flatMap((sel) => { const e = c.parentElement?.querySelector(sel); if (!e) return []; const r = e.getBoundingClientRect(); const o = c.getBoundingClientRect(); return [{ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }]; });
        const pinTop = 46, pinHalf = 15, gap = 12, edge = 8;
        let best: CallSide = "top", bestScore = Infinity; let bx = 0, by = 0;
        CALL_SIDES.forEach((sd, rank) => {
          const horiz = sd.endsWith("right") ? "right" : sd.endsWith("left") ? "left" : "";
          const vert = sd.startsWith("top") ? "top" : sd.startsWith("bottom") ? "bottom" : "";
          let x = P.x - cw / 2, y = P.y - pinTop - gap - ch;
          if (horiz === "right") x = P.x + pinHalf + gap;
          if (horiz === "left") x = P.x - pinHalf - gap - cw;
          if (vert === "bottom") y = P.y + gap + 8;
          if (horiz && !vert) y = P.y - pinTop / 2 - ch / 2;
          if (horiz && vert === "top") y = P.y - pinTop - ch + 10;
          if (horiz && vert === "bottom") y = P.y - 10;
          const r = { x, y, w: cw, h: ch };
          let score = rank * 0.5;
          score += (Math.max(0, edge - r.x) + Math.max(0, r.x + r.w - (W - edge)) + Math.max(0, edge - r.y) + Math.max(0, r.y + r.h - (H - edge))) * 40;
          for (const sg of segs) if (hitsSegment(r, sg)) score += 30;
          for (const o of obstacles) score += overlapArea(r, o) / 50;
          // the pin itself and its dot must stay visible
          score += overlapArea(r, { x: P.x - pinHalf, y: P.y - pinTop, w: pinHalf * 2, h: pinTop + 4 }) * 2;
          if (score < bestScore) { bestScore = score; best = sd; bx = x; by = y; }
        });
        // Phone: if no side of the pin has room for the card, use a compact card docked at the top of the map and
        // slide the camera (padding, not a saved camera change) so the pin sits in the clear strip below the card.
        if (narrow()) {
          const fits = (x: number, y: number) => {
            const r = { x, y, w: cw, h: ch };
            if (x < edge || y < edge || x + cw > W - edge || y + ch > H - edge) return false;
            if (overlapArea(r, { x: P.x - pinHalf, y: P.y - pinTop, w: pinHalf * 2, h: pinTop + 4 }) > 0) return false;
            return !obstacles.some((o) => overlapArea(r, o) > 0);
          };
          if (!fits(bx, by)) {
            best = "dock"; bx = (W - cw) / 2; by = edge;
            const topCtl = Math.max(0, ...obstacles.filter((o) => o.y < H / 2 && o.y + o.h < H * 0.4).map((o) => o.y + o.h));
            by = Math.max(by, topCtl + 10);
            // one facts line (operator · rig · spud · TD) keeps the card short enough to leave the pin visible
            if (by + ch > H - 90) card.classList.add("tight");
            const want = Math.round(ch + edge * 2 + pinTop / 2);
            if (want < H * 0.75) {
              const padTop = Math.round(ch + edge * 2);
              const cur = m.getPadding();
              if (Math.abs((cur.top || 0) - padTop) > 2) {
                const ll = markerRef.current?.getLngLat();
                if (ll) m.easeTo({ center: ll, padding: { top: padTop, bottom: 0, left: 0, right: 0 }, duration: 350 });
              }
            }
          }
        }
        bx = Math.min(Math.max(bx, edge), Math.max(edge, W - edge - cw));
        by = Math.min(Math.max(by, edge), Math.max(edge, H - edge - ch));
        setSide(best);
        card.style.left = `${Math.round(bx - P.x)}px`; card.style.top = `${Math.round(by - P.y)}px`;
      };
      const schedule = () => { if (!frameRef.current) frameRef.current = requestAnimationFrame(place); };
      replaceRef.current = schedule;
      place();
      m.on("move", schedule); m.on("resize", schedule); m.on("idle", schedule);
      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null; ro?.observe(host); if (cardRef.current) ro?.observe(cardRef.current);
      cleanupRef.current = () => { m.off("move", schedule); m.off("resize", schedule); m.off("idle", schedule); ro?.disconnect(); if (frameRef.current) cancelAnimationFrame(frameRef.current); };
    })();
    return () => {
      cancelled = true;
      cleanupRef.current?.(); cleanupRef.current = null;
      markerRef.current?.remove(); markerRef.current = null;
      if (m.getPadding().top) m.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 });
    };
  }, [map, host, key]);
  // legs arrive a moment after the click: re-place
  useEffect(() => { replaceRef.current?.(); }, [legs]);

  const s = statusKey(row.status);
  const day = (v: string) => dayLabel(v);
  const dates = row.spud || row.released
    ? `${row.spud ? day(row.spud) : "—"} → ${row.released ? day(row.released) : "—"}`
    : row.lastReport ? `Last report ${day(row.lastReport)}` : "No reports yet";
  const drilled = legs.reduce((t, l) => t + (l.md || 0), 0);
  const td = row.td || (legs.length ? Math.max(...legs.map((l) => l.md || 0)) : 0);
  const m = (n: number) => `${Math.round(n).toLocaleString("en-CA")} m`;
  const summary = legs.length ? `${legs.length} leg${legs.length === 1 ? "" : "s"}${drilled && drilled !== td ? `, ${m(drilled)} drilled` : ""}` : geoLoaded ? "No legs recorded" : "";
  const [copied, setCopied] = useState(false);
  const copyLsd = () => { navigator.clipboard?.writeText(shortLsd(row.lsd)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => undefined); };
  const compact = narrow();
  const [aer, setAer] = useState<{ id: string; has: boolean } | null>(null);
  useEffect(() => {
    let on = true;
    loadWellAer(row.id).then((d) => { if (on) setAer({ id: row.id, has: !!d?.hasData }); }).catch(() => { if (on) setAer({ id: row.id, has: false }); });
    return () => { on = false; };
  }, [row.id]);
  const hasAer = aer?.id === row.id && aer.has;
  const href = (tab: string) => `/wells/${encodeURIComponent(row.id)}/${tab}`;
  const plain = (e: ReactMouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return false; e.preventDefault(); return true; };
  return createPortal(<div ref={cardRef} className={`wh-callout ${side}`} role="group" aria-label={`${row.name} on the map`}>
    {side !== "dock" && <span className="wh-callout-arrow" aria-hidden="true" />}
    <div className="wh-callout-top">
      <span className={`wh-pill ${s}`}><i />{row.status || STATUS_LABELS[s]}</span>
      <span className="wh-callout-lsd" title={row.lsd}>{row.lsd ? shortLsd(row.lsd) : "No UWI recorded"}{row.lsd && <button type="button" className="wh-callout-copy" aria-label={copied ? "LSD copied" : "Copy LSD"} onClick={copyLsd}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>}</span>
      {hasAer && <a className="wh-callout-aer" href={href("aer")} onClick={(e) => { if (plain(e)) onOpenTab("aer"); }} title="Open the AER tab">AER</a>}
      <button type="button" className="wh-callout-x" aria-label="Close info" onClick={(e) => { e.stopPropagation(); onClose(); }}><X size={16} /></button>
    </div>
    <strong className="wh-callout-name">{row.name}</strong>
    
    <dl className="wh-callout-grid">
      <div><dt>Operator</dt><dd>{row.operator || "—"}</dd></div>
      <div><dt>Rig</dt><dd>{row.rig ? `Rig ${row.rig}` : row.contractor || "—"}</dd></div>
      <div><dt>{row.spud || row.released ? <><span className="wh-d-full">Spud → release</span><span className="wh-d-short">Spud</span></> : "Reports"}</dt><dd><span className="wh-d-full">{dates}</span><span className="wh-d-short">{row.spud ? day(row.spud) : dates}</span></dd></div>
      <div><dt>TD</dt><dd>{td ? m(td) : geoLoaded ? "—" : "…"}</dd></div>
    </dl>
    {summary && <p className="wh-callout-sum">{summary}</p>}
    <div className="wh-callout-acts">
      <a className="wh-callout-open" href={href("overview")} onClick={(e) => { if (plain(e)) onOpenTab("overview"); }}>Open well <ArrowRight size={16} aria-hidden="true" /></a>
      <a className="wh-callout-btn" href={directions(pos)} target="_blank" rel="noreferrer"><Navigation size={16} aria-hidden="true" /><span>Directions</span></a>
      {!compact && <button type="button" className="wh-callout-btn" onClick={onFit} disabled={!legs.length}><Crosshair size={16} aria-hidden="true" /><span>Fit legs</span></button>}
    </div>
  </div>, host);
}
