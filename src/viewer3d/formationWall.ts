import { FLOOR_STACK } from "./floorStack";
// Vertical geological cross-section wall shown behind the downhole wellbore (Downhole / cutaway views only).
// Replaces the model's far-back Earth_Section bands (z = -60) and the flat horizontal Rock_Layer_Slabs while underground,
// so the slim glass wellbore (vertical, build curve, horizontal lateral) reads cleanly in front of stacked rock strata.
import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  FrontSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";

export const FORMATION_WALL_NAME = "Formation_CrossSection_Wall";

/** Wall placement (scene units; vertical depths are 10 m per unit, as in rig.glb). */
const WALL_Z = -0.012; // flush with the wellbore centreline / cutaway plane (z = 0), a hair behind so the half-pipe cut edges never z-fight
// Solid 3D bedrock block: the cutaway face stays at WALL_Z and the rock extends BACKWARD (-Z) behind the wellbore.
const BLOCK_DEPTH = 110;
// Recessed cut-rock backing just behind the deepest back half-pipe wall (surface hole radius x4 = 0.622).
const BACKING_Z = -0.78;
// Drawn hole radii at x4 (scene units): 311.2 mm, 222.3 mm, 158.75 mm diameters.
const R4_SURF = 0.6224, R4_INTER = 0.4446, R4_MAIN = 0.3175;
const X_MIN = -150, X_MAX = 560;
const Y_TOP = FLOOR_STACK.bedrockTop; // strictly below every surface floor slab (see floorStack.ts)
const Y_BOTTOM = -330;

// ---------- procedural strata ----------
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export interface FormationUnit {
  top: number; // depth (scene units) of the unit top
  bottom: number;
  base: string;
  dark: string;
  light: string;
  /** Bedding style. */
  style: "soil" | "sand" | "shale" | "sandstone" | "limestone" | "reservoir";
}

// Depths follow the model's existing formation bands (0-30, 30-95, 95-170, 170-255, 255-285, 285-330 scene units).
export const FORMATION_UNITS: FormationUnit[] = [
  { top: 0, bottom: 6, base: "#6b5238", dark: "#4a3726", light: "#8a6c4a", style: "soil" }, // topsoil / glacial overburden
  { top: 6, bottom: 30, base: "#9a7d59", dark: "#76603f", light: "#b89a72", style: "sand" }, // clay & sand
  { top: 30, bottom: 95, base: "#6d6b68", dark: "#52504e", light: "#8a8783", style: "shale" }, // grey shale
  { top: 95, bottom: 170, base: "#b49b74", dark: "#907a58", light: "#d0ba94", style: "sandstone" }, // sandstone
  { top: 170, bottom: 255, base: "#54545a", dark: "#3c3c42", light: "#6e6e74", style: "shale" }, // dark shale
  { top: 255, bottom: 285, base: "#c2a76a", dark: "#9c844c", light: "#dcc68c", style: "reservoir" }, // target reservoir (limy sandstone)
  { top: 285, bottom: 340, base: "#9b9c98", dark: "#7c7d7a", light: "#b8b9b4", style: "limestone" }, // carbonate / limestone
];

const UNITS = FORMATION_UNITS;

/** Return the geological formation unit at a given vertical depth in scene units (10 m per unit). */
export function getFormationUnitAtDepth(depthSceneUnits: number): FormationUnit {
  const d = Math.max(0, depthSceneUnits);
  for (let i = 0; i < FORMATION_UNITS.length; i++) {
    if (d < FORMATION_UNITS[i].bottom) return FORMATION_UNITS[i];
  }
  return FORMATION_UNITS[FORMATION_UNITS.length - 1];
}

/** Gentle geological undulation of a contact, in scene units, as a function of x. */
function makeWave(rand: () => number, amp: number) {
  const terms = Array.from({ length: 4 }, (_, i) => ({ k: (i + 1) * (0.012 + rand() * 0.02), p: rand() * Math.PI * 2, a: amp / (i + 1) }));
  return (x: number) => terms.reduce((s, t) => s + Math.sin(x * t.k + t.p) * t.a, 0);
}

