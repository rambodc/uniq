import {
  AgXToneMapping, AdditiveBlending, AnimationMixer, BackSide, Box3, BufferAttribute, Clock, Color, CurvePath, DirectionalLight, DoubleSide,
  EquirectangularReflectionMapping, FogExp2, FrontSide, HemisphereLight, LineCurve3, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending,
  Object3D, PMREMGenerator, PerspectiveCamera, PointLight, Raycaster, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, Sphere, SphereGeometry, SpotLight,
  Texture, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3, VSMShadowMap, WebGLRenderer, Quaternion,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { ModelView, Vec3, ViewerModel } from "./models";
import { QUALITY_PARAMS, type GroundStyle, type Quality, type TimeOfDay, type ViewerSettings } from "./settings";
import { ContactShadows } from "./contactShadows";
import { atDepth, buildHolePath, type HolePath } from "./hole";
import type { Effects } from "./effects";
import type { PathTracer } from "./pathTracer";
import { createCameraDirector } from "./cameraDirector";
import { createWalkController, type WalkSpawnId } from "./walkController";
import { createSatellitePad, type SatellitePadMesh } from "./satelliteGround";
import { resolveEquipmentInfo, type EquipmentInfo } from "./rigEducation";
import { buildChemicalYard } from "./chemicalYard";
import { buildSolidsControl, type SolidsControlSystem } from "./solidsControl";
import { buildPowerUtilityArea } from "./powerUtility";
import type { TeachingCardData } from "./TeachingCard";
import { createDownholeSequence, type SequenceCameraPreset, type SequenceStatus } from "./downholeSequence";
import { createFormationWall, type FormationWall } from "./formationWall";

interface MetaPath { name: string; flow_order: number; branch: string | null; line_kind: "supply" | "return" | string; points_yup: Vec3[] }
interface MetaLabel { name: string; text: string; pos_yup: Vec3 }
interface MetaCamera { name: string; pos_yup: Vec3; lens: number }
export interface FocusItem { name: string; label: string; pos_yup: Vec3; objects: string[]; radius: number; /** Optional camera offset direction from the target (e.g. to view an area from its open front). */ view_dir_yup?: Vec3 }
interface MetaCone { node: string; origin_yup: Vec3; axis_yup: Vec3 }
interface MetaBit { node: string; pos_yup: Vec3; axis_yup: Vec3; parts: string[]; gauge_r: number; cones?: MetaCone[] }
/** Downhole sizes from the model's meta (metres in model space, real diameters x scale). */
export interface MetaDownhole {
  scale: number;
  surface: { hole_d_mm: number; hole_r: number; casing: string; casing_od_r: number; casing_id_r: number; shoe_y: number };
  intermediate: { hole_d_mm: number; hole_r: number; casing: string; casing_od_r: number; casing_id_r: number; shoe_y: number };
  main_hole: { hole_d_mm: number; hole_r: number; from_y: number };
  drill_pipe: { size: string; od_r: number; id_r: number };
  bha: { size: string; od_r: number };
  bit: { size: string; gauge_r: number };
  flow: { down_path: string; down_max_r: number; up_path: string; annulus_inner_r: number; annulus_outer_r: { main_hole: number; inside_intermediate_casing: number; inside_surface_casing: number } };
}
interface ModelMeta { paths?: MetaPath[]; labels?: MetaLabel[]; cameras?: MetaCamera[]; focus?: FocusItem[]; bit?: MetaBit; downhole?: MetaDownhole }

export type TraceState = "off" | "waiting" | "preparing" | "tracing" | "done" | "failed";
export interface EngineStatus {
  fps: number;
  trace: { state: TraceState; pct: number };
  follow: { active: boolean; playing: boolean; md: number; tvd: number; length: number };
  /** The camera is slowly circling its target. */
  orbit: boolean;
  /** The camera or its target is below ground (ground is cut away). */
  under: boolean;
  /** Depth of the camera target below the surface (metres, 0 above ground). */
  depth: number;
  walk: boolean;
  /** Worker elevation in metres while walking (0 on lease, ~9 on rig floor). */
  walkY: number;
  /** 6-stage drilling & casing sequence status. */
  seq: SequenceStatus;
}

export interface ModelScene {
  apply(settings: ViewerSettings): void;
  setView(camera: string, animate?: boolean): void;
  resetView(): void;
  startFollow(): void;
  stopFollow(): void;
  setFollowPlaying(on: boolean): void;
  setFollowDepth(md: number): void;
  /** Ease the camera to a focus item (meta FOCUS_*), then orbit it slowly. */
  focusOn(name: string): void;
  /** Slow 360 degree orbit: around the whole rig when wholeRig is set. */
  setOrbit(on: boolean, wholeRig?: boolean): void;
  flyToBit(): void;
  /** Focus items and downhole sizes from the model's meta (empty until ready). */
  info(): { focus: FocusItem[]; downhole?: MetaDownhole; bit: boolean };
  enterWalk(spawn?: WalkSpawnId): void;
  exitWalk(): void;
  walkJumpTo(spawn: WalkSpawnId): void;
  setWalkTouchMove(x: number, z: number): void;
  walkHop(): void;
  setWalkSprint(on: boolean): void;
  setSatellitePad(lat: number, lon: number): Promise<void>;
  landOnSatellitePad(): void;
  clearSatellitePad(): void;
  clearTeachingCard(): void;
  setSeqActive(on: boolean): void;
  setSeqPlaying(on: boolean): void;
  setSeqSpeed(speed: number): void;
  setSeqHalfPipe(on: boolean): void;
  setSeqProgress(p: number): void;
  jumpToSeqStage(stageIndex: number): void;
  setSeqCamera(preset: SequenceCameraPreset): void;
  setPaused(paused: boolean): void;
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
  /** Floating 3D-anchored glass teaching card projected to stage pixels. */
  onTeachingCard?: (card: TeachingCardData | null) => void;
  /** Google Earth pull-out: user zoomed out past the overview cap on a Map-opened well. */
  onZoomOutToMap?: () => void;
}

const SUPPLY = new Color("#3aa8ff"), RETURN = new Color("#ff8a2a");

interface TimeLook { sky: [string, string, string, string]; sun: string; sunI: number; sunPos: Vec3; hemi: [string, string, number]; env: number; exposure: number; fog: string; fogD: number; lamps: number; floods: number }
const LOOKS: Record<TimeOfDay, TimeLook> = {
  day: { sky: ["#2b67b8", "#88b3e0", "#c9dae8", "#4d5646"], sun: "#fff3e0", sunI: 3.4, sunPos: [-70, 130, 60], hemi: ["#cfe0ff", "#6a5a44", 0.75], env: 0.7, exposure: 0.95, fog: "#c9dae8", fogD: 0.0024, lamps: 0, floods: 0 },
  golden: { sky: ["#315085", "#c8966b", "#e3ac7c", "#3a2e22"], sun: "#ffb067", sunI: 2.9, sunPos: [-130, 34, 70], hemi: ["#a6b4e0", "#4a3526", 0.5], env: 0.45, exposure: 0.95, fog: "#e3ac7c", fogD: 0.0026, lamps: 0.5, floods: 0 },
  dusk: { sky: ["#0b1532", "#3a2f5b", "#9b6b6c", "#1a141c"], sun: "#ff9a5c", sunI: 1.7, sunPos: [-140, 15, 70], hemi: ["#8d9ae6", "#4a3a30", 0.7], env: 0.28, exposure: 0.95, fog: "#9b6b6c", fogD: 0.0025, lamps: 3, floods: 0.25 },
  night: { sky: ["#02040c", "#080e20", "#161f38", "#07090f"], sun: "#9db4ff", sunI: 0.4, sunPos: [80, 90, -60], hemi: ["#3a4a7a", "#1a1612", 0.3], env: 0.08, exposure: 1.1, fog: "#161f38", fogD: 0.0027, lamps: 9, floods: 1 },
};

const flowVertex = "varying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }";
const flowFragment = "uniform float uTime; uniform float uLen; uniform float uSpacing; uniform float uSpeed; uniform vec3 uColor; uniform float uOpacity;\nvarying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){\n  float s = fract((vUv.x * uLen - uTime * uSpeed) / uSpacing);\n  float dash = smoothstep(0.0, 0.18, s) * (1.0 - smoothstep(0.42, 0.62, s));\n  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);\n  vec3 col = uColor * (0.35 + 1.6 * dash + 0.5 * rim);\n  gl_FragColor = vec4(col, uOpacity * (0.55 + 0.45 * dash));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";
const dhFlowFragment = "uniform float uTime; uniform float uLen; uniform float uSpacing; uniform float uSpeed; uniform vec3 uColor; uniform float uOpacity; uniform float uBase; uniform float uStreaks; uniform float uPhase;\nvarying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){\n  float s = fract((vUv.x * uLen - uTime * uSpeed) / uSpacing + uPhase);\n  float dash = smoothstep(0.0, 0.12, s) * (1.0 - smoothstep(0.38, 0.6, s));\n  float a = fract(vUv.y * uStreaks + uPhase);\n  float streak = smoothstep(0.0, 0.1, a) * (1.0 - smoothstep(0.3, 0.45, a));\n  float k = dash * streak;\n  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);\n  vec3 col = uColor * (0.55 + 1.5 * k + 0.35 * rim);\n  gl_FragColor = vec4(col, uOpacity * (uBase + (1.0 - uBase) * k));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";
const skyFragment = "uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 under; varying vec3 vP;\nvoid main(){ float h = vP.y; vec3 skyC = mix(mix(low, mid, smoothstep(-0.02, 0.22, h)), top, smoothstep(0.16, 0.78, h)); vec3 c = h >= -0.02 ? skyC : mix(low, under, smoothstep(0.02, 0.22, -h)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";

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

/** Splits points where they cross height y; each piece knows whether it lies below y. */
function splitAtY(pts: Vector3[], y: number): { pts: Vector3[]; below: boolean }[] {
  const out: { pts: Vector3[]; below: boolean }[] = [];
  let cur: Vector3[] = [], below = pts[0].y < y;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], isBelow = p.y < y;
    if (i > 0 && isBelow !== below) { const x = pts[i - 1].clone().lerp(p, (y - pts[i - 1].y) / (p.y - pts[i - 1].y)); cur.push(x); out.push({ pts: cur, below }); cur = [x.clone()]; below = isBelow; }
    cur.push(p);
  }
  out.push({ pts: cur, below });
  return out.filter((q) => q.pts.length > 1);
}

