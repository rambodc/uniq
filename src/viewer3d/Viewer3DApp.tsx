import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronDown, ChevronUp, Compass, Map as MapIcon, MapPin, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { ThemeToggle } from "../auth/Theme";
import { miniAppById } from "../auth/miniApps";
import { BrandLoader } from "../core/loaders";
import { MODELS, TAB_LABELS, modelById, type ModelTab, type ViewerModel } from "./models";
import { QUALITY_LABELS, detectQuality, loadSettings, presetSettings, saveSettings, type Quality, type ViewerSettings } from "./settings";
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

function TopBar() {
  return <>
    <div className="v3d-topleft">
      <Link className="v3d-back" to="/dashboard"><ArrowLeft size={17} aria-hidden="true" /><span>Back</span></Link>
      <Link className="v3d-brand" to="/dashboard" aria-label="UniqEnergy dashboard"><img src="/brand/uniqenergy-mark-64.png" alt="" width={26} height={26} /><span>UniqEnergy</span></Link>
    </div>
    <div className="v3d-topright"><span className="v3d-theme"><ThemeToggle /></span></div>
  </>;
}

/** One model's viewer; remounted (fresh scene) when the model changes. */
function ModelViewer({ model, onPick }: { model: ViewerModel; onPick: (id: string) => void }) {
  usePageClass();
  const [settings, setSettings] = useState<ViewerSettings>(loadSettings);
  const [notice, setNotice] = useState<string | null>(null);
  const onSlow = useCallback((lower: Quality) => { setSettings((s) => (s.autoQuality ? presetSettings(lower, s) : s)); setNotice("Quality lowered to " + QUALITY_LABELS[lower] + " to keep it smooth"); }, []);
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

  const { stage, canvas, labelHost, scene, webgl, ready, progress, error, status, info, teachingCard } = useModelScene(model, settings, { onSlow, onZoomOutToMap });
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
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 4500); return () => clearTimeout(t); }, [notice]);

  const set = useCallback(<K extends keyof ViewerSettings>(key: K, value: ViewerSettings[K]) => setSettings((s) => ({ ...s, [key]: value })), []);
  const flip = useCallback((key: FlipKey) => setSettings((s) => ({ ...s, [key]: !s[key] })), []);
  const pickQuality = (q: "auto" | Quality) => setSettings((s) => (q === "auto" ? { ...presetSettings(detectQuality(), s), autoQuality: true } : { ...presetSettings(q, s), autoQuality: false }));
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

  const showMapStage = tab === "map" && mapMode !== "landed";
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
      <div className="v3d-label-host" ref={labelHost} />
      {webgl && !ready && !error && !showMapStage && <div className="v3d-loading"><BrandLoader label={"Loading " + model.name + "…"} sub={progress ? progress + "%" : undefined} /></div>}
      {error && <p className="v3d-msg">The {model.name} model did not load. Reload the page to try again. ({error})</p>}
      {showMapStage && <MapStage wells={wells} flyingWell={flyingWell} zoomOutFrom={zoomOutFrom} selectedId={selectedWell?.id ?? null} fadingOut={fadingOut} onPickWell={pickWell} onFlyArrived={onFlyArrived} onZoomOutDone={() => setZoomOutFrom(null)} />}
      {ready && !showMapStage && teachingCard && !status.walk && !f.active && (
        <TeachingCard card={teachingCard} onClose={() => scene?.clearTeachingCard()} />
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
          <button type="button" className="v3d-stripbtn" onClick={showMap}><MapIcon size={13} aria-hidden="true" /><span>Back to Map</span></button>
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
      {notice && <div className="v3d-badge is-note" role="status">{notice}</div>}
      {isMobile && !sheetOpen && (
        <button type="button" className="v3d-mmenu-btn" aria-label="Open viewer menu" onClick={() => setSheetOpen(true)}>
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>Menu</span>
        </button>
      )}
      <TopBar />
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
      <PanelHeader choices={CHOICES} current={model.id} onPick={onPick} quality={settings.quality} auto={settings.autoQuality} onQuality={pickQuality} />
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