function buildStrataCanvas(): HTMLCanvasElement {
  const W = 2048, H = 1024;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const rand = mulberry32(20261218);
  const sx = W / (X_MAX - X_MIN), sy = H / (Y_TOP - Y_BOTTOM);
  const px = (x: number) => (x - X_MIN) * sx;
  const py = (depth: number) => (depth + Y_TOP) * sy;

  const contactWave = UNITS.map(() => makeWave(rand, 1.1));
  const contact = (i: number, x: number) => UNITS[i].top + contactWave[i](x) * (i === 0 ? 0 : 1);

  // Base fills per unit, following the wavy contacts.
  const traceUnit = (i: number) => {
    const u = UNITS[i];
    g.beginPath();
    for (let x = X_MIN; x <= X_MAX; x += 2) { const y = py(contact(i, x)); if (x === X_MIN) g.moveTo(px(x), y); else g.lineTo(px(x), y); }
    for (let x = X_MAX; x >= X_MIN; x -= 2) g.lineTo(px(x), py(i + 1 < UNITS.length ? contact(i + 1, x) : u.bottom));
    g.closePath();
  };
  UNITS.forEach((u, i) => {
    traceUnit(i);
    const grd = g.createLinearGradient(0, py(u.top), 0, py(u.bottom));
    grd.addColorStop(0, u.light); grd.addColorStop(0.25, u.base); grd.addColorStop(1, css(mix(hex(u.base), hex(u.dark), 0.35)));
    g.fillStyle = grd;
    g.fill();
  });

  // Internal bedding: thin laminations that follow the unit's contacts.
  UNITS.forEach((u, i) => {
    g.save();
    traceUnit(i);
    g.clip();
    const spacing = u.style === "shale" ? 0.55 : u.style === "soil" ? 0.9 : u.style === "limestone" ? 1.6 : 1.1;
    const bedWave = makeWave(rand, u.style === "sandstone" || u.style === "reservoir" ? 0.9 : 0.45);
    for (let d = u.top + spacing * 0.5; d < u.bottom; d += spacing * (0.7 + rand() * 0.7)) {
      const dark = rand() > 0.45;
      const col = dark ? hex(u.dark) : hex(u.light);
      g.strokeStyle = css(col, u.style === "shale" ? 0.42 + rand() * 0.25 : 0.36 + rand() * 0.28);
      g.lineWidth = Math.max(1, sy * (u.style === "shale" ? 0.05 + rand() * 0.06 : 0.08 + rand() * 0.14));
      const off = rand() * 10;
      g.beginPath();
      for (let x = X_MIN; x <= X_MAX; x += 2) {
        const y = py(d + bedWave(x + off) + contactWave[i](x) * 0.6);
        if (x === X_MIN) g.moveTo(px(x), y); else g.lineTo(px(x), y);
      }
      g.stroke();
    }
    // Cross-bedding hints in the sandstones: short, low-angle lens strokes.
    if (u.style === "sandstone" || u.style === "reservoir" || u.style === "sand") {
      for (let n = 0; n < 260; n++) {
        const x = X_MIN + rand() * (X_MAX - X_MIN), d = u.top + rand() * (u.bottom - u.top);
        const len = 3 + rand() * 7, slope = (rand() - 0.5) * 0.35;
        g.strokeStyle = css(rand() > 0.5 ? hex(u.dark) : hex(u.light), 0.18);
        g.lineWidth = Math.max(1, sy * 0.07);
        g.beginPath(); g.moveTo(px(x), py(d)); g.quadraticCurveTo(px(x + len / 2), py(d + slope * len * 0.7), px(x + len), py(d + slope * len * 0.2)); g.stroke();
      }
    }
    // Limestone: faint blocky joints.
    if (u.style === "limestone") {
      for (let n = 0; n < 160; n++) {
        const x = X_MIN + rand() * (X_MAX - X_MIN), d = u.top + rand() * (u.bottom - u.top);
        g.strokeStyle = css(hex(u.dark), 0.16);
        g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(px(x), py(d)); g.lineTo(px(x + (rand() - 0.5) * 1.2), py(d + 0.8 + rand() * 1.4)); g.stroke();
      }
    }
    g.restore();
  });

  // Contact lines between units: a thin darker seam with a soft shadow just below.
  for (let i = 1; i < UNITS.length; i++) {
    for (const [dy, alpha, lw] of [[0.35, 0.10, 0.7], [0, 0.38, 0.12]] as const) {
      g.strokeStyle = `rgba(30,24,18,${alpha})`;
      g.lineWidth = Math.max(1.2, sy * lw);
      g.beginPath();
      for (let x = X_MIN; x <= X_MAX; x += 2) { const y = py(contact(i, x) + dy); if (x === X_MIN) g.moveTo(px(x), y); else g.lineTo(px(x), y); }
      g.stroke();
    }
  }

  // Grain: fine speckle so the rock reads as material, not flat paint.
  const img = g.getImageData(0, 0, W, H);
  const data = img.data;
  for (let p = 0; p < data.length; p += 4) {
    const n = (rand() - 0.5) * 26;
    data[p] = Math.max(0, Math.min(255, data[p] + n));
    data[p + 1] = Math.max(0, Math.min(255, data[p + 1] + n));
    data[p + 2] = Math.max(0, Math.min(255, data[p + 2] + n));
  }
  g.putImageData(img, 0, 0);

  // Depth shading: rock gets slightly darker and cooler with depth, with a soft lit band around the target reservoir.
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, "rgba(255,240,215,0.06)");
  shade.addColorStop(0.5, "rgba(0,0,0,0.06)");
  shade.addColorStop(1, "rgba(10,10,20,0.22)");
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  return c;
}

