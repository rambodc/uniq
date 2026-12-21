// 6-Stage Telescoping Drilling & Casing Animation along a directional well path
// (vertical surface + intermediate, then main hole: kickoff -> build curve -> horizontal lateral),
// using the ORIGINAL rig.glb BHA + tricone bit, light see-through glass hole/casing walls,
// and calm synced top-side rig motion (drawworks locked on the rig floor).
//
// Visual diameters are drawn at x20 real size, exactly like the original rig.glb wellbore in the Explore view,
// so the hole, casing, drill pipe and BHA are big and easy to see (Rambod, Dec 18 2026).
import {
  BufferAttribute,
  Matrix3,
  Matrix4,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { createDownholeFluidJets, type PathFrame } from "./downholeFluidJets";

export type SequenceAction = "Drilling" | "Tripping Out" | "Tripping In" | "Running Casing" | "Cementing" | "Standby";

export interface SequenceStageDef {
  id: number;
  short: string;
  label: string;
  kind: "drill" | "casing";
  fromDepthM: number;
  toDepthM: number;
  toolSizeLabel: string;
  radius: number;
}

/** Drawn diameter scale relative to real life (was x20 in Drop 4). */
// Same drawn size as the original rig.glb wellbore in the regular Explore / Downhole view (real diameters x20).
export const VISUAL_SCALE = 4;
const K = VISUAL_SCALE / 1000 / 2; // mm diameter -> scene radius

export const R_SURF_HOLE = 311.2 * K;
export const R_SURF_CASING = 244.5 * K;
export const R_INTER_HOLE = 222.3 * K;
export const R_INTER_CASING = 177.8 * K;
export const R_MAIN_HOLE = 158.75 * K;
export const R_LINER = 114.3 * K;
export const R_DRILL_PIPE = 101.6 * K;

export const SEQUENCE_STAGES: SequenceStageDef[] = [
  { id: 0, short: "1. Surface Hole", label: "1. Drill Surface Hole", kind: "drill", fromDepthM: 0, toDepthM: 600, toolSizeLabel: '311 mm (12-1/4") bit', radius: R_SURF_HOLE },
  { id: 1, short: "2. Surface Casing", label: "2. Run & Cement Surface Casing", kind: "casing", fromDepthM: 0, toDepthM: 600, toolSizeLabel: '244.5 mm (9-5/8") casing', radius: R_SURF_CASING },
  { id: 2, short: "3. Inter. Hole", label: "3. Drill Intermediate Hole", kind: "drill", fromDepthM: 600, toDepthM: 1400, toolSizeLabel: '222 mm (8-3/4") bit', radius: R_INTER_HOLE },
  { id: 3, short: "4. Inter. Casing", label: "4. Run & Cement Inter. Casing", kind: "casing", fromDepthM: 0, toDepthM: 1400, toolSizeLabel: '177.8 mm (7" 23#) casing', radius: R_INTER_CASING },
  { id: 4, short: "5. Main Hole", label: "5. Drill Main Hole (KOP + Horizontal)", kind: "drill", fromDepthM: 1400, toDepthM: 2800, toolSizeLabel: '159 mm (6-1/4") bit', radius: R_MAIN_HOLE },
  { id: 5, short: "6. Production Liner", label: "6. Run & Cement Production Liner", kind: "casing", fromDepthM: 0, toDepthM: 2800, toolSizeLabel: '114.3 mm (4-1/2") liner', radius: R_LINER },
];

export type SequenceCameraPreset = "follow-bit" | "half-pipe" | "rig-floor" | "full-wellbore";

export interface SequenceStatus {
  active: boolean;
  playing: boolean;
  speed: number;
  halfPipe: boolean;
  progress: number; // 0..1 across all 6 stages
  stageIndex: number; // 0..5
  stageLabel: string;
  action: SequenceAction;
  depthM: number; // live real-world MD in metres (0..2800)
  toolSizeLabel: string;
  standNumber: number;
  rackedStands: number;
  focusY: number; // live scene Y of bit/casing shoe for camera tracking
  focus: [number, number, number]; // live scene position of bit/casing shoe
  tangent: [number, number, number]; // drilling direction at the bit
}

const DRILL_STAGE_SECONDS = 8.0;
const CASING_STAGE_SECONDS = 2.5; // fast casing set (2–3 s max)
const MAX_RACKED_STANDS = 24;

// ---------- Well path (scene units; vertical depths use 10 m per unit, as in rig.glb) ----------
const TOP_Y = -0.5;
const S_SURF_SHOE_Y = -60; // 600 m
const S_INTER_SHOE_Y = -140; // 1,400 m
const KOP_Y = -150; // kickoff point just below the intermediate shoe
const BUILD_R = 120; // build radius, same curve as the original rig.glb well path
const LAT_Y = KOP_Y - BUILD_R; // -270
const EOB_X = BUILD_R; // end of build
const TD_X = 250; // end of the horizontal lateral

interface Station { s: number; p: Vector3; t: Vector3; n: Vector3; b: Vector3 }

function buildPath(): { st: Station[]; sSurfShoe: number; sInterShoe: number; sKop: number; sEob: number; sTd: number } {
  const raw: { p: Vector3; t: Vector3 }[] = [];
  const down = new Vector3(0, -1, 0);
  for (let y = TOP_Y; y > KOP_Y + 1e-6; y -= 2) raw.push({ p: new Vector3(0, y, 0), t: down.clone() });
  raw.push({ p: new Vector3(0, KOP_Y, 0), t: down.clone() });
  const ARC = 60;
  for (let i = 1; i <= ARC; i++) {
    const a = (i / ARC) * Math.PI * 0.5;
    raw.push({ p: new Vector3(BUILD_R * (1 - Math.cos(a)), KOP_Y - BUILD_R * Math.sin(a), 0), t: new Vector3(Math.sin(a), -Math.cos(a), 0) });
  }
  for (let x = EOB_X + 3; x < TD_X - 1e-6; x += 3) raw.push({ p: new Vector3(x, LAT_Y, 0), t: new Vector3(1, 0, 0) });
  raw.push({ p: new Vector3(TD_X, LAT_Y, 0), t: new Vector3(1, 0, 0) });
  const st: Station[] = [];
  let s = 0;
  const side = new Vector3(0, 0, 1);
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) s += raw[i].p.distanceTo(raw[i - 1].p);
    const t = raw[i].t.clone().normalize();
    const n = new Vector3().crossVectors(t, side).normalize(); // lies in the XY plane
    st.push({ s, p: raw[i].p, t, n, b: side.clone() });
  }
  const sAtY = (y: number) => TOP_Y - y;
  const sKop = sAtY(KOP_Y);
  const sEob = sKop + BUILD_R * Math.PI * 0.5;
  return { st, sSurfShoe: sAtY(S_SURF_SHOE_Y), sInterShoe: sAtY(S_INTER_SHOE_Y), sKop, sEob, sTd: sEob + (TD_X - EOB_X) };
}

