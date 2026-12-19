import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronDown, LogOut, ChevronUp, Compass, MapPin, Moon, SlidersHorizontal, Sparkles, Sun, X } from "lucide-react";
import { ThemeToggle, useThemeChoice } from "../auth/Theme";
import { miniAppById } from "../auth/miniApps";
import { BrandLoader } from "../core/loaders";
import { MODELS, TAB_LABELS, modelById, type ModelTab, type ViewerModel } from "./models";
import { loadSettings, presetSettings, saveSettings, type Quality, type ViewerSettings } from "./settings";
import { useModelScene } from "./useModelScene";
import { PanelHeader } from "./panel/PanelHeader";
import { TAB_REGISTRY } from "./panel/tabs";
import type { FlipKey, MapTabState, TabContext } from "./panel/types";
import { MapStage } from "./MapStage";
import { TeachingCard } from "./TeachingCard";
import { WalkTouchPad } from "./WalkTouchPad";
import { loadMapWells, type MapWell } from "./wellData";
import "./viewer3d.css";

const UniqGroupStage = lazy(() => import("./UniqGroupStage"));

/** Entries in the model picker. Rig is first and the default; Uniq Group is its own scene, not a GLB model. */
const UNIQ_GROUP = { id: "uniq-group", name: "Uniq Group", description: "The UniqEnergy globe with UniqEnergy, Uniquem, Kemko, Alchem and Mud Master in orbit." };
const CHOICES = [...MODELS.map(({ id, name, description }) => ({ id, name, description })), UNIQ_GROUP];


/** Full-screen 3D viewer: the scene fills the window; controls live in one panel (docked right on desktop, a compact sheet below the scene on phones). */
export default function Viewer3DApp() {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("model");
  const uniqGroup = wanted === UNIQ_GROUP.id;
  const model = modelById(wanted);
  const current = uniqGroup ? UNIQ_GROUP.id : model.id;
  const pickModel = (id: string) => { if (id !== current) setParams({ model: id }, { replace: true }); };
  if (uniqGroup) return <UniqGroupViewer onPick={pickModel} />;
  return <ModelViewer key={model.id} model={model} onPick={pickModel} />;
}

function usePageClass() { useEffect(() => { document.documentElement.classList.add("v3d-on"); return () => document.documentElement.classList.remove("v3d-on"); }, []); }
/** Mobile starts full-screen (menu closed by default); desktop keeps the side panel open. */
function useSheet() {
  const [isMobile, setIsMobile] = useState(() => (typeof window !== "undefined" && window.innerWidth <= 820));
  const [open, setOpen] = useState(() => (typeof window === "undefined" ? true : window.innerWidth > 820));
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 820px)");
    const onChange = () => { setIsMobile(mq.matches); setOpen(!mq.matches); };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return { open, setOpen, isMobile };
}

/**
 * Top-left Back on /3d only. Normally it asks "Are you sure you want to exit?" in an in-app popup before leaving.
 * While a well opened from the Map is on screen (flying in or landed), it becomes "Back to map" and returns to the map instead.
 * The UniqEnergy pill that used to sit beside Back was removed (the Back button already leads to the dashboard).
 */
