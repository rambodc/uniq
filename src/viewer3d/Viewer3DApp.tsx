import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, EyeOff, Layers, Tag, Waves } from "lucide-react";
import PageShell from "../auth/Shell";
import { BrandLoader } from "../core/loaders";
import { MODELS, modelById, type ViewerModel } from "./models";
import type { ModelScene } from "./modelScene";
import "./viewer3d.css";

function canRenderWebGL() { try { const c = document.createElement("canvas"); return Boolean(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } }
const isMobile = () => matchMedia("(max-width: 800px), (pointer: coarse)").matches;

/** Full-page 3D viewer: the model list on the left (a top bar on phones), the scene filling the rest. */
export default function Viewer3DApp() {
  const [params, setParams] = useSearchParams();
  const model = modelById(params.get("model"));
  const pickModel = (id: string) => { if (id !== model.id) setParams({ model: id }, { replace: true }); };
  return <ModelViewer key={model.id} model={model} onPick={pickModel} />;
}

/** One model's viewer; remounted (fresh state and scene) when the model changes. */
function ModelViewer({ model, onPick: pickModel }: { model: ViewerModel; onPick: (id: string) => void }) {
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), labelHost = useRef<HTMLDivElement>(null), sceneRef = useRef<ModelScene | null>(null);
  const [webgl] = useState(() => typeof document === "undefined" || canRenderWebGL());
  const [ready, setReady] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState<string | null>(null);
  const [view, setView] = useState(model.views[0]?.camera ?? "");
  const [labels, setLabels] = useState(() => !isMobile()), [ground, setGround] = useState(!model.views[0]?.groundOff), [flow, setFlow] = useState(true);

  useEffect(() => { document.documentElement.classList.add("v3d-on"); return () => document.documentElement.classList.remove("v3d-on"); }, []);

  useEffect(() => {
    if (!webgl) return;
    let disposed = false, cleanup = () => {};
    const firstView = model.views[0]?.camera ?? "";
    import("./modelScene").then(({ createModelScene }) => {
      if (disposed || !canvas.current || !stage.current || !labelHost.current) return;
      const el = stage.current;
      const scene = createModelScene(canvas.current, labelHost.current, model, { mobile: isMobile(), onProgress: setProgress, onReady: () => setReady(true), onError: (m) => setError(m) });
      sceneRef.current = scene;
      scene.setView(firstView, false); scene.setLabels(!isMobile());
      const ro = new ResizeObserver(() => scene.resize(el.clientWidth, el.clientHeight));
      ro.observe(el); scene.resize(el.clientWidth, el.clientHeight);
      const sync = () => { if (document.hidden) scene.stop(); else scene.start(); };
      sync(); document.addEventListener("visibilitychange", sync);
      cleanup = () => { ro.disconnect(); document.removeEventListener("visibilitychange", sync); scene.dispose(); sceneRef.current = null; };
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { disposed = true; cleanup(); };
  }, [model, webgl]);

  const pickView = (camera: string) => {
    setView(camera); sceneRef.current?.setView(camera);
    if (model.views.find((v) => v.camera === camera)?.groundOff) setGround(false);
  };
  const toggle = (kind: "labels" | "ground" | "flow") => {
    const s = sceneRef.current;
    if (kind === "labels") setLabels((v) => { s?.setLabels(!v); return !v; });
    if (kind === "ground") setGround((v) => { s?.setGround(!v); return !v; });
    if (kind === "flow") setFlow((v) => { s?.setFlow(!v); return !v; });
  };
  return <PageShell title="3D" appId="viewer3d" back hideHead>
    <div className="v3d">
      <aside className="v3d-panel" aria-label="3D viewer controls">
        <section className="v3d-sec v3d-models">
          <h2>Models</h2>
          <div className="v3d-list">
            {MODELS.map((m) => <button key={m.id} type="button" className={m.id === model.id ? "v3d-model is-on" : "v3d-model"} aria-pressed={m.id === model.id} onClick={() => pickModel(m.id)}>
              <b>{m.name}</b><span>{m.description}</span>
            </button>)}
          </div>
        </section>
        <section className="v3d-sec v3d-views">
          <h2>Views</h2>
          <div className="v3d-chips">
            {model.views.map((v) => <button key={v.camera} type="button" className={view === v.camera ? "v3d-chip is-on" : "v3d-chip"} aria-pressed={view === v.camera} onClick={() => pickView(v.camera)} disabled={!ready}>{v.label}</button>)}
          </div>
        </section>
        <section className="v3d-sec v3d-show">
          <h2>Show</h2>
          <div className="v3d-chips">
            <button type="button" className={labels ? "v3d-chip is-on" : "v3d-chip"} aria-pressed={labels} onClick={() => toggle("labels")} disabled={!ready}><Tag size={15} aria-hidden="true" />Labels</button>
            <button type="button" className={ground ? "v3d-chip is-on" : "v3d-chip"} aria-pressed={ground} onClick={() => toggle("ground")} disabled={!ready}>{ground ? <Layers size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}Ground</button>
            <button type="button" className={flow ? "v3d-chip is-on" : "v3d-chip"} aria-pressed={flow} onClick={() => toggle("flow")} disabled={!ready}><Waves size={15} aria-hidden="true" />Mud flow</button>
          </div>
        </section>
        <section className="v3d-sec v3d-legend">
          <p><i className="is-down" />Mud going down</p>
          <p><i className="is-up" />Returns up the annulus</p>
          <p className="v3d-hint"><Eye size={14} aria-hidden="true" />Drag to turn, pinch or scroll to zoom, two fingers or right-drag to move. Underground pipe is drawn about 10x thicker.</p>
        </section>
      </aside>
      <div className="v3d-stage" ref={stage}>
        {webgl ? <canvas ref={canvas} className={ready ? "v3d-canvas is-ready" : "v3d-canvas"} role="img" aria-label={model.name + " in 3D. Drag to turn the view."} />
          : <p className="v3d-msg">This device cannot show 3D (WebGL is off or not supported).</p>}
        <div className="v3d-label-host" ref={labelHost} />
        {webgl && !ready && !error && <div className="v3d-loading"><BrandLoader label={"Loading " + model.name + "…"} sub={progress ? progress + "%" : undefined} /></div>}
        {error && <p className="v3d-msg">The {model.name} model did not load. Reload the page to try again. ({error})</p>}
      </div>
    </div>
  </PageShell>;
}