const PATH = buildPath();
const ST = PATH.st;

function samplePathInto(s: number, out: PathFrame): void {
  const sc = Math.max(0, Math.min(ST[ST.length - 1].s, s));
  let lo = 0, hi = ST.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ST[mid].s <= sc) lo = mid; else hi = mid; }
  const a = ST[lo], c = ST[hi];
  const f = c.s > a.s ? (sc - a.s) / (c.s - a.s) : 0;
  out.p.copy(a.p).lerp(c.p, f);
  out.t.copy(a.t).lerp(c.t, f).normalize();
  out.n.copy(a.n).lerp(c.n, f).normalize();
  out.b.copy(a.b);
}

function samplePath(s: number): { p: Vector3; t: Vector3; n: Vector3; b: Vector3 } {
  const sc = Math.max(0, Math.min(ST[ST.length - 1].s, s));
  let lo = 0, hi = ST.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ST[mid].s <= sc) lo = mid; else hi = mid; }
  const a = ST[lo], c = ST[hi];
  const f = c.s > a.s ? (sc - a.s) / (c.s - a.s) : 0;
  return { p: a.p.clone().lerp(c.p, f), t: a.t.clone().lerp(c.t, f).normalize(), n: a.n.clone().lerp(c.n, f).normalize(), b: a.b.clone() };
}

/** Index of the last station with s <= value (at least 0). */
function stationBefore(s: number) {
  let lo = 0, hi = ST.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ST[mid].s <= s) lo = mid; else hi = mid; }
  return ST[hi].s <= s ? hi : lo;
}

const RADIAL = 28;

interface Tube { mesh: Mesh; idxPerRing: number; cols: number }

