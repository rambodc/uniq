import { Suspense, lazy, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Crosshair, Pause, Play, RotateCcw, Sparkles, Tag, Waves, ArrowDownToLine, LogOut, SlidersHorizontal, X } from "lucide-react";
import { ThemeToggle } from "../auth/Theme";
import { miniAppById } from "../auth/miniApps";
import { BrandLoader } from "../core/loaders";
import { MODELS, TAB_LABELS, modelById, type ModelTab, type ViewerModel } from "./models";
import type { EngineStatus, ModelScene } from "./modelScene";
import { GROUND_LABELS, QUALITIES, QUALITY_LABELS, TIMES, TIME_LABELS, detectQuality, isPhone, loadSettings, presetSettings, saveSettings, type GroundStyle, type ViewerSettings } from "./settings";
import "./viewer3d.css";

const UniqGroupStage = lazy(() => import("./UniqGroupStage"));

/** Entries in the panel's Models list. Rig is first and the default; Uniq Group is its own scene, not a GLB model. */
const UNIQ_GROUP = { id: "uniq-group", name: "Uniq Group", description: "The UniqEnergy globe with UniqEnergy, Uniquem, Kemko, Alchem and Mud Master in orbit." };
const CHOICES = [...MODELS.map(({ id, name, description }) => ({ id, name, description })), UNIQ_GROUP];