export interface FormationWall {
  root: Group;
  setVisible(on: boolean): void;
  /** Drilled extents along the well path for the surface, intermediate and main holes; the wall is carved open along the drilled hole. */
  setDrilled(surfS: number, interS: number, mainS: number, carved: boolean): void;
  dispose(): void;
}


// ---------- borehole channel geometry (back half tube along the well path) ----------
const CHANNEL_COLS = 15; // half arc, 14 quads
const CHANNEL_IDX = (CHANNEL_COLS - 1) * 6;
interface ChanSection { start: number; s: number[] }
let chanSectionCache: ChanSection[] = [];

function pathPoint(s: number): { x: number; y: number; nx: number; ny: number } {
  const KOP = -150, R = 120, LAT = -270, TOP = -0.5;
  const S_KOP = 149.5, S_EOB = 149.5 + 188.4956;
  if (s <= S_KOP) return { x: 0, y: TOP - s, nx: 1, ny: 0 };
  if (s <= S_EOB) {
    const a = Math.PI + (s - S_KOP) / R; // PI -> 3PI/2
    return { x: R + R * Math.cos(a), y: KOP + R * Math.sin(a), nx: -Math.sin(a), ny: Math.cos(a) };
  }
  return { x: R + (s - S_EOB), y: LAT, nx: 0, ny: 1 };
}

function radiusAt(s: number) {
  if (s <= 59.5 + 1e-4) return R4_SURF;
  if (s <= 139.5 + 1e-4) return R4_INTER;
  return R4_MAIN;
}

function channelSections(): ChanSection[] { return chanSectionCache; }