/** Tube along the well path; vertices are laid out ring by ring so a draw range shows the tube up to any distance. */
function buildTube(radius: number, half: boolean, mat: MeshStandardMaterial, name: string, radiusFn?: (s: number) => number): Tube {
  const cols = half ? RADIAL / 2 + 1 : RADIAL;
  const quads = half ? RADIAL / 2 : RADIAL;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  // Half-pipe keeps the BACK half (-Z), so its open cut faces the front (+Z) camera directly and the glass wraps behind the bit/BHA.
  const start = half ? Math.PI : 0;
  const arc = half ? Math.PI : Math.PI * 2;
  for (const stt of ST) {
    const r = radiusFn ? radiusFn(stt.s) : radius;
    for (let j = 0; j < cols; j++) {
      const a = start + arc * (j / quads);
      const c = Math.cos(a), sn = Math.sin(a);
      const nx = stt.n.x * c + stt.b.x * sn, ny = stt.n.y * c + stt.b.y * sn, nz = stt.n.z * c + stt.b.z * sn;
      pos.push(stt.p.x + nx * r, stt.p.y + ny * r, stt.p.z + nz * r);
      nor.push(nx, ny, nz);
    }
  }
  for (let i = 0; i < ST.length - 1; i++) {
    for (let j = 0; j < quads; j++) {
      const j2 = (j + 1) % cols;
      const a = i * cols + j, b = i * cols + j2, c = (i + 1) * cols + j, d = (i + 1) * cols + j2;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  g.setDrawRange(0, 0);
  const mesh = new Mesh(g, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  return { mesh, idxPerRing: quads * 6, cols };
}

export interface DownholeSequenceController {
  readonly root: Group;
  readonly active: boolean;
  readonly halfPipe: boolean;
  readonly status: SequenceStatus;
  bindRig(modelRoot: Object3D): void;
  setActive(on: boolean): void;
  setPlaying(on: boolean): void;
  setSpeed(speed: number): void;
  setHalfPipe(on: boolean): void;
  setProgress(p: number): void;
  jumpToStage(stageIndex: number): void;
  update(dt: number, spinEnabled: boolean, flowEnabled: boolean, surfaceVisible?: boolean): void;
  /** Drilled extents along the well path (scene units) of the surface, intermediate and main holes. */
  drilledExtents(): [number, number, number];
  dispose(): void;
}

// Original rig.glb BHA geometry (model units, x20): bit tip and top of the drill collars along +X at y=-270.072.
const BIT_TIP_X = 423.15;
const BHA_TOP_X = 383.6;
// Bottom of the thin drill-collar rod = top of the wider BHA top collar (model units).
const WIDE_BHA_TOP_X = 403.2;
const BHA_AXIS_Y = -270.072;
const GLB_TO_VIS = VISUAL_SCALE / 20;

function glass(color: string, opacity: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.05, transparent: true, opacity, depthWrite: false, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      "float fresRim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.4);\n\tdiffuseColor.a = clamp(diffuseColor.a + fresRim * 0.6, 0.0, 0.9);\n\toutgoingLight = mix(outgoingLight, vec3(0.92, 0.96, 1.0), fresRim * 0.55);\n\t#include <opaque_fragment>",
    );
  };
  m.customProgramCacheKey = () => "downhole-glass-rim";
  return m;
}

export function createDownholeSequence(): DownholeSequenceController {
  const root = new Group();
  root.name = "DownholeSequence_Root";
  root.visible = false;

  const wellboreGroup = new Group();
  wellboreGroup.name = "DownholeSequence_Wellbore";
  root.add(wellboreGroup);

  // Light see-through glass walls (no outer brown shell / strata cylinder: only the drilled hole itself).
  const holeSurfMat = glass("#c9a98a", 0.34);
  const holeInterMat = glass("#bd9a7c", 0.34);
  const holeMainMat = glass("#b3917a", 0.34);
  const cemMat = glass("#dfe5ea", 0.14);
  const casSurfMat = glass("#6f9bd0", 0.5);
  const casInterMat = glass("#4aa3d6", 0.5);
  const linerMat = glass("#3cc2b8", 0.52);
  const drillPipeMat = new MeshStandardMaterial({ color: "#a3adbb", roughness: 0.32, metalness: 0.82, side: DoubleSide });
  const mudDownMat = new MeshStandardMaterial({ color: "#38a6ff", emissive: "#1565c0", emissiveIntensity: 0.9, roughness: 0.2, transparent: true, opacity: 0.85 });
  const mudUpMat = new MeshStandardMaterial({ color: "#ff9b3d", emissive: "#d95b12", emissiveIntensity: 0.85, roughness: 0.3, transparent: true, opacity: 0.8 });
  const standMat = new MeshStandardMaterial({ color: "#8d99a8", roughness: 0.36, metalness: 0.78 });

  let halfPipe = true; // default ON: open half-pipe cutaway so the inside of the hole reads clearly
  // Drilled extents (path distance s) of each hole section, for carving the formation wall.
  let cutSurfS = 0, cutInterS = PATH.sSurfShoe, cutMainS = PATH.sInterShoe;

  const tubes: { t: Tube; radius: number; mat: MeshStandardMaterial; name: string; radiusFn?: (s: number) => number }[] = [];
  function makeTube(radius: number, mat: MeshStandardMaterial, name: string, radiusFn?: (s: number) => number, order = 2) {
    const t = buildTube(radius, halfPipe, mat, name, radiusFn);
    t.mesh.renderOrder = order;
    wellboreGroup.add(t.mesh);
    const rec = { t, radius, mat, name, radiusFn };
    tubes.push(rec);
    return rec;
  }
  const holeSurf = makeTube(R_SURF_HOLE, holeSurfMat, "Seq_Hole_Surface");
  const holeInter = makeTube(R_INTER_HOLE, holeInterMat, "Seq_Hole_Intermediate");
  const holeMain = makeTube(R_MAIN_HOLE, holeMainMat, "Seq_Hole_Main");
  // Thin cement sheaths, snug between casing OD and hole wall
  const cemSurf = makeTube(R_SURF_HOLE * 0.985, cemMat, "Seq_Cement_Surface", undefined, 1);
  const cemInter = makeTube(R_INTER_HOLE * 0.985, cemMat, "Seq_Cement_Intermediate", undefined, 1);
  const cemLiner = makeTube(R_MAIN_HOLE * 0.985, cemMat, "Seq_Cement_Liner", undefined, 1);
  // Very thin steel casing tubes (single-wall shells) sitting close to the borehole wall
  const casSurf = makeTube(R_SURF_CASING, casSurfMat, "Seq_Casing_Surface", undefined, 3);
  const casInter = makeTube(R_INTER_CASING, casInterMat, "Seq_Casing_Intermediate", undefined, 3);
  const liner = makeTube(R_LINER, linerMat, "Seq_Liner_Production", undefined, 3);
  const drillPipe = makeTube(R_DRILL_PIPE, drillPipeMat, "Seq_DrillPipe", undefined, 0);
  drillPipe.t.mesh.renderOrder = 0;

  /** Like showSpan, but the tube always reaches (or slightly passes) s1: used for the drill pipe so it never stops short of the BHA top. */
  function showSpanReach(rec: { t: Tube }, s0: number, s1: number) {
    const g = rec.t.mesh.geometry;
    if (s1 - s0 < 0.3) { rec.t.mesh.visible = false; g.setDrawRange(0, 0); return; }
    rec.t.mesh.visible = true;
    const i0 = stationBefore(s0);
    let i1 = stationBefore(s1);
    if (ST[i1].s < s1 - 1e-4 && i1 < ST.length - 1) i1++;
    g.setDrawRange(i0 * rec.t.idxPerRing, Math.max(0, i1 - i0) * rec.t.idxPerRing);
  }

  // Solid connector sleeve: always bridges from the drill pipe into the top of the BHA (drill collars), anchored to
  // bhaTopS = bitS - bhaLen every frame, so the pipe joins the BHA with zero gap / lag at any depth, on the curve too.
  const connectorMat = drillPipeMat;
  const connector = new Mesh(new BufferGeometry(), connectorMat);
  connector.name = "Seq_DrillPipe_BHA_Connector";
  connector.frustumCulled = false;
  connector.renderOrder = 0;
  wellboreGroup.add(connector);
  function updateConnector(sA: number, sB: number) {
    const geo = new BufferGeometry();
    const cols = halfPipe ? RADIAL / 2 + 1 : RADIAL;
    const quads = halfPipe ? RADIAL / 2 : RADIAL;
    const start = halfPipe ? Math.PI : 0;
    const arc = halfPipe ? Math.PI : Math.PI * 2;
    const N = 10, r = R_DRILL_PIPE * 1.005;
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const fr = samplePath(sA + (sB - sA) * (i / N));
      for (let j = 0; j < cols; j++) {
        const a = start + arc * (j / quads);
        const c = Math.cos(a), sn = Math.sin(a);
        const nx = fr.n.x * c + fr.b.x * sn, ny = fr.n.y * c + fr.b.y * sn, nz = fr.n.z * c + fr.b.z * sn;
        pos.push(fr.p.x + nx * r, fr.p.y + ny * r, fr.p.z + nz * r);
        nor.push(nx, ny, nz);
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < quads; j++) {
      const j2 = (j + 1) % cols;
      const a = i * cols + j, b = i * cols + j2, c = (i + 1) * cols + j, d = (i + 1) * cols + j2;
      idx.push(a, c, b, b, c, d);
    }
    geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
    geo.setIndex(idx);
    connector.geometry.dispose();
    connector.geometry = geo;
  }

  function showSpan(rec: { t: Tube }, s0: number, s1: number) {
    const g = rec.t.mesh.geometry;
    if (s1 - s0 < 0.3) { rec.t.mesh.visible = false; g.setDrawRange(0, 0); return; }
    rec.t.mesh.visible = true;
    const i0 = stationBefore(s0), i1 = stationBefore(s1);
    g.setDrawRange(i0 * rec.t.idxPerRing, Math.max(0, i1 - i0) * rec.t.idxPerRing);
  }

  // ---------- Original rig.glb BHA + tricone bit (cloned on bind) ----------
  const bhaPose = new Group(); // position + orientation along the path tangent
  bhaPose.name = "DownholeSequence_OriginalBHA";
  const bhaSpin = new Group(); // spins the whole BHA + bit around its own axis (local +X)
  const bhaScale = new Group();
  const bhaHolder = new Group(); // shifts the bit tip to the origin
  bhaHolder.position.set(-BIT_TIP_X, -BHA_AXIS_Y, 0);
  bhaPose.add(bhaSpin);
  bhaSpin.add(bhaScale);
  bhaScale.add(bhaHolder);
  wellboreGroup.add(bhaPose);
  bhaPose.visible = false;
  const coneClones: { node: Object3D; axis: Vector3; base: Quaternion }[] = [];
  // Bend the rigid original BHA along the well path so it stays centred inside the curved hole on the kickoff build
  // (a straight BHA laid along the chord cuts toward the inside of the curve). Each vertex keeps its distance back from
  // the bit tip, measured along the path, and its radial offset is placed in the path frame at that station.
  const bhaRest = new Map<Mesh, { p: Float32Array; n: Float32Array | null }>();
  const m4a = new Matrix4(), m4b = new Matrix4(), m3 = new Matrix3(), va = new Vector3(), vn = new Vector3();
  function bendBha(bitS: number) {
    bhaPose.position.set(0, 0, 0);
    bhaPose.quaternion.identity();
    bhaPose.updateMatrixWorld(true);
    const invPose = new Matrix4().copy(bhaPose.matrixWorld).invert();
    bhaHolder.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
      mesh.frustumCulled = false;
      const geo = mesh.geometry as BufferGeometry;
      const pos = geo.getAttribute("position") as BufferAttribute;
      const nor = geo.getAttribute("normal") as BufferAttribute | undefined;
      let rest = bhaRest.get(mesh);
      if (!rest) {
        rest = { p: Float32Array.from(pos.array as ArrayLike<number>), n: nor ? Float32Array.from(nor.array as ArrayLike<number>) : null };
        bhaRest.set(mesh, rest);
      }
      m4a.multiplyMatrices(invPose, mesh.matrixWorld); // mesh local -> BHA pose space (bit tip at origin, axis +X)
      m4b.copy(mesh.matrixWorld).invert().multiply(bhaPose.matrixWorld); // BHA pose space -> mesh local
      m3.getNormalMatrix(m4a);
      for (let i = 0; i < pos.count; i++) {
        va.set(rest.p[i * 3], rest.p[i * 3 + 1], rest.p[i * 3 + 2]).applyMatrix4(m4a);
        const fr = samplePath(bitS + va.x); // local +X points downhole; the BHA body lies at local x <= 0
        // Pose-space axes mapped like setFromUnitVectors(+X -> tangent): local Y -> -n, local Z -> b.
        const wx = fr.p.x - fr.n.x * va.y + fr.b.x * va.z;
        const wy = fr.p.y - fr.n.y * va.y + fr.b.y * va.z;
        const wz = fr.p.z - fr.n.z * va.y + fr.b.z * va.z;
        va.set(wx, wy, wz).applyMatrix4(m4b);
        pos.setXYZ(i, va.x, va.y, va.z);
        if (nor && rest.n) {
          vn.set(rest.n[i * 3], rest.n[i * 3 + 1], rest.n[i * 3 + 2]).applyMatrix3(m3).normalize();
          const ax = fr.t.x * vn.x - fr.n.x * vn.y + fr.b.x * vn.z;
          const ay = fr.t.y * vn.x - fr.n.y * vn.y + fr.b.y * vn.z;
          const az = fr.t.z * vn.x - fr.n.z * vn.y + fr.b.z * vn.z;
          vn.set(ax, ay, az).transformDirection(m4b);
          nor.setXYZ(i, vn.x, vn.y, vn.z);
        }
      }
      pos.needsUpdate = true;
      if (nor) nor.needsUpdate = true;
    });
  }
  let bhaBound = false;
  const X_AXIS = new Vector3(1, 0, 0);

  // ---------- Mud circulation beads (inside the drill pipe / in the annulus; nothing jets out of the bit) ----------
  const flowGroup = new Group();
  wellboreGroup.add(flowGroup);
  const fluidJets = createDownholeFluidJets(samplePathInto);
  wellboreGroup.add(fluidJets.root);
  const downBeads: Mesh[] = [];
  const upBeads: Mesh[] = [];
  for (let i = 0; i < 18; i++) {
    const dm = new Mesh(new CylinderGeometry(R_DRILL_PIPE * 0.45, R_DRILL_PIPE * 0.45, 1.6, 8), mudDownMat);
    flowGroup.add(dm);
    downBeads.push(dm);
  }
  for (let i = 0; i < 36; i++) {
    const um = new Mesh(new CylinderGeometry(R_DRILL_PIPE * 0.16, R_DRILL_PIPE * 0.16, 1.2, 6), mudUpMat);
    flowGroup.add(um);
    upBeads.push(um);
  }
  const Y_AXIS = new Vector3(0, 1, 0);

  // ---------- Racked pipe stands ----------
  const rackedGroup = new Group();
  rackedGroup.name = "DownholeSequence_RackedStands";
  root.add(rackedGroup);
  const standGeo = new CylinderGeometry(0.085, 0.085, 27.0, 8);
  const stands: Mesh[] = [];
  for (let i = 0; i < MAX_RACKED_STANDS; i++) {
    const row = Math.floor(i / 8);
    const col = i % 8;
    const m = new Mesh(standGeo, standMat);
    m.position.set(-1.95 + col * 0.56, 22.5, 1.25 + row * 0.46);
    m.visible = false;
    rackedGroup.add(m);
    stands.push(m);
  }

  // ---------- Bound rig ----------
  const topDriveObjs: { obj: Object3D; baseY: number }[] = [];
  const drawworksObjs: Object3D[] = [];
  const staticDownholeObjs: Object3D[] = [];
  const extraSpinObjs: { obj: Object3D; baseRotX: number }[] = [];

  function bindRig(modelRoot: Object3D) {
    topDriveObjs.length = 0;
    drawworksObjs.length = 0;
    staticDownholeObjs.length = 0;
    extraSpinObjs.length = 0;

    const topRe = /^(Traveling_Block|DET_TravelingBlock_Sheave_Rims|Hook|TopDrive_Motor_Gearbox|TopDrive_Gooseneck_Links_Elevator|DET_TopDrive_|DrillString_Surface)/;
    const dwRe = /^(DET_Drawworks_|Drawworks_)/;
    const staticDhRe = /^(DrillString_Surface|Drill_Lines_Reeved|Spin_Marker_Stripes|MUD_Annulus_Return_Surface|Hole_Surface|Hole_Intermediate|Casing_Surface|Casing_Intermediate|Wellbore_OpenHole|DrillString_Wellpath|BHA_Assembly|BHA_Drill_Collars|TriconeBit)/;

    modelRoot.traverse((o) => {
      if (topRe.test(o.name)) topDriveObjs.push({ obj: o, baseY: o.position.y });
      if (dwRe.test(o.name)) drawworksObjs.push(o);
      if (staticDhRe.test(o.name)) staticDownholeObjs.push(o);
      if (o.name === "BHA_Assembly") extraSpinObjs.push({ obj: o, baseRotX: o.rotation.x });
    });

    if (!bhaBound) {
      for (const nm of ["BHA_Drill_Collars", "BHA_Assembly", "TriconeBit"]) {
        const src = modelRoot.getObjectByName(nm);
        if (!src) continue;
        const c = src.clone(true);
        c.visible = true;
        c.traverse((o) => { o.visible = true; });
        bhaHolder.add(c);
        if (nm === "TriconeBit") {
          for (const cn of c.children) {
            if (/^TriconeBit_Cone/.test(cn.name)) coneClones.push({ node: cn, axis: new Vector3(0, 1, 0), base: cn.quaternion.clone() });
          }
        }
      }
      bhaBound = bhaHolder.children.length > 0;
    }
  }

  // ---------- State ----------
  let active = false;
  let playing = false;
  let speed = 1;
  let progress = 0.08;
  let spinPhase = 0;
  let flowPhase = 0;

  const status: SequenceStatus = {
    active: false,
    playing: false,
    speed: 1,
    halfPipe: true,
    progress: 0.08,
    stageIndex: 0,
    stageLabel: SEQUENCE_STAGES[0].label,
    action: "Drilling",
    depthM: 280,
    toolSizeLabel: SEQUENCE_STAGES[0].toolSizeLabel,
    standNumber: 10,
    rackedStands: 0,
    focusY: -28,
    focus: [0, -28, 0],
    tangent: [0, -1, 0],
  };

  function rebuildTubes() {
    for (const rec of tubes) {
      wellboreGroup.remove(rec.t.mesh);
      rec.t.mesh.geometry.dispose();
    }
    const old = tubes.splice(0, tubes.length);
    const remap = new Map<string, { t: Tube; radius: number; mat: MeshStandardMaterial; name: string; radiusFn?: (s: number) => number }>();
    for (const rec of old) {
      const t = buildTube(rec.radius, halfPipe, rec.mat, rec.name, rec.radiusFn);
      t.mesh.renderOrder = rec.t.mesh.renderOrder;
      wellboreGroup.add(t.mesh);
      const nr = { ...rec, t };
      tubes.push(nr);
      remap.set(rec.name, nr);
    }
    for (const rec of [holeSurf, holeInter, holeMain, cemSurf, cemInter, cemLiner, casSurf, casInter, liner, drillPipe]) {
      const nr = remap.get(rec.name);
      if (nr) rec.t = nr.t;
    }
    for (const m of [holeSurfMat, holeInterMat, holeMainMat, cemMat, casSurfMat, casInterMat, linerMat]) m.needsUpdate = true;
  }

  const dwBase = new Map<Object3D, { p: Vector3; r: [number, number, number] }>();
  function restoreRig() {
    for (const t of topDriveObjs) t.obj.position.y = t.baseY;
    for (const o of staticDownholeObjs) o.visible = true;
  }

  // Top-drive stroke: 2 smooth up/down cycles per phase, calm amplitude.
  const stroke = (u: number, cycles = 2) => Math.sin(Math.max(0, Math.min(1, u)) * Math.PI * 2 * cycles);
  const TD_AMPLITUDE = 4.5;

  const qTmp = new Quaternion();

  function applyPose(dt: number, spinEnabled: boolean, flowEnabled: boolean, surfaceVisible = true) {
    const clamped = Math.max(0, Math.min(0.9999, progress));
    const stageFloat = clamped * SEQUENCE_STAGES.length;
    const stageIndex = Math.min(SEQUENCE_STAGES.length - 1, Math.floor(stageFloat));
    const localT = stageFloat - stageIndex;
    const st = SEQUENCE_STAGES[stageIndex];
    const { sSurfShoe, sInterShoe, sTd } = PATH;
    const sTop = 0;

    // drilled / run distances along the path
    let surfHoleS = sTop, interHoleS = sSurfShoe, mainHoleS = sInterShoe;
    cutSurfS = sTop; cutInterS = sSurfShoe; cutMainS = sInterShoe;
    let surfCasS = sTop, interCasS = sTop, linerS = sTop;
    let surfCem = false, interCem = false, linerCem = false;

    let showDrillString = false;
    let bitS = sTop;
    let bitHoleR = R_SURF_HOLE;
    let action: SequenceAction = "Drilling";
    let depthM = 0;
    let rackedCount = 0;
    let topDriveCycle = 0;

    if (stageIndex === 0) {
      action = "Drilling";
      showDrillString = true;
      bitS = sTop + (sSurfShoe - sTop) * localT;
      surfHoleS = bitS;
      depthM = 600 * localT;
      bitHoleR = R_SURF_HOLE;
      topDriveCycle = stroke(localT, 2);
    } else if (stageIndex === 1) {
      surfHoleS = sSurfShoe;
      if (localT < 0.36) {
        const u = localT / 0.36;
        action = "Tripping Out";
        showDrillString = true;
        bitS = sSurfShoe * (1 - u);
        depthM = 600 * (1 - u);
        bitHoleR = R_SURF_HOLE;
        rackedCount = Math.round(u * 8);
        topDriveCycle = stroke(u, 2);
      } else if (localT < 0.76) {
        const u = (localT - 0.36) / 0.40;
        action = "Running Casing";
        surfCasS = sTop + (sSurfShoe - sTop) * u;
        bitS = surfCasS;
        depthM = 600 * u;
        rackedCount = 8;
        topDriveCycle = stroke(u, 2);
      } else {
        const u = (localT - 0.76) / 0.24;
        action = "Cementing";
        surfCasS = sSurfShoe;
        surfCem = u > 0.02;
        bitS = sSurfShoe;
        depthM = 600;
        rackedCount = 8;
        topDriveCycle = 0;
      }
    } else if (stageIndex === 2) {
      surfHoleS = sSurfShoe; surfCasS = sSurfShoe; surfCem = true;
      showDrillString = true;
      bitHoleR = R_INTER_HOLE;
      if (localT < 0.22) {
        const u = localT / 0.22;
        action = "Tripping In";
        bitS = sTop + (sSurfShoe - sTop) * u;
        depthM = 600 * u;
        rackedCount = Math.round((1 - u) * 8);
        topDriveCycle = -stroke(u, 2);
      } else {
        const u = (localT - 0.22) / 0.78;
        action = "Drilling";
        bitS = sSurfShoe + (sInterShoe - sSurfShoe) * u;
        interHoleS = bitS;
        depthM = 600 + 800 * u;
        topDriveCycle = stroke(u, 2);
      }
    } else if (stageIndex === 3) {
      surfHoleS = sSurfShoe; surfCasS = sSurfShoe; surfCem = true;
      interHoleS = sInterShoe;
      if (localT < 0.36) {
        const u = localT / 0.36;
        action = "Tripping Out";
        showDrillString = true;
        bitS = sInterShoe * (1 - u);
        depthM = 1400 * (1 - u);
        bitHoleR = R_INTER_HOLE;
        rackedCount = Math.round(u * 16);
        topDriveCycle = stroke(u, 2);
      } else if (localT < 0.76) {
        const u = (localT - 0.36) / 0.40;
        action = "Running Casing";
        interCasS = sTop + (sInterShoe - sTop) * u;
        bitS = interCasS;
        depthM = 1400 * u;
        rackedCount = 16;
        topDriveCycle = stroke(u, 2);
      } else {
        action = "Cementing";
        interCasS = sInterShoe;
        interCem = localT > 0.78;
        bitS = sInterShoe;
        depthM = 1400;
        rackedCount = 16;
      }
    } else if (stageIndex === 4) {
      surfHoleS = sSurfShoe; surfCasS = sSurfShoe; surfCem = true;
      interHoleS = sInterShoe; interCasS = sInterShoe; interCem = true;
      showDrillString = true;
      bitHoleR = R_MAIN_HOLE;
      if (localT < 0.22) {
        const u = localT / 0.22;
        action = "Tripping In";
        bitS = sTop + (sInterShoe - sTop) * u;
        depthM = 1400 * u;
        rackedCount = Math.round((1 - u) * 16);
        topDriveCycle = -stroke(u, 2);
      } else {
        const u = (localT - 0.22) / 0.78;
        action = "Drilling";
        bitS = sInterShoe + (sTd - sInterShoe) * u;
        mainHoleS = bitS;
        depthM = 1400 + 1400 * u;
        topDriveCycle = stroke(u, 2);
      }
    } else {
      surfHoleS = sSurfShoe; surfCasS = sSurfShoe; surfCem = true;
      interHoleS = sInterShoe; interCasS = sInterShoe; interCem = true;
      mainHoleS = sTd;
      if (localT < 0.36) {
        const u = localT / 0.36;
        action = "Tripping Out";
        showDrillString = true;
        bitS = sTd * (1 - u);
        depthM = 2800 * (1 - u);
        bitHoleR = R_MAIN_HOLE;
        rackedCount = Math.round(u * MAX_RACKED_STANDS);
        topDriveCycle = stroke(u, 2);
      } else if (localT < 0.76) {
        const u = (localT - 0.36) / 0.40;
        action = "Running Casing";
        // Production liner run from surface, through the intermediate casing, round the build and out the lateral
        linerS = sTop + (sTd - sTop) * u;
        bitS = linerS;
        depthM = 2800 * u;
        rackedCount = MAX_RACKED_STANDS;
        topDriveCycle = stroke(u, 2);
      } else {
        action = "Cementing";
        linerS = sTd;
        linerCem = localT > 0.78;
        bitS = sTd;
        depthM = 2800;
        rackedCount = MAX_RACKED_STANDS;
      }
    }

    // Wellbore, cement, casing along the path
    cutSurfS = surfHoleS; cutInterS = interHoleS; cutMainS = mainHoleS;
    showSpan(holeSurf, sTop, surfHoleS);
    showSpan(holeInter, sSurfShoe, interHoleS);
    showSpan(holeMain, sInterShoe, mainHoleS);
    showSpan(casSurf, sTop, surfCasS);
    showSpan(casInter, sTop, interCasS);
    showSpan(liner, sTop, linerS);
    showSpan(cemSurf, sTop, surfCem && surfCasS >= sSurfShoe - 0.01 ? sSurfShoe : sTop);
    showSpan(cemInter, sSurfShoe, interCem && interCasS >= sInterShoe - 0.01 ? sInterShoe : sSurfShoe);
    showSpan(cemLiner, sInterShoe, linerCem && linerS >= sTd - 0.01 ? sTd : sInterShoe);

    // Original BHA + bit, scaled so the bit gauge matches the hole being drilled
    const bitScale = GLB_TO_VIS * (bitHoleR / R_MAIN_HOLE);
    const bhaLen = (BIT_TIP_X - BHA_TOP_X) * bitScale;
    bhaPose.visible = showDrillString && bhaBound;
    const bitFrame = samplePath(bitS);
    if (bhaPose.visible) {
      bhaPose.position.copy(bitFrame.p);
      // On the build curve a straight BHA laid along the bit tangent drifts off the curved path at its top, leaving the
      // drill pipe (which follows the path) visibly disconnected. Aim the BHA along the chord from the path point at the
      // BHA top to the bit, so the BHA top sits on the drill pipe end. Straight sections are unchanged.
      const bhaTopFrame = samplePath(Math.max(0, bitS - bhaLen));
      const chord = bitFrame.p.clone().sub(bhaTopFrame.p);
      bhaPose.quaternion.copy(qTmp.setFromUnitVectors(X_AXIS, chord.lengthSq() > 1e-6 ? chord.normalize() : bitFrame.t));
      bhaScale.scale.setScalar(bitScale);
      if (spinEnabled && (action === "Drilling" || !playing)) {
        const rate = action === "Drilling" ? 3.2 * Math.max(0.5, speed) : 1.2;
        spinPhase += dt * rate;
      }
      bhaSpin.rotation.x = spinPhase;
      for (const c of coneClones) { c.node.quaternion.copy(c.base); c.node.rotateOnAxis(c.axis, -spinPhase * 2.2); }
      bendBha(bitS);
    }

    // Drill pipe from the surface down to the top of the BHA
    // Overlap the drill pipe ~0.6 m into the top of the BHA / drill collars so they always join seamlessly.
    const pipeEnd = bitS - bhaLen + 0.6;
    drillPipe.t.mesh.visible = showDrillString && pipeEnd > 1.5;
    if (drillPipe.t.mesh.visible) showSpanReach(drillPipe, sTop, pipeEnd); else drillPipe.t.mesh.geometry.setDrawRange(0, 0);
    {
      const bhaTopS = bitS - bhaLen;
      // The rig.glb "drill collars" above the BHA top sub are a thin rod (radius ~0.09 vs drill pipe 0.20); the sleeve
      // covers them at full drill-pipe radius and overlaps into the wider BHA top collar.
      const wideTopS = bitS - (BIT_TIP_X - WIDE_BHA_TOP_X) * bitScale;
      const cA = Math.max(sTop, bhaTopS - 2.0), cB = Math.min(bitS, wideTopS + 0.6);
      connector.visible = showDrillString && bhaPose.visible && cB - cA > 0.5 && pipeEnd > 1.5;
      if (connector.visible) updateConnector(cA, cB);
    }

    // Real-time bit-nozzle fluid jets & formation-matched rock cuttings + mud circulation beads.
    const showFlow = flowEnabled && showDrillString && (action === "Drilling");
    fluidJets.update({
      dt,
      active: showFlow,
      playing,
      speed,
      spinEnabled,
      spinPhase,
      bitS,
      sTop,
      holeR: bitHoleR,
      pipeR: R_DRILL_PIPE,
    });
    flowGroup.visible = showFlow;
    if (showFlow) {
      flowPhase += dt * (1.4 * Math.max(0.5, speed));
      const sEnd = Math.max(2, pipeEnd);
      for (let i = 0; i < downBeads.length; i++) {
        const f = (i / downBeads.length + flowPhase * 0.12) % 1;
        const fr = samplePath(f * sEnd);
        downBeads[i].position.copy(fr.p);
        downBeads[i].quaternion.setFromUnitVectors(Y_AXIS, fr.t);
      }
      const annR = (bitHoleR + R_DRILL_PIPE) * 0.5;
      for (let i = 0; i < upBeads.length; i++) {
        const f = (i / upBeads.length + flowPhase * 0.09) % 1;
        const s = bitS - f * Math.max(1, bitS - sTop);
        const fr = samplePath(s);
        const a = (i % 2 === 0 ? 0.0 : Math.PI) + (i % 4 < 2 ? 0.6 : -0.6);
        const off = fr.n.clone().multiplyScalar(Math.cos(a) * annR).addScaledVector(fr.b, Math.sin(a) * annR * 0.9);
        upBeads[i].position.copy(fr.p).add(off);
        upBeads[i].quaternion.setFromUnitVectors(Y_AXIS, fr.t);
        upBeads[i].visible = s < pipeEnd + bhaLen * 0.2;
      }
    }

    rackedGroup.visible = surfaceVisible;
    if (surfaceVisible) {
      for (let i = 0; i < stands.length; i++) stands[i].visible = i < rackedCount;
      // Top drive / traveling block: gentle travel. Drawworks: locked on the rig floor (never moved or rotated).
      const dy = topDriveCycle * TD_AMPLITUDE;
      for (const t of topDriveObjs) t.obj.position.y = t.baseY + dy;
    }
    for (const d of drawworksObjs) {
      const base = dwBase.get(d);
      if (!base) dwBase.set(d, { p: d.position.clone(), r: [d.rotation.x, d.rotation.y, d.rotation.z] });
    }

    // Status
    const focusS = bitS;
    const ff = samplePath(focusS);
    status.active = active;
    status.playing = playing;
    status.speed = speed;
    status.halfPipe = halfPipe;
    status.progress = clamped;
    status.stageIndex = stageIndex;
    status.stageLabel = st.label;
    status.action = action;
    status.depthM = Math.round(depthM);
    status.toolSizeLabel = st.toolSizeLabel;
    status.standNumber = Math.max(1, Math.round(depthM / 27.5));
    status.rackedStands = rackedCount;
    status.focusY = ff.p.y;
    status.focus = [ff.p.x, ff.p.y, ff.p.z];
    status.tangent = [ff.t.x, ff.t.y, ff.t.z];
  }

  function activate() {
    active = true;
    root.visible = true;
    for (const o of staticDownholeObjs) o.visible = false;
  }

  return {
    root,
    get active() { return active; },
    get halfPipe() { return halfPipe; },
    status,
    bindRig,
    setActive(on: boolean) {
      if (on === active) return;
      if (on) { activate(); applyPose(0, true, true); }
      else {
        active = false;
        playing = false;
        root.visible = false;
        status.active = false;
        status.playing = false;
        restoreRig();
      }
    },
    setPlaying(on: boolean) {
      if (on && !active) activate();
      if (on && progress >= 0.995) progress = 0;
      playing = on;
      status.playing = playing;
      status.active = active;
    },
    setSpeed(s: number) {
      speed = Math.max(0.25, Math.min(8, s));
      status.speed = speed;
    },
    setHalfPipe(on: boolean) {
      if (on === halfPipe) return;
      halfPipe = on;
      status.halfPipe = on;
      rebuildTubes();
      if (active) applyPose(0, true, true);
    },
    setProgress(p: number) {
      if (!active) activate();
      progress = Math.max(0, Math.min(0.9999, p));
      applyPose(0, true, true);
    },
    jumpToStage(stageIndex: number) {
      const idx = Math.max(0, Math.min(SEQUENCE_STAGES.length - 1, stageIndex));
      if (!active) activate();
      const frac = SEQUENCE_STAGES[idx].kind === "casing" ? 0.58 : 0.38;
      progress = (idx + frac) / SEQUENCE_STAGES.length;
      applyPose(0, true, true);
    },
    drilledExtents() { return [cutSurfS, cutInterS, cutMainS]; },
    update(dt: number, spinEnabled: boolean, flowEnabled: boolean, surfaceVisible = true) {
      if (!active) {
        if (spinEnabled) for (const ex of extraSpinObjs) ex.obj.rotation.x += dt * 1.6;
        return;
      }
      if (playing) {
        const curStage = SEQUENCE_STAGES[Math.min(SEQUENCE_STAGES.length - 1, Math.floor(progress * SEQUENCE_STAGES.length))];
        const stageSec = curStage.kind === "casing" ? CASING_STAGE_SECONDS : DRILL_STAGE_SECONDS;
        progress += (dt * speed) / (SEQUENCE_STAGES.length * stageSec);
        if (progress >= 0.9999) { progress = 0.9999; playing = false; }
      }
      applyPose(dt, spinEnabled, flowEnabled, surfaceVisible);
    },
    dispose() {
      restoreRig();
      for (const rec of tubes) rec.t.mesh.geometry.dispose();
      for (const m of [holeSurfMat, holeInterMat, holeMainMat, cemMat, casSurfMat, casInterMat, linerMat, drillPipeMat, mudDownMat, mudUpMat, standMat]) m.dispose();
      standGeo.dispose();
      fluidJets.dispose();
      for (const b of [...downBeads, ...upBeads]) b.geometry.dispose();
    },
  };
}