function canRenderWebGL() { try { const c = document.createElement("canvas"); return Boolean(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } }

/** Full-screen 3D viewer: the scene fills the window; all controls live in one panel docked on the right. */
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

const PANEL_KEY = "uniqenergy-3d-panel";
const NO_STATUS: EngineStatus = { fps: 0, trace: { state: "off", pct: 0 }, follow: { active: false, playing: false, md: 0, tvd: 0, length: 0 } };

function Chip({ on, onClick, disabled, children, title }: { on?: boolean; onClick: () => void; disabled?: boolean; children: ReactNode; title?: string }) {
  return <button type="button" className={on ? "v3d-chip is-on" : "v3d-chip"} aria-pressed={on} onClick={onClick} disabled={disabled} title={title}>{children}</button>;
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div className="v3d-group"><h3>{title}</h3><div className="v3d-chips">{children}</div></div>;
}

/** One model's viewer; remounted (fresh scene) when the model changes. */
function ModelViewer({ model, onPick: pickModel }: { model: ViewerModel; onPick: (id: string) => void }) {
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), labelHost = useRef<HTMLDivElement>(null), sceneRef = useRef<ModelScene | null>(null);
  const [webgl] = useState(() => typeof document === "undefined" || canRenderWebGL());
  const [ready, setReady] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState<string | null>(null);
  const [view, setView] = useState(model.views[0]?.camera ?? "");
  const [tab, setTab] = useState<ModelTab>(model.tabs[0] ?? "views");
  const [settings, setSettings] = useState<ViewerSettings>(loadSettings);
  const [status, setStatus] = useState<EngineStatus>(NO_STATUS);
  const [notice, setNotice] = useState<string | null>(null);
  const settingsRef = useRef(settings);
  const [panelOpen, setPanelOpen] = useState(() => { try { return localStorage.getItem(PANEL_KEY) === "open"; } catch { return false; } });
  const togglePanel = () => setPanelOpen((v) => { try { localStorage.setItem(PANEL_KEY, v ? "closed" : "open"); } catch { /* private mode */ } return !v; });
  const panelToggle = useRef<HTMLButtonElement>(null);

  useEffect(() => { document.documentElement.classList.add("v3d-on"); return () => document.documentElement.classList.remove("v3d-on"); }, []);
  useEffect(() => { settingsRef.current = settings; saveSettings(settings); sceneRef.current?.apply(settings); }, [settings]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 4500); return () => clearTimeout(t); }, [notice]);

  useEffect(() => {
    if (!webgl) return;
    let disposed = false, cleanup = () => {};
    const firstView = model.views[0]?.camera ?? "";
    import("./modelScene").then(({ createModelScene }) => {
      if (disposed || !canvas.current || !stage.current || !labelHost.current) return;
      const el = stage.current;
      const scene = createModelScene(canvas.current, labelHost.current, model, {
        mobile: isPhone(), onProgress: setProgress, onReady: () => setReady(true), onError: (m) => setError(m), onStatus: setStatus,
        onSlow: (lower) => { setSettings((s) => (s.autoQuality ? presetSettings(lower, s) : s)); setNotice("Quality lowered to " + QUALITY_LABELS[lower] + " to keep it smooth"); },
      });
      sceneRef.current = scene;
      scene.apply(settingsRef.current);
      scene.setView(firstView, false);
      const ro = new ResizeObserver(() => scene.resize(el.clientWidth, el.clientHeight));
      ro.observe(el); scene.resize(el.clientWidth, el.clientHeight);
      const sync = () => { if (document.hidden) scene.stop(); else scene.start(); };
      sync(); document.addEventListener("visibilitychange", sync);
      cleanup = () => { ro.disconnect(); document.removeEventListener("visibilitychange", sync); scene.dispose(); sceneRef.current = null; };
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { disposed = true; cleanup(); };
  }, [model, webgl]);

  const set = useCallback(<K extends keyof ViewerSettings>(key: K, value: ViewerSettings[K]) => setSettings((s) => ({ ...s, [key]: value })), []);
  const flip = (key: "hdri" | "shadows" | "contact" | "ao" | "bloom" | "fog" | "dof" | "vignette" | "smaa" | "pathTrace" | "labels" | "flow" | "markers") => setSettings((s) => ({ ...s, [key]: !s[key] }));
  const pickQuality = (q: "auto" | (typeof QUALITIES)[number]) => setSettings((s) => (q === "auto" ? { ...presetSettings(detectQuality(), s), autoQuality: true } : { ...presetSettings(q, s), autoQuality: false }));
  const pickView = (camera: string) => { setView(camera); sceneRef.current?.setView(camera); };
  const f = status.follow, s = settings, tIndex = TIMES.indexOf(s.time);

  const panes: Record<ModelTab, ReactNode> = {
    views: <>
      <Group title="Camera">
        {model.views.map((v) => <Chip key={v.camera} on={view === v.camera && !f.active} onClick={() => pickView(v.camera)} disabled={!ready}>{v.label}</Chip>)}
        <Chip onClick={() => { setView(model.views[0]?.camera ?? ""); sceneRef.current?.resetView(); }} disabled={!ready}><RotateCcw size={14} aria-hidden="true" />Reset view</Chip>
      </Group>
      <Group title="Show">
        <Chip on={s.labels} onClick={() => flip("labels")}><Tag size={14} aria-hidden="true" />Labels</Chip>
        <Chip on={s.flow} onClick={() => flip("flow")}><Waves size={14} aria-hidden="true" />Mud flow</Chip>
      </Group>
      <p className="v3d-hint"><Crosshair size={14} aria-hidden="true" />Double-click or double-tap a part to fly to it. Drag to turn, pinch or scroll to zoom.</p>
    </>,
    look: <>
      <Group title="Quality">
        <Chip on={s.autoQuality} onClick={() => pickQuality("auto")}>Auto{s.autoQuality ? " · " + QUALITY_LABELS[s.quality] : ""}</Chip>
        {QUALITIES.map((q) => <Chip key={q} on={!s.autoQuality && s.quality === q} onClick={() => pickQuality(q)}>{QUALITY_LABELS[q]}</Chip>)}
      </Group>
      <div className="v3d-group v3d-time">
        <h3>Time of day <b>{TIME_LABELS[s.time]}</b></h3>
        <input type="range" min={0} max={3} step={1} value={tIndex} aria-label="Time of day" aria-valuetext={TIME_LABELS[s.time]} onChange={(e) => set("time", TIMES[Number(e.target.value)])} />
        <div className="v3d-ticks" aria-hidden="true">{TIMES.map((t) => <span key={t}>{TIME_LABELS[t]}</span>)}</div>
      </div>
      <Group title="Lighting">
        <Chip on={s.hdri} onClick={() => flip("hdri")}>HDRI light</Chip>
        <Chip on={s.shadows} onClick={() => flip("shadows")}>Soft shadows</Chip>
        <Chip on={s.contact} onClick={() => flip("contact")}>Contact shadows</Chip>
        <Chip on={s.ao} onClick={() => flip("ao")}>Ambient occlusion</Chip>
      </Group>
      <Group title="Effects">
        <Chip on={s.bloom} onClick={() => flip("bloom")}>Bloom</Chip>
        <Chip on={s.fog} onClick={() => flip("fog")}>Fog</Chip>
        <Chip on={s.dof} onClick={() => flip("dof")}>Depth of field</Chip>
        <Chip on={s.vignette} onClick={() => flip("vignette")}>Vignette</Chip>
        <Chip on={s.smaa} onClick={() => flip("smaa")}>SMAA</Chip>
        <Chip on={s.pathTrace} onClick={() => flip("pathTrace")}><Sparkles size={14} aria-hidden="true" />Ray-traced</Chip>
      </Group>
      {model.ground && <Group title="Ground">
        {(Object.keys(GROUND_LABELS) as GroundStyle[]).map((g) => <Chip key={g} on={s.ground === g} onClick={() => set("ground", g)}>{GROUND_LABELS[g]}</Chip>)}
      </Group>}
    </>,
    downhole: model.downhole ? <>
      <Group title="Follow the hole">
        {f.active ? <Chip onClick={() => sceneRef.current?.stopFollow()} disabled={!ready}><LogOut size={14} aria-hidden="true" />Exit</Chip>
          : <Chip onClick={() => sceneRef.current?.startFollow()} disabled={!ready}><ArrowDownToLine size={14} aria-hidden="true" />Follow the hole</Chip>}
        <Chip on={f.playing} onClick={() => sceneRef.current?.setFollowPlaying(!f.playing)} disabled={!ready}>{f.playing ? <><Pause size={14} aria-hidden="true" />Pause</> : <><Play size={14} aria-hidden="true" />Play</>}</Chip>
        <Chip on={s.markers} onClick={() => flip("markers")}>Depth markers</Chip>
      </Group>
      <div className="v3d-group v3d-depthctl">
        <h3>Depth <b>MD {Math.round(f.md)} m · TVD {Math.round(f.tvd)} m</b></h3>
        <input type="range" min={0} max={Math.max(1, Math.round(f.length))} step={1} value={Math.round(f.md)} disabled={!ready} aria-label="Measured depth along the hole" onChange={(e) => sceneRef.current?.setFollowDepth(Number(e.target.value))} />
      </div>
      <p className="v3d-hint">The camera rides beside the wellbore with the ground cut away. Blue mud goes down the drill string, orange returns up the annulus.</p>
    </> : null,
    info: <>
      <dl className="v3d-info">{model.info.map((i) => <div key={i.label}><dt>{i.label}</dt><dd>{i.value}</dd></div>)}</dl>
      <div className="v3d-legend"><p><i className="is-down" />Mud going down</p><p><i className="is-up" />Returns up the annulus</p></div>
    </>,
  };

  const trace = status.trace;
  return <div className={panelOpen ? "v3d is-open" : "v3d"} style={{ "--accent": miniAppById("viewer3d").accent } as CSSProperties}>
      <div className="v3d-stage" ref={stage}>
        {webgl ? <canvas ref={canvas} className={ready ? "v3d-canvas is-ready" : "v3d-canvas"} role="img" aria-label={model.name + " in 3D. Drag to turn the view; double-click a part to fly to it."} />
          : <p className="v3d-msg">This device cannot show 3D (WebGL is off or not supported).</p>}
        <div className="v3d-label-host" ref={labelHost} />
        {webgl && !ready && !error && <div className="v3d-loading"><BrandLoader label={"Loading " + model.name + "…"} sub={progress ? progress + "%" : undefined} /></div>}
        {error && <p className="v3d-msg">The {model.name} model did not load. Reload the page to try again. ({error})</p>}
        {ready && trace.state !== "off" && <div className="v3d-badge" role="status">
          <Sparkles size={13} aria-hidden="true" />
          {trace.state === "preparing" ? "Preparing ray tracing…" : trace.state === "failed" ? "Ray tracing is not available here" : trace.state === "waiting" ? "Ray-traced: hold still" : trace.state === "done" ? "Ray-traced" : "Ray tracing " + trace.pct + "%"}
          {(trace.state === "tracing" || trace.state === "done") && <span className="v3d-bar"><span style={{ width: trace.pct + "%" }} /></span>}
        </div>}
        {ready && f.active && <div className="v3d-badge is-depth" role="status">MD {Math.round(f.md)} m · TVD {Math.round(f.tvd)} m</div>}
        {notice && <div className="v3d-badge is-note" role="status">{notice}</div>}
        <div className="v3d-topleft">
          <Link className="v3d-back" to="/dashboard"><ArrowLeft size={17} aria-hidden="true" /><span>Back</span></Link>
          <Link className="v3d-brand" to="/dashboard" aria-label="UniqEnergy dashboard"><img src="/brand/uniqenergy-mark-64.png" alt="" width={26} height={26} /><span>UniqEnergy</span></Link>
        </div>
        <div className="v3d-topright">
          <span className="v3d-theme"><ThemeToggle /></span>
          <button ref={panelToggle} type="button" className="v3d-panelbtn" aria-expanded={panelOpen} aria-controls="v3d-panel" onClick={togglePanel}>
            {panelOpen ? <X size={17} aria-hidden="true" /> : <SlidersHorizontal size={17} aria-hidden="true" />}<span>{panelOpen ? "Close" : "Options"}</span>
          </button>
        </div>
      </div>
      <aside id="v3d-panel" className="v3d-panel" aria-label="3D viewer controls">
        <div className="v3d-top">
          <section className="v3d-models" aria-label="Models">
            <h2>Models</h2>
            <div className="v3d-list">
              {CHOICES.map((m) => <button key={m.id} type="button" className={m.id === model.id ? "v3d-model is-on" : "v3d-model"} aria-pressed={m.id === model.id} onClick={() => pickModel(m.id)}>
                <b>{m.name}</b><span>{m.description}</span>
              </button>)}
            </div>
          </section>
          <div className="v3d-tabs" role="tablist" aria-label={model.name + " options"}>
            {model.tabs.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "v3d-tab is-on" : "v3d-tab"} onClick={() => setTab(t)}>{TAB_LABELS[t]}</button>)}
          </div>
        </div>
        <div className="v3d-pane" role="tabpanel" aria-label={TAB_LABELS[tab]}>{panes[tab]}</div>
        <button type="button" className="v3d-pclose" aria-label="Close the options panel" onClick={() => { togglePanel(); panelToggle.current?.focus(); }}><X size={18} aria-hidden="true" /></button>
      </aside>
  </div>;

}