function buildChannelGeometry(): BufferGeometry {
  const S_END = 149.5 + 188.4956 + (250 - 120);
  const bounds: [number, number][] = [[0, 59.5], [59.5, 139.5], [139.5, S_END]];
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  chanSectionCache = [];
  for (const [s0, s1] of bounds) {
    const ss: number[] = [];
    const step = 1.0;
    for (let s = s0; s < s1 - 1e-6; s += step) ss.push(s);
    ss.push(s1);
    const startIdx = idx.length;
    const baseVert = pos.length / 3;
    ss.forEach((s, i) => {
      const p = pathPoint(s);
      const r = radiusAt(s) * 1.004;
      for (let j = 0; j < CHANNEL_COLS; j++) {
        const a = Math.PI + Math.PI * (j / (CHANNEL_COLS - 1)); // back half: -Z
        const c = Math.cos(a), sn = Math.sin(a);
        const rx = p.nx * c, ry = p.ny * c, rz = sn;
        pos.push(p.x + rx * r, p.y + ry * r, rz * r);
        nor.push(rx, ry, rz);
        uv.push(j / (CHANNEL_COLS - 1), i / 10);
      }
    });
    for (let i = 0; i < ss.length - 1; i++) {
      for (let j = 0; j < CHANNEL_COLS - 1; j++) {
        const a = baseVert + i * CHANNEL_COLS + j, b = a + 1, c = a + CHANNEL_COLS, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    chanSectionCache.push({ start: startIdx, s: ss });
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.setDrawRange(0, 0);
  return g;
}

export function createFormationWall(maxAnisotropy = 8): FormationWall {
  const root = new Group();
  root.name = FORMATION_WALL_NAME;
  root.visible = false;

  const tex = new CanvasTexture(buildStrataCanvas());
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = tex.wrapT = RepeatWrapping;

  const w = X_MAX - X_MIN, h = Y_TOP - Y_BOTTOM;
  // Solid closed box (FrontSide): front face = open cutaway plane, rock extends backward to WALL_Z - BLOCK_DEPTH.
  const geo = new BoxGeometry(w, h, BLOCK_DEPTH);
  {
    // Map the strata texture by world position: front/back faces by (x, y); side faces by (z, y); top/bottom by (x, z).
    const p = geo.getAttribute("position"), n = geo.getAttribute("normal"), uv = geo.getAttribute("uv");
    const cx = (X_MIN + X_MAX) / 2, cy = (Y_TOP + Y_BOTTOM) / 2, cz = WALL_Z - BLOCK_DEPTH / 2;
    for (let i = 0; i < p.count; i++) {
      const wx = p.getX(i) + cx, wy = p.getY(i) + cy, wz = p.getZ(i) + cz;
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
      let u: number, v: number;
      if (ay > 0.5) { u = (wx - X_MIN) / w; v = (wz - (WALL_Z - BLOCK_DEPTH)) / BLOCK_DEPTH; }
      else if (ax > 0.5) { u = (wz - (WALL_Z - BLOCK_DEPTH)) / w; v = (wy - Y_BOTTOM) / h; }
      else { u = (wx - X_MIN) / w; v = (wy - Y_BOTTOM) / h; }
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
  }
  const mat = new MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, side: FrontSide });
  const wall = new Mesh(geo, mat);
  wall.name = FORMATION_WALL_NAME + "_Face";
  wall.position.set((X_MIN + X_MAX) / 2, (Y_TOP + Y_BOTTOM) / 2, WALL_Z - BLOCK_DEPTH / 2);
  wall.castShadow = false;
  wall.receiveShadow = false;
  root.add(wall);

  // Carve the drilled hole out of the wall: fragments inside the drilled borehole (in the XY well-path plane) are cut away,
  // so the rock meets the hole edges exactly and the back half of the glass hole/casing shows recessed in the carved channel.
  const cut = {
    uSurfEnd: { value: 0 },
    uInterEnd: { value: 0 },
    uMainEnd: { value: 0 },
    uCarved: { value: 0 },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, cut);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFormPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFormPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vFormPos;
uniform float uSurfEnd;
uniform float uInterEnd;
uniform float uMainEnd;
uniform float uCarved;
float formEdge = 1e9;
const float F_TOP = -0.5, F_KOP = -150.0, F_R = 120.0, F_LAT = -270.0, F_TD = 250.0;
const float R4S = 0.6224, R4I = 0.4446, R4M = 0.3175;
const float S_KOP = 149.5;
const float S_EOB = 149.5 + 188.4956;
const float S_SURF_SHOE = 59.5;
const float S_INTER_SHOE = 139.5;
// Closest point on the well path: returns distance in .x and path distance s in .y.
vec2 pathDist(vec2 q) {
  float best = 1e9, bs = 0.0;
  // vertical section
  float cy = clamp(q.y, F_KOP, F_TOP);
  float d = length(q - vec2(0.0, cy));
  if (d < best) { best = d; bs = F_TOP - cy; }
  // build curve: centre (R, KOP), arc from angle PI to 3PI/2
  vec2 rel = q - vec2(F_R, F_KOP);
  float a = atan(rel.y, rel.x);
  if (a < 0.0) a += 6.2831853;
  float ac = clamp(a, 3.14159265, 4.71238898);
  vec2 pa = vec2(F_R, F_KOP) + F_R * vec2(cos(ac), sin(ac));
  d = length(q - pa);
  if (d < best) { best = d; bs = S_KOP + F_R * (ac - 3.14159265); }
  // lateral
  float cx = clamp(q.x, F_R, F_TD);
  d = length(q - vec2(cx, F_LAT));
  if (d < best) { best = d; bs = S_EOB + (cx - F_R); }
  return vec2(best, bs);
}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
if (uCarved > 0.5 && vFormPos.z > -0.062) {
  vec2 pd = pathDist(vFormPos.xy);
  float s = pd.y;
  float rr = -1.0;
  if (s <= S_SURF_SHOE + 0.001) { if (s <= uSurfEnd) rr = R4S; }
  else if (s <= S_INTER_SHOE + 0.001) { if (s <= uInterEnd) rr = R4I; }
  else { if (s <= uMainEnd) rr = R4M; }
  if (rr > 0.0) {
    // round bottom at the bit: the channel ends in a rounded tip at the drilled depth
    formEdge = pd.x - rr;
    if (formEdge < 0.0) discard;
  }
}`);
    // subtle darker rim of freshly cut rock right at the hole edge
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
{
  // Crisp sedimentary bedding + rock grain computed per pixel from world position, so it stays sharp in close-ups.
  vec2 q = vFormPos.xy;
  float wob = sin(q.x * 0.045 + 1.3) * 0.9 + sin(q.x * 0.13 + 0.4) * 0.35 + sin(q.x * 0.31) * 0.12;
  float yy = q.y + wob;
  float beds = sin(yy * 4.2) * 0.5 + sin(yy * 9.7 + 1.1) * 0.3 + sin(yy * 21.0 + 2.0) * 0.2;
  float lam = sin(yy * 47.0 + sin(q.x * 0.2) * 1.5);
  float grain = fract(sin(dot(floor(q * 38.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  float grain2 = fract(sin(dot(floor(q * 11.0), vec2(39.346, 11.135))) * 24634.6345) - 0.5;
  diffuseColor.rgb *= 1.0 + beds * 0.075 + lam * 0.035 + grain * 0.11 + grain2 * 0.06;
}`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
if (formEdge < 0.16 && formEdge >= 0.0) { diffuseColor.rgb *= mix(0.66, 1.0, smoothstep(0.0, 0.16, formEdge)); }`);
  };
  mat.customProgramCacheKey = () => "formation-wall-carved";

  // Dark recessed cut-rock backing behind the carved opening, so the borehole never shows the background through the block.
  const backGeo = new PlaneGeometry(w, h);
  const backMat = new MeshStandardMaterial({ map: tex, color: "#5a5148", roughness: 1, metalness: 0, side: FrontSide });
  const backing = new Mesh(backGeo, backMat);
  backing.name = FORMATION_WALL_NAME + "_CutRockBacking";
  backing.position.set((X_MIN + X_MAX) / 2, (Y_TOP + Y_BOTTOM) / 2, BACKING_Z);
  root.add(backing);

  // Dark cut-rock wall of the borehole channel: the back half (-Z) of a tube along the well path, radius = the drilled
  // hole radius of that section (x4), drawn only up to the drilled depth of each section.
  const chanGeo = buildChannelGeometry();
  const chanMat = new MeshStandardMaterial({ color: "#3a332c", roughness: 1, metalness: 0, side: BackSide });
  const channel = new Mesh(chanGeo, chanMat);
  channel.name = FORMATION_WALL_NAME + "_BoreholeChannel";
  channel.frustumCulled = false;
  channel.visible = false;
  root.add(channel);
  const sections = channelSections();

  return {
    root,
    setVisible(on: boolean) { root.visible = on; },
    setDrilled(surfS: number, interS: number, mainS: number, carved: boolean) {
      cut.uSurfEnd.value = surfS; cut.uInterEnd.value = interS; cut.uMainEnd.value = mainS; cut.uCarved.value = carved ? 1 : 0;
      channel.visible = carved;
      if (carved) {
        const ends = [surfS, interS, mainS];
        chanGeo.clearGroups();
        let groups = 0;
        for (let k = 0; k < 3; k++) {
          const sec = sections[k];
          let last = -1;
          for (let i = 0; i < sec.s.length; i++) if (sec.s[i] <= ends[k] + 1e-4) last = i;
          if (last >= 1) { chanGeo.addGroup(sec.start, last * CHANNEL_IDX, 0); groups++; }
        }
        chanGeo.setDrawRange(0, groups ? Infinity : 0);
        channel.visible = groups > 0;
      }
    },
    dispose() { geo.dispose(); mat.dispose(); backGeo.dispose(); backMat.dispose(); chanGeo.dispose(); chanMat.dispose(); tex.dispose(); },
  };
}

