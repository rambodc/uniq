import {
  AgXToneMapping, AdditiveBlending, AnimationMixer, BackSide, Box3, BoxGeometry, BufferAttribute, Clock, Color, CurvePath, DirectionalLight, DoubleSide,
  EquirectangularReflectionMapping, FogExp2, FrontSide, Group, CatmullRomCurve3, HemisphereLight, LineCurve3, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending,
  Object3D, PMREMGenerator, PerspectiveCamera, PointLight, QuadraticBezierCurve3, Raycaster, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, Sphere, SphereGeometry, SpotLight,
  Texture, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3, VSMShadowMap, WebGLRenderer, WebGLRenderTarget, Quaternion,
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
import { FLOOR_STACK } from "./floorStack";
import { resolveEquipmentInfo, type EquipmentInfo } from "./rigEducation";
import { buildChemicalYard } from "./chemicalYard";
import { buildSolidsControl, type SolidsControlSystem } from "./solidsControl";
import { buildPowerUtilityArea } from "./powerUtility";
import type { TeachingCardData } from "./TeachingCard";
import { createDownholeSequence, SEQUENCE_STAGES, type SequenceCameraPreset, type SequenceStatus } from "./downholeSequence";
import { applyRigGeometryFixes, fixChemicalShelterPosts } from "./rigGeometryFixes";
import { buildBopAndFlowline } from "./bopFlowline";
import { createFormationWall, type FormationWall } from "./formationWall";
import { createSurfaceCullingController } from "./surfaceCulling";
import { cappedPixelRatio, createRenderScheduler, idleSleepMsFromSearch, type SceneActivity } from "./renderScheduler";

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
  setHotspotsSuppressed(on: boolean): void;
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

interface TimeLook {
  sky: [string, string, string, string];
  sun: string; sunI: number; sunPos: Vec3; sunGlow: number;
  hemi: [string, string, number];
  rim: string; rimI: number; rimPos: Vec3;
  env: number; exposure: number;
  fog: string; fogD: number;
  lamps: number; floods: number; workLights: number; beacon: number; stars: number;
}
const LOOKS: Record<TimeOfDay, TimeLook> = {
  dawn: {
    sky: ["#223a6d", "#747eab", "#f3a87b", "#2a2328"],
    sun: "#ffbe8c", sunI: 2.5, sunPos: [135, 24, 58], sunGlow: 0.85,
    hemi: ["#c4b8e8", "#5b4238", 0.68],
    rim: "#8cb0ff", rimI: 0.55, rimPos: [-80, 45, -70],
    env: 0.62, exposure: 1.0,
    fog: "#dca892", fogD: 0.0020,
    lamps: 1.8, floods: 0.16, workLights: 0.25, beacon: 0.7, stars: 0.15,
  },
  day: {
    sky: ["#1b5ec2", "#6faae8", "#d8e9f6", "#4f5848"],
    sun: "#fff7ea", sunI: 3.6, sunPos: [-65, 135, 65], sunGlow: 0.45,
    hemi: ["#d8e8ff", "#766650", 0.82],
    rim: "#9ec5ff", rimI: 0.55, rimPos: [75, 55, -85],
    env: 0.82, exposure: 1.0,
    fog: "#d5e5f2", fogD: 0.0017,
    lamps: 0, floods: 0, workLights: 0, beacon: 0, stars: 0,
  },
  sunset: {
    sky: ["#141e44", "#7c476b", "#f27f3d", "#24191b"],
    sun: "#ff8c42", sunI: 3.1, sunPos: [-145, 18, 62], sunGlow: 1.0,
    hemi: ["#b58ec4", "#593524", 0.62],
    rim: "#ffb066", rimI: 0.78, rimPos: [90, 32, -75],
    env: 0.56, exposure: 1.02,
    fog: "#d17e58", fogD: 0.0021,
    lamps: 3.8, floods: 0.35, workLights: 0.45, beacon: 1.0, stars: 0.2,
  },
  night: {
    sky: ["#020510", "#081228", "#162442", "#070a12"],
    sun: "#8eb2ff", sunI: 0.48, sunPos: [80, 95, -60], sunGlow: 0.15,
    hemi: ["#3e5288", "#1a1714", 0.36],
    rim: "#6e92e8", rimI: 0.42, rimPos: [-75, 55, 70],
    env: 0.18, exposure: 1.16,
    fog: "#121d36", fogD: 0.0022,
    lamps: 11, floods: 1.35, workLights: 1.25, beacon: 1.4, stars: 1.0,
  },
  studio: {
    sky: ["#c5ced8", "#dde3ea", "#eff2f6", "#cfd5dd"],
    sun: "#ffffff", sunI: 3.0, sunPos: [-60, 105, 80], sunGlow: 0.0,
    hemi: ["#f6f9ff", "#98a2ae", 0.95],
    rim: "#fff3e2", rimI: 0.95, rimPos: [85, 65, -80],
    env: 1.05, exposure: 1.04,
    fog: "#e8edf3", fogD: 0.0008,
    lamps: 0, floods: 0, workLights: 0, beacon: 0, stars: 0,
  },
};

const flowVertex = "varying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }";
const flowFragment = "uniform float uTime; uniform float uLen; uniform float uSpacing; uniform float uSpeed; uniform vec3 uColor; uniform float uOpacity;\nvarying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){\n  float s = fract((vUv.x * uLen - uTime * uSpeed) / uSpacing);\n  float dash = smoothstep(0.0, 0.18, s) * (1.0 - smoothstep(0.42, 0.62, s));\n  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);\n  vec3 col = uColor * (0.35 + 1.6 * dash + 0.5 * rim);\n  gl_FragColor = vec4(col, uOpacity * (0.55 + 0.45 * dash));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";
const dhFlowFragment = "uniform float uTime; uniform float uLen; uniform float uSpacing; uniform float uSpeed; uniform vec3 uColor; uniform float uOpacity; uniform float uBase; uniform float uStreaks; uniform float uPhase;\nvarying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){\n  float s = fract((vUv.x * uLen - uTime * uSpeed) / uSpacing + uPhase);\n  float dash = smoothstep(0.0, 0.12, s) * (1.0 - smoothstep(0.38, 0.6, s));\n  float a = fract(vUv.y * uStreaks + uPhase);\n  float streak = smoothstep(0.0, 0.1, a) * (1.0 - smoothstep(0.3, 0.45, a));\n  float k = dash * streak;\n  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);\n  vec3 col = uColor * (0.55 + 1.5 * k + 0.35 * rim);\n  gl_FragColor = vec4(col, uOpacity * (uBase + (1.0 - uBase) * k));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";
const skyFragment = "uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 under; uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunGlow; uniform float stars; varying vec3 vP;\nfloat hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\nvoid main(){ vec3 d = normalize(vP); float h = d.y; vec3 skyC = mix(mix(low, mid, smoothstep(-0.02, 0.22, h)), top, smoothstep(0.16, 0.78, h)); if (sunGlow > 0.01 && h > -0.08) { float sd = max(0.0, dot(d, normalize(sunDir))); skyC += sunCol * (pow(sd, 6.0) * 0.28 + pow(sd, 64.0) * 0.75 + smoothstep(0.9985, 0.9996, sd) * 1.4) * sunGlow; } if (stars > 0.01 && h > 0.08) { vec2 cell = floor(d.xz / (h + 0.35) * 140.0); float st = step(0.992, hash21(cell)) * smoothstep(0.08, 0.35, h); skyC += vec3(0.82, 0.89, 1.0) * st * stars * 0.85; } vec3 c = h >= -0.02 ? skyC : mix(low, under, smoothstep(0.02, 0.22, -h)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}";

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

/** Builds a smooth filleted CurvePath so TubeGeometry never pinches or twists on 90° downward pipe bends. */
function polylineCurve(pts: Vector3[], cornerR = 0.42) {
  const clean: Vector3[] = [];
  for (const p of pts) if (!clean.length || p.distanceToSquared(clean[clean.length - 1]) > 1e-5) clean.push(p.clone());
  const path = new CurvePath<Vector3>();
  if (clean.length < 2) return path;
  if (clean.length === 2 || cornerR <= 0) {
    for (let i = 1; i < clean.length; i++) path.add(new LineCurve3(clean[i - 1], clean[i]));
    return path;
  }
  let prev = clean[0];
  for (let i = 1; i < clean.length - 1; i++) {
    const cur = clean[i], next = clean[i + 1];
    const vIn = cur.clone().sub(prev), vOut = next.clone().sub(cur);
    const lIn = vIn.length(), lOut = vOut.length();
    if (lIn < 1e-4 || lOut < 1e-4) continue;
    const dot = vIn.clone().normalize().dot(vOut.clone().normalize());
    if (dot > 0.96) {
      path.add(new LineCurve3(prev, cur));
      prev = cur;
      continue;
    }
    const r = Math.min(cornerR, lIn * 0.42, lOut * 0.42);
    const pA = cur.clone().addScaledVector(vIn.normalize(), -r);
    const pB = cur.clone().addScaledVector(vOut.normalize(), r);
    if (prev.distanceToSquared(pA) > 1e-5) path.add(new LineCurve3(prev, pA));
    path.add(new QuadraticBezierCurve3(pA, cur, pB));
    prev = pB;
  }
  const last = clean[clean.length - 1];
  if (prev.distanceToSquared(last) > 1e-5) path.add(new LineCurve3(prev, last));
  return path;
}


/** Full-page viewer for one model: lighting by time of day, soft shadows, optional post effects and path tracing, camera moves, follow the hole. */
export function createModelScene(canvas: HTMLCanvasElement, labelHost: HTMLElement, model: ViewerModel, opts: SceneOptions): ModelScene {
  const { mobile } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = AgXToneMapping; renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.type = VSMShadowMap; renderer.localClippingEnabled = true;
  const labels = new CSS2DRenderer();
  labels.domElement.className = "v3d-labels";
  labelHost.appendChild(labels.domElement);

  const scene = new Scene();
  const skyMat = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new Color() }, mid: { value: new Color() }, low: { value: new Color() }, under: { value: new Color() },
      sunDir: { value: new Vector3(-0.4, 0.8, 0.4) }, sunCol: { value: new Color("#fff5e0") }, sunGlow: { value: 0.45 }, stars: { value: 0 },
    },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: skyFragment,
  });
  const sky = new Mesh(new SphereGeometry(4000, 32, 16), skyMat); sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
  const pmrem = new PMREMGenerator(renderer);
  const roomEnvRT: WebGLRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  const roomEnv: Texture = roomEnvRT.texture;
  let presetEnvRT: WebGLRenderTarget | null = null;
  let hdrTex: Texture | null = null, hdrLoading = false;
  scene.environment = roomEnv;

  /** Builds a tailored procedural PMREM environment for the active lighting preset (disposing the previous target cleanly). */
  function buildPresetEnv(time: TimeOfDay): Texture {
    const L = LOOKS[time];
    const envScene = new Scene();
    const domeGeo = new SphereGeometry(50, 24, 14);
    const domeMat = new ShaderMaterial({
      side: BackSide,
      uniforms: {
        top: { value: new Color(L.sky[0]) }, mid: { value: new Color(L.sky[1]) },
        low: { value: new Color(L.sky[2]) }, under: { value: new Color(L.sky[3]) },
        sunDir: { value: new Vector3(...L.sunPos).normalize() }, sunCol: { value: new Color(L.sun) },
        sunGlow: { value: L.sunGlow }, stars: { value: 0 },
      },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: skyFragment,
    });
    envScene.add(new Mesh(domeGeo, domeMat));
    const disposables: { dispose(): void }[] = [domeGeo, domeMat];
    if (time === "studio") {
      // Three-point showroom softbox panels so PBR steel, paint, and hydrocyclones pop with crisp studio speculars
      const addSoftbox = (w: number, h: number, pos: Vec3, look: Vec3, col: string) => {
        const g = new BoxGeometry(w, h, 0.2);
        const m = new MeshBasicMaterial({ color: col });
        const panel = new Mesh(g, m);
        panel.position.set(...pos);
        panel.lookAt(...look);
        envScene.add(panel);
        disposables.push(g, m);
      };
      addSoftbox(28, 18, [0, 26, 0], [0, 0, 0], "#ffffff");
      addSoftbox(20, 12, [-24, 12, 18], [0, 2, 0], "#f8fbff");
      addSoftbox(18, 10, [24, 10, -16], [0, 2, 0], "#fff4e6");
    } else if (time !== "night") {
      // Bright sun reflection disc for crisp metallic highlights
      const sg = new SphereGeometry(3.5, 12, 10);
      const sm = new MeshBasicMaterial({ color: L.sun });
      const sMesh = new Mesh(sg, sm);
      sMesh.position.set(...L.sunPos).normalize().multiplyScalar(32);
      envScene.add(sMesh);
      disposables.push(sg, sm);
    }
    const nextRT = pmrem.fromScene(envScene, 0.04);
    for (const d of disposables) d.dispose();
    presetEnvRT?.dispose();
    presetEnvRT = nextRT;
    return nextRT.texture;
  }

  const hemi = new HemisphereLight(); scene.add(hemi);
  const sun = new DirectionalLight(); sun.target.position.set(4, 0, 2);
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02; sun.shadow.radius = 7; sun.shadow.blurSamples = 16;
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 500 });
  scene.add(sun, sun.target);
  const rim = new DirectionalLight("#7088ff", 0.6); rim.position.set(70, 50, -90); scene.add(rim);
  // Mud-tank & solids-control walkway night work lights + red mast aviation beacon
  const beaconMat = new MeshStandardMaterial({ color: "#ff2a2a", emissive: "#ff1a1a", emissiveIntensity: 0, roughness: 0.25, metalness: 0.1 });
  const beaconMesh = new Mesh(new SphereGeometry(0.28, 14, 10), beaconMat);
  beaconMesh.position.set(0, 54.35, 0);
  beaconMesh.name = "Mast_Aviation_Beacon";
  scene.add(beaconMesh);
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
  let mixer: AnimationMixer | null = null, meta: ModelMeta = {}, width = 1, height = 1, disposed = false, loaded = false;
  let currentView: ModelView | undefined, cutaway = false;
  let settings: ViewerSettings | null = null, applied: Partial<ViewerSettings> = {};
  const modelRoot = new Object3D(), flowRoot = new Object3D(), labelRoot = new Object3D(), markerRoot = new Object3D(), hotspotRoot = new Object3D();
  scene.add(modelRoot, flowRoot, labelRoot, markerRoot, hotspotRoot);
  const hotspotItems: { obj: CSS2DObject; el: HTMLButtonElement; pos: Vector3 }[] = [];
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
  let seqCamPreset: SequenceCameraPreset | null = null;
  const surfaceCulling = createSurfaceCullingController();
  let surfaceRigGroup: Group | null = null;
  let surfaceRigVisible = true;
  const UNDERGROUND_NODE_RE = /^(Earth_Section|Rock_Layer|Wellbore_OpenHole|Hole_Surface|Hole_Intermediate|Casing_Surface|Casing_Intermediate|DrillString_Wellpath|BHA_|TriconeBit)/;
  const tmpCullBox = new Box3();
  const sceneRenderInfo = { calls: 0, triangles: 0, points: 0, lines: 0, frame: 0 };
  scene.onAfterRender = (r) => {
    if (!scene.overrideMaterial) {
      sceneRenderInfo.calls = r.info.render.calls;
      sceneRenderInfo.triangles = r.info.render.triangles;
      sceneRenderInfo.points = r.info.render.points;
      sceneRenderInfo.lines = r.info.render.lines;
      sceneRenderInfo.frame = r.info.render.frame;
    }
  };

  function applySurfaceRigVisibility(vis: boolean) {
    if (vis === surfaceRigVisible) return;
    surfaceRigVisible = vis;
    if (surfaceRigGroup) surfaceRigGroup.visible = vis;
    beaconMesh.visible = vis;
    for (const f of floods) f.visible = vis;
    if (satPad) satPad.mesh.visible = vis;
    if (!vis) hotspotRoot.visible = false;
  }

  function partitionSurfaceRig(root: Object3D) {
    if (model.id !== "rig") return;
    const grp = new Group();
    grp.name = "Surface_Rig_CullGroup";
    const children = [...root.children];
    for (const child of children) {
      if (UNDERGROUND_NODE_RE.test(child.name)) continue;
      tmpCullBox.setFromObject(child);
      if (!tmpCullBox.isEmpty() && tmpCullBox.max.y < -1.5) continue;
      grp.add(child);
    }
    root.add(grp);
    surfaceRigGroup = grp;
    surfaceRigGroup.visible = surfaceRigVisible;
  }

  function wakeSurfaceRig(holdSec = 1.5) {
    surfaceCulling.wakeNow(holdSec);
    applySurfaceRigVisibility(true);
  }

  function syncSurfaceCulling(dt: number) {
    if (model.id !== "rig" || !surfaceRigGroup) return;
    const forceVisible =
      walk.active ||
      seqCamPreset === "full-wellbore" ||
      seqCamPreset === "rig-floor" ||
      (!seq.active && !follow.active && !under) ||
      (currentView?.camera === "CamDownhole" && !seq.active && !follow.active);
    const camDist = camera.position.distanceTo(follow.active ? follow.look : controls.target);
    const vis = surfaceCulling.update({
      dt,
      camY: camera.position.y,
      targetY: (follow.active ? follow.look : controls.target).y,
      camDist,
      fovDeg: camera.fov,
      tweenTargetY: director.tweenTargetY,
      tweenLookTargetY: director.tweenLookTargetY,
      forceVisible,
    });
    applySurfaceRigVisibility(vis);
  }
  // Vertical formation cross-section wall behind the wellbore; only shown in Downhole / cutaway views.
  let formationWall: FormationWall | null = null;
  let solidsControl: SolidsControlSystem | null = null;
  const oldFormations: Object3D[] = [];
  /** Close follow-the-bit framing: sits off to the +Z side, a little behind the bit, so the slim BHA and bit read clearly. */
  function seqFollowPose(focus: Vector3, tangent: Vector3) {
    // Framed for the 80%-smaller (x4) hole/BHA so the bit, BHA, and drill pipe read crisply.
    return focus.clone().addScaledVector(tangent, -5).add(new Vector3(0, 2.2, 15));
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
  function flyTo(pos: Vector3, target: Vector3, animate = true, orbit = false) {
    if (pos.y >= -8 || target.y >= -8) wakeSurfaceRig(1.5);
    director.flyTo(pos, target, { animate: animate && engineStarted, orbit });
  }

  function setView(name: string, animate = true) {
    const view = model.views.find((v) => v.camera === name) ?? model.views[0];
    if (walk.active) walk.exit();
    if (follow.active) endFollow();
    setActiveCard(null);
    currentView = view;
    seqFollowCam = false;
    seqCamPreset = null;
    if (!view.cutaway || view.camera === "CamDownhole") wakeSurfaceRig(1.5);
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
  /**
   * Direction-preserving camera pose: keeps the user's current viewing azimuth from the target toward the camera
   * (never snapping around to a hardcoded opposite angle), gently clamping elevation above the ground pad.
   */
  function poseAround(target: Vector3, dist: number) {
    const toCam = camera.position.clone().sub(target);
    const horiz = new Vector3(toCam.x, 0, toCam.z);
    const hLen = horiz.length();
    if (hLen < 1e-3) horiz.set(1, 0, 1).normalize();
    else horiz.divideScalar(hLen);
    const curEl = Math.atan2(toCam.y, Math.max(hLen, 0.1));
    const el = Math.max(16 * Math.PI / 180, Math.min(40 * Math.PI / 180, isFinite(curEl) ? curEl : 25 * Math.PI / 180));
    const pos = target.clone().add(new Vector3(horiz.x * Math.cos(el), Math.sin(el), horiz.z * Math.cos(el)).multiplyScalar(dist));
    if (target.y >= -1 && pos.y < 2.2) pos.y = 2.2;
    return pos;
  }
  const nonEquipmentRe = /Prairie|Bedrock_Ground|Lease_Pad|Lease_Road|Earth_Section|Rock_Layer|Sky|Satellite_WellPad|Rig_Mats|Worker|Containment_Berm|Doghouse_Walkway_Safety_Railings|Cellar_HD/i;
  // Prevent accidental clicks on the giant mud tank main body from hijacking clicks meant for solids-control equipment;
  // Mud Tanks remain cleanly selectable via their subtle indicator dot at the tank end or the Explore Fly-to list.
  const mudTankBodyRe = /^(MudTank_[123]|MudTank_Grating|MudTank_Drilling_Fluid|MUD_Baffle)/i;

  function focusOnPoint(target: Vector3, radius: number, info: EquipmentInfo) {
    seqFollowCam = false;
    seqCamPreset = null;
    if (!loaded) return;
    if (walk.active) walk.exit();
    if (follow.active) endFollow();
    const below = target.y < -2;
    const dist = Math.min(92, Math.max(5.5, radius * (radius > 15 ? 1.85 : 2.35)));
    const pos = below
      ? target.clone().add(new Vector3(-0.35, 0.35, 1).normalize().multiplyScalar(Math.max(4.5, radius * 2.4)))
      : poseAround(target, dist);
    flyTo(pos, target, true, true);
    setActiveCard({ info, worldPos: target.clone() });
  }

  function focusOn(name: string) {
    const item = meta.focus?.find((f) => f.name === name);
    if (!item || !loaded) return;
    const target = new Vector3(...item.pos_yup);
    const radius = /TriconeBit/i.test(item.name) ? Math.max(1.8, item.radius * 0.45) : item.radius;
    focusOnPoint(target, radius, resolveEquipmentInfo(item.label, item.name));
  }

  function findPickGroup(obj: Object3D | null): Object3D | null {
    for (let p: Object3D | null = obj; p && p !== modelRoot; p = p.parent) {
      if (p.userData?.pickGroup) return p;
    }
    return null;
  }

  function focusAt(clientX: number, clientY: number) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndcV.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndcV, camera);
    const hits = ray.intersectObject(modelRoot, true);
    const validHits = hits.filter((h) => {
      if (!h.object.visible || !(h.object as Mesh).isMesh || !isShown(h.object)) return false;
      if (nonEquipmentRe.test(h.object.name) || notPickable.test(h.object.name)) return false;
      const rawMat = (h.object as Mesh).material; const mat = Array.isArray(rawMat) ? rawMat[0] : rawMat;
      if (mat && "opacity" in mat && (mat as MeshStandardMaterial).transparent && (mat as MeshStandardMaterial).opacity < 0.15) return false;
      return true;
    });
    if (!validHits.length) { setActiveCard(null); return; }
    // Strict priority for explicit HD equipment assemblies (solids control, BOP, bell nipple/flowline, power/utility)
    // so top-mounted equipment never gets hijacked by background structures or mud tank bodies.
    const pgHit = validHits.find((h) => Boolean(findPickGroup(h.object)));
    const chosenHit = pgHit ?? validHits.find((h) => !mudTankBodyRe.test(h.object.name));
    if (!chosenHit) { setActiveCard(null); return; }
    let pickTarget: Object3D | null = findPickGroup(chosenHit.object);
    if (!pickTarget) {
      for (let p: Object3D | null = chosenHit.object; p && p !== modelRoot; p = p.parent) {
        const nm = p.name, item = meta.focus?.find((f) => f.objects.includes(nm));
        if (item) { focusOn(item.name); return; }
      }
      pickTarget = chosenHit.object;
    }
    const box = new Box3().setFromObject(pickTarget);
    const sphere = box.getBoundingSphere(new Sphere());
    if (sphere.radius > 75 || sphere.radius < 0.05) { setActiveCard(null); return; }
    focusOnPoint(sphere.center.clone(), sphere.radius, resolveEquipmentInfo(pickTarget.name));
  }

  /** Subtle clickable indicator dots on major rig equipment so users immediately see what is clickable. */
  function buildHotspots() {
    const defs: { label: string; key: string; pos: Vec3; radius: number }[] = [
      { label: "Shale Shakers", key: "Shale_Shakers_HD", pos: [11.6, 4.7, 10.2], radius: 4.5 },
      { label: "Vacuum Degasser", key: "Degasser_HD", pos: [11.6, 6.0, 15.2], radius: 3.4 },
      { label: "Desander", key: "Desander_HD", pos: [11.6, 5.1, 3.3], radius: 3.2 },
      { label: "Desilter / Mud Cleaner", key: "Desilter_HD", pos: [11.5, 4.8, -2.2], radius: 3.2 },
      { label: "Decanter Centrifuge", key: "Centrifuge_HD", pos: [11.5, 4.7, -10.4], radius: 3.2 },
      { label: "Mud Agitators", key: "MudTank_Agitators_HD", pos: [11.6, 4.1, 6.2], radius: 4.0 },
      { label: "Cuttings Bin", key: "Cuttings_Bin_HD", pos: [14.7, 2.0, 10.2], radius: 3.4 },
      { label: "Mud Tanks", key: "FOCUS_MudTanks", pos: [11.7, 4.2, 19.3], radius: 16.0 },
      { label: "Mud Pumps (Triplex)", key: "FOCUS_MudPumps", pos: [21.2, 3.2, 2.0], radius: 7.5 },
      { label: "Drilling Fluid Chemicals", key: "FOCUS_DrillingFluidChemicals", pos: [24.0, 2.8, -13.5], radius: 6.5 },
      { label: "Bulk Barite Silos", key: "Bulk_Silos_Barite_Bentonite", pos: [29.0, 14.1, 3.8], radius: 7.0 },
      { label: "Trip Tank", key: "TripTank", pos: [7.8, 5.5, 4.0], radius: 3.6 },
      { label: "Rig Floor & Doghouse", key: "FOCUS_RigFloor", pos: [-4.5, 11.4, -0.5], radius: 9.0 },
      { label: "BOP Stack", key: "BOP_Stack_HD", pos: [0.0, 3.8, 1.1], radius: 4.2 },
      { label: "Bell Nipple & Flowline", key: "BellNipple_Flowline_HD", pos: [4.2, 6.2, 4.4], radius: 6.0 },
      { label: "Diesel Generators", key: "Generators_HD", pos: [-20.0, 4.8, -16.5], radius: 8.0 },
      { label: "SCR / VFD Power House", key: "SCR_VFD_House_HD", pos: [-31.0, 5.1, -16.0], radius: 7.5 },
      { label: "Diesel Fuel Tank", key: "Fuel_Tank_HD", pos: [-38.0, 4.6, -16.0], radius: 7.0 },
      { label: "Koomey BOP Accumulator", key: "Accumulator_Koomey_HD", pos: [-14.0, 2.4, 3.0], radius: 3.5 },
    ];
    for (const d of defs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v3d-hotspot";
      btn.setAttribute("aria-label", d.label);
      const tip = document.createElement("span");
      tip.className = "v3d-hotspot-tip";
      tip.textContent = d.label;
      btn.appendChild(tip);
      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        focusOnPoint(new Vector3(...d.pos), d.radius, resolveEquipmentInfo(d.label, d.key));
      });
      const obj = new CSS2DObject(btn);
      obj.position.set(...d.pos);
      hotspotRoot.add(obj);
      hotspotItems.push({ obj, el: btn, pos: new Vector3(...d.pos) });
    }
  }

  let hotspotsSuppressed = false;
  const MAX_VISIBLE_HOTSPOTS = 3;
  function updateHotspots() {
    const showAll = loaded && !hotspotsSuppressed && surfaceRigVisible && !walk.active && !follow.active && !under && !seq.active;
    hotspotRoot.visible = showAll;
    if (!showAll) {
      for (let i = 0; i < hotspotItems.length; i++) hotspotItems[i].obj.visible = false;
      return;
    }
    const camDist = camera.position.distanceTo(controls.target);
    if (camDist > 260) {
      for (let i = 0; i < hotspotItems.length; i++) hotspotItems[i].obj.visible = false;
      return;
    }
    // Zero-allocation top-3 closest in-frustum selection
    let b0 = -1, b1 = -1, b2 = -1;
    let d0 = Infinity, d1 = Infinity, d2 = Infinity;
    for (let i = 0; i < hotspotItems.length; i++) {
      const h = hotspotItems[i];
      ndc.copy(h.pos).project(camera);
      if (ndc.z < -1 || ndc.z > 1 || ndc.x < -1 || ndc.x > 1 || ndc.y < -1 || ndc.y > 1) continue;
      const dSq = camera.position.distanceToSquared(h.pos);
      if (dSq < d0) { b2 = b1; d2 = d1; b1 = b0; d1 = d0; b0 = i; d0 = dSq; }
      else if (dSq < d1) { b2 = b1; d2 = d1; b1 = i; d1 = dSq; }
      else if (dSq < d2) { b2 = i; d2 = dSq; }
    }
    for (let i = 0; i < hotspotItems.length; i++) {
      hotspotItems[i].obj.visible = (i === b0 || i === b1 || i === b2) && MAX_VISIBLE_HOTSPOTS > 0;
    }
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
  controls.addEventListener("start", () => { seqFollowCam = false; seqCamPreset = null; markMoved(); });
  controls.addEventListener("change", markMoved);

  // ---------- labels ----------
  const ndc = new Vector3(), placed: { x: number; y: number; w: number }[] = [], tmp = new Vector2();
  function updateLabelVisibility() {
    const on = Boolean(settings?.labels) && !follow.active;
    labelRoot.visible = on;
    if (!on) return;
    const far = camera.position.distanceTo(controls.target) > 260, groundOff = cutaway;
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
    m = new MeshStandardMaterial({ map: load("color", true), normalMap: load("normal", false), roughnessMap: load("rough", false), roughness: 1, metalness: 0, side: DoubleSide, color: kind === "gravel" ? "#a39b90" : kind === "grass" ? "#d8d2b8" : "#ffffff", polygonOffset: kind === "gravel", polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.userData.repeat = repeat;
    groundMats.set(key, m);
    return m;
  }
  /**
   * Surface floor = real thin SOLID slabs (top, bottom and side faces), never paper-thin single planes.
   * Vertical layout (world y) comes from the single FLOOR_STACK table (floorStack.ts): lease pad +0.02 .. -0.18,
   * Map satellite ground -0.46, prairie -0.50 .. -0.76, bedrock top -1.05. Layers never overlap, so nothing z-fights.
   */
  const SLAB_WORLD: Record<string, { top: number; bottom: number }> = {
    Lease_Pad_Gravel: FLOOR_STACK.leasePad,
    Prairie_Ground: FLOOR_STACK.prairie,
  };
  function makeSolidSlab(mesh: Mesh, kind: "outer" | "pad") {
    const geo = mesh.geometry;
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    mesh.updateWorldMatrix(true, false);
    const wy0 = bb.min.y + mesh.position.y, wy1 = bb.max.y + mesh.position.y;
    const name = kind === "pad" ? "Lease_Pad_Gravel" : "Prairie_Ground";
    const want = SLAB_WORLD[name];
    const mid = (wy0 + wy1) / 2;
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const wy = pos.getY(i) + mesh.position.y;
      const target = wy >= mid ? want.top : want.bottom;
      pos.setY(i, target - mesh.position.y);
    }
    pos.needsUpdate = true;
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    // Side faces of the GLB box keep their side UVs; fine for a thin edge.
  }
  /** Ground meshes have no UVs; give them planar ones (metres) so tiled textures sit flat. */
  function planarUV(mesh: Mesh, tile: number) {
    const pos = mesh.geometry.getAttribute("position"), uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / tile; uv[i * 2 + 1] = pos.getZ(i) / tile; }
    mesh.geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  }
  function applyGround(style: GroundStyle) {
    // Floor / ground pad NEVER disappears in any view, angle, or scenario (Overview, Downhole, Walk, Look, Orbit).
    const useSat = Boolean(satPad);
    for (const o of groundHide) {
      // While a Map well's satellite ground is shown it REPLACES the outer prairie (and the lease road): the prairie
      // is hidden so literally no competing ground triangles exist under or beside the satellite imagery.
      // The lease pad itself stays visible and sits cleanly above the satellite ground.
      const isPrairieOrRoad = /Prairie_Ground|Lease_Road/i.test(o.name);
      o.visible = !useSat || !isPrairieOrRoad;
    }
    for (const m of outer) m.visible = !useSat;
    if (satPad) satPad.mesh.visible = useSat;
    if (contact) contact.plane.visible = Boolean(settings?.contact);
    const set = (list: Mesh[], m: Material | null) => { for (const mesh of list) mesh.material = m ?? originalMats.get(mesh)!; };
    if (style === "gravel") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("gravel", 1)); set(mats, null); }
    if (style === "grass") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("grass", 1)); set(mats, null); }
    if (style === "mats") { set(outer, groundMaterial("grass", 1)); set(pad, groundMaterial("gravel", 1)); set(mats, groundMaterial("mats", 1)); }
    // The surface floor stays whole in every view (Downhole / cutaway included): never clipped away.
    const clipMeshes = new Set<Mesh>([...outer, ...pad, ...mats]);
    for (const o of groundHide) o.traverse((c) => { if ((c as Mesh).isMesh) clipMeshes.add(c as Mesh); });
    for (const mesh of clipMeshes) for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      if (m.clippingPlanes) { m.clippingPlanes = null; m.needsUpdate = true; }
    }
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
    const L = LOOKS[settings?.time ?? "day"];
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
    skyMat.uniforms.top.value.set(L.sky[0]); skyMat.uniforms.mid.value.set(L.sky[1]);
    skyMat.uniforms.low.value.set(L.sky[2]); skyMat.uniforms.under.value.set(L.sky[3]);
    skyMat.uniforms.sunDir.value.set(...L.sunPos).normalize();
    skyMat.uniforms.sunCol.value.set(L.sun);
    skyMat.uniforms.sunGlow.value = L.sunGlow;
    skyMat.uniforms.stars.value = L.stars;
    sun.color.set(L.sun); sun.position.set(...L.sunPos);
    rim.color.set(L.rim); rim.intensity = L.rimI; rim.position.set(...L.rimPos);
    renderer.toneMappingExposure = L.exposure;
    syncUnderLight();
    for (const m of lampMats) { m.emissive.set("#ffe4b8"); m.emissiveIntensity = L.lamps; }
    for (const m of glassMats) { m.emissive.set("#ffb864"); m.emissiveIntensity = L.lamps * 0.16; }
    for (const f of floods) { f.intensity = 1250 * L.floods; f.visible = L.floods > 0; }
    beaconMat.emissiveIntensity = 4.5 * L.beacon;
    beaconMesh.visible = L.beacon > 0;
    if (settings?.hdri !== false) {
      scene.environment = buildPresetEnv(time);
    }
    applyFog();
    traceDirty = true;
  }
  function applyFog() {
    if (follow.active) { scene.fog = new FogExp2("#161920", 0.0032); return; }
    const L = LOOKS[settings?.time ?? "day"];
    scene.fog = settings?.fog ? new FogExp2(L.fog, L.fogD * (currentView?.fitWidth ? 0.35 : 1)) : null;
  }

  // ---------- environment ----------
  function applyEnv(hdri: boolean) {
    if (!hdri) { scene.environment = roomEnv; traceDirty = true; return; }
    scene.environment = buildPresetEnv(settings?.time ?? "day");
    traceDirty = true;
    if (!hdrTex && !hdrLoading) {
      hdrLoading = true;
      new HDRLoader().load("/viewer3d/env/spruit_sunrise_1k.hdr", (tex) => {
        hdrLoading = false; if (disposed) { tex.dispose(); return; }
        tex.mapping = EquirectangularReflectionMapping; hdrTex = tex;
      }, undefined, () => { hdrLoading = false; });
    }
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
      effects = createEffects(renderer, scene, camera, { ao: s.ao, bloom: s.bloom, dof: s.dof, dofStrength: s.dofStrength, vignette: s.vignette, smaa: s.smaa, aoHalfRes: mobile || quality().aoHalfRes }, width, height);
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
    const L = LOOKS[settings?.time ?? "day"], prevBg = scene.background;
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
    const every = model.downhole.markerEvery, ringGeo = new TorusGeometry(0.85, 0.09, 8, 32), ringMat = new MeshBasicMaterial({ color: "#7ef0ff", transparent: true, opacity: 0.85, fog: false });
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
      const DH_SCALE = 0.20; // 80% smaller downhole wellbore radial scale
      flowTube(curve, f.down_max_r * 0.7 * DH_SCALE, SUPPLY, { speed: 18, spacing: 9, base: 0.22, opacity: 0.95, streaks: 3, phase: 0, order: 6, name: "Flow_Down_Bore" });
      for (const piece of splitAtY(seg.pts, dh.intermediate.shoe_y)) {
        const zone = piece.below ? f.annulus_outer_r.main_hole : f.annulus_outer_r.inside_intermediate_casing;
        for (const part of piece.below ? [piece] : splitAtY(piece.pts, dh.surface.shoe_y)) {
          const outerR = piece.below ? zone : (part.below ? f.annulus_outer_r.inside_intermediate_casing : f.annulus_outer_r.inside_surface_casing);
          const inner = f.annulus_inner_r, gap = outerR - inner, c = polylineCurve(part.pts); if (!c.curves.length || gap <= 0) continue;
          flowTube(c, (inner + gap * 0.5) * DH_SCALE, RETURN, { speed: -10, spacing: 8, base: 0.0, opacity: 0.88, streaks: 6, phase: 0.25, order: 7, name: "Flow_Up_Annulus" });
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
      // Fix Item 12: route surface mud return strictly up the wellbore centerline (0, y, 0) through wellhead/BOP/bell nipple
      // and straight down the sloped mud return flowline into the shale shakers' possum belly (zero offset tube in front of BOP!).
      let rawPts = path.points_yup;
      if (path.name === "MUD_PATH_06_annulus_up") {
        const underPts = rawPts.filter((p) => p[1] < -1.5);
        rawPts = [...underPts, [0, -1.5, 0], [0, 7.45, 0], [0.56, 7.45, 0.58]];
      } else if (path.name === "MUD_PATH_07_flowline") {
        // Follow the curved flexible mud-return hose (same control points as bopFlowline.ts)
        const hose = new CatmullRomCurve3([
          new Vector3(0.56, 7.45, 0.58), new Vector3(1.0, 7.2, 2.4), new Vector3(1.0, 6.6, 4.5), new Vector3(1.4, 5.8, 6.9),
          new Vector3(3.5, 5.0, 8.4), new Vector3(6.5, 4.3, 9.2), new Vector3(9.85, 3.85, 10.18),
        ], false, "centripetal");
        rawPts = hose.getSpacedPoints(48).map((v) => [v.x, v.y, v.z] as Vec3);
      }
      for (const seg of splitAtGround(rawPts)) {
        if (seg.under && hasConcentric && concentric.has(path.name)) continue;
        const curve = polylineCurve(seg.pts, seg.under ? 0.8 : 0.45); if (!curve.curves.length) continue;
        const len = curve.getLength(), radius = seg.under ? (back ? 0.38 : 0.17) : (path.name === "MUD_PATH_06_annulus_up" ? 0.16 : path.name === "MUD_PATH_07_flowline" ? 0.14 : back ? 0.22 : 0.20);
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
      if (g?.outer.includes(o.name)) { outer.push(mesh); planarUV(mesh, 12); mesh.scale.set(3.0, 1, 3.0); mesh.frustumCulled = false; makeSolidSlab(mesh, "outer"); }
      if (g?.pad.includes(o.name)) {
        pad.push(mesh); planarUV(mesh, 3); mesh.renderOrder = 1; mesh.frustumCulled = false; makeSolidSlab(mesh, "pad");
        for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
      }
      if (g?.mats.includes(o.name)) { mats.push(mesh); planarUV(mesh, 2.4); mesh.renderOrder = 2; mesh.frustumCulled = false; }
      if (isGround) {
        for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) m.side = DoubleSide;
        originalMats.set(mesh, mesh.material);
      }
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
    // Item 8: Scale down static GLB downhole wellbore, casing, drillstring, BHA & tricone bit radially by 80% (to 0.20x)
    // AFTER seq.bindRig(root) has cloned the unscaled BHA for the sequence (which applies its own VISUAL_SCALE = 4).
    if (model.id === "rig") {
      const DH_SCALE = 0.20;
      for (const nm of ["Hole_Surface", "Casing_Surface", "Hole_Intermediate", "Casing_Intermediate"]) {
        const o = root.getObjectByName(nm);
        if (o) o.scale.set(DH_SCALE, 1, DH_SCALE);
      }
      const tricone = root.getObjectByName("TriconeBit");
      if (tricone) tricone.scale.setScalar(DH_SCALE);
      // Radially shrink horizontal BHA_Drill_Collars & BHA_Assembly around centerline (y = -270.072, z = 0)
      for (const nm of ["BHA_Drill_Collars", "BHA_Assembly"]) {
        const o = root.getObjectByName(nm) as Mesh | undefined;
        if (o?.isMesh) {
          const pos = o.geometry.getAttribute("position");
          for (let i = 0; i < pos.count; i++) {
            pos.setY(i, -270.072 + (pos.getY(i) - (-270.072)) * DH_SCALE);
            pos.setZ(i, pos.getZ(i) * DH_SCALE);
          }
          pos.needsUpdate = true;
          o.geometry.computeVertexNormals();
        }
      }
      // Radially shrink curved Wellbore_OpenHole & DrillString_Wellpath in O(N) using the exact analytical wellpath:
      // vertical (0, y, 0) for y >= -150; quarter-circle center (120, -150, 0) R=120 for x<120 & y<-150; horizontal (x, -270, 0) for x>=120.
      const shrinkAlongWellpath = (meshName: string) => {
        const o = root.getObjectByName(meshName) as Mesh | undefined;
        if (!o?.isMesh) return;
        const pos = o.geometry.getAttribute("position");
        for (let i = 0; i < pos.count; i++) {
          const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
          let cx: number, cy: number;
          if (vy >= -150 && vx < 40) {
            cx = 0; cy = vy;
          } else if (vx >= 120) {
            cx = vx; cy = -270;
          } else {
            const dx = vx - 120, dy = vy - (-150);
            const len = Math.hypot(dx, dy) || 1;
            cx = 120 + (dx / len) * 120;
            cy = -150 + (dy / len) * 120;
          }
          pos.setXYZ(i, cx + (vx - cx) * DH_SCALE, cy + (vy - cy) * DH_SCALE, vz * DH_SCALE);
        }
        pos.needsUpdate = true;
        o.geometry.computeVertexNormals();
      };
      shrinkAlongWellpath("Wellbore_OpenHole");
      shrinkAlongWellpath("DrillString_Wellpath");
    }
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
        applyRigGeometryFixes(gltf.scene);
        fixChemicalShelterPosts(gltf.scene);
        buildBopAndFlowline(gltf.scene);
        buildChemicalYard(gltf.scene);
        solidsControl = buildSolidsControl(gltf.scene);
        buildPowerUtilityArea(gltf.scene);
        partitionSurfaceRig(gltf.scene);
        buildHotspots();
      }
      if (gltf.animations.length) { mixer = new AnimationMixer(gltf.scene); for (const clip of gltf.animations) mixer.clipAction(clip).play(); }
      if (meta.paths) buildFlow(meta.paths);
      if (meta.labels) buildLabels(meta.labels);
      const dhPath = model.downhole && meta.paths?.find((p) => p.name === model.downhole!.path);
      if (dhPath) { hole = buildHolePath(dhPath.points_yup, model.downhole!.holeLength); buildMarkers(); }
      if (model.ground) { contact = new ContactShadows(model.ground.contact, quality().contactRes); scene.add(contact.plane); }
      if (!meta.cameras?.length) { const box = new Box3().setFromObject(gltf.scene); controls.target.copy(box.getCenter(new Vector3())); }
      loaded = true;
      (globalThis as Record<string, unknown>).__viewer3dDebug = {
        get surfaceRigVisible() { return surfaceRigVisible; },
        get cullingState() { return surfaceCulling.state; },
        get renderInfo() {
          return { ...sceneRenderInfo };
        },
        get tweenBusy() { return director.busy; },
        get visibleHotspotCount() {
          if (!hotspotRoot.visible) return 0;
          let n = 0;
          for (let i = 0; i < hotspotItems.length; i++) if (hotspotItems[i].obj.visible) n++;
          return n;
        },
        get cameraY() { return camera.position.y; },
        get cameraPosition() { return camera.position.toArray(); },
      };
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
            focusOnPoint(sphere.center.clone(), sphere.radius, resolveEquipmentInfo(obj.name));
            return true;
          },
          setTime: (time: TimeOfDay) => {
            if (settings) { settings = { ...settings, time }; applied = { ...applied, time }; }
            applyTime(time);
            renderOnce(0);
          },
          setFlow: (on: boolean) => {
            if (settings) { settings = { ...settings, flow: on }; applied = { ...applied, flow: on }; }
            flowRoot.visible = on && !seq.active;
            renderOnce(0);
          },
          dbgCam: () => ({ p: camera.position.toArray(), t: controls.target.toArray(), near: camera.near, fov: camera.fov }),
          dbgRoot: () => modelRoot,
          dbgInfo: () => renderer.info.render,
          surfaceRigVisible: () => surfaceRigVisible,
          cullingState: () => surfaceCulling.state,
          measureRender: () => {
            const prevAuto = renderer.info.autoReset;
            renderer.info.autoReset = false;
            renderer.info.reset();
            renderer.render(scene, camera);
            const snap = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
            renderer.info.autoReset = prevAuto;
            return snap;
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
      // Item 5: Start auto-orbiting right away on initial load from 0 angular velocity with smooth ease-in acceleration
      if (model.id === "rig") director.setOrbit(true);
      Object.assign(((globalThis as Record<string, unknown>).__V3D_DEBUG__ ??= {}) as object, batteryDebug);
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
    if (changed("quality")) { renderer.setPixelRatio(cappedPixelRatio(window.devicePixelRatio, mobile, QUALITY_PARAMS[s.quality].pixelRatio)); if (loaded) resize(width, height); }
    if (changed("time") || changed("fog")) applyTime(s.time);
    if (changed("hdri")) applyEnv(s.hdri);
    if (changed("shadows") || changed("quality")) applyShadows(s.shadows, s.quality);
    if (changed("ground") || changed("contact")) applyGround(s.ground);
    if (changed("flow")) flowRoot.visible = s.flow && !seq.active;
    if (changed("markers")) updateMarkers();
    if (changed("quality") && contact && model.ground) { scene.remove(contact.plane); contact.dispose(); contact = new ContactShadows(model.ground.contact, QUALITY_PARAMS[s.quality].contactRes); scene.add(contact.plane); applyGround(s.ground); }
    syncEffects(); syncTracer();
    if (changed("pathTrace") || changed("time") || changed("hdri") || changed("ground")) { traceDirty = true; markMoved(); }
    if (loaded) scheduler.invalidate();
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
    // The thin static GLB drill string must never show through the sequence's drill pipe / BHA (it reads as a thin needle).
    if (seq.active) { const ds = modelRoot.getObjectByName("DrillString_Wellpath"); if (ds && ds.visible) ds.visible = false; }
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

  // ---------- battery saver: scheduled rendering (see renderScheduler.ts) ----------
  let engineStarted = false;
  let camMovingUntil = 0;
  const camSig = () => {
    const p = camera.position, q = camera.quaternion, t = controls.target;
    return `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)},${q.x.toFixed(5)},${q.y.toFixed(5)},${q.z.toFixed(5)},${q.w.toFixed(5)},${t.x.toFixed(4)},${t.y.toFixed(4)},${t.z.toFixed(4)},${camera.fov.toFixed(3)},${camera.near.toFixed(4)}`;
  };
  let lastCamSig = "";
  function sceneActivity(): SceneActivity {
    const tracing = Boolean(settings?.pathTrace) && tracer != null && traceState !== "off" && traceState !== "failed" && traceState !== "done";
    const playback = (seq.active && seq.status.playing) || (follow.active && follow.playing);
    const interactive = director.busy || walk.active || follow.active || tracing || performance.now() < camMovingUntil || !loaded;
    const beaconOn = surfaceRigVisible && LOOKS[settings?.time ?? "day"].beacon > 0;
    const ambient = director.orbiting || flowRoot.visible || Boolean(settings?.spin) || beaconOn || seq.active || mixer != null || solidsControl != null;
    return { playback, interactive, ambient };
  }
  function sceneSignature() {
    return [
      camSig(), width, height, renderer.getPixelRatio(), loaded, settings ? JSON.stringify(settings) : "", currentView?.camera ?? "",
      seq.active, seq.status.progress.toFixed(5), seq.status.stageIndex, follow.active, follow.md.toFixed(3), walk.active, walk.root.position.y.toFixed(3),
      cutaway, under, surfaceRigVisible, satPad ? satPadReq : 0, hotspotItems.length, traceState, paused,
    ].join("|");
  }
  const scheduler = createRenderScheduler({
    render: () => frame(),
    activity: sceneActivity,
    signature: sceneSignature,
    dpr: () => renderer.getPixelRatio(),
    idleSleepMs: idleSleepMsFromSearch(typeof location !== "undefined" ? location.search : ""),
  });

  // User activity: any pointer, touch, wheel, key or UI control use resets the 30 s idle timer and wakes a sleeping viewer.
  const onActivity = () => scheduler.noteInput();
  const onPointerDownAct = (e: PointerEvent) => { if (e.target === renderer.domElement) scheduler.setPointerDown(true); else scheduler.noteInput(); };
  const onPointerUpAct = () => { scheduler.setPointerDown(false); scheduler.noteInput(); };
  const activityEvents = ["pointermove", "wheel", "touchstart", "touchmove", "keydown", "click", "change", "input"] as const;
  window.addEventListener("pointerdown", onPointerDownAct, { capture: true, passive: true });
  window.addEventListener("pointerup", onPointerUpAct, { capture: true, passive: true });
  window.addEventListener("pointercancel", onPointerUpAct, { capture: true, passive: true });
  for (const ev of activityEvents) window.addEventListener(ev, onActivity, { capture: true, passive: true });
  const detachActivity = () => {
    window.removeEventListener("pointerdown", onPointerDownAct, { capture: true });
    window.removeEventListener("pointerup", onPointerUpAct, { capture: true });
    window.removeEventListener("pointercancel", onPointerUpAct, { capture: true });
    for (const ev of activityEvents) window.removeEventListener(ev, onActivity, { capture: true });
  };
  const batteryDebug = {
    renderStats: () => scheduler.stats(),
    forceIdleSleepForTest: () => scheduler.forceIdleSleep(),
  };

  // ---------- frame ----------
  function renderOnce(dt: number) {
    if (contact && contactDirty && contact.plane.visible) { contact.update(renderer, scene, [...groundHide, ...outer, ...pad, ...mats, flowRoot, markerRoot, sky, labelRoot]); contactDirty = false; }
    if (!traceFrame()) {
      if (effects) { effects.setDofStrength(settings?.dofStrength ?? 50); effects.setFocus(follow.active ? follow.look : controls.target); effects.render(dt); }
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
    syncSurfaceCulling(dt);
    const tracing = settings?.pathTrace && (traceState === "tracing" || traceState === "done");
    if (!tracing) {
      if (surfaceRigVisible) mixer?.update(dt);
      if (flowRoot.visible) for (const m of flowMats) m.uniforms.uTime.value = t;
      if (settings?.spin) for (const b of bitSpin) b.node.rotateOnAxis(b.axis, b.rate * dt);
      if (surfaceRigVisible) solidsControl?.update(dt, t, true);
      seq.update(dt, Boolean(settings?.spin), Boolean(settings?.flow), surfaceRigVisible);
      if (formationWall) { const [cs, ci, cm] = seq.drilledExtents(); formationWall.setDrilled(cs, ci, cm, seq.active); }
      if (seq.active && markerRoot.visible) markerRoot.visible = false;
      const isCasingStage = SEQUENCE_STAGES[seq.status.stageIndex]?.kind === "casing";
      if (seq.active && seqFollowCam && !isCasingStage && !director.busy && !walk.active) {
        const desiredTarget = new Vector3(...seq.status.focus);
        const desiredPos = seqFollowPose(desiredTarget, new Vector3(...seq.status.tangent));
        const k = 1 - Math.exp(-dt * 4.0);
        camera.position.lerp(desiredPos, k);
        controls.target.lerp(desiredTarget, k);
        controls.update();
      }
    }
    const curLook = LOOKS[settings?.time ?? "day"];
    if (surfaceRigVisible && curLook.beacon > 0) {
      const pulse = 0.55 + 0.45 * Math.sin(t * 3.4);
      beaconMat.emissiveIntensity = 4.5 * curLook.beacon * pulse;
    }
    updateNear();
    updateLabelVisibility();
    if (surfaceRigVisible) updateHotspots();
    syncTeachingCard();
    renderOnce(dt);
    // Frame-rate reading for the status display.
    fpsWin.frames++;
    if (now - fpsWin.start >= 2000) {
      fpsWin.fps = (fpsWin.frames * 1000) / (now - fpsWin.start); fpsWin.frames = 0; fpsWin.start = now;
    }
    if (now - statusAt > 200) { statusAt = now; emitStatus(); }
    // Camera still easing (OrbitControls damping, follow-camera lerp)? Keep full-rate frames until it settles.
    const sig = camSig();
    if (sig !== lastCamSig && !director.orbiting) camMovingUntil = now + 250;
    lastCamSig = sig;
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
    if (loaded) scheduler.invalidate();
  }

  renderer.setPixelRatio(cappedPixelRatio(window.devicePixelRatio, mobile));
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
      wakeSurfaceRig(1.5);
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
        seqCamPreset = null;
        wakeSurfaceRig(1.5);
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
      seqCamPreset = preset;
      seqFollowCam = preset === "follow-bit";
      if (preset === "rig-floor" || preset === "full-wellbore") wakeSurfaceRig(1.5);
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
        flyTo(new Vector3(55, -75, 330), new Vector3(95, -115, 0), true, false);
      }
      emitStatus();
    },
    setHotspotsSuppressed(on) {
      if (hotspotsSuppressed === on) return;
      hotspotsSuppressed = on;
      updateHotspots();
      if (loaded) labels.render(scene, camera);
    },
    setPaused(on) {
      paused = on;
      scheduler.setCovered(on);
    },
    setFollowPlaying(on) { if (!follow.active) { if (on) startFollow(); return; } if (on && hole && follow.md >= hole.length - 1) follow.md = 0; follow.playing = on; emitStatus(); },
    setFollowDepth(md) { if (!hole) return; if (!follow.active) startFollow(); follow.playing = false; follow.md = Math.max(0, Math.min(hole.length, md)); markMoved(); emitStatus(); },
    start() { if (disposed) return; engineStarted = true; clock.getDelta(); fpsWin.start = performance.now(); fpsWin.frames = 0; scheduler.setHidden(false); scheduler.setCovered(paused); scheduler.start(); },
    stop() { engineStarted = false; scheduler.setHidden(true); },
    dispose() {
      disposed = true; scheduler.dispose(); detachActivity(); detachKeys(); walk.dispose(); seq.dispose(); satPad?.dispose(); director.dispose(); controls.dispose();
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
      hdrTex?.dispose(); presetEnvRT?.dispose(); roomEnvRT.dispose(); pmrem.dispose(); renderer.dispose();
      labels.domElement.remove();
      delete (globalThis as Record<string, unknown>).__viewer3dDebug;
      delete (globalThis as Record<string, unknown>).__V3D_DEBUG__;
    },
  };
}