/** The Uniq Group in the 3D stage. The right panel keeps only the Models list: the rig's tabs and Look controls do not apply. */
function UniqGroupViewer({ onPick }: { onPick: (id: string) => void }) {
  const [panelOpen, setPanelOpen] = useState(() => { try { return localStorage.getItem(PANEL_KEY) === "open"; } catch { return false; } });
  const togglePanel = () => setPanelOpen((v) => { try { localStorage.setItem(PANEL_KEY, v ? "closed" : "open"); } catch { /* private mode */ } return !v; });
  const panelToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => { document.documentElement.classList.add("v3d-on"); return () => document.documentElement.classList.remove("v3d-on"); }, []);
  return <div className={panelOpen ? "v3d is-open" : "v3d"} style={{ "--accent": miniAppById("viewer3d").accent } as CSSProperties}>
    <div className="v3d-stage is-group">
      <Suspense fallback={<div className="ug-loading"><BrandLoader label="Preparing the Uniq Group…" /></div>}><UniqGroupStage /></Suspense>
      <div className="v3d-topleft">
        <Link className="v3d-back" to="/dashboard"><ArrowLeft size={17} aria-hidden="true" /><span>Back</span></Link>
        <Link className="v3d-brand" to="/dashboard" aria-label="UniqEnergy dashboard"><img src="/brand/uniqenergy-mark-64.png" alt="" width={26} height={26} /><span>UniqEnergy</span></Link>
      </div>
      <div className="v3d-topright">
        <span className="v3d-theme"><ThemeToggle /></span>
        <button ref={panelToggle} type="button" className="v3d-panelbtn" aria-expanded={panelOpen} aria-controls="v3d-panel" onClick={togglePanel}>
          {panelOpen ? <X size={17} aria-hidden="true" /> : <SlidersHorizontal size={17} aria-hidden="true" />}<span>{panelOpen ? "Close" : "Options"}</span>
        </button>
      </div>
    </div>
    <aside id="v3d-panel" className="v3d-panel" aria-label="3D viewer controls">
      <div className="v3d-top">
        <section className="v3d-models" aria-label="Models">
          <h2>Models</h2>
          <div className="v3d-list">
            {CHOICES.map((m) => <button key={m.id} type="button" className={m.id === UNIQ_GROUP.id ? "v3d-model is-on" : "v3d-model"} aria-pressed={m.id === UNIQ_GROUP.id} onClick={() => onPick(m.id)}>
              <b>{m.name}</b><span>{m.description}</span>
            </button>)}
          </div>
        </section>
      </div>
      <button type="button" className="v3d-pclose" aria-label="Close the options panel" onClick={() => { togglePanel(); panelToggle.current?.focus(); }}><X size={18} aria-hidden="true" /></button>
    </aside>
  </div>;
}