function polylineCurve(pts: Vector3[]) {
  const path = new CurvePath<Vector3>();
  for (let i = 1; i < pts.length; i++) if (pts[i].distanceToSquared(pts[i - 1]) > 1e-6) path.add(new LineCurve3(pts[i - 1], pts[i]));
  return path;
}


/** Full-page viewer for one model: lighting by time of day, soft shadows, optional post effects and path tracing, camera moves, follow the hole. */
export function createModelScene(canvas: HTMLCanvasElement, labelHost: HTMLElement, model: ViewerModel, opts: SceneOptions): ModelScene {
  const { mobile } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = AgXToneMapping; renderer.outputColorSpace = SRGBColorSpace;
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
  const SURFACE_MAX_DIST = 150;
  controls.maxDistance = SURFACE_MAX_DIST; controls.minDistance = 1; controls.screenSpacePanning = true;
  let activeCard: { info: EquipmentInfo; worldPos: Vector3; selectionSeq: number } | null = null;
  let cardSelectionSeq = 0;
  let lastCardKey = "";
  const cardNdc = new Vector3();
  function setActiveCard(next: { info: EquipmentInfo; worldPos: Vector3 } | null) {
    activeCard = next ? { ...next, selectionSeq: ++cardSelectionSeq } : null;
    if (!next) {
      if (lastCardKey !== "") { lastCardKey = ""; opts.onTeachingCard?.(null); }
      return;
    }
    lastCardKey = "";
    syncTeachingCard();
  }
  function syncTeachingCard() {
    if (!activeCard || walk.active || follow.active) {
      if (lastCardKey !== "") { lastCardKey = ""; opts.onTeachingCard?.(null); }
      return;
    }
    cardNdc.copy(activeCard.worldPos).project(camera);
    const visible = cardNdc.z >= -1 && cardNdc.z <= 1;
    const x = Math.round(((cardNdc.x + 1) * width) / 2);
    const y = Math.round(((1 - cardNdc.y) * height) / 2);
    const key = activeCard.selectionSeq + ":" + activeCard.info.title + ":" + x + ":" + y + ":" + (visible ? 1 : 0);
    if (key === lastCardKey) return;
    lastCardKey = key;
    opts.onTeachingCard?.({ info: activeCard.info, selectionSeq: activeCard.selectionSeq, anchorX: x, anchorY: y, stageW: width, stageH: height, visible });
  }
  // Google Earth pull-out: when viewing a Map-opened well, zooming out past the overview cap returns smoothly to MapLibre.
  let zoomOutAcc = 0, zoomOutReset = 0, zoomOutFiredAt = 0;
  const onWheel = (e: WheelEvent) => {
    if (!satPad || walk.active || follow.active || under || cutaway) return;
    const now = performance.now();
    if (now - zoomOutFiredAt < 1800) return;
    if (e.deltaY <= 0) { zoomOutAcc = 0; return; }
    const dist = camera.position.distanceTo(controls.target);
    if (dist >= SURFACE_MAX_DIST - 22) {
      if (now > zoomOutReset) zoomOutAcc = 0;
      zoomOutAcc += Math.min(e.deltaY, 160);
      zoomOutReset = now + 700;
      if (zoomOutAcc >= 180) {
        zoomOutAcc = 0;
        zoomOutFiredAt = now;
        setActiveCard(null);
        opts.onZoomOutToMap?.();
      }
    }
  };
  renderer.domElement.addEventListener("wheel", onWheel, { passive: true });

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
  const travelLight = new PointLight("#ffffff", 0, 110, 1.4), travelFill = new PointLight("#c8dcff", 0, 70, 1.6);
  scene.add(travelLight, travelFill);
  const director = createCameraDirector(camera, controls, { onMove: () => markMoved(), onOrbitChange: () => emitStatus(), canElevate: () => loaded && !follow.active && !walk.active, minY: -330, maxY: 700 });
  const detachKeys = director.attachKeys();
  let under = false;
  const bitSpin: { node: Object3D; axis: Vector3; rate: number }[] = [], pipeMats: MeshStandardMaterial[] = [], slabBoxes: Box3[] = [];
  const holeMats: { mat: MeshStandardMaterial; base: number; casing: boolean }[] = [];
  let satPad: SatellitePadMesh | null = null;
  let satPadReq = 0;
  const walk = createWalkController(camera, renderer.domElement, modelRoot, {
    onMove: () => markMoved(),
    onExit: () => { controls.enabled = true; applyFov(); emitStatus(); },
  });
  scene.add(walk.root);
  const seq = createDownholeSequence();
  modelRoot.add(seq.root);
  let seqFollowCam = false;
  // Vertical formation cross-section wall behind the wellbore; only shown in Downhole / cutaway views.
  let formationWall: FormationWall | null = null;
  let solidsControl: SolidsControlSystem | null = null;
  const oldFormations: Object3D[] = [];
  /** Close follow-the-bit framing: sits off to the +Z side, a little behind the bit, so the slim BHA and bit read clearly. */
  function seqFollowPose(focus: Vector3, tangent: Vector3) {
    // Framed for the Explore-sized (x20) hole/BHA: far enough back to show the bit, BHA and the drill-pipe joint.
    return focus.clone().addScaledVector(tangent, -16).add(new Vector3(0, 5, 48));
  }
  let paused = false;
  const fpsWin = { frames: 0, start: performance.now(), fps: 60 };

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

  /** Eased, gently arcing camera move (see cameraDirector). */
  function flyTo(pos: Vector3, target: Vector3, animate = true, orbit = false) { director.flyTo(pos, target, { animate: animate && running, orbit }); }

  function setView(name: string, animate = true) {
    const view = model.views.find((v) => v.camera === name) ?? model.views[0];
    if (walk.active) walk.exit();
    if (follow.active) endFollow();
    setActiveCard(null);
    currentView = view;
    if (!loaded) return;
    const { pos, target } = viewPose(view);
    applyFov();
    setCutaway(Boolean(view.cutaway));
    flyTo(pos, target, animate);
  }

  // ---------- focus: click a part or pick a focus item, ease in, then orbit ----------
  const ray = new Raycaster(), ndcV = new Vector2();
  let down: { x: number; y: number; t: number } | null = null;
  const isShown = (o: Object3D | null): boolean => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const notPickable = /Prairie|Lease_Pad|Rig_Mats|Earth_Section|Rock_Layer|Wellbore|Hole_|Casing_/;
  /** Camera pose that looks at the target from a distance, keeping the current heading and a pleasant downward angle. */
  function poseAround(target: Vector3, dist: number, fromCentre = false) {
    const d = fromCentre && Math.hypot(target.x, target.z) > 6 ? new Vector3(target.x, 0, target.z) : camera.position.clone().sub(target); d.y = 0;
    if (d.lengthSq() < 1e-4) d.set(1, 0, 1);
    d.normalize();
    const el = 26 * Math.PI / 180;
    return target.clone().add(new Vector3(d.x * Math.cos(el), Math.sin(el), d.z * Math.cos(el)).multiplyScalar(dist));
  }
  const nonEquipmentRe = /Prairie|Lease_Pad|Lease_Road|Earth_Section|Rock_Layer|Sky|Satellite_WellPad|Rig_Mats|Worker/i;
  function focusOn(name: string) {
    const item = meta.focus?.find((f) => f.name === name);
    if (!item || !loaded) return;
    if (walk.active) walk.exit();
    if (follow.active) endFollow();
    const target = new Vector3(...item.pos_yup), below = target.y < -2;
    const dist = Math.min(110, Math.max(8, item.radius * (item.radius > 15 ? 1.85 : 2.35)));
    // Underground parts: look across the hole from the open side, a little above, so the bit and BHA read clearly.
    const pos = below ? target.clone().add(new Vector3(-0.45, 0.42, 1).normalize().multiplyScalar(item.radius * 2.5))
      : item.view_dir_yup ? target.clone().add(new Vector3(...item.view_dir_yup).normalize().multiplyScalar(dist)) : poseAround(target, dist, true);
    flyTo(pos, target, true, true);
    setActiveCard({ info: resolveEquipmentInfo(item.label, item.name), worldPos: target.clone() });
  }
  function focusAt(clientX: number, clientY: number) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndcV.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndcV, camera);
    const hits = ray.intersectObject(modelRoot, true);
    const hit = hits.find((h) => {
      if (!h.object.visible || !(h.object as Mesh).isMesh || !isShown(h.object)) return false;
      if (nonEquipmentRe.test(h.object.name) || notPickable.test(h.object.name)) return false;
      const rawMat = (h.object as Mesh).material; const mat = Array.isArray(rawMat) ? rawMat[0] : rawMat;
      if (mat && "opacity" in mat && (mat as MeshStandardMaterial).transparent && (mat as MeshStandardMaterial).opacity < 0.15) return false;
      return true;
    });
    if (!hit) { setActiveCard(null); return; }
    // Prefer an explicit HD equipment assembly group (userData.pickGroup) so individual solids-control & power items frame cleanly.
    let pickTarget: Object3D | null = null;
    for (let p: Object3D | null = hit.object; p && p !== modelRoot; p = p.parent) {
      if (p.userData?.pickGroup) { pickTarget = p; break; }
    }
    if (!pickTarget) {
      // Otherwise check if the hit belongs to a meta focus group.
      for (let p: Object3D | null = hit.object; p && p !== modelRoot; p = p.parent) {
        const nm = p.name, item = meta.focus?.find((f) => f.objects.includes(nm));
        if (item) { focusOn(item.name); return; }
      }
      pickTarget = hit.object;
    }
    const box = new Box3().setFromObject(pickTarget);
    const sphere = box.getBoundingSphere(new Sphere());
    if (sphere.radius > 75 || sphere.radius < 0.05) { setActiveCard(null); return; }
    const target = sphere.center.clone();
    const dist = Math.min(82, Math.max(4.8, sphere.radius * 2.45));
    const below = target.y < -2;
    const pos = below ? target.clone().add(new Vector3(-0.45, 0.42, 1).normalize().multiplyScalar(dist)) : poseAround(target, dist, true);
    flyTo(pos, target, true, true);
    setActiveCard({ info: resolveEquipmentInfo(pickTarget.name), worldPos: target });
  }
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
  const onUp = (e: PointerEvent) => {
    const d = down; down = null;
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 400) return;
    if (!follow.active && !walk.active) focusAt(e.clientX, e.clientY);
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);
  const markMoved = () => { lastMove = performance.now(); if (traceState === "tracing" || traceState === "done") traceState = "waiting"; };
  controls.addEventListener("start", () => { seqFollowCam = false; markMoved(); });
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
    m = new MeshStandardMaterial({ map: load("color", true), normalMap: load("normal", false), roughnessMap: load("rough", false), roughness: 1, metalness: 0, color: kind === "gravel" ? "#a39b90" : kind === "grass" ? "#d8d2b8" : "#ffffff", polygonOffset: kind === "gravel", polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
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
    const useSat = Boolean(satPad) && !cutaway;
    for (const o of groundHide) {
      // On Map-opened wells, hide ONLY the outer prairie & generic lease road; keep Lease_Pad_Gravel & Rig_Mats cleanly on top of the satellite ground!
      const isOuterOrRoad = outer.includes(o as Mesh) || /Prairie|Lease_Road/i.test(o.name);
      o.visible = !hidden && (!useSat || !isOuterOrRoad);
    }
    if (satPad) satPad.mesh.visible = useSat;
    if (contact) contact.plane.visible = !hidden && Boolean(settings?.contact);
    const set = (list: Mesh[], m: Material | null) => { for (const mesh of list) mesh.material = m ?? originalMats.get(mesh)!; };
    if (style === "gravel") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("gravel", 1)); set(mats, null); }
    if (style === "grass") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("grass", 1)); set(mats, null); }
    if (style === "mats") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("gravel", 1)); set(mats, groundMaterial("mats", 1)); }
    contactDirty = true; traceDirty = true;
  }
  /** Underground: the new vertical strata wall replaces the far Earth_Section bands and the flat horizontal rock slabs. */
  function syncFormations() {
    if (!formationWall) return;
    formationWall.setVisible(cutaway);
    for (const o of oldFormations) o.visible = !cutaway;
  }
  function setCutaway(on: boolean) {
    cutaway = on;
    syncFormations();
    controls.maxDistance = on || under ? 900 : SURFACE_MAX_DIST;
    applyGround(settings?.ground ?? "gravel");
    updateMarkers();
  }

  // ---------- time of day ----------
  /** Below ground: dim sky reflections & switch to cool neutral fill so machined steel BHA collars keep their true colour without brown tint or milky washout. */
  const envFor = (env: number) => (under || follow.active ? Math.min(env, 0.14) : env);
  function syncUnderLight() {
    const L = LOOKS[settings?.time ?? "dusk"];
    const subGround = under || follow.active;
    scene.environmentIntensity = envFor(L.env);
    sun.intensity = subGround ? Math.min(L.sunI, 0.55) : L.sunI;
    if (subGround) {
      hemi.color.set("#d4e2f4"); hemi.groundColor.set("#28303d"); hemi.intensity = 0.65;
    } else {
      hemi.color.set(L.hemi[0]); hemi.groundColor.set(L.hemi[1]); hemi.intensity = L.hemi[2];
    }
  }
  function applyTime(time: TimeOfDay) {
    const L = LOOKS[time];
    skyMat.uniforms.top.value.set(L.sky[0]); skyMat.uniforms.mid.value.set(L.sky[1]); skyMat.uniforms.low.value.set(L.sky[2]); skyMat.uniforms.under.value.set(L.sky[3]);
    sun.color.set(L.sun); sun.position.set(...L.sunPos);
    renderer.toneMappingExposure = L.exposure;
    syncUnderLight();
    rim.intensity = time === "night" ? 0.15 : 0.6;
    for (const m of lampMats) { m.emissive.set("#ffe2b0"); m.emissiveIntensity = L.lamps; }
    for (const m of glassMats) { m.emissive.set("#ffb766"); m.emissiveIntensity = L.lamps * 0.12; }
    for (const f of floods) { f.intensity = 1100 * L.floods; f.visible = L.floods > 0; }
    floorGlow.intensity = 90 * Math.max(L.floods, 0.3 * (time === "day" ? 0 : 1)); crownGlow.intensity = 120 * L.floods;
    applyFog();
    traceDirty = true;
  }
  function applyFog() {
    if (follow.active) { scene.fog = new FogExp2("#161920", 0.0032); return; }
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
  const ptHidden = () => [sky, flowRoot, markerRoot, walk.root, ...(contact ? [contact.plane] : [])];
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
    if (director.busy || director.orbiting || follow.playing || performance.now() - lastMove < 450) return false;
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
    const ahead = atDepth(hole!, Math.min(hole!.length, md + 6)).point;
    // Ride beside the hole, a little behind and above, so the path ahead and the annulus flow stay in view.
    const dist = model.downhole?.distance ?? 40;
    const pos = point.clone().addScaledVector(sideV, dist).addScaledVector(up, dist * 0.1).addScaledVector(tangent, -dist * 0.18);
    return { pos, look: ahead, point };
  }
  function startFollow() {
    if (!hole || !loaded) return;
    if (walk.active) walk.exit();
    follow.active = true; follow.playing = true; follow.md = Math.min(follow.md, hole.length - 1);
    if (follow.md >= hole.length - 2) follow.md = 0;
    controls.enabled = false; director.yieldToUser(); setCutaway(true); applyFov(); applyFog(); for (const o of followHide) o.visible = false;
    const { pos, look } = followPose(follow.md);
    follow.look.copy(controls.target);
    director.flyTo(pos, look, { duration: 1600, arc: 20 });
    travelLight.intensity = 290; travelFill.intensity = 150; syncUnderLight(); markMoved(); updateMarkers();
  }
  function endFollow() {
    follow.active = false; follow.playing = false; controls.enabled = true; for (const o of followHide) o.visible = true; if (cutaway && formationWall) for (const o of oldFormations) o.visible = false;
    travelLight.intensity = 0; travelFill.intensity = 0; under = false; applyFog(); updateMarkers(); applyFov(); syncUnderLight();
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
  function updateMarkers() { markerRoot.visible = Boolean(settings?.markers) && !seq.active && (follow.active || cutaway); }

  // ---------- flow, labels, model ----------
  function flowTube(curve: CurvePath<Vector3>, radius: number, color: Color, o: { speed: number; spacing: number; base: number; opacity: number; streaks: number; phase: number; order: number; name: string }) {
    const len = curve.getLength();
    const geo = new TubeGeometry(curve, Math.min(900, Math.max(8, Math.round(len / 1.5))), radius, mobile ? 12 : 20, false);
    const mat = new ShaderMaterial({
      vertexShader: flowVertex, fragmentShader: dhFlowFragment, transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { uTime: { value: 0 }, uLen: { value: len }, uSpacing: { value: o.spacing }, uSpeed: { value: o.speed }, uColor: { value: color.clone() }, uOpacity: { value: o.opacity }, uBase: { value: o.base }, uStreaks: { value: o.streaks }, uPhase: { value: o.phase } },
    });
    const tube = new Mesh(geo, mat); tube.renderOrder = o.order; tube.name = o.name;
    flowMats.push(mat); flowRoot.add(tube);
  }
  /** Concentric downhole flow from the meta sizes: mud goes down strictly inside the drill pipe bore and comes back up strictly in the annulus (pipe OD to hole or casing ID). */
  function buildConcentricFlow(paths: MetaPath[]) {
    const dh = meta.downhole, f = dh?.flow, down = f && paths.find((p) => p.name === f.down_path);
    if (!dh || !f || !down) return false;
    for (const seg of splitAtGround(down.points_yup)) {
      if (!seg.under) continue;
      const curve = polylineCurve(seg.pts); if (!curve.curves.length) continue;
      flowTube(curve, f.down_max_r * 0.7, SUPPLY, { speed: 18, spacing: 9, base: 0.22, opacity: 0.95, streaks: 3, phase: 0, order: 6, name: "Flow_Down_Bore" });
      for (const piece of splitAtY(seg.pts, dh.intermediate.shoe_y)) {
        const zone = piece.below ? f.annulus_outer_r.main_hole : f.annulus_outer_r.inside_intermediate_casing;
        for (const part of piece.below ? [piece] : splitAtY(piece.pts, dh.surface.shoe_y)) {
          const outerR = piece.below ? zone : (part.below ? f.annulus_outer_r.inside_intermediate_casing : f.annulus_outer_r.inside_surface_casing);
          const inner = f.annulus_inner_r, gap = outerR - inner, c = polylineCurve(part.pts); if (!c.curves.length || gap <= 0) continue;
          flowTube(c, inner + gap * 0.5, RETURN, { speed: -10, spacing: 8, base: 0.0, opacity: 0.88, streaks: 6, phase: 0.25, order: 7, name: "Flow_Up_Annulus" });
        }
      }
    }
    return true;
  }
  function buildFlow(paths: MetaPath[]) {
    const f = meta.downhole?.flow, concentric = new Set(f ? [f.down_path, f.up_path] : []);
    const hasConcentric = buildConcentricFlow(paths);
    for (const path of [...paths].sort((a, b) => a.flow_order - b.flow_order)) {
      const back = path.line_kind === "return";
      for (const seg of splitAtGround(path.points_yup)) {
        if (seg.under && hasConcentric && concentric.has(path.name)) continue;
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
      if (/^(Earth_Section|Rock_Layer)/.test(o.name)) oldFormations.push(o);
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const isGround = Boolean(g && [...g.outer, ...g.pad, ...g.mats].includes(o.name));
      const underground = /Earth_Section|Rock_Layer/.test(o.name);
      mesh.castShadow = !isGround && !underground; mesh.receiveShadow = !underground;
      if (g?.outer.includes(o.name)) { outer.push(mesh); planarUV(mesh, 12); mesh.scale.set(3.0, 1, 3.0); mesh.position.y -= 0.06; mesh.frustumCulled = false; }
      if (g?.pad.includes(o.name)) {
        pad.push(mesh); planarUV(mesh, 3); mesh.renderOrder = 1; mesh.frustumCulled = false;
        for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
      }
      if (g?.mats.includes(o.name)) { mats.push(mesh); planarUV(mesh, 2.4); mesh.renderOrder = 2; mesh.frustumCulled = false; }
      if (isGround) originalMats.set(mesh, mesh.material);
      if (/^(Wellbore_OpenHole|Hole_Surface|Hole_Intermediate|Casing_Surface|Casing_Intermediate)$/.test(o.name) && !Array.isArray(mesh.material) && (mesh.material as MeshStandardMaterial).isMeshStandardMaterial) {
        const own = (mesh.material as MeshStandardMaterial).clone();
        own.depthWrite = false; own.side = FrontSide;
        mesh.material = own;
        holeMats.push({ mat: own, base: own.opacity, casing: /^Casing_/.test(o.name) });
      }
      if (/^DrillString_Wellpath/.test(o.name) && !Array.isArray(mesh.material) && (mesh.material as MeshStandardMaterial).isMeshStandardMaterial) {
        const own = (mesh.material as MeshStandardMaterial).clone(); mesh.material = own; pipeMats.push(own);
      }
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
    for (const o of followHide) slabBoxes.push(new Box3().setFromObject(o).expandByScalar(1));
    if (model.id === "rig" && oldFormations.length) { formationWall = createFormationWall(renderer.capabilities.getMaxAnisotropy()); modelRoot.add(formationWall.root); syncFormations(); }
    seq.bindRig(root);
    // Bit spin: the bit turns about its axis and each cone rolls about its own axis (axes from the meta, converted to each node's local frame).
    const q = new Quaternion();
    const addSpin = (name: string, axis: Vec3, rate: number) => {
      const node = root.getObjectByName(name); if (!node) return;
      const local = new Vector3(...axis).normalize().applyQuaternion(node.getWorldQuaternion(q).invert());
      bitSpin.push({ node, axis: local, rate });
    };
    if (meta.bit) { addSpin(meta.bit.node, meta.bit.axis_yup, 1.2); for (const c of meta.bit.cones ?? []) addSpin(c.node, c.axis_yup, -2.6); }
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
      if (model.id === "rig") {
        buildChemicalYard(gltf.scene);
        solidsControl = buildSolidsControl(gltf.scene);
        buildPowerUtilityArea(gltf.scene);
      }
      if (gltf.animations.length) { mixer = new AnimationMixer(gltf.scene); for (const clip of gltf.animations) mixer.clipAction(clip).play(); }
      if (meta.paths) buildFlow(meta.paths);
      if (meta.labels) buildLabels(meta.labels);
      const dhPath = model.downhole && meta.paths?.find((p) => p.name === model.downhole!.path);
      if (dhPath) { hole = buildHolePath(dhPath.points_yup, model.downhole!.holeLength); buildMarkers(); }
      if (model.ground) { contact = new ContactShadows(model.ground.contact, quality().contactRes); scene.add(contact.plane); }
      if (!meta.cameras?.length) { const box = new Box3().setFromObject(gltf.scene); controls.target.copy(box.getCenter(new Vector3())); }
      loaded = true;
      if ((globalThis as Record<string, unknown>).__UNIQ_PREVIEW__) {
        (globalThis as Record<string, unknown>).__V3D_DEBUG__ = {
          setCamera: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
            director.yieldToUser();
            camera.position.set(px, py, pz);
            controls.target.set(tx, ty, tz);
            controls.update();
            renderOnce(0);
          },
          clickObject: (name: string) => {
            const obj = modelRoot.getObjectByName(name);
            if (!obj) return false;
            const box = new Box3().setFromObject(obj);
            const sphere = box.getBoundingSphere(new Sphere());
            const target = sphere.center.clone();
            const dist = Math.min(82, Math.max(4.8, sphere.radius * 2.45));
            const pos = poseAround(target, dist, true);
            flyTo(pos, target, true, true);
            setActiveCard({ info: resolveEquipmentInfo(obj.name), worldPos: target });
            return true;
          },
          listNames: () => {
            const names: string[] = [];
            modelRoot.traverse((o) => { if (o.userData?.pickGroup) names.push(o.name); });
            return names;
          },
        };
      }
      if (settings) { const s = settings; applied = {}; apply(s); }
      setView(currentView?.camera ?? model.views[0]?.camera ?? "", false);
      renderer.compile(scene, camera);
      renderOnce(0);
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
    if (changed("flow")) flowRoot.visible = s.flow && !seq.active;
    if (changed("markers")) updateMarkers();
    if (changed("quality") && contact && model.ground) { scene.remove(contact.plane); contact.dispose(); contact = new ContactShadows(model.ground.contact, QUALITY_PARAMS[s.quality].contactRes); scene.add(contact.plane); applyGround(s.ground); }
    syncEffects(); syncTracer();
    if (changed("pathTrace") || changed("time") || changed("hdri") || changed("ground")) { traceDirty = true; markMoved(); }
    if (loaded && !running) renderOnce(0);
  }

  // ---------- below ground (arrow keys, bit focus, downhole views) ----------
  const lightOff = new Vector3(-4, 7, 12), fillOff = new Vector3(6, -3, -8);
  let pipeSeeThrough = false;
  function syncUnder() {
    if (walk.active) { setPipe(false); fadeHole(1); return; }
    if (follow.active) { setPipe(Boolean(settings?.flow)); fadeHole(0.22); return; }
    const isUnder = camera.position.y < -0.5 || controls.target.y < -6;
    if (isUnder !== under) { under = isUnder; applyFog(); syncUnderLight(); traceDirty = true; }
    fadeHole(under ? Math.min(1, Math.max(0.1, (camera.position.distanceTo(controls.target) - 8) / 90)) : 1);
    const wantCut = under || Boolean(currentView?.cutaway) || seq.active;
    if (wantCut !== cutaway) setCutaway(wantCut);
    const inSlab = (p: Vector3) => slabBoxes.some((b) => b.containsPoint(p));
    const hideSlabs = seq.active || (under && (inSlab(camera.position) || (inSlab(controls.target) && camera.position.distanceTo(controls.target) < 240)));
    for (const o of followHide) o.visible = !hideSlabs;
    if (cutaway && formationWall) for (const o of oldFormations) o.visible = false;
    if (under) {
      const d = camera.position.distanceTo(controls.target);
      travelLight.intensity = Math.min(900, 160 + d * 6); travelLight.position.copy(controls.target).addScaledVector(lightOff, Math.max(1, d / 14));
      travelFill.intensity = Math.min(300, 60 + d * 2); travelFill.position.copy(controls.target).addScaledVector(fillOff, Math.max(1, d / 14));
    } else if (travelLight.intensity) { travelLight.intensity = 0; travelFill.intensity = 0; }
    setPipe(Boolean(settings?.flow) && under);
  }
  let holeFade = 1;
  function fadeHole(k: number) {
    if (Math.abs(k - holeFade) < 0.02) return;
    holeFade = k;
    for (const h of holeMats) h.mat.opacity = h.base * (h.casing ? Math.min(1, k * 1.35) : k);
  }
  /** While mud flow shows below ground, the drill pipe turns see-through so the flow inside its bore stays visible. */
  function setPipe(on: boolean) {
    if (on === pipeSeeThrough) return;
    pipeSeeThrough = on;
    for (const m of pipeMats) { m.transparent = on; m.opacity = on ? 0.32 : 1; m.depthWrite = !on; m.needsUpdate = true; }
    traceDirty = true;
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
    if (walk.active) {
      walk.update(dt);
    } else {
      if (director.update(dt, now) && follow.active) { follow.look.copy(controls.target); camera.lookAt(controls.target); }
      if (follow.active && hole && !director.busy) {
        if (follow.playing) { follow.md = Math.min(hole.length, follow.md + follow.speed * dt); if (follow.md >= hole.length) follow.playing = false; markMoved(); }
        const { pos, look, point } = followPose(follow.md), k = 1 - Math.exp(-dt * 3.2);
        camera.position.lerp(pos, k); follow.look.lerp(look, k); camera.lookAt(follow.look); controls.target.copy(follow.look);
        travelLight.position.copy(point).addScaledVector(sideV, (model.downhole?.distance ?? 40) * 0.6).addScaledVector(up, 6);
        travelFill.position.copy(follow.look).addScaledVector(sideV, 6);
      } else if (!director.busy) controls.update();
    }
    syncUnder();
    const tracing = settings?.pathTrace && (traceState === "tracing" || traceState === "done");
    if (!tracing) {
      mixer?.update(dt); for (const m of flowMats) m.uniforms.uTime.value = t;
      if (settings?.spin) for (const b of bitSpin) b.node.rotateOnAxis(b.axis, b.rate * dt);
      solidsControl?.update(dt, t, true);
      seq.update(dt, Boolean(settings?.spin), Boolean(settings?.flow));
      if (formationWall) { const [cs, ci, cm] = seq.drilledExtents(); formationWall.setDrilled(cs, ci, cm, seq.active); }
      if (seq.active && markerRoot.visible) markerRoot.visible = false;
      if (seq.active && seqFollowCam && !director.busy && !walk.active) {
        const desiredTarget = new Vector3(...seq.status.focus);
        const desiredPos = seqFollowPose(desiredTarget, new Vector3(...seq.status.tangent));
        const k = 1 - Math.exp(-dt * 4.0);
        camera.position.lerp(desiredPos, k);
        controls.target.lerp(desiredTarget, k);
        controls.update();
      }
    }
    updateNear();
    updateLabelVisibility();
    syncTeachingCard();
    renderOnce(dt);
    // Frame-rate reading for the status display.
    fpsWin.frames++;
    if (now - fpsWin.start >= 2000) {
      fpsWin.fps = (fpsWin.frames * 1000) / (now - fpsWin.start); fpsWin.frames = 0; fpsWin.start = now;
    }
    if (now - statusAt > 200) { statusAt = now; emitStatus(); }
  }
  function emitStatus() {
    const pct = tracer && traceState !== "off" ? Math.min(100, Math.round((tracer.samples / targetSamples) * 100)) : 0;
    const tvd = hole ? Math.max(0, hole.surfaceY - atDepth(hole, follow.md).point.y) : 0;
    opts.onStatus?.({ fps: Math.round(fpsWin.fps), trace: { state: settings?.pathTrace ? traceState : "off", pct }, follow: { active: follow.active, playing: follow.playing, md: follow.md, tvd, length: hole?.length ?? 0 }, orbit: director.orbiting, under, depth: Math.max(0, -controls.target.y), walk: walk.active, walkY: walk.active ? Math.round(walk.root.position.y * 100) / 100 : 0, seq: { ...seq.status } });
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
    startFollow, stopFollow, focusOn,
    setOrbit(on, wholeRig) {
      if (!on || !loaded) { director.setOrbit(false); return; }
      if (walk.active) walk.exit();
      if (follow.active) endFollow();
      if (!wholeRig) { director.setOrbit(true); return; }
      const v = model.views.find((x) => !x.cutaway) ?? model.views[0]; if (!v) return;
      currentView = v; applyFov();
      const { pos, target } = viewPose(v);
      flyTo(pos, target, true, true);
    },
    flyToBit() { const f = meta.focus?.find((x) => meta.bit && x.objects.includes(meta.bit.node)) ?? meta.focus?.find((x) => /bit/i.test(x.name)); if (f) focusOn(f.name); },
    info() { return { focus: meta.focus ?? [], downhole: meta.downhole, bit: Boolean(meta.bit) }; },
    enterWalk(spawn = "lease") {
      if (!loaded) return;
      if (follow.active) endFollow();
      setActiveCard(null);
      director.yieldToUser();
      setCutaway(false);
      controls.enabled = false;
      camera.fov = 58; camera.aspect = width / height; camera.updateProjectionMatrix();
      walk.enter(spawn);
      emitStatus();
    },
    exitWalk() { walk.exit(); },
    walkJumpTo(spawn) { if (walk.active) walk.jumpTo(spawn); },
    setWalkTouchMove(x, z) { walk.setTouchMove(x, z); },
    walkHop() { walk.hop(); },
    setWalkSprint(on) { walk.setSprint(on); },
    async setSatellitePad(lat, lon) {
      const req = ++satPadReq;
      const built = await createSatellitePad(lat, lon, 17);
      if (disposed || req !== satPadReq) { built.dispose(); return; }
      if (satPad) { modelRoot.remove(satPad.mesh); satPad.dispose(); }
      satPad = built;
      modelRoot.add(satPad.mesh);
      setCutaway(false);
      applyGround(settings?.ground ?? "gravel");
      // Start slightly higher so MapStage -> 3D handoff feels like one continuous Google Earth descent
      const v = model.views.find((x) => !x.cutaway) ?? model.views[0];
      if (v) {
        currentView = v; applyFov();
        camera.position.set(-96, 86, 112);
        controls.target.set(0, 10, 0);
        controls.update();
      }
    },
    landOnSatellitePad() {
      const v = model.views.find((x) => !x.cutaway) ?? model.views[0];
      if (v) { currentView = v; applyFov(); }
      flyTo(new Vector3(-74, 52, 86), new Vector3(0, 12, 0), true, false);
    },
    clearSatellitePad() {
      satPadReq++;
      if (!satPad) return;
      modelRoot.remove(satPad.mesh); satPad.dispose(); satPad = null;
      applyGround(settings?.ground ?? "gravel");
    },
    clearTeachingCard() { setActiveCard(null); },
    setSeqActive(on) {
      if (!loaded) return;
      if (on) {
        if (walk.active) walk.exit();
        if (follow.active) endFollow();
        setActiveCard(null);
      } else {
        seqFollowCam = false;
      }
      seq.setActive(on);
      flowRoot.visible = Boolean(settings?.flow) && !on;
      setCutaway(on || Boolean(currentView?.cutaway));
      emitStatus();
    },
    setSeqPlaying(on) {
      if (!loaded) return;
      if (on && !seq.active) {
        if (walk.active) walk.exit();
        if (follow.active) endFollow();
        setActiveCard(null);
        seq.setActive(true);
        flowRoot.visible = false;
        setCutaway(true);
      }
      seq.setPlaying(on);
      emitStatus();
    },
    setSeqSpeed(s) { seq.setSpeed(s); emitStatus(); },
    setSeqHalfPipe(on) { seq.setHalfPipe(on); emitStatus(); },
    setSeqProgress(p) {
      if (!loaded) return;
      if (!seq.active) {
        if (walk.active) walk.exit();
        if (follow.active) endFollow();
        setActiveCard(null);
        seq.setActive(true);
        flowRoot.visible = false;
        setCutaway(true);
      }
      seq.setProgress(p);
      emitStatus();
    },
    jumpToSeqStage(stageIndex) {
      if (!loaded) return;
      if (walk.active) walk.exit();
      if (follow.active) endFollow();
      setActiveCard(null);
      if (!seq.active) {
        seq.setActive(true);
        flowRoot.visible = false;
        setCutaway(true);
      }
      seq.jumpToStage(stageIndex);
      emitStatus();
    },
    setSeqCamera(preset) {
      if (!loaded) return;
      if (walk.active) walk.exit();
      if (follow.active) endFollow();
      setActiveCard(null);
      if (!seq.active) {
        seq.setActive(true);
        flowRoot.visible = false;
        setCutaway(true);
      }
      seqFollowCam = preset === "follow-bit";
      if (preset === "follow-bit") {
        const f = new Vector3(...seq.status.focus);
        flyTo(seqFollowPose(f, new Vector3(...seq.status.tangent)), f, true, false);
      } else if (preset === "half-pipe") {
        const f = new Vector3(...seq.status.focus);
        flyTo(f.clone().add(new Vector3(0, 6, 66)), f, true, false);
      } else if (preset === "rig-floor") {
        setCutaway(true);
        flyTo(new Vector3(-13, 1.5, 19), new Vector3(0, 3, 0), true, false);
      } else {
        flyTo(new Vector3(30, -110, 250), new Vector3(95, -170, 0), true, false);
      }
      emitStatus();
    },
    setPaused(on) {
      paused = on;
      if (on) {
        if (running) { running = false; renderer.setAnimationLoop(null); }
      } else if (!running && !disposed && !document.hidden) {
        running = true; clock.getDelta(); renderer.setAnimationLoop(frame);
      }
    },
    setFollowPlaying(on) { if (!follow.active) { if (on) startFollow(); return; } if (on && hole && follow.md >= hole.length - 1) follow.md = 0; follow.playing = on; emitStatus(); },
    setFollowDepth(md) { if (!hole) return; if (!follow.active) startFollow(); follow.playing = false; follow.md = Math.max(0, Math.min(hole.length, md)); markMoved(); emitStatus(); },
    start() { if (running || disposed || paused) return; running = true; clock.getDelta(); fpsWin.start = performance.now(); fpsWin.frames = 0; renderer.setAnimationLoop(frame); },
    stop() { running = false; renderer.setAnimationLoop(null); },
    dispose() {
      disposed = true; running = false; renderer.setAnimationLoop(null); detachKeys(); walk.dispose(); seq.dispose(); satPad?.dispose(); director.dispose(); controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onDown); renderer.domElement.removeEventListener("pointerup", onUp); renderer.domElement.removeEventListener("wheel", onWheel);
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
