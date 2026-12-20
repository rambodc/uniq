import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { useThemeChoice } from "../auth/Theme";
import { miniAppById } from "../auth/miniApps";
import { BrandLoader } from "../core/loaders";
import { MODELS, modelById, type ViewerModel } from "./models";
import { loadSettings, presetSettings, saveSettings, type Quality, type ViewerSettings } from "./settings";
import { useModelScene } from "./useModelScene";
import { MapStage } from "./MapStage";
import { TeachingCard } from "./TeachingCard";
import { loadMapWells, type MapWell } from "./wellData";
import type { WalkSpawnId } from "./walkController";
import { TopBar } from "./dock/TopBar";
import { ModeDock } from "./dock/ModeDock";
import { SettingsSheet } from "./dock/SettingsSheet";
import { ExploreOverlay } from "./dock/ExploreOverlay";
import { WalkOverlay } from "./dock/WalkOverlay";
import { DownholeOverlay } from "./dock/DownholeOverlay";
import { MapOverlay } from "./dock/MapOverlay";
import type { DockContext, DockMode, FlipKey, MapOverlayState, ModelChoice } from "./dock/types";
import "./viewer3d.css";

const UniqGroupStage = lazy(() => import("./UniqGroupStage"));

/** Entries in the model picker. Rig is first and the default; Uniq Group is its own scene, not a GLB model. */
const UNIQ_GROUP: ModelChoice = {
  id: "uniq-group",
  name: "Uniq Group",
  description: "The UniqEnergy globe with UniqEnergy, Uniquem, Kemko, Alchem and Mud Master in orbit.",
};
const CHOICES: ModelChoice[] = [
  ...MODELS.map(({ id, name, description }) => ({ id, name, description })),
  UNIQ_GROUP,
];

const ALL_DOCK_MODES: DockMode[] = ["explore", "walk", "downhole", "map"];

/** Full-screen 3D viewer with Concept 2 Floating Bottom Mode Dock (full-bleed on desktop & mobile). */
export default function Viewer3DApp() {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("model");
  const uniqGroup = wanted === UNIQ_GROUP.id;
  const model = modelById(wanted);
  const current = uniqGroup ? UNIQ_GROUP.id : model.id;
  const pickModel = (id: string) => {
    if (id !== current) setParams({ model: id }, { replace: true });
  };
  if (uniqGroup) return <UniqGroupViewer onPick={pickModel} />;
  return <ModelViewer key={model.id} model={model} onPick={pickModel} />;
}

function usePageClass() {
  useEffect(() => {
    document.documentElement.classList.add("v3d-on");
    return () => document.documentElement.classList.remove("v3d-on");
  }, []);
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => (typeof window !== "undefined" ? window.innerWidth <= 820 : false));
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 820px)");
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

