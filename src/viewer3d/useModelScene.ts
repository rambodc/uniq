// Mounts a model's 3D scene into a canvas and keeps it in step with the settings. Page chrome stays outside,
// so any page (3D viewer, Recap, Well Planner) can embed the same engine with its own controls.
import { useEffect, useRef, useState } from "react";
import type { ViewerModel } from "./models";
import type { EngineStatus, FocusItem, MetaDownhole, ModelScene } from "./modelScene";
import type { TeachingCardData } from "./TeachingCard";
import { isPhone, type Quality, type ViewerSettings } from "./settings";

export const NO_STATUS: EngineStatus = { fps: 0, trace: { state: "off", pct: 0 }, follow: { active: false, playing: false, md: 0, tvd: 0, length: 0 }, orbit: false, under: false, depth: 0, walk: false, walkY: 0, seq: { active: false, playing: false, speed: 1, halfPipe: true, progress: 0.08, stageIndex: 0, stageLabel: "1. Drill Surface Hole", action: "Drilling", depthM: 280, toolSizeLabel: '311 mm (12-1/4") bit', standNumber: 10, rackedStands: 0, focusY: -28 } };
export interface SceneInfo { focus: FocusItem[]; downhole?: MetaDownhole; bit: boolean }

export function canRenderWebGL() { try { const c = document.createElement("canvas"); return Boolean(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } }

export function useModelScene(
  model: ViewerModel,
  settings: ViewerSettings,
  opts: { onSlow?: (lower: Quality) => void; onZoomOutToMap?: () => void } = {},
) {
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), labelHost = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ModelScene | null>(null), settingsRef = useRef(settings), slowRef = useRef(opts.onSlow), zoomOutRef = useRef(opts.onZoomOutToMap);
  const [webgl] = useState(() => typeof document === "undefined" || canRenderWebGL());
  const [ready, setReady] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<EngineStatus>(NO_STATUS);
  const [teachingCard, setTeachingCard] = useState<TeachingCardData | null>(null);
  const [info, setInfo] = useState<SceneInfo>({ focus: [], bit: false });
  const [scene, setScene] = useState<ModelScene | null>(null);
  useEffect(() => { slowRef.current = opts.onSlow; zoomOutRef.current = opts.onZoomOutToMap; });

  useEffect(() => { settingsRef.current = settings; sceneRef.current?.apply(settings); }, [settings]);

  useEffect(() => {
    if (!webgl) return;
    let disposed = false, cleanup = () => {};
    const firstView = model.views[0]?.camera ?? "";
    import("./modelScene").then(({ createModelScene }) => {
      if (disposed || !canvas.current || !stage.current || !labelHost.current) return;
      const el = stage.current;
      const scene = createModelScene(canvas.current, labelHost.current, model, {
        mobile: isPhone(), onProgress: setProgress, onError: setError, onStatus: setStatus,
        onReady: () => { setInfo(scene.info()); setReady(true); },
        onSlow: (lower) => slowRef.current?.(lower),
        onTeachingCard: setTeachingCard,
        onZoomOutToMap: () => zoomOutRef.current?.(),
      });
      sceneRef.current = scene; setScene(scene);
      scene.apply(settingsRef.current);
      scene.setView(firstView, false);
      const ro = new ResizeObserver(() => scene.resize(el.clientWidth, el.clientHeight));
      ro.observe(el); scene.resize(el.clientWidth, el.clientHeight);
      const sync = () => { if (document.hidden) scene.stop(); else scene.start(); };
      sync(); document.addEventListener("visibilitychange", sync);
      cleanup = () => { ro.disconnect(); document.removeEventListener("visibilitychange", sync); scene.dispose(); sceneRef.current = null; setScene(null); setTeachingCard(null); };
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { disposed = true; cleanup(); };
  }, [model, webgl]);

  return { stage, canvas, labelHost, scene, webgl, ready, progress, error, status, info, teachingCard };
}
