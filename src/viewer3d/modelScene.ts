import {
  ACESFilmicToneMapping, AdditiveBlending, NormalBlending, Vector2, AnimationMixer, BackSide, Box3, Clock, Color, CurvePath, DirectionalLight, DoubleSide, Fog,
  HemisphereLight, LineCurve3, Material, Mesh, MeshStandardMaterial, Object3D, PMREMGenerator, PerspectiveCamera, PointLight, Scene,
  ShaderMaterial, SphereGeometry, SRGBColorSpace, TubeGeometry, Vector3, WebGLRenderer, PCFSoftShadowMap, Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { ModelView, Vec3, ViewerModel } from "./models";

interface MetaPath { name: string; flow_order: number; branch: string | null; line_kind: "supply" | "return" | string; points_yup: Vec3[] }
interface MetaLabel { name: string; text: string; pos_yup: Vec3 }
interface MetaCamera { name: string; pos_yup: Vec3; lens: number }
interface ModelMeta { paths?: MetaPath[]; labels?: MetaLabel[]; cameras?: MetaCamera[] }

export interface ModelScene {
  setView(camera: string, animate?: boolean): void;
  setLabels(on: boolean): void;
  setGround(on: boolean): void;
  setFlow(on: boolean): void;
  resize(width: number, height: number): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

export interface SceneOptions { mobile: boolean; onProgress?: (pct: number) => void; onReady?: () => void; onError?: (message: string) => void }

const SUPPLY = new Color("#3aa8ff"), RETURN = new Color("#ff8a2a");

const flowVertex = `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const flowFragment = `
uniform float uTime; uniform float uLen; uniform float uSpacing; uniform float uSpeed; uniform vec3 uColor; uniform float uOpacity;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float s = fract((vUv.x * uLen - uTime * uSpeed) / uSpacing);
  float dash = smoothstep(0.0, 0.18, s) * (1.0 - smoothstep(0.42, 0.62, s));
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  vec3 col = uColor * (0.35 + 1.6 * dash + 0.5 * rim);
  gl_FragColor = vec4(col, uOpacity * (0.55 + 0.45 * dash));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Splits a polyline where it crosses ground level so the underground part can use the exaggerated (about 10x) radius. */
function splitAtGround(points: Vec3[], ground = -1): { pts: Vector3[]; under: boolean }[] {
  const out: { pts: Vector3[]; under: boolean }[] = [];
  let cur: Vector3[] = [], under = points[0][1] < ground;
  for (let i = 0; i < points.length; i++) {
    const p = new Vector3(...points[i]), isUnder = p.y < ground;
    if (i > 0 && isUnder !== under) {
      const a = new Vector3(...points[i - 1]), t = (ground - a.y) / (p.y - a.y), x = a.clone().lerp(p, t);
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

function skyDome() {
  const mat = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new Color("#0a1430") }, mid: { value: new Color("#3b2f5c") }, low: { value: new Color("#f08a4b") }, under: { value: new Color("#140f18") } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 under; varying vec3 vP;\nvoid main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mix(low, mid, smoothstep(0.0, 0.18, h)), top, smoothstep(0.18, 0.75, h)) : mix(low, under, smoothstep(0.0, 0.12, -h)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}",
  });
  const dome = new Mesh(new SphereGeometry(4000, 32, 16), mat);
  dome.renderOrder = -1; dome.frustumCulled = false;
  return dome;
}

/** Full-page viewer for one model: dusk light, orbit controls, camera views, animated mud flow, HTML labels. */
export function createModelScene(canvas: HTMLCanvasElement, labelHost: HTMLElement, model: ViewerModel, opts: SceneOptions): ModelScene {
  const { mobile } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9; renderer.outputColorSpace = SRGBColorSpace;
  if (!mobile) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap; }
  const labels = new CSS2DRenderer();
  labels.domElement.className = "v3d-labels";
  labelHost.appendChild(labels.domElement);

  const scene = new Scene();
  scene.fog = new Fog("#5a4660", 600, 3200);
  scene.add(skyDome());
  const pmrem = new PMREMGenerator(renderer);
  const envTex: Texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex; scene.environmentIntensity = 0.18;

  scene.add(new HemisphereLight("#7d8fe0", "#2a1f1a", 0.45));
  const sun = new DirectionalLight("#ff9a5c", 1.9);
  sun.position.set(-110, 42, 70); sun.target.position.set(5, 0, 5);
  if (!mobile) {
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 10, far: 400 });
  }
  scene.add(sun, sun.target);
  const rim = new DirectionalLight("#7088ff", 0.7); rim.position.set(70, 50, -90); scene.add(rim);
  const floorGlow = new PointLight("#ffcf8a", 60, 40, 2); floorGlow.position.set(0, 12, 0); scene.add(floorGlow);

  const camera = new PerspectiveCamera(50, 1, 0.05, 9000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxDistance = 2500; controls.minDistance = 1;
  controls.screenSpacePanning = true;

  const clock = new Clock();
  let mixer: AnimationMixer | null = null, meta: ModelMeta = {}, width = 1, height = 1, running = false, disposed = false, loaded = false;
  let currentView: ModelView | undefined, labelsOn = true, groundOn = true;
  const flowMats: ShaderMaterial[] = [], flowRoot = new Object3D(), labelRoot = new Object3D(), groundObjs: Object3D[] = [];
  const labelItems: { obj: CSS2DObject; under: boolean; width: number }[] = [];
  scene.add(flowRoot, labelRoot);
  let tween: { from: Vector3; to: Vector3; tFrom: Vector3; tTo: Vector3; start: number; dur: number } | null = null;

  const camMeta = (name: string) => meta.cameras?.find((c) => c.name === name);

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

  function applyFov() { camera.fov = currentView?.fitWidth ? 40 : fovFor(currentView); camera.aspect = width / height; camera.updateProjectionMatrix(); }

  function setView(name: string, animate = true) {
    const view = model.views.find((v) => v.camera === name) ?? model.views[0];
    currentView = view;
    if (!loaded) return;
    const { pos, target } = viewPose(view);
    applyFov();
    if (view.groundOff) setGround(false);
    if (animate && running) tween = { from: camera.position.clone(), to: pos, tFrom: controls.target.clone(), tTo: target, start: performance.now(), dur: 1100 };
    else { camera.position.copy(pos); controls.target.copy(target); controls.update(); }
    updateLabelVisibility();
  }

  const ndc = new Vector3(), placed: { x: number; y: number; w: number }[] = [], tmp = new Vector2();
  /** Which labels show: the right group for the view, then nearest first, skipping any that would overlap one already shown. */
  function updateLabelVisibility() {
    const far = camera.position.distanceTo(controls.target) > 260;
    placed.length = 0;
    const order = labelItems.map((item) => ({ item, d: camera.position.distanceToSquared(item.obj.position) })).sort((a, b) => a.d - b.d);
    for (const { item } of order) {
      const { obj, under } = item;
      let on = labelsOn && (far ? under : (!under || !groundOn));
      if (on) {
        ndc.copy(obj.position).project(camera);
        tmp.set((ndc.x + 1) * width / 2, (1 - ndc.y) * height / 2);
        const w = item.width, h = 22;
        if (ndc.z > 1 || placed.some((r) => Math.abs(r.x - tmp.x) < (r.w + w) / 2 + 4 && Math.abs(r.y - tmp.y) < h)) on = false;
        else placed.push({ x: tmp.x, y: tmp.y, w });
      }
      obj.visible = on;
    }
  }

  function setLabels(on: boolean) { labelsOn = on; updateLabelVisibility(); }
  function setGround(on: boolean) { groundOn = on; for (const o of groundObjs) o.visible = on; updateLabelVisibility(); }
  function setFlow(on: boolean) { flowRoot.visible = on; }

  function buildFlow(paths: MetaPath[]) {
    for (const path of [...paths].sort((a, b) => a.flow_order - b.flow_order)) {
      const back = path.line_kind === "return";
      for (const seg of splitAtGround(path.points_yup)) {
        const curve = polylineCurve(seg.pts); if (!curve.curves.length) continue;
        const len = curve.getLength();
        const radius = seg.under ? (back ? 1.9 : 0.85) : (back ? 0.24 : 0.22);
        const geo = new TubeGeometry(curve, Math.min(600, Math.max(8, Math.round(len / (seg.under ? 4 : 0.35)))), radius, mobile ? 8 : 12, false);
        const mat = new ShaderMaterial({
          vertexShader: flowVertex, fragmentShader: flowFragment, transparent: true, depthWrite: false, blending: seg.under && !back ? AdditiveBlending : NormalBlending, side: DoubleSide,
          uniforms: { uTime: { value: 0 }, uLen: { value: len }, uSpacing: { value: seg.under ? 16 : 1.4 }, uSpeed: { value: seg.under ? 22 : 2.2 }, uColor: { value: (back ? RETURN : SUPPLY).clone() }, uOpacity: { value: seg.under && back ? 0.55 : 0.95 } },
        });
        const tube = new Mesh(geo, mat); tube.renderOrder = back ? 2 : 3; tube.name = path.name;
        flowMats.push(mat); flowRoot.add(tube);
      }
    }
  }

  function buildLabels(list: MetaLabel[]) {
    const below = model.undergroundBelow ?? -Infinity;
    for (const l of list) {
      const el = document.createElement("div");
      const under = l.pos_yup[1] < below;
      el.className = under ? "v3d-label is-under" : "v3d-label";
      el.textContent = l.text;
      const obj = new CSS2DObject(el); obj.position.set(...l.pos_yup);
      labelRoot.add(obj); labelItems.push({ obj, under, width: l.text.length * (mobile ? 5.6 : 6.4) + 18 });
    }
  }

  function prepareModel(root: Object3D) {
    const ground = new Set(model.groundNodes);
    root.traverse((o) => {
      if (ground.has(o.name)) groundObjs.push(o);
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !mobile; mesh.receiveShadow = !mobile;
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[];
      for (const m of mats) {
        const std = m as MeshStandardMaterial;
        if (!std.isMeshStandardMaterial) continue;
        if (/Lamp/i.test(o.name)) { std.emissive = new Color("#ffd9a0"); std.emissiveIntensity = 3; }
        if (/Glass|Window/i.test(o.name)) { std.emissive = new Color("#ffb766"); std.emissiveIntensity = 0.6; }
      }
    });
  }

  async function load() {
    try {
      if (model.meta) { const res = await fetch(model.meta); if (!res.ok) throw new Error("meta " + res.status); meta = await res.json() as ModelMeta; }
      const draco = new DRACOLoader(); draco.setDecoderPath("/viewer3d/draco/"); draco.setDecoderConfig({ type: "wasm" });
      const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
      const gltf = await loader.loadAsync(model.glb, (e) => { if (e.total) opts.onProgress?.(Math.round((e.loaded / e.total) * 100)); });
      draco.dispose();
      if (disposed) return;
      prepareModel(gltf.scene); scene.add(gltf.scene);
      if (gltf.animations.length) { mixer = new AnimationMixer(gltf.scene); for (const clip of gltf.animations) mixer.clipAction(clip).play(); }
      if (meta.paths) buildFlow(meta.paths);
      if (meta.labels) buildLabels(meta.labels);
      if (!meta.cameras?.length) { const box = new Box3().setFromObject(gltf.scene); controls.target.copy(box.getCenter(new Vector3())); }
      loaded = true;
      setView(currentView?.camera ?? model.views[0]?.camera ?? "", false);
      renderer.compile(scene, camera);
      renderOnce();
      opts.onReady?.();
    } catch (err) {
      if (!disposed) opts.onError?.(err instanceof Error ? err.message : String(err));
    }
  }

  function renderOnce() { renderer.render(scene, camera); labels.render(scene, camera); }

  function frame() {
    const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime;
    if (tween) {
      const k = Math.min(1, (performance.now() - tween.start) / tween.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(tween.from, tween.to, e); controls.target.lerpVectors(tween.tFrom, tween.tTo, e);
      if (k >= 1) tween = null;
    }
    controls.update();
    mixer?.update(dt);
    for (const m of flowMats) m.uniforms.uTime.value = t;
    updateLabelVisibility();
    renderOnce();
  }

  controls.addEventListener("start", () => { tween = null; });

  load();

  return {
    setView, setLabels, setGround, setFlow,
    resize(w, h) {
      width = Math.max(1, w); height = Math.max(1, h);
      renderer.setSize(width, height, false); labels.setSize(width, height); applyFov();
      if (loaded && !running) renderOnce();
    },
    start() { if (running || disposed) return; running = true; clock.getDelta(); renderer.setAnimationLoop(frame); },
    stop() { running = false; renderer.setAnimationLoop(null); },
    dispose() {
      disposed = true; running = false; renderer.setAnimationLoop(null); controls.dispose();
      scene.traverse((o) => {
        const mesh = o as Mesh; if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]) {
          for (const v of Object.values(m)) if (v instanceof Texture) v.dispose();
          m.dispose();
        }
      });
      envTex.dispose(); pmrem.dispose(); renderer.dispose();
      labels.domElement.remove();
    },
  };
}