/** One model's viewer; remounted (fresh scene) when the model changes. */
function ModelViewer({ model, onPick }: { model: ViewerModel; onPick: (id: string) => void }) {
  usePageClass();
  const isMobile = useIsMobile();
  const [settings, setSettings] = useState<ViewerSettings>(loadSettings);
  const { choose: chooseTheme } = useThemeChoice();
  const [mode, setMode] = useState<DockMode>("explore");
  const [controlsHidden, setControlsHidden] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Map / Satellite state
  const [selectedWell, setSelectedWell] = useState<MapWell | null>(null);
  const [flyingWell, setFlyingWell] = useState<MapWell | null>(null);
  const [zoomOutFrom, setZoomOutFrom] = useState<MapWell | null>(null);
  const [landingBusy, setLandingBusy] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [mapMode, setMapMode] = useState<"map" | "flying" | "landed">("map");
  const [satelliteOn, setSatelliteOn] = useState(true);
  const [wells, setWells] = useState<MapWell[]>([]);
  const [wellsLoaded, setWellsLoaded] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);

  // Explore & Walk UI state
  const [wholeOrbit, setWholeOrbit] = useState(false);
  const [activeFocus, setActiveFocus] = useState<string | null>(null);
  const [walkSpawn, setWalkSpawn] = useState<WalkSpawnId>("lease");
  const [sprinting, setSprinting] = useState(false);

  const onZoomOutToMap = useCallback(() => {
    if (!selectedWell) return;
    setFlyingWell(null);
    setFadingOut(false);
    setZoomOutFrom(selectedWell);
    setMapMode("map");
    setMode("map");
    setControlsHidden(false);
  }, [selectedWell]);

  const { stage, canvas, labelHost, scene, webgl, ready, progress, error, status, info, teachingCard } =
    useModelScene(model, settings, { onZoomOutToMap });

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Esc closes the floating 3D teaching card when not walking
  useEffect(() => {
    if (!teachingCard || status.walk) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") scene?.clearTeachingCard();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [teachingCard, status.walk, scene]);

  // Sync back to Explore if user exited Walk via keyboard Esc
  const prevWalkRef = useRef(status.walk);
  useEffect(() => {
    if (prevWalkRef.current && !status.walk && mode === "walk") {
      setSprinting(false);
      setMode("explore");
    }
    prevWalkRef.current = status.walk;
  }, [status.walk, mode]);

  // Lazy-load Alberta wells when entering Map mode
  useEffect(() => {
    if (mode !== "map" || wellsLoaded) return;
    let cancelled = false;
    void loadMapWells().then((res) => {
      if (cancelled) return;
      setWells(res.wells);
      setUsingFallback(res.usingFallback);
      setWellsLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, wellsLoaded]);

  const set = useCallback(
    <K extends keyof ViewerSettings>(key: K, value: ViewerSettings[K]) =>
      setSettings((s) => ({ ...s, [key]: value })),
    []
  );
  const flip = useCallback((key: FlipKey) => setSettings((s) => ({ ...s, [key]: !s[key] })), []);
  const pickQuality = useCallback((q: Quality) => setSettings((s) => presetSettings(q, s)), []);

  const pickWell = useCallback(
    (w: MapWell) => {
      setZoomOutFrom(null);
      setFadingOut(false);
      setLandingBusy(false);
      setSelectedWell(w);
      setFlyingWell(w);
      setSatelliteOn(true);
      setMapMode("flying");
      setWholeOrbit(false);
      if (status.walk) scene?.exitWalk();
    },
    [scene, status.walk]
  );

  const onFlyArrived = useCallback(
    (w: MapWell) => {
      if (landingBusy) return;
      setLandingBusy(true);
      setSelectedWell(w);
      void (scene ? scene.setSatellitePad(w.lat, w.lon) : Promise.resolve()).then(() => {
        scene?.setPaused(false);
        scene?.landOnSatellitePad();
        setSatelliteOn(true);
        setFadingOut(true);
        setTimeout(() => {
          setFlyingWell(null);
          setFadingOut(false);
          setLandingBusy(false);
          setMapMode("landed");
        }, 340);
      });
    },
    [scene, landingBusy]
  );

  const showMap = useCallback(() => {
    setFlyingWell(null);
    setFadingOut(false);
    setZoomOutFrom(selectedWell);
    setMapMode("map");
    setMode("map");
    setControlsHidden(false);
  }, [selectedWell]);

  const clearPad = useCallback(() => {
    setSelectedWell(null);
    setFlyingWell(null);
    setZoomOutFrom(null);
    setFadingOut(false);
    setSatelliteOn(false);
    setMapMode("map");
    scene?.clearSatellitePad();
  }, [scene]);

  const toggleSatellite = useCallback(() => {
    if (!selectedWell) return;
    if (satelliteOn) {
      setSatelliteOn(false);
      scene?.clearSatellitePad();
    } else {
      setSatelliteOn(true);
      void scene?.setSatellitePad(selectedWell.lat, selectedWell.lon);
    }
  }, [satelliteOn, selectedWell, scene]);

  const goMode = useCallback(
    (next: DockMode) => {
      setSettingsOpen(false);
      setControlsHidden(false);
      if (next === mode) return;

      if (next === "walk") {
        setWholeOrbit(false);
        if (status.seq.active) scene?.setSeqActive(false);
        if (ready && !status.walk) scene?.enterWalk(walkSpawn);
      } else {
        if (status.walk) {
          setSprinting(false);
          scene?.setWalkSprint(false);
          scene?.exitWalk();
        }
        if (next === "downhole") {
          setWholeOrbit(false);
          if (ready && !status.seq.active) {
            scene?.setSeqActive(true);
            scene?.setSeqCamera("half-pipe");
          }
        } else if (status.seq.active) {
          scene?.setSeqActive(false);
        }
      }
      setMode(next);
    },
    [mode, ready, scene, status.seq.active, status.walk, walkSpawn]
  );

  const handleDockSelect = useCallback(
    (target: DockMode) => {
      if (target === mode) {
        setControlsHidden((h) => !h);
      } else {
        goMode(target);
      }
    },
    [mode, goMode]
  );

  const handleTopWalkSpawn = useCallback(
    (id: WalkSpawnId) => {
      setWholeOrbit(false);
      setWalkSpawn(id);
      if (status.walk) scene?.walkJumpTo(id);
      else scene?.enterWalk(id);
    },
    [scene, status.walk]
  );

  // If user selected Walk or Downhole before model finished loading, activate as soon as ready
  useEffect(() => {
    if (!ready || !scene) return;
    if (mode === "walk" && !status.walk) {
      scene.enterWalk(walkSpawn);
    } else if (mode === "downhole" && !status.seq.active) {
      scene.setSeqActive(true);
      scene.setSeqCamera("half-pipe");
    }
  }, [ready, scene, mode, status.walk, status.seq.active, walkSpawn]);

  const dockModes = useMemo(
    () =>
      ALL_DOCK_MODES.filter((m) => {
        if (!model.tabs.includes(m)) return false;
        if (m === "downhole") return Boolean(info.downhole) || model.id === "rig";
        return true;
      }),
    [model, info.downhole]
  );

  const mapState: MapOverlayState = {
    wells,
    loading: mode === "map" && !wellsLoaded,
    usingFallback,
    selected: selectedWell,
    mode: mapMode,
    satelliteOn,
    toggleSatellite,
    pickWell,
    showMap,
    clearPad,
  };

  const ctx: DockContext = {
    model,
    scene,
    ready,
    status,
    info,
    settings,
    set,
    flip,
    pickQuality,
    wholeOrbit,
    setWholeOrbit,
    activeFocus,
    setActiveFocus,
    walkSpawn,
    setWalkSpawn,
    sprinting,
    setSprinting,
    goMode,
    mapState,
    isMobile,
  };

  const mapBackActive = Boolean(selectedWell) && mapMode !== "map";
  const showMapStage = mode === "map" && mapMode !== "landed";
  const hideHotspots = mode === "map" || showMapStage;

  useEffect(() => {
    scene?.setHotspotsSuppressed(hideHotspots);
    return () => {
      scene?.setHotspotsSuppressed(false);
    };
  }, [scene, hideHotspots]);

  useEffect(() => {
    scene?.setPaused(showMapStage && !fadingOut);
    return () => {
      scene?.setPaused(false);
    };
  }, [scene, showMapStage, fadingOut]);

  const trace = status.trace;
  const f = status.follow;
  const mapSubLabel = mode === "map" ? (mapMode === "landed" ? "RIG ON WELL" : "PICK A WELL") : undefined;

  return (
    <div className="v3d" style={{ "--accent": miniAppById("viewer3d").accent } as CSSProperties}>
      <div className="v3d-stage" ref={stage} data-walk-y={status.walk ? status.walkY : undefined}>
        {webgl ? (
          <canvas
            ref={canvas}
            className={ready ? "v3d-canvas is-ready" : "v3d-canvas"}
            role="img"
            aria-label={
              model.name +
              " in 3D. Drag to turn the view; click a part to fly to it; arrow up and down move the camera up and down."
            }
          />
        ) : (
          <p className="v3d-msg">This device cannot show 3D (WebGL is off or not supported).</p>
        )}

        <div className="v3d-label-host" ref={labelHost} style={showMapStage ? { display: "none" } : undefined} />

        {webgl && !ready && !error && !showMapStage && (
          <div className="v3d-loading">
            <BrandLoader label={"Loading " + model.name + "…"} sub={progress ? progress + "%" : undefined} />
          </div>
        )}
        {error && (
          <p className="v3d-msg">
            The {model.name} model did not load. Reload the page to try again. ({error})
          </p>
        )}

        {showMapStage && (
          <MapStage
            wells={wells}
            flyingWell={flyingWell}
            zoomOutFrom={zoomOutFrom}
            selectedId={selectedWell?.id ?? null}
            fadingOut={fadingOut}
            onPickWell={pickWell}
            onFlyArrived={onFlyArrived}
            onZoomOutDone={() => setZoomOutFrom(null)}
          />
        )}

        {ready && !showMapStage && teachingCard && !status.walk && !f.active && (
          <TeachingCard
            card={{
              ...teachingCard,
              bottomOffset: (controlsHidden ? 92 : 184) + (trace.state !== "off" ? 40 : 0),
            }}
            onClose={() => scene?.clearTeachingCard()}
          />
        )}

        {ready && !showMapStage && trace.state !== "off" && (
          <div className="v3d-badge" role="status">
            <Sparkles size={13} aria-hidden="true" />
            {trace.state === "preparing"
              ? "Preparing ray tracing…"
              : trace.state === "failed"
              ? "Ray tracing is not available here"
              : trace.state === "waiting"
              ? "Ray-traced: hold still"
              : trace.state === "done"
              ? "Ray-traced"
              : "Ray tracing " + trace.pct + "%"}
            {(trace.state === "tracing" || trace.state === "done") && (
              <span className="v3d-bar">
                <span style={{ width: trace.pct + "%" }} />
              </span>
            )}
          </div>
        )}

        {ready && !showMapStage && f.active && (
          <div className="v3d-badge is-depth" role="status">
            MD {Math.round(f.md)} m · TVD {Math.round(f.tvd)} m
          </div>
        )}
        {ready && !showMapStage && !f.active && status.under && mode !== "downhole" && (
          <div className="v3d-badge is-depth" role="status">
            {Math.round(status.depth)} m below surface
          </div>
        )}

        <TopBar
          mode={mode}
          mapSubLabel={mapSubLabel}
          backToMap={mapBackActive}
          onBackToMap={showMap}
          choices={CHOICES}
          currentModelId={model.id}
          onPickModel={onPick}
          isNight={settings.time === "night"}
          onToggleDayNight={() => {
            const next = settings.time === "night" ? "day" : "night";
            set("time", next);
            chooseTheme(next === "night" ? "dark" : "light");
          }}
          settingsOpen={settingsOpen}
          onToggleSettings={() => setSettingsOpen((o) => !o)}
          isMobile={isMobile}
          walkSpawn={walkSpawn}
          onPickWalkSpawn={handleTopWalkSpawn}
        />

        {!controlsHidden && mode === "explore" && <ExploreOverlay ctx={ctx} />}
        {!controlsHidden && mode === "walk" && <WalkOverlay ctx={ctx} />}
        {!controlsHidden && mode === "downhole" && <DownholeOverlay ctx={ctx} />}
        {!controlsHidden && mode === "map" && <MapOverlay ctx={ctx} />}

        <ModeDock
          modes={dockModes}
          activeMode={mode}
          controlsHidden={controlsHidden}
          onSelectMode={handleDockSelect}
          onShowControls={() => setControlsHidden(false)}
        />

        <SettingsSheet ctx={ctx} open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      </div>
    </div>
  );
}

/** The Uniq Group in the 3D stage (full-bleed with Concept 2 floating top bar). */
function UniqGroupViewer({ onPick }: { onPick: (id: string) => void }) {
  usePageClass();
  return (
    <div className="v3d" style={{ "--accent": miniAppById("viewer3d").accent } as CSSProperties}>
      <div className="v3d-stage is-group">
        <Suspense fallback={<div className="ug-loading"><BrandLoader label="Preparing the Uniq Group…" /></div>}>
          <UniqGroupStage />
        </Suspense>
        <TopBar choices={CHOICES} currentModelId={UNIQ_GROUP.id} onPickModel={onPick} />
      </div>
    </div>
  );
}