function TopBar({ backToMap = false, onBackToMap, isNight, onToggleDayNight }: { backToMap?: boolean; onBackToMap?: () => void; isNight?: boolean; onToggleDayNight?: () => void } = {}) {
  const navigate = useNavigate();
  const [confirmExit, setConfirmExit] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const closeConfirm = useCallback(() => { setConfirmExit(false); requestAnimationFrame(() => backRef.current?.focus()); }, []);
  useEffect(() => {
    if (!confirmExit) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeConfirm(); return; }
      if (e.key !== "Tab") return;
      // Keep Tab focus inside the popup while it is open.
      const btns = Array.from(document.querySelectorAll<HTMLButtonElement>(".v3d-exit-card button"));
      if (!btns.length) return;
      const i = btns.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirmExit, closeConfirm]);
  return <>
    <div className="v3d-topleft">
      {backToMap
        ? <button type="button" className="v3d-back" onClick={onBackToMap}><ArrowLeft size={17} aria-hidden="true" /><span>Back to map</span></button>
        : <button ref={backRef} type="button" className="v3d-back" onClick={() => setConfirmExit(true)}><ArrowLeft size={17} aria-hidden="true" /><span>Back</span></button>}
    </div>
    <div className="v3d-topright"><span className="v3d-theme">{onToggleDayNight ? (
      <button type="button" className="portal-theme" onClick={onToggleDayNight} aria-label={isNight ? "Switch to Day lighting" : "Switch to Night lighting"} title={isNight ? "Day lighting" : "Night lighting"}>
        {isNight ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
      </button>
    ) : <ThemeToggle />}</span></div>
    {confirmExit && (
      <div className="v3d-exit-backdrop">
        <button type="button" className="v3d-exit-outside" tabIndex={-1} aria-label="Close" onClick={closeConfirm} />
        <div className="v3d-exit-card" role="alertdialog" aria-modal="true" aria-labelledby="v3d-exit-title" aria-describedby="v3d-exit-sub">
          <span className="v3d-exit-icon" aria-hidden="true"><LogOut size={22} /></span>
          <h2 id="v3d-exit-title">Are you sure you want to exit?</h2>
          <p id="v3d-exit-sub">Leaving will reset your current 3D view.</p>
          <div className="v3d-exit-actions">
            <button ref={cancelRef} type="button" className="v3d-exit-btn" onClick={closeConfirm}>Cancel</button>
            <button type="button" className="v3d-exit-btn is-exit" onClick={() => navigate("/dashboard")}>Exit</button>
          </div>
        </div>
      </div>)}
  </>;
}

