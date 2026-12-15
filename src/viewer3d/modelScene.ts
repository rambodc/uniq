import {
  ACESFilmicToneMapping, AdditiveBlending, AnimationMixer, BackSide, Box3, BufferAttribute, Clock, Color, CurvePath, DirectionalLight, DoubleSide,
  EquirectangularReflectionMapping, FogExp2, HemisphereLight, LineCurve3, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending,
  Object3D, PMREMGenerator, PerspectiveCamera, PointLight, Raycaster, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, SphereGeometry, SpotLight,
  Texture, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3, VSMShadowMap, WebGLRenderer, Quaternion,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { ModelView, Vec3, ViewerModel } from "./models";
import { QUALITIES, QUALITY_PARAMS, type GroundStyle, type Quality, type TimeOfDay, type ViewerSettings } from "./settings";
import { ContactShadows } from "./contactShadows";
import { atDepth, buildHolePath, type HolePath } from "./hole";
import type { Effects } from "./effects";
import type { PathTracer } from "./pathTracer";

interface MetaPath { name: string; flow_order: number; branch: string | null; line_kind: "supply" | "return" | string; points_yup: Vec3[] }
interface MetaLabel { name: string; text: string; pos_yup: Vec3 }
interface MetaCamera { name: string; pos_yup: Vec3; lens: number }
interface ModelMeta { paths?: MetaPath[]; labels?: MetaLabel[]; cameras?: MetaCamera[] }

export type TraceState = "off" | "waiting" | "preparing" | "tracing" | "done" | "failed";
export interface EngineStatus {
  fps: number;
  trace: { state: TraceState; pct: number };
  follow: { active: boolean; playing: boolean; md: number; tvd: number; length: number };
}

export interface ModelScene {
  apply(settings: ViewerSettings): void;
  setView(camera: string, animate?: boolean): void;
  resetView(): void;
  startFollow(): void;
  stopFollow(): void;
  setFollowPlaying(on: boolean): void;
  setFollowDepth(md: number): void;
  resize(width: number, height: number): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

export interface SceneOptions {
  mobile: boolean;
  onProgress?: (pct: number) => void;
  onReady?: () => void;
  onError?: (message: string) => void;
  onStatus?: (status: EngineStatus) => void;
  /** Auto quality: the frame rate stayed low, so the app should step down to this preset. */
  onSlow?: (lower: Quality) => void;
}

const SUPPLY = new Color("#3aa8ff"), RETURN = new Color("#ff8a2a");

interface TimeLook { sky: [string, string, string, string]; sun: string; sunI: number; sunPos: Vec3; hemi: [string, string, number]; env: number; exposure: number; fog: string; fogD: number; lamps: number; floods: number }
const LOOKS: Record<TimeOfDay, TimeLook> = {
  day: { sky: ["#2f6fc0", "#8fb8e6", "#dfe9f2", "#3a3428"], sun: "#fff3e0", sunI: 3.4, sunPos: [-70, 130, 60], hemi: ["#cfe0ff", "#6a5a44", 0.75], env: 0.7, exposure: 0.95, fog: "#c3d2e2", fogD: 0.0011, lamps: 0, floods: 0 },
  golden: { sky: ["#35558a", "#c99a70", "#ffb36a", "#2a2018"], sun: "#ffb067", sunI: 2.9, sunPos: [-130, 34, 70], hemi: ["#a6b4e0", "#4a3526", 0.5], env: 0.45, exposure: 0.95, fog: "#d8a47c", fogD: 0.0013, lamps: 0.5, floods: 0 },
  dusk: { sky: ["#0a1430", "#3b2f5c", "#f08a4b", "#140f18"], sun: "#ff9a5c", sunI: 1.7, sunPos: [-140, 15, 70], hemi: ["#8d9ae6", "#4a3a30", 0.7], env: 0.28, exposure: 0.95, fog: "#5a4660", fogD: 0.0014, lamps: 3, floods: 0.25 },
  night: { sky: ["#02040c", "#070c1c", "#18203a", "#05060a"], sun: "#9db4ff", sunI: 0.4, sunPos: [80, 90, -60], hemi: ["#3a4a7a", "#1a1612", 0.3], env: 0.08, exposure: 1.1, fog: "#0b1020", fogD: 0.0016, lamps: 9, floods: 1 },
};

const flowVertex = "varying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }";
const flowFragment = "uniform float uTime; uniform float uLen; uniform float uSpacing; uniform float uSpeed; uniform vec3 uColor; uniform float uOpacity;\nvarying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){\n  float s = fract((vUv.x * uLen - uTime * uSpeed) / uSpacing);\n  float dash = smoothstep(0.0, 0.18, s) * (1.0 - smoothstep(0.42, 0.62, s));\n  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);\n  vec3 col = uColor * (0.35 + 1.6 * dash + 0.5 * rim);\n  gl_FragColor = vec4(col, uOpacity * (0.55 + 0.45 * dash));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";
const skyFragment = "uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 under; varying vec3 vP;\nvoid main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mix(low, mid, smoothstep(0.0, 0.18, h)), top, smoothstep(0.18, 0.75, h)) : mix(low, under, smoothstep(0.0, 0.12, -h)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";

/** Splits a polyline where it crosses ground level so the underground part can use the exaggerated (about 10x) radius. */
function splitAtGround(points: Vec3[], ground = -1): { pts: Vector3[]; under: boolean }[] {
  const out: { pts: Vector3[]; under: boolean }[] = [];
  let cur: Vector3[] = [], under = points[0][1] < ground;
  for (let i = 0; i < points.length; i++) {
    const p = new Vector3(...points[i]), isUnder = p.y < ground;
    if (i > 0 && isUnder !== under) {
      const a = new Vector3(...points[i - 1]), x = a.clone().lerp(p, (ground - a.y) / (p.y - a.y));
      cur.push(x); out.push({ pts: cur, under }); cur = [x.clone()]; under = isUnder;
    }
    cur.push(p);
  }
  out.push({ pts: cur, under });
  return out.filter((s) => s.pts.length > 1);
}

function polylineCurve(pts: Vector3[]) {
  const path = new CurvePath<Vector3>();
  for (let i = 1; i < pts.length; i++) if (pts[i].distanceToSquared(pts[i - 1]) > 1e-6) path.add(new LineCurve3(pts[i - 1], pts[i]));
  return path;
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

/** Full-page viewer for one model: lighting by time of day, soft shadows, optional post effects and path tracing, camera moves, follow the hole. */
export function createModelScene(canvas: HTMLCanvasElement, labelHost: HTMLElement, model: ViewerModel, opts: SceneOptions): ModelScene {
  const { mobile } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping; renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.type = VSMShadowMap;
  const labels = new CSS2DRenderer();
  labels.domElement.className = "v3d-labels";
  labelHost.appendChild(labels.domElement);

  const scene = new Scene();
  const skyMat = new ShaderMaterial({ side: BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new Color() }, mid: { value: new Color() }, low: { value: new Color() }, under: { value: new Color() } }, vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }", fragmentShader: skyFragment });
  const sky = new Mesh(new SphereGeometry(4000, 32, 16), skyMat); sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
  const pmrem = new PMREMGenerator(renderer);
  const roomEnv: Texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  let hdrTex: Texture | null = null, hdrLoading = false;
  scene.environment = roomEnv;

  const hemi = new HemisphereLight(); scene.add(hemi);
  const sun = new DirectionalLight(); sun.target.position.set(4, 0, 2);
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02; sun.shadow.radius = 7; sun.shadow.blurSamples = 16;
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 500 });
  scene.add(sun, sun.target);
  const rim = new DirectionalLight("#7088ff", 0.6); rim.position.set(70, 50, -90); scene.add(rim);
  const floorGlow = new PointLight("#ffcf8a", 0, 45, 1.6); floorGlow.position.set(0, 12, 0); scene.add(floorGlow);
  const crownGlow = new PointLight("#ffd9a8", 0, 60, 1.6); crownGlow.position.set(0, 44, 0); scene.add(crownGlow);
  const floods: SpotLight[] = [];
  const lampMats: MeshStandardMaterial[] = [], glassMats: MeshStandardMaterial[] = [];

  const camera = new PerspectiveCamera(50, 1, 0.05, 9000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.075; controls.rotateSpeed = 0.8; controls.zoomSpeed = 0.9;
  controls.maxDistance = 2500; controls.minDistance = 1; controls.screenSpacePanning = true;

  const clock = new Clock();
  let mixer: AnimationMixer | null = null, meta: ModelMeta = {}, width = 1, height = 1, running = false, disposed = false, loaded = false;
  let currentView: ModelView | undefined, cutaway = false;
  let settings: ViewerSettings | null = null, applied: Partial<ViewerSettings> = {};
  const modelRoot = new Object3D(), flowRoot = new Object3D(), labelRoot = new Object3D(), markerRoot = new Object3D();
  scene.add(modelRoot, flowRoot, labelRoot, markerRoot);
  const followHide: Object3D[] = [];
  const flowMats: ShaderMaterial[] = [], groundHide: Object3D[] = [], outer: Mesh[] = [], pad: Mesh[] = [], mats: Mesh[] = [];
  const originalMats = new Map<Mesh, Material | Material[]>();
  const labelItems: { obj: CSS2DObject; under: boolean; width: number }[] = [];
  let contact: ContactShadows | null = null, contactDirty = true;
  let effects: Effects | null = null, effectsKey = "", effectsLoading = "";
  let tracer: PathTracer | null = null, traceState: TraceState = "off", traceDirty = true, traceLoading = false, lastMove = performance.now();
  let hole: HolePath | null = null;
  const follow = { active: false, playing: false, md: 0, speed: 38, look: new Vector3() };
  const travelLight = new PointLight("#ffd2a0", 0, 110, 1.4), travelFill = new PointLight("#9fc4ff", 0, 70, 1.6);
  scene.add(travelLight, travelFill);
  let tween: { from: Vector3; to: Vector3; tFrom: Vector3; tTo: Vector3; start: number; dur: number; arc: number } | null = null;
  const fpsWin = { frames: 0, start: performance.now(), slow: 0, warmUntil: Infinity, fps: 60 };

  const camMeta = (name: string) => meta.cameras?.find((c) => c.name === name);
  const quality = () => QUALITY_PARAMS[settings?.quality ?? "medium"];

  // ---------- camera ----------
  function fovFor(view: ModelView | undefined) {
    const lens = (view && camMeta(view.camera)?.lens) || 24;
    const hfov = 2 * Math.atan(18 / lens), aspect = width / height;
    const vfov = 2 * Math.atan(Math.tan(hfov / 2) / Math.max(aspect, 0.01)) * 180 / Math.PI;
    return Math.min(Math.max(vfov, 32), aspect < 1 ? 80 : 72);
  }
  function viewPose(view: ModelView) {
    const target = new Vector3(...view.target), c = camMeta(view.camera);
    let pos = c ? new Vector3(...c.pos_yup) : target.clone().add(new Vector3(-60, 40, 60));
    if (view.fitWidth) {
      const vfov = 40 * Math.PI / 180, aspect = width / height, hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
      const dist = Math.max((view.fitWidth / 2) / Math.tan(hfov / 2), (view.fitWidth * 0.32) / Math.tan(vfov / 2));
      pos = target.clone().add(pos.clone().sub(target).normalize().multiplyScalar(dist));
    }
    return { pos, target };
  }
  /** Near plane follows the orbit distance so thin layers (pad on prairie) do not flicker far away. */
  function updateNear() { const d = camera.position.distanceTo(follow.active ? follow.look : controls.target), n = Math.min(2, Math.max(0.05, d * 0.002)); if (Math.abs(n - camera.near) > n * 0.2) { camera.near = n; camera.updateProjectionMatrix(); } }
  function applyFov() { camera.fov = currentView?.fitWidth || follow.active ? 40 : fovFor(currentView); camera.aspect = width / height; camera.updateProjectionMatrix(); }

  /** Eased, gently arcing camera move. Longer moves take longer (0.9 to 2.4 s). */
  function flyTo(pos: Vector3, target: Vector3, animate = true) {
    const travel = camera.position.distanceTo(pos) + controls.target.distanceTo(target) * 0.5;
    if (!animate || !running || travel < 0.01) { tween = null; camera.position.copy(pos); controls.target.copy(target); controls.update(); markMoved(); return; }
    tween = { from: camera.position.clone(), to: pos.clone(), tFrom: controls.target.clone(), tTo: target.clone(), start: performance.now(), dur: Math.min(2400, Math.max(900, 800 + travel * 4)), arc: Math.min(travel * 0.12, 45) };
    markMoved();
  }

  function setView(name: string, animate = true) {
    const view = model.views.find((v) => v.camera === name) ?? model.views[0];
    if (follow.active) endFollow();
    currentView = view;
    if (!loaded) return;
    const { pos, target } = viewPose(view);
    applyFov();
    setCutaway(Boolean(view.cutaway));
    flyTo(pos, target, animate);
  }

  // ---------- double-click / double-tap focus ----------
  const ray = new Raycaster(), ndcV = new Vector2();
  let down: { x: number; y: number; t: number } | null = null, lastTap: { x: number; y: number; t: number } | null = null;
  function focusAt(clientX: number, clientY: number) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndcV.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndcV, camera);
    const hit = ray.intersectObject(modelRoot, true).find((h) => h.object.visible && (h.object as Mesh).isMesh && isShown(h.object));
    if (!hit) return;
    const dir = camera.position.clone().sub(controls.target).normalize();
    const dist = Math.min(80, Math.max(5, camera.position.distanceTo(hit.point) * 0.45));
    flyTo(hit.point.clone().addScaledVector(dir, dist), hit.point.clone());
  }
  const isShown = (o: Object3D | null): boolean => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || performance.now() - down.t > 350) { down = null; return; }
    const now = performance.now();
    if (lastTap && now - lastTap.t < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { lastTap = null; if (!follow.active) focusAt(e.clientX, e.clientY); }
    else lastTap = { x: e.clientX, y: e.clientY, t: now };
    down = null;
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);
  const markMoved = () => { lastMove = performance.now(); if (traceState === "tracing" || traceState === "done") traceState = "waiting"; };
  controls.addEventListener("start", () => { tween = null; markMoved(); });
  controls.addEventListener("change", markMoved);

  // ---------- labels ----------
  const ndc = new Vector3(), placed: { x: number; y: number; w: number }[] = [], tmp = new Vector2();
  function updateLabelVisibility() {
    const on = Boolean(settings?.labels) && !follow.active;
    labelRoot.visible = on;
    if (!on) return;
    const far = camera.position.distanceTo(controls.target) > 260, groundOff = cutaway || settings?.ground === "off";
    placed.length = 0;
    const order = labelItems.map((item) => ({ item, d: camera.position.distanceToSquared(item.obj.position) })).sort((a, b) => a.d - b.d);
    for (const { item } of order) {
      let show = far ? item.under : (!item.under || groundOff);
      if (show) {
        ndc.copy(item.obj.position).project(camera);
        tmp.set((ndc.x + 1) * width / 2, (1 - ndc.y) * height / 2);
        if (ndc.z > 1 || placed.some((r) => Math.abs(r.x - tmp.x) < (r.w + item.width) / 2 + 4 && Math.abs(r.y - tmp.y) < 22)) show = false;
        else placed.push({ x: tmp.x, y: tmp.y, w: item.width });
      }
      item.obj.visible = show;
    }
  }

  // ---------- ground ----------
  const texLoader = new TextureLoader(), groundMats = new Map<string, MeshStandardMaterial>();
  function groundMaterial(kind: "gravel" | "grass" | "mats", repeat: number) {
    const key = kind + repeat;
    let m = groundMats.get(key);
    if (m) return m;
    const load = (file: string, color: boolean) => { const t = texLoader.load("/viewer3d/ground/" + kind + "_" + file + ".jpg", () => { contactDirty = true; }); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = SRGBColorSpace; return t; };
    m = new MeshStandardMaterial({ map: load("color", true), normalMap: load("normal", false), roughnessMap: load("rough", false), roughness: 1, metalness: 0, color: kind === "gravel" ? "#a39b90" : kind === "grass" ? "#d8d2b8" : "#ffffff" });
    m.userData.repeat = repeat;
    groundMats.set(key, m);
    return m;
  }
  /** Ground meshes have no UVs; give them planar ones (metres) so tiled textures sit flat. */
  function planarUV(mesh: Mesh, tile: number) {
    const pos = mesh.geometry.getAttribute("position"), uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / tile; uv[i * 2 + 1] = pos.getZ(i) / tile; }
    mesh.geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  }
  function applyGround(style: GroundStyle) {
    const hidden = style === "off" || cutaway;
    for (const o of groundHide) o.visible = !hidden;
    if (contact) contact.plane.visible = !hidden && Boolean(settings?.contact);
    const set = (list: Mesh[], m: Material | null) => { for (const mesh of list) mesh.material = m ?? originalMats.get(mesh)!; };
    if (style === "gravel") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("gravel", 1)); set(mats, null); }
    if (style === "grass") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("grass", 1)); set(mats, null); }
    if (style === "mats") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("gravel", 1)); set(mats, groundMaterial("mats", 1)); }
    contactDirty = true; traceDirty = true;
  }
  function setCutaway(on: boolean) { cutaway = on; applyGround(settings?.ground ?? "gravel"); updateMarkers(); }

  // ---------- time of day ----------
  function applyTime(time: TimeOfDay) {
    const L = LOOKS[time];
    skyMat.uniforms.top.value.set(L.sky[0]); skyMat.uniforms.mid.value.set(L.sky[1]); skyMat.uniforms.low.value.set(L.sky[2]); skyMat.uniforms.under.value.set(L.sky[3]);
    sun.color.set(L.sun); sun.intensity = L.sunI; sun.position.set(...L.sunPos);
    hemi.color.set(L.hemi[0]); hemi.groundColor.set(L.hemi[1]); hemi.intensity = L.hemi[2];
    scene.environmentIntensity = L.env; renderer.toneMappingExposure = L.exposure;
    rim.intensity = time === "night" ? 0.15 : 0.6;
    for (const m of lampMats) { m.emissive.set("#ffe2b0"); m.emissiveIntensity = L.lamps; }
    for (const m of glassMats) { m.emissive.set("#ffb766"); m.emissiveIntensity = L.lamps * 0.12; }
    for (const f of floods) { f.intensity = 1100 * L.floods; f.visible = L.floods > 0; }
    floorGlow.intensity = 90 * Math.max(L.floods, 0.3 * (time === "day" ? 0 : 1)); crownGlow.intensity = 120 * L.floods;
    applyFog();
    traceDirty = true;
  }
  function applyFog() {
    if (follow.active) { scene.fog = new FogExp2("#1b130d", 0.0055); return; }
    const L = LOOKS[settings?.time ?? "dusk"];
    scene.fog = settings?.fog ? new FogExp2(L.fog, L.fogD * (currentView?.fitWidth ? 0.35 : 1)) : null;
  }

  // ---------- environment ----------
  function applyEnv(hdri: boolean) {
    if (!hdri) { scene.environment = roomEnv; traceDirty = true; return; }
    if (hdrTex) { scene.environment = hdrTex; traceDirty = true; return; }
    if (hdrLoading) return;
    hdrLoading = true;
    new HDRLoader().load("/viewer3d/env/spruit_sunrise_1k.hdr", (tex) => {
      hdrLoading = false; if (disposed) { tex.dispose(); return; }
      tex.mapping = EquirectangularReflectionMapping; hdrTex = tex;
      if (settings?.hdri) { scene.environment = tex; traceDirty = true; }
    }, undefined, () => { hdrLoading = false; });
  }

  // ---------- shadows ----------
  function applyShadows(on: boolean, q: Quality) {
    const size = mobile ? Math.min(QUALITY_PARAMS[q].shadowMap, 1024) : QUALITY_PARAMS[q].shadowMap;
    const changed = renderer.shadowMap.enabled !== on || sun.shadow.mapSize.x !== size;
    renderer.shadowMap.enabled = on; sun.castShadow = on;
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    if (changed) scene.traverse((o) => { const m = (o as Mesh).material; if (m) for (const x of (Array.isArray(m) ? m : [m])) x.needsUpdate = true; });
  }

  // ---------- post effects (lazy) ----------
  function wantEffects(s: ViewerSettings) { return s.ao || s.bloom || s.dof || s.vignette || s.smaa; }
  function syncEffects() {
    if (!settings) return;
    const s = settings, on = wantEffects(s);
    const key = on ? [s.ao, s.bloom, s.dof, s.vignette, s.smaa, quality().aoHalfRes].map(Number).join("") : "";
    if (key === effectsKey || key === effectsLoading) return;
    if (!key) { effects?.dispose(); effects = null; effectsKey = ""; return; }
    effectsLoading = key;
    import("./effects").then(({ createEffects }) => {
      if (disposed || effectsLoading !== key) return;
      effects?.dispose();
      effects = createEffects(renderer, scene, camera, { ao: s.ao, bloom: s.bloom, dof: s.dof, vignette: s.vignette, smaa: s.smaa, aoHalfRes: mobile || quality().aoHalfRes }, width, height);
      effectsKey = key; effectsLoading = "";
    }).catch(() => { effectsLoading = ""; });
  }

  // ---------- path tracing (lazy) ----------
  const ptHidden = () => [sky, flowRoot, markerRoot, ...(contact ? [contact.plane] : [])];
  function syncTracer() {
    if (!settings?.pathTrace) { traceState = "off"; return; }
    if (traceState === "off") traceState = "waiting";
    if (tracer || traceLoading) return;
    traceLoading = true;
    import("./pathTracer").then(({ createPathTracer }) => {
      traceLoading = false; if (disposed) return;
      tracer = createPathTracer(renderer, mobile); traceDirty = true;
    }).catch((err) => { traceLoading = false; traceState = "failed"; console.warn("3D: path tracer failed to load", err); });
  }
  async function prepareTracer() {
    if (!tracer) return;
    traceState = "preparing"; traceDirty = false;
    const hidden = ptHidden(), vis = hidden.map((o) => o.visible); hidden.forEach((o) => { o.visible = false; });
    const L = LOOKS[settings?.time ?? "dusk"], prevBg = scene.background;
    scene.background = tracer.background;
    try { await tracer.prepare(scene, camera, [L.sky[0], L.sky[2]]); traceState = "waiting"; }
    catch (err) { traceState = "failed"; console.warn("3D: path tracer could not start", err); }
    finally { scene.background = prevBg; hidden.forEach((o, i) => { o.visible = vis[i]; }); }
  }
  const targetSamples = mobile ? 48 : 240;
  function traceFrame(): boolean {
    if (!settings?.pathTrace || !tracer || traceState === "failed" || traceState === "preparing") return false;
    if (tween || follow.playing || performance.now() - lastMove < 450) return false;
    if (traceDirty) { void prepareTracer(); return false; }
    const hidden = ptHidden(), vis = hidden.map((o) => o.visible), prevBg = scene.background;
    hidden.forEach((o) => { o.visible = false; }); scene.background = tracer.background;
    if (traceState === "waiting") { tracer.updateCamera(); traceState = "tracing"; }
    if (tracer.samples < targetSamples) tracer.renderSample(); else { traceState = "done"; tracer.renderSample(); }
    scene.background = prevBg; hidden.forEach((o, i) => { o.visible = vis[i]; });
    return true;
  }

  // ---------- follow the hole ----------
  const sideV = new Vector3(...(model.downhole?.side ?? [0, 0, 1])).normalize(), up = new Vector3(0, 1, 0);
  function followPose(md: number) {
    const { point, tangent } = atDepth(hole!, md);
    const ahead = atDepth(hole!, Math.min(hole!.length, md + 18)).point;
    // Ride beside the hole, a little behind and above, so the path ahead and the annulus flow stay in view.
    const pos = point.clone().addScaledVector(sideV, model.downhole?.distance ?? 40).addScaledVector(up, 6).addScaledVector(tangent, -18);
    return { pos, look: ahead, point };
  }
  function startFollow() {
    if (!hole || !loaded) return;
    follow.active = true; follow.playing = true; follow.md = Math.min(follow.md, hole.length - 1);
    if (follow.md >= hole.length - 2) follow.md = 0;
    controls.enabled = false; tween = null; setCutaway(true); applyFov(); applyFog(); for (const o of followHide) o.visible = false;
    const { pos, look } = followPose(follow.md);
    camera.position.lerp(pos, 0.0); follow.look.copy(controls.target);
    tween = { from: camera.position.clone(), to: pos, tFrom: controls.target.clone(), tTo: look, start: performance.now(), dur: 1600, arc: 20 };
    travelLight.intensity = 900; travelFill.intensity = 300; markMoved(); updateMarkers();
  }
  function endFollow() {
    follow.active = false; follow.playing = false; controls.enabled = true; for (const o of followHide) o.visible = true;
    travelLight.intensity = 0; travelFill.intensity = 0; applyFog(); updateMarkers(); applyFov();
  }
  function stopFollow() { endFollow(); const dh = model.views.find((v) => v.cutaway); if (dh) setView(dh.camera); }
  function buildMarkers() {
    if (!hole || !model.downhole) return;
    const every = model.downhole.markerEvery, ringGeo = new TorusGeometry(3.2, 0.28, 8, 32), ringMat = new MeshBasicMaterial({ color: "#7ef0ff", transparent: true, opacity: 0.85, fog: false });
    const q = new Quaternion(), zAxis = new Vector3(0, 0, 1);
    for (let md = every; md < hole.length; md += every) {
      const { point, tangent } = atDepth(hole, md);
      const ring = new Mesh(ringGeo, ringMat); ring.position.copy(point); ring.quaternion.copy(q.setFromUnitVectors(zAxis, tangent));
      const el = document.createElement("div"); el.className = "v3d-depth"; el.textContent = md + " m";
      const tag = new CSS2DObject(el); tag.position.copy(point).addScaledVector(up, 9);
      markerRoot.add(ring, tag);
    }
  }
  function updateMarkers() { markerRoot.visible = Boolean(settings?.markers) && (follow.active || cutaway); }

  // ---------- flow, labels, model ----------
  function buildFlow(paths: MetaPath[]) {
    for (const path of [...paths].sort((a, b) => a.flow_order - b.flow_order)) {
      const back = path.line_kind === "return";
      for (const seg of splitAtGround(path.points_yup)) {
        const curve = polylineCurve(seg.pts); if (!curve.curves.length) continue;
        const len = curve.getLength(), radius = seg.under ? (back ? 1.9 : 0.85) : (back ? 0.24 : 0.22);
        const geo = new TubeGeometry(curve, Math.min(600, Math.max(8, Math.round(len / (seg.under ? 4 : 0.35)))), radius, mobile ? 8 : 12, false);
        const mat = new ShaderMaterial({
          vertexShader: flowVertex, fragmentShader: flowFragment, transparent: true, depthWrite: false, blending: seg.under && !back ? AdditiveBlending : NormalBlending, side: DoubleSide,
          uniforms: { uTime: { value: 0 }, uLen: { value: len }, uSpacing: { value: seg.under ? 16 : 1.4 }, uSpeed: { value: seg.under ? 22 : 2.2 }, uColor: { value: (back ? RETURN : SUPPLY).clone() }, uOpacity: { value: seg.under && back ? 0.5 : 0.95 } },
        });
        const tube = new Mesh(geo, mat); tube.renderOrder = back ? 2 : 3; tube.name = path.name;
        flowMats.push(mat); flowRoot.add(tube);
      }
    }
  }
  function buildLabels(list: MetaLabel[]) {
    const below = model.undergroundBelow ?? -Infinity;
    for (const l of list) {
      const el = document.createElement("div"), under = l.pos_yup[1] < below;
      el.className = under ? "v3d-label is-under" : "v3d-label"; el.textContent = l.text;
      const obj = new CSS2DObject(el); obj.position.set(...l.pos_yup);
      labelRoot.add(obj); labelItems.push({ obj, under, width: l.text.length * (mobile ? 5.6 : 6.4) + 18 });
    }
  }
  function prepareModel(root: Object3D) {
    const g = model.ground, lampPts: Vector3[] = [];
    root.traverse((o) => {
      if (g?.hide.includes(o.name)) groundHide.push(o);
      if (model.downhole?.hideWhileFollowing?.includes(o.name)) followHide.push(o);
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const isGround = Boolean(g && [...g.outer, ...g.pad, ...g.mats].includes(o.name));
      mesh.castShadow = !isGround && !/Earth_Section|Rock_Layer/.test(o.name); mesh.receiveShadow = true;
      if (g?.outer.includes(o.name)) { outer.push(mesh); planarUV(mesh, 6); mesh.position.y -= 0.06; }
      if (g?.pad.includes(o.name)) { pad.push(mesh); planarUV(mesh, 3); }
      if (g?.mats.includes(o.name)) { mats.push(mesh); planarUV(mesh, 2.4); }
      if (isGround) originalMats.set(mesh, mesh.material);
      for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]) {
        const std = m as MeshStandardMaterial;
        if (!std.isMeshStandardMaterial) continue;
        if (/Lamp/i.test(o.name)) { lampMats.push(std); }
        else if (/Glass|Window/i.test(o.name)) glassMats.push(std);
      }
      if (/Light_Tower_Lamps/.test(o.name)) {
        const pos = mesh.geometry.getAttribute("position");
        for (let i = 0; i < pos.count; i += 3) lampPts.push(new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(mesh.matrixWorld));
      }
    });
    // One floodlight per light tower (lamp vertices grouped on a 6 m grid), aimed at the rig.
    const groups = new Map<string, { sum: Vector3; n: number }>();
    for (const p of lampPts) { const k = Math.round(p.x / 6) + ":" + Math.round(p.z / 6); const gg = groups.get(k) ?? { sum: new Vector3(), n: 0 }; gg.sum.add(p); gg.n++; groups.set(k, gg); }
    const centres = [...groups.values()].map((gg) => gg.sum.divideScalar(gg.n)).filter((c, i, all) => all.findIndex((d) => d.distanceTo(c) < 8) === i).slice(0, mobile ? 2 : 4);
    for (const c of centres) {
      const spot = new SpotLight("#ffe6c0", 0, 140, 0.75, 0.65, 1.5); spot.position.copy(c).add(new Vector3(0, 0.5, 0)); spot.target.position.set(c.x * 0.15, 0, c.z * 0.15);
      scene.add(spot, spot.target); floods.push(spot);
    }
  }

  async function load() {
    try {
      if (model.meta) { const res = await fetch(model.meta); if (!res.ok) throw new Error("meta " + res.status); meta = await res.json() as ModelMeta; }
      const draco = new DRACOLoader(); draco.setDecoderPath("/viewer3d/draco/"); draco.setDecoderConfig({ type: "wasm" });
      const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
      const gltf = await loader.loadAsync(model.glb, (e) => { if (e.total) opts.onProgress?.(Math.round((e.loaded / e.total) * 100)); });
      draco.dispose();
      if (disposed) return;
      modelRoot.add(gltf.scene); gltf.scene.updateMatrixWorld(true); prepareModel(gltf.scene);
      if (gltf.animations.length) { mixer = new AnimationMixer(gltf.scene); for (const clip of gltf.animations) mixer.clipAction(clip).play(); }
      if (meta.paths) buildFlow(meta.paths);
      if (meta.labels) buildLabels(meta.labels);
      const dhPath = model.downhole && meta.paths?.find((p) => p.name === model.downhole!.path);
      if (dhPath) { hole = buildHolePath(dhPath.points_yup, model.downhole!.holeLength); buildMarkers(); }
      if (model.ground) { contact = new ContactShadows(model.ground.contact, quality().contactRes); scene.add(contact.plane); }
      if (!meta.cameras?.length) { const box = new Box3().setFromObject(gltf.scene); controls.target.copy(box.getCenter(new Vector3())); }
      loaded = true;
      if (settings) { const s = settings; applied = {}; apply(s); }
      setView(currentView?.camera ?? model.views[0]?.camera ?? "", false);
      renderer.compile(scene, camera);
      renderOnce(0);
      fpsWin.warmUntil = performance.now() + 4000;
      opts.onReady?.();
    } catch (err) {
      if (!disposed) opts.onError?.(err instanceof Error ? err.message : String(err));
    }
  }

  // ---------- settings ----------
  function apply(s: ViewerSettings) {
    const prev = applied; settings = s; applied = { ...s };
    const changed = (k: keyof ViewerSettings) => prev[k] !== s[k];
    if (changed("quality")) { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY_PARAMS[s.quality].pixelRatio, mobile ? 1.5 : 2)); if (loaded) resize(width, height); }
    if (changed("time") || changed("fog")) applyTime(s.time);
    if (changed("hdri")) applyEnv(s.hdri);
    if (changed("shadows") || changed("quality")) applyShadows(s.shadows, s.quality);
    if (changed("ground") || changed("contact")) applyGround(s.ground);
    if (changed("flow")) flowRoot.visible = s.flow;
    if (changed("markers")) updateMarkers();
    if (changed("quality") && contact && model.ground) { scene.remove(contact.plane); contact.dispose(); contact = new ContactShadows(model.ground.contact, QUALITY_PARAMS[s.quality].contactRes); scene.add(contact.plane); applyGround(s.ground); }
    syncEffects(); syncTracer();
    if (changed("pathTrace") || changed("time") || changed("hdri") || changed("ground")) { traceDirty = true; markMoved(); }
    fpsWin.slow = 0; fpsWin.warmUntil = performance.now() + 3000;
    if (loaded && !running) renderOnce(0);
  }

  // ---------- frame ----------
  function renderOnce(dt: number) {
    if (contact && contactDirty && contact.plane.visible) { contact.update(renderer, scene, [...groundHide, ...outer, ...pad, ...mats, flowRoot, markerRoot, sky, labelRoot]); contactDirty = false; }
    if (!traceFrame()) {
      if (effects) { effects.setFocus(follow.active ? follow.look : controls.target); effects.render(dt); }
      else renderer.render(scene, camera);
    }
    labels.render(scene, camera);
  }

  let statusAt = 0;
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime, now = performance.now();
    if (tween) {
      const k = Math.min(1, (now - tween.start) / tween.dur), e = ease(k);
      camera.position.lerpVectors(tween.from, tween.to, e).addScaledVector(up, Math.sin(Math.PI * e) * tween.arc);
      controls.target.lerpVectors(tween.tFrom, tween.tTo, e);
      if (follow.active) { follow.look.copy(controls.target); camera.lookAt(controls.target); }
      if (k >= 1) tween = null;
      markMoved();
    }
    if (follow.active && hole && !tween) {
      if (follow.playing) { follow.md = Math.min(hole.length, follow.md + follow.speed * dt); if (follow.md >= hole.length) follow.playing = false; markMoved(); }
      const { pos, look, point } = followPose(follow.md), k = 1 - Math.exp(-dt * 3.2);
      camera.position.lerp(pos, k); follow.look.lerp(look, k); camera.lookAt(follow.look); controls.target.copy(follow.look);
      travelLight.position.copy(point).addScaledVector(sideV, (model.downhole?.distance ?? 40) * 0.6).addScaledVector(up, 6);
      travelFill.position.copy(follow.look).addScaledVector(sideV, 6);
    } else if (!tween) controls.update();
    const tracing = settings?.pathTrace && (traceState === "tracing" || traceState === "done");
    if (!tracing) { mixer?.update(dt); for (const m of flowMats) m.uniforms.uTime.value = t; }
    updateNear();
    updateLabelVisibility();
    renderOnce(dt);
    // Frame-rate watch for auto quality (not while path tracing, which is meant to be slow).
    fpsWin.frames++;
    if (now - fpsWin.start >= 2000) {
      fpsWin.fps = (fpsWin.frames * 1000) / (now - fpsWin.start); fpsWin.frames = 0; fpsWin.start = now;
      if (settings?.autoQuality && !settings.pathTrace && now > fpsWin.warmUntil && fpsWin.fps < 40) {
        if (++fpsWin.slow >= 2) { const i = QUALITIES.indexOf(settings.quality); if (i > 0) opts.onSlow?.(QUALITIES[i - 1]); fpsWin.slow = 0; fpsWin.warmUntil = now + 4000; }
      } else fpsWin.slow = 0;
    }
    if (now - statusAt > 200) { statusAt = now; emitStatus(); }
  }
  function emitStatus() {
    const pct = tracer && traceState !== "off" ? Math.min(100, Math.round((tracer.samples / targetSamples) * 100)) : 0;
    const tvd = hole ? Math.max(0, hole.surfaceY - atDepth(hole, follow.md).point.y) : 0;
    opts.onStatus?.({ fps: Math.round(fpsWin.fps), trace: { state: settings?.pathTrace ? traceState : "off", pct }, follow: { active: follow.active, playing: follow.playing, md: follow.md, tvd, length: hole?.length ?? 0 } });
  }

  function resize(w: number, h: number) {
    width = Math.max(1, w); height = Math.max(1, h);
    renderer.setSize(width, height, false); labels.setSize(width, height); effects?.setSize(width, height); applyFov();
    traceDirty = traceDirty || traceState !== "off"; markMoved();
    if (loaded && !running) renderOnce(0);
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
  load();

  return {
    apply, setView, resize,
    resetView() { const v = model.views[0]; if (v) setView(v.camera); },
    startFollow, stopFollow,
    setFollowPlaying(on) { if (!follow.active) { if (on) startFollow(); return; } if (on && hole && follow.md >= hole.length - 1) follow.md = 0; follow.playing = on; emitStatus(); },
    setFollowDepth(md) { if (!hole) return; if (!follow.active) startFollow(); follow.playing = false; follow.md = Math.max(0, Math.min(hole.length, md)); markMoved(); emitStatus(); },
    start() { if (running || disposed) return; running = true; clock.getDelta(); fpsWin.start = performance.now(); fpsWin.frames = 0; fpsWin.warmUntil = performance.now() + 3000; renderer.setAnimationLoop(frame); },
    stop() { running = false; renderer.setAnimationLoop(null); },
    dispose() {
      disposed = true; running = false; renderer.setAnimationLoop(null); controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onDown); renderer.domElement.removeEventListener("pointerup", onUp);
      effects?.dispose(); tracer?.dispose(); contact?.dispose();
      scene.traverse((o) => {
        const mesh = o as Mesh; if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]) {
          for (const v of Object.values(m)) if (v instanceof Texture) v.dispose();
          m.dispose();
        }
      });
      for (const m of groundMats.values()) { m.map?.dispose(); m.normalMap?.dispose(); m.roughnessMap?.dispose(); m.dispose(); }
      hdrTex?.dispose(); roomEnv.dispose(); pmrem.dispose(); renderer.dispose();
      labels.domElement.remove();
    },
  };
}