/** One model's viewer; remounted (fresh scene) when the model changes. */
function ModelViewer({ model, onPick }: { model: ViewerModel; onPick: (id: string) => void }) {
  usePageClass();
  const [settings, setSettings] = useState<ViewerSettings>(loadSettings);
  const { choose: chooseTheme } = useThemeChoice();
  const [selectedWell, setSelectedWell] = useState<MapWell | null>(null);
  const [flyingWell, setFlyingWell] = useState<MapWell | null>(null);
  const [zoomOutFrom, setZoomOutFrom] = useState<MapWell | null>(null);
  const [landingBusy, setLandingBusy] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [mapMode, setMapMode] = useState<"map" | "flying" | "landed">("map");


  const [tab, setTabState] = useState<ModelTab>(model.tabs[0] ?? "explore");

  const onZoomOutToMap = useCallback(() => {
    if (!selectedWell) return;
    setFlyingWell(null);
    setFadingOut(false);
    setZoomOutFrom(selectedWell);
    setMapMode("map");
    setTabState("map");
  }, [selectedWell]);

  const { stage, canvas, labelHost, scene, webgl, ready, progress, error, status, info, teachingCard } = useModelScene(model, settings, { onZoomOutToMap });
  const [view, setView] = useState(model.views[0]?.camera ?? "");
  const [wholeOrbit, setWholeOrbit] = useState(false);
  const { open: sheetOpen, setOpen: setSheetOpen, isMobile } = useSheet();
  // Esc closes the floating 3D teaching card when not walking
  useEffect(() => {
    if (!teachingCard || status.walk) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") scene?.clearTeachingCard(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [teachingCard, status.walk, scene]);

  // Satellite Map tab state (lazy-loaded on first open of Map tab)
  const [wells, setWells] = useState<MapWell[]>([]);
  const [wellsLoaded, setWellsLoaded] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);

  useEffect(() => { saveSettings(settings); }, [settings]);

  const set = useCallback(<K extends keyof ViewerSettings>(key: K, value: ViewerSettings[K]) => setSettings((s) => ({ ...s, [key]: value })), []);
  const flip = useCallback((key: FlipKey) => setSettings((s) => ({ ...s, [key]: !s[key] })), []);
  const pickQuality = (q: Quality) => setSettings((s) => presetSettings(q, s));
  const pickView = useCallback((camera: string) => { setView(camera); scene?.setView(camera); }, [scene]);


  useEffect(() => {
    if (tab !== "map" || wellsLoaded) return;
    let cancelled = false;
    void loadMapWells().then((res) => {
      if (cancelled) return;
      setWells(res.wells);
      setUsingFallback(res.usingFallback);
      setWellsLoaded(true);
    });
    return () => { cancelled = true; };
  }, [tab, wellsLoaded]);

  const pickWell = useCallback((w: MapWell) => {
    setZoomOutFrom(null);
    setFadingOut(false);
    setLandingBusy(false);
    setSelectedWell(w);
    setFlyingWell(w);
    setMapMode("flying");
    setWholeOrbit(false);
    if (status.walk) scene?.exitWalk();
  }, [scene, status.walk]);

  const onFlyArrived = useCallback((w: MapWell) => {
    if (landingBusy) return;
    setLandingBusy(true);
    setSelectedWell(w);
    void (scene ? scene.setSatellitePad(w.lat, w.lon) : Promise.resolve()).then(() => {
      scene?.setPaused(false);
      scene?.landOnSatellitePad();
      setFadingOut(true);
      setTimeout(() => {
        setFlyingWell(null);
        setFadingOut(false);
        setLandingBusy(false);
        setMapMode("landed");
      }, 340);
    });
  }, [scene, landingBusy]);

  const showMap = useCallback(() => {
    setFlyingWell(null);
    setFadingOut(false);
    setZoomOutFrom(selectedWell);
    setMapMode("map");
    setTabState("map");
  }, [selectedWell]);

  const clearPad = useCallback(() => {
    setSelectedWell(null);
    setFlyingWell(null);
    setZoomOutFrom(null);
    setFadingOut(false);
    setMapMode("map");
    scene?.clearSatellitePad();
  }, [scene]);

  const mapState: MapTabState = { wells, loading: tab === "map" && !wellsLoaded, usingFallback, selected: selectedWell, mode: mapMode, pickWell, showMap, clearPad };
  const ctx: TabContext = { model, scene, ready, status, info, settings, set, flip, view, pickView, wholeOrbit, setWholeOrbit, goTab: (t) => setTabState(t), mapState };
  const tabs = useMemo(() => model.tabs.filter((t) => TAB_REGISTRY[t]), [model]).filter((t) => TAB_REGISTRY[t]?.when?.(ctx) ?? true);
  const pickTab = (t: ModelTab) => {
    if (t === tab) setSheetOpen(!sheetOpen);
    else { setTabState(t); setSheetOpen(true); }
  };
  const Active = TAB_REGISTRY[tab]?.Component;

  // A well picked from the Map is on screen (flying in, or landed on its pad): top-left Back becomes "Back to map".
  const mapBackActive = Boolean(selectedWell) && mapMode !== "map";
  const showMapStage = tab === "map" && mapMode !== "landed";
  const hideHotspots = tab === "map" || showMapStage;
  useEffect(() => {
    scene?.setHotspotsSuppressed(hideHotspots);
    return () => { scene?.setHotspotsSuppressed(false); };
  }, [scene, hideHotspots]);
  useEffect(() => {
    scene?.setPaused(showMapStage && !fadingOut);
    return () => { scene?.setPaused(false); };
  }, [scene, showMapStage, fadingOut]);
  const trace = status.trace, f = status.follow, seq = status.seq;
  const paneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = paneRef.current;
    if (!node || !isMobile || !sheetOpen) return;
    const onClick = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("button.v3d-chip, button.v3d-focusbtn, button.v3d-wellitem, button.v3d-stagebtn")) {
        setSheetOpen(false);
      }
    };
    node.addEventListener("click", onClick);
    return () => node.removeEventListener("click", onClick);
  }, [isMobile, sheetOpen, setSheetOpen]);

  return <div className="v3d" style={{ "--accent": miniAppById("viewer3d").accent } as CSSProperties}>
    <div className="v3d-stage" ref={stage} data-walk-y={status.walk ? status.walkY : undefined}>
      {webgl ? <canvas ref={canvas} className={ready ? "v3d-canvas is-ready" : "v3d-canvas"} role="img" aria-label={model.name + " in 3D. Drag to turn the view; click a part to fly to it; arrow up and down move the camera up and down."} />
        : <p className="v3d-msg">This device cannot show 3D (WebGL is off or not supported).</p>}
      <div className="v3d-label-host" ref={labelHost} style={showMapStage ? { display: "none" } : undefined} />
      {webgl && !ready && !error && !showMapStage && <div className="v3d-loading"><BrandLoader label={"Loading " + model.name + "…"} sub={progress ? progress + "%" : undefined} /></div>}
      {error && <p className="v3d-msg">The {model.name} model did not load. Reload the page to try again. ({error})</p>}
      {showMapStage && <MapStage wells={wells} flyingWell={flyingWell} zoomOutFrom={zoomOutFrom} selectedId={selectedWell?.id ?? null} fadingOut={fadingOut} onPickWell={pickWell} onFlyArrived={onFlyArrived} onZoomOutDone={() => setZoomOutFrom(null)} />}
      {ready && !showMapStage && teachingCard && !status.walk && !f.active && (
        <TeachingCard
          card={{ ...teachingCard, bottomOffset: (trace.state !== "off" ? 44 : 0) + (selectedWell && mapMode === "landed" ? 58 : 0) + (seq.active ? 96 : 0) }}
          onClose={() => scene?.clearTeachingCard()}
        />
      )}
      {ready && !showMapStage && trace.state !== "off" && <div className="v3d-badge" role="status">
        <Sparkles size={13} aria-hidden="true" />
        {trace.state === "preparing" ? "Preparing ray tracing…" : trace.state === "failed" ? "Ray tracing is not available here" : trace.state === "waiting" ? "Ray-traced: hold still" : trace.state === "done" ? "Ray-traced" : "Ray tracing " + trace.pct + "%"}
        {(trace.state === "tracing" || trace.state === "done") && <span className="v3d-bar"><span style={{ width: trace.pct + "%" }} /></span>}
      </div>}
      {ready && !showMapStage && f.active && <div className="v3d-badge is-depth" role="status">MD {Math.round(f.md)} m · TVD {Math.round(f.tvd)} m</div>}
      {ready && !showMapStage && !f.active && status.under && <div className="v3d-badge is-depth" role="status">{Math.round(status.depth)} m below surface</div>}
      {ready && !showMapStage && status.walk && (
        <WalkTouchPad
          onMove={(x, z) => scene?.setWalkTouchMove(x, z)}
          onHop={() => scene?.walkHop()}
          onSprint={(on) => scene?.setWalkSprint(on)}
        />
      )}
      {ready && !showMapStage && selectedWell && mapMode === "landed" && !status.walk && !f.active && (
        <div className="v3d-wellstrip" role="status">
          <MapPin size={14} aria-hidden="true" />
          <span className="v3d-wellstrip-txt">
            <b>{selectedWell.name}</b>
            <span>
              {selectedWell.uwi ? selectedWell.uwi + " · " : ""}
              {selectedWell.lat.toFixed(4)}° N, {Math.abs(selectedWell.lon).toFixed(4)}° W
              {selectedWell.dateLabel ? " · " + selectedWell.dateLabel : ""}
            </span>
          </span>
          <span className="v3d-north" title="Oriented to true north"><Compass size={13} aria-hidden="true" />N</span>
          <button type="button" className="v3d-stripbtn is-x" aria-label="Return to standard lease" onClick={clearPad}><X size={14} aria-hidden="true" /></button>
        </div>
      )}
      {ready && !showMapStage && seq.active && !status.walk && (
        <div className="v3d-seqhud" role="status">
          <div className="v3d-seqhud-top">
            <span className="v3d-seqhud-act">{seq.action}</span>
            <b>{seq.stageLabel}</b>
          </div>
          <div className="v3d-seqhud-meta">
            <span>MD <b>{seq.depthM.toLocaleString()} m</b></span>
            <span>{seq.toolSizeLabel}</span>
            <span>{seq.rackedStands > 0 ? seq.rackedStands + " stands racked" : "Stand #" + seq.standNumber}</span>
          </div>
        </div>
      )}
      {isMobile && !sheetOpen && (
        <button type="button" className="v3d-mmenu-btn" aria-label="Open viewer menu" onClick={() => setSheetOpen(true)}>
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>Menu</span>
        </button>
      )}
      <TopBar backToMap={mapBackActive} onBackToMap={showMap} isNight={settings.time === "night"} onToggleDayNight={() => { const next = settings.time === "night" ? "day" : "night"; set("time", next); chooseTheme(next === "night" ? "dark" : "light"); }} />
    </div>
    <aside id="v3d-panel" className={sheetOpen ? (isMobile ? "v3d-panel is-mobile-open" : "v3d-panel") : "v3d-panel is-folded"} aria-label="3D viewer controls">
      {isMobile && sheetOpen && (
        <div className="v3d-mmenu-bar">
          <b>Controls</b>
          <button type="button" className="v3d-mmenu-close" aria-label="Close menu" onClick={() => setSheetOpen(false)}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      <PanelHeader choices={CHOICES} current={model.id} onPick={onPick} quality={settings.quality} onQuality={pickQuality} />
      <div className="v3d-tabs" role="tablist" aria-label={model.name + " options"}>
        {tabs.map((t) => { const Icon = TAB_REGISTRY[t]!.Icon; return <button key={t} type="button" role="tab" id={"v3d-tab-" + t} aria-selected={tab === t} aria-controls="v3d-pane" className={tab === t ? "v3d-tab is-on" : "v3d-tab"} onClick={() => pickTab(t)}>
          <Icon size={14} aria-hidden="true" /><span>{TAB_LABELS[t]}</span>
        </button>; })}
        <button type="button" className="v3d-fold" aria-expanded={sheetOpen} aria-controls="v3d-pane" aria-label={sheetOpen ? "Fold the options down" : "Open the options"} onClick={() => setSheetOpen(!sheetOpen)}>
          {sheetOpen ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronUp size={17} aria-hidden="true" />}
        </button>
      </div>
      <div ref={paneRef} id="v3d-pane" className="v3d-pane" role="tabpanel" aria-labelledby={"v3d-tab-" + tab}>{Active && <Active {...ctx} />}</div>
    </aside>
  </div>;
}

/** The Uniq Group in the 3D stage. The panel keeps only the model picker: the rig's tabs and Look controls do not apply. */
function UniqGroupViewer({ onPick }: { onPick: (id: string) => void }) {
  usePageClass();
  return <div className="v3d" style={{ "--accent": miniAppById("viewer3d").accent } as CSSProperties}>
    <div className="v3d-stage is-group">
      <Suspense fallback={<div className="ug-loading"><BrandLoader label="Preparing the Uniq Group…" /></div>}><UniqGroupStage /></Suspense>
      <TopBar />
    </div>
    <aside id="v3d-panel" className="v3d-panel is-compact" aria-label="3D viewer controls">
      <PanelHeader choices={CHOICES} current={UNIQ_GROUP.id} onPick={onPick} />
    </aside>
  </div>;
}
