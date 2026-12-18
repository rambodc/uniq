// Third-person oilfield worker walkthrough: realistically proportioned articulated human worker,
// A/D + Left/Right turning with smooth auto-follow camera, dedicated stair ramp colliders with
// handrail guardrails (zero falling), wall-sliding collision, and third-person camera pull-in.
import {
  BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  Object3D, PerspectiveCamera, Raycaster, SphereGeometry, Vector2, Vector3,
} from "three";

export type WalkSpawnId = "lease" | "tanks" | "trailers" | "rigfloor";

export interface WalkSpawn {
  id: WalkSpawnId;
  label: string;
  /** glTF Y-up position (metres). */
  pos: [number, number, number];
  /** Initial facing yaw in radians (0 faces -Z, +PI/2 faces -X). */
  yaw: number;
}

export const WALK_SPAWNS: WalkSpawn[] = [
  { id: "lease", label: "Lease", pos: [-6.9, 0.05, 22.0], yaw: 0.0 },
  { id: "tanks", label: "Mud Tanks", pos: [11.5, 2.88, -11.0], yaw: 0.0 },
  { id: "trailers", label: "Trailers", pos: [-45.0, 0.66, 7.8], yaw: 1.57 },
  { id: "rigfloor", label: "Rig Floor", pos: [-1.8, 9.05, 4.5], yaw: -0.35 },
];

/** Exact mathematical stair ramps (glTF Y-up) with lateral guardrail clamping so walking up/down never snags or falls off. */
interface StairRamp {
  axis: "z" | "x";
  a0: number;
  a1: number;
  latMin: number;
  latMax: number;
  y0: number;
  y1: number;
}

const STAIR_RAMPS: StairRamp[] = [
  // 1. Main Rig Floor Stairs (Floor_Handrails_Stairs: x -7.46..-6.34, z 18.54 -> 6.25, y 0 -> 9.02)
  { axis: "z", a0: 18.75, a1: 6.15, latMin: -7.52, latMax: -6.28, y0: 0.0, y1: 9.02 },
  // 2. Mud Tank 1 South Stairs (x 10.95..12.05, z 21.6 -> 18.35, y 0 -> 2.86)
  { axis: "z", a0: 21.7, a1: 18.3, latMin: 10.95, latMax: 12.05, y0: 0.0, y1: 2.86 },
  // 3. Mud Tank 3 North Stairs (x 10.95..12.05, z -21.6 -> -18.35, y 0 -> 2.86)
  { axis: "z", a0: -21.7, a1: -18.3, latMin: 10.95, latMax: 12.05, y0: 0.0, y1: 2.86 },
  // 4. Camp Trailers 1..4 Entry Stairs (x -43.0 -> -44.05, y 0 -> 0.64)
  { axis: "x", a0: -42.95, a1: -44.1, latMin: 28.9, latMax: 30.1, y0: 0.0, y1: 0.64 },
  { axis: "x", a0: -42.95, a1: -44.1, latMin: 20.9, latMax: 22.1, y0: 0.0, y1: 0.64 },
  { axis: "x", a0: -42.95, a1: -44.1, latMin: 12.9, latMax: 14.1, y0: 0.0, y1: 0.64 },
  { axis: "x", a0: -42.95, a1: -44.1, latMin: 4.9, latMax: 6.1, y0: 0.0, y1: 0.64 },
];

function matchStairRamp(x: number, y: number, z: number): { ramp: StairRamp; y: number; t: number } | null {
  for (const r of STAIR_RAMPS) {
    const along = r.axis === "z" ? z : x;
    const lat = r.axis === "z" ? x : z;
    const lo = Math.min(r.a0, r.a1), hi = Math.max(r.a0, r.a1);
    if (along < lo || along > hi || lat < r.latMin - 0.12 || lat > r.latMax + 0.12) continue;
    const t = Math.max(0, Math.min(1, (along - r.a0) / (r.a1 - r.a0)));
    const ry = r.y0 + (r.y1 - r.y0) * t;
    if (Math.abs(y - ry) <= 1.15) return { ramp: r, y: ry, t };
  }
  return null;
}

export interface WalkController {
  readonly active: boolean;
  readonly root: Group;
  readonly position: Vector3;
  enter(spawn?: WalkSpawnId): void;
  exit(): void;
  jumpTo(spawn: WalkSpawnId): void;
  setTouchMove(x: number, z: number): void;
  setSprint(on: boolean): void;
  hop(): void;
  update(dt: number): void;
  dispose(): void;
}

interface HumanWorkerRig {
  root: Group;
  pelvis: Group;
  torso: Group;
  head: Group;
  thighL: Group;
  kneeL: Group;
  thighR: Group;
  kneeR: Group;
  armL: Group;
  elbowL: Group;
  armR: Group;
  elbowR: Group;
}

/** Realistically proportioned articulated human oilfield worker (~1.78 m tall). */
function buildRealisticWorker(): HumanWorkerRig {
  const root = new Group();
  root.name = "Walk_Worker";

  const mat = (color: string, roughness = 0.65, metalness = 0.05) => new MeshStandardMaterial({ color, roughness, metalness });
  const mNavy = mat("#1d3557", 0.78);
  const mNavyDark = mat("#152742", 0.82);
  const mVest = mat("#c8f028", 0.52);
  const mStripe = mat("#e8eff6", 0.22, 0.35);
  const mBelt = mat("#231c18", 0.7, 0.1);
  const mBuckle = mat("#9aa3ae", 0.3, 0.85);
  const mBoot = mat("#2e2017", 0.72);
  const mSole = mat("#151517", 0.88);
  const mSkin = mat("#d6a180", 0.66);
  const mHair = mat("#2a221c", 0.82);
  const mGlasses = mat("#1c2430", 0.18, 0.4);
  const mHat = mat("#f2b705", 0.28, 0.06);
  const mGlove = mat("#2b3038", 0.75);

  const add = (parent: Object3D, geo: BoxGeometry | CapsuleGeometry | CylinderGeometry | LatheGeometry | SphereGeometry, m: MeshStandardMaterial, x: number, y: number, z: number) => {
    const mesh = new Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const pelvis = new Group();
  pelvis.position.set(0, 0.92, 0);
  root.add(pelvis);

  add(pelvis, new CapsuleGeometry(0.115, 0.11, 8, 14), mNavyDark, 0, 0.01, 0).rotation.z = Math.PI / 2;
  add(pelvis, new CylinderGeometry(0.158, 0.155, 0.055, 18), mBelt, 0, 0.06, 0).scale.set(1.06, 1, 0.74);
  add(pelvis, new BoxGeometry(0.055, 0.048, 0.02), mBuckle, 0, 0.06, -0.115);
  add(pelvis, new BoxGeometry(0.045, 0.11, 0.032), mGlove, -0.17, 0.07, -0.02);
  add(pelvis, new CylinderGeometry(0.006, 0.008, 0.12, 6), mGlove, -0.17, 0.17, -0.02);

  const makeLeg = (sx: number) => {
    const thigh = new Group();
    thigh.position.set(sx * 0.105, -0.02, 0);
    add(thigh, new CapsuleGeometry(0.072, 0.29, 8, 12), mNavy, 0, -0.20, 0);

    const knee = new Group();
    knee.position.set(0, -0.41, 0);
    add(knee, new SphereGeometry(0.064, 10, 8), mNavyDark, 0, 0, 0);
    add(knee, new CapsuleGeometry(0.060, 0.28, 8, 12), mNavy, 0, -0.20, 0);
    add(knee, new CylinderGeometry(0.058, 0.062, 0.11, 12), mBoot, 0, -0.39, 0.0);
    add(knee, new BoxGeometry(0.105, 0.075, 0.22), mBoot, 0, -0.445, -0.045);
    add(knee, new SphereGeometry(0.052, 10, 8), mBoot, 0, -0.445, -0.14).scale.set(1.0, 0.72, 0.9);
    add(knee, new BoxGeometry(0.112, 0.028, 0.245), mSole, 0, -0.48, -0.048);

    thigh.add(knee);
    pelvis.add(thigh);
    return { thigh, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  const torso = new Group();
  torso.position.set(0, 0.08, 0);
  pelvis.add(torso);

  const chest = add(torso, new CylinderGeometry(0.185, 0.15, 0.48, 18), mNavy, 0, 0.25, 0);
  chest.scale.set(1.12, 1, 0.68);
  add(torso, new CylinderGeometry(0.082, 0.105, 0.06, 14), mNavyDark, 0, 0.50, 0);
  const shoulders = add(torso, new CapsuleGeometry(0.078, 0.30, 8, 12), mNavy, 0, 0.45, 0);
  shoulders.rotation.z = Math.PI / 2;

  const vest = add(torso, new CylinderGeometry(0.193, 0.158, 0.42, 18), mVest, 0, 0.24, 0);
  vest.scale.set(1.13, 1, 0.70);
  for (const sy of [0.13, 0.27]) {
    const band = add(torso, new CylinderGeometry(0.197, 0.185, 0.042, 18), mStripe, 0, sy, 0);
    band.scale.set(1.13, 1, 0.71);
  }
  for (const sx of [-0.105, 0.105]) {
    add(torso, new BoxGeometry(0.042, 0.38, 0.275), mStripe, sx, 0.28, 0);
  }

  const makeArm = (sx: number) => {
    const arm = new Group();
    arm.position.set(sx * 0.235, 0.45, 0);
    add(arm, new CapsuleGeometry(0.052, 0.20, 8, 10), mNavy, 0, -0.14, 0);

    const elbow = new Group();
    elbow.position.set(0, -0.27, 0);
    add(elbow, new SphereGeometry(0.046, 8, 8), mNavyDark, 0, 0, 0);
    add(elbow, new CapsuleGeometry(0.044, 0.19, 8, 10), mNavy, 0, -0.13, 0);
    add(elbow, new SphereGeometry(0.046, 10, 8), mGlove, 0, -0.27, -0.01).scale.set(0.85, 1.15, 1.0);

    arm.add(elbow);
    torso.add(arm);
    return { arm, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  const head = new Group();
  head.position.set(0, 0.52, 0);
  torso.add(head);

  add(head, new CylinderGeometry(0.052, 0.062, 0.09, 12), mSkin, 0, 0.04, 0);
  const headProfile = [
    new Vector2(0.0, 0.07),
    new Vector2(0.068, 0.09),
    new Vector2(0.098, 0.14),
    new Vector2(0.104, 0.20),
    new Vector2(0.096, 0.26),
    new Vector2(0.068, 0.295),
    new Vector2(0.0, 0.305),
  ];
  const skull = add(head, new LatheGeometry(headProfile, 18), mSkin, 0, 0, 0);
  skull.scale.set(0.95, 1, 1.06);
  add(head, new SphereGeometry(0.102, 12, 10, 0, Math.PI * 2, 0.4, 1.2), mHair, 0, 0.195, 0.015);
  for (const sx of [-0.098, 0.098]) add(head, new SphereGeometry(0.022, 8, 6), mSkin, sx, 0.185, 0.01);
  add(head, new BoxGeometry(0.16, 0.036, 0.04), mGlasses, 0, 0.195, -0.095);

  const shell = add(head, new SphereGeometry(0.122, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), mHat, 0, 0.215, 0.005);
  shell.scale.set(1.0, 1.04, 1.08);
  const brim = add(head, new CylinderGeometry(0.132, 0.142, 0.016, 22), mHat, 0, 0.22, 0.0);
  brim.scale.set(1.0, 1, 1.12);
  add(head, new BoxGeometry(0.14, 0.014, 0.065), mHat, 0, 0.218, -0.14);
  add(head, new BoxGeometry(0.042, 0.032, 0.20), mHat, 0, 0.335, 0.005);

  return {
    root, pelvis, torso, head,
    thighL: legL.thigh, kneeL: legL.knee,
    thighR: legR.thigh, kneeR: legR.knee,
    armL: armL.arm, elbowL: armL.elbow,
    armR: armR.arm, elbowR: armR.elbow,
  };
}

function isTyping(el: EventTarget | null) {
  const n = el as HTMLElement | null;
  if (!n || !n.tagName) return false;
  const tag = n.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || n.isContentEditable;
}

const SKIP_WALK = /Earth_Section|Rock_Layer|Wellbore|Hole_Surface|Hole_Intermediate|Casing_Surface|Casing_Intermediate|DrillString_Wellpath|BHA_|TriconeBit|MUD_Baffle|Walk_Worker/;

export function createWalkController(
  camera: PerspectiveCamera,
  domElement: HTMLElement,
  modelRoot: Object3D,
  opts: { onExit?: () => void; onMove?: () => void } = {},
): WalkController {
  const worker = buildRealisticWorker();
  worker.root.visible = false;

  let active = false;
  const pos = new Vector3(-6.9, 0.05, 22.0);
  let vy = 0;
  let grounded = true;
  let charYaw = 0.0;
  let camYaw = 0.0;
  let lookOffset = 0;
  let pitch = 0.24;
  let camDist = 4.4;
  let walkCycle = 0;
  let idleTime = 0;
  let blendSpeed = 0;
  let onStairs = false;
  let touchX = 0, touchZ = 0, touchSprint = false;
  const keys = new Set<string>();

  const ray = new Raycaster();
  const downDir = new Vector3(0, -1, 0);
  const upAxis = new Vector3(0, 1, 0);
  const tmpOrigin = new Vector3(), tmpDir = new Vector3(), tmpNormal = new Vector3();
  const shoulder = new Vector3(), desiredCam = new Vector3(), camDir = new Vector3();
  const move = new Vector3();

  let colliders: Mesh[] = [];
  function refreshColliders() {
    colliders = [];
    modelRoot.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || !m.visible || SKIP_WALK.test(o.name)) return;
      colliders.push(m);
    });
  }

  function sampleGround(x: number, y: number, z: number, stepUp = 0.68, maxDrop = 5.0): number | null {
    const startY = y + stepUp;
    let bestY: number | null = null;
    const offsets: [number, number][] = [[0, 0], [0.16, 0], [-0.16, 0], [0, 0.16], [0, -0.16]];
    for (const [ox, oz] of offsets) {
      tmpOrigin.set(x + ox, startY, z + oz);
      ray.set(tmpOrigin, downDir);
      ray.near = 0.02;
      ray.far = stepUp + maxDrop;
      const hits = ray.intersectObjects(colliders, false);
      for (const h of hits) {
        if (!h.face) continue;
        tmpNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld);
        if (tmpNormal.y < 0.42) continue;
        if (bestY === null || h.point.y > bestY) bestY = h.point.y;
        break;
      }
      if (ox === 0 && oz === 0 && bestY !== null && Math.abs(bestY - y) < 0.35) break;
    }
    return bestY;
  }

  function hitWall(from: Vector3, dir: Vector3, dist: number, ignoreStairs: boolean): Vector3 | null {
    const radius = 0.33;
    const checkDist = dist + radius;
    const heights = [0.82, 1.34];
    const angles = [0, 0.52, -0.52];
    for (const h of heights) {
      for (const a of angles) {
        tmpDir.copy(dir).applyAxisAngle(upAxis, a).normalize();
        tmpOrigin.set(from.x, from.y + h, from.z);
        ray.set(tmpOrigin, tmpDir);
        ray.near = 0.02;
        ray.far = checkDist;
        const hits = ray.intersectObjects(colliders, false);
        for (const hit of hits) {
          if (ignoreStairs && /Stairs|MudTank_|Trailer_/.test(hit.object.name)) continue;
          if (!hit.face) continue;
          tmpNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
          if (Math.abs(tmpNormal.y) > 0.52) continue;
          tmpNormal.y = 0;
          if (tmpNormal.lengthSq() > 1e-4) return tmpNormal.normalize().clone();
        }
      }
    }
    return null;
  }

  function jumpTo(id: WalkSpawnId) {
    const sp = WALK_SPAWNS.find((s) => s.id === id) ?? WALK_SPAWNS[0];
    refreshColliders();
    pos.set(...sp.pos);
    const stair = matchStairRamp(pos.x, pos.y, pos.z);
    if (stair) pos.y = stair.y;
    else {
      const g = sampleGround(pos.x, pos.y, pos.z, 0.8, 3.0);
      if (g !== null) pos.y = g;
    }
    vy = 0;
    grounded = true;
    charYaw = sp.yaw;
    camYaw = sp.yaw;
    lookOffset = 0;
    pitch = id === "trailers" ? 0.16 : 0.24;
    camDist = id === "trailers" ? 2.4 : 4.4;
    syncVisual(0, false);
    opts.onMove?.();
  }

  function enter(spawn: WalkSpawnId = "lease") {
    active = true;
    worker.root.visible = true;
    jumpTo(spawn);
  }

  function exit() {
    if (!active) return;
    active = false;
    worker.root.visible = false;
    keys.clear();
    touchX = 0;
    touchZ = 0;
    touchSprint = false;
    opts.onExit?.();
  }

  function hop() {
    if (!active || !grounded) return;
    vy = 4.6;
    grounded = false;
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!active) return;
    if (e.key === "Escape") { e.preventDefault(); exit(); return; }
    if (isTyping(e.target) || isTyping(document.activeElement)) return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "q", "e", "shift", " ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
      e.preventDefault();
      if (k === " ") hop();
      keys.add(k);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => { keys.delete(e.key.toLowerCase()); };
  const onBlur = () => { keys.clear(); };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  let drag: { id: number; x: number; y: number } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    if (!active || (e.pointerType === "mouse" && e.button !== 0)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!active || !drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    lookOffset -= dx * 0.0065;
    pitch = Math.max(-0.32, Math.min(1.12, pitch + dy * 0.0055));
    opts.onMove?.();
  };
  const onPointerUp = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) drag = null; };
  const onWheel = (e: WheelEvent) => {
    if (!active) return;
    e.preventDefault();
    camDist = Math.max(1.6, Math.min(9.0, camDist + e.deltaY * 0.004));
    opts.onMove?.();
  };
  domElement.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  domElement.addEventListener("wheel", onWheel, { passive: false });

  function syncVisual(dt: number, sprinting: boolean) {
    worker.root.position.copy(pos);
    worker.root.rotation.y = charYaw;

    idleTime += dt;
    const norm = Math.min(1, blendSpeed / 3.0);
    const runK = sprinting ? Math.min(1, Math.max(0, (blendSpeed - 2.6) / 3.0)) : 0;
    const stride = (0.56 + 0.28 * runK) * norm;
    const sinL = Math.sin(walkCycle);
    const sinR = Math.sin(walkCycle + Math.PI);
    const liftL = Math.max(0, Math.cos(walkCycle));
    const liftR = Math.max(0, Math.cos(walkCycle + Math.PI));

    const stairLift = onStairs ? 0.35 * norm : 0;
    worker.thighL.rotation.x = sinL * stride + stairLift * liftL;
    worker.thighR.rotation.x = sinR * stride + stairLift * liftR;
    worker.kneeL.rotation.x = -(liftL * (0.65 + 0.45 * runK) + stairLift * liftL) * norm;
    worker.kneeR.rotation.x = -(liftR * (0.65 + 0.45 * runK) + stairLift * liftR) * norm;

    const armAmp = (0.48 + 0.34 * runK) * norm;
    worker.armL.rotation.x = sinR * armAmp;
    worker.armR.rotation.x = sinL * armAmp;
    worker.armL.rotation.z = 0.05;
    worker.armR.rotation.z = -0.05;
    worker.elbowL.rotation.x = 0.16 + Math.max(0, sinR) * 0.45 * norm + 0.25 * runK;
    worker.elbowR.rotation.x = 0.16 + Math.max(0, sinL) * 0.45 * norm + 0.25 * runK;

    const bob = grounded ? Math.abs(Math.sin(walkCycle)) * (0.042 + 0.03 * runK) * norm : 0.03;
    const breath = Math.sin(idleTime * 2.1) * 0.006 * (1 - norm);
    worker.pelvis.position.y = 0.92 + bob + breath;
    worker.torso.rotation.y = sinL * 0.11 * norm;
    worker.torso.rotation.x = -(0.06 * norm + 0.12 * runK + (onStairs ? 0.10 * norm : 0));
    worker.head.rotation.x = 0.04 * norm + (onStairs ? 0.06 * norm : 0);

    const viewYaw = camYaw + lookOffset;
    shoulder.set(pos.x, pos.y + 1.50, pos.z);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    desiredCam.set(
      shoulder.x + Math.sin(viewYaw) * cosP * camDist,
      shoulder.y + sinP * camDist,
      shoulder.z + Math.cos(viewYaw) * cosP * camDist,
    );
    camDir.copy(desiredCam).sub(shoulder);
    const fullDist = camDir.length();
    if (fullDist > 0.05) {
      camDir.divideScalar(fullDist);
      ray.set(shoulder, camDir);
      ray.near = 0.15;
      ray.far = fullDist;
      const hits = ray.intersectObjects(colliders, false);
      if (hits.length > 0) {
        const pull = Math.max(0.8, hits[0].distance - 0.32);
        desiredCam.copy(shoulder).addScaledVector(camDir, pull);
      }
    }
    camera.position.copy(desiredCam);
    camera.lookAt(shoulder);
  }

  function update(dt: number) {
    if (!active) return;

    // A / Left Arrow turns left (counter-clockwise); D / Right Arrow turns right (clockwise)
    const turnIn = (keys.has("a") || keys.has("arrowleft") ? 1 : 0) - (keys.has("d") || keys.has("arrowright") ? 1 : 0) - touchX;
    if (Math.abs(turnIn) > 0.04) {
      charYaw += turnIn * 2.15 * dt;
      opts.onMove?.();
    }
    if (keys.has("q")) { lookOffset += 1.8 * dt; opts.onMove?.(); }
    if (keys.has("e")) { lookOffset -= 1.8 * dt; opts.onMove?.(); }

    const fwdIn = Math.max(-1, Math.min(1,
      (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0) + touchZ,
    ));
    const sprinting = keys.has("shift") || touchSprint;
    const maxSpeed = sprinting ? 5.6 : 2.85;
    let actualSpeed = 0;

    let diff = charYaw - camYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    camYaw += diff * (1 - Math.exp(-dt * 5.8));
    if (!drag && (Math.abs(fwdIn) > 0.05 || Math.abs(turnIn) > 0.05)) {
      lookOffset *= Math.exp(-dt * 3.5);
    }

    const curStair = matchStairRamp(pos.x, pos.y, pos.z);
    onStairs = Boolean(curStair);

    if (Math.abs(fwdIn) > 0.05) {
      const sign = fwdIn >= 0 ? 1 : -1;
      move.set(-Math.sin(charYaw) * sign, 0, -Math.cos(charYaw) * sign);
      const stepLen = Math.abs(fwdIn) * maxSpeed * dt;
      if (stepLen > 1e-4) {
        const wall = hitWall(pos, move, stepLen, onStairs);
        if (wall) {
          const dot = move.dot(wall);
          if (dot < 0) move.addScaledVector(wall, -dot);
          if (move.lengthSq() > 0.02) {
            move.normalize();
            if (!hitWall(pos, move, stepLen * 0.85, onStairs)) {
              pos.addScaledVector(move, stepLen * 0.85);
              actualSpeed = maxSpeed * 0.85;
            }
          }
        } else {
          pos.addScaledVector(move, stepLen);
          actualSpeed = maxSpeed * Math.abs(fwdIn);
        }
        opts.onMove?.();
      }
    }

    pos.x = Math.max(-160, Math.min(160, pos.x));
    pos.z = Math.max(-160, Math.min(160, pos.z));

    const nextStair = matchStairRamp(pos.x, pos.y, pos.z);
    if (nextStair && vy <= 0.1) {
      const r = nextStair.ramp;
      const pad = 0.14;
      if (r.axis === "z") pos.x = Math.max(r.latMin + pad, Math.min(r.latMax - pad, pos.x));
      else pos.z = Math.max(r.latMin + pad, Math.min(r.latMax - pad, pos.z));
      pos.y = nextStair.y;
      vy = 0;
      grounded = true;
      onStairs = true;
    } else {
      onStairs = false;
      if (!grounded || vy > 0) {
        vy -= 13.5 * dt;
        pos.y += vy * dt;
      }
      const groundY = sampleGround(pos.x, pos.y, pos.z, grounded ? 0.68 : 0.25, grounded ? 2.2 : 1.0);
      if (groundY !== null && pos.y <= groundY + (grounded ? 0.68 : 0.12) && vy <= 0) {
        pos.y = groundY;
        vy = 0;
        grounded = true;
      } else if (groundY === null || pos.y > groundY + 0.18) {
        grounded = false;
      }
      if (pos.y < -0.5) { pos.y = 0; vy = 0; grounded = true; }
    }

    blendSpeed += (actualSpeed - blendSpeed) * (1 - Math.exp(-dt * 10));
    if (blendSpeed > 0.08) walkCycle += dt * (sprinting ? 11.5 : 7.6);

    syncVisual(dt, sprinting);
  }

  return {
    get active() { return active; },
    get position() { return pos; },
    root: worker.root,
    enter, exit, jumpTo, hop, update,
    setTouchMove(x, z) { touchX = Math.max(-1, Math.min(1, x)); touchZ = Math.max(-1, Math.min(1, z)); },
    setSprint(on) { touchSprint = on; },
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      domElement.removeEventListener("wheel", onWheel);
      worker.root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        if (!Array.isArray(m.material)) m.material.dispose();
      });
    },
  };
}
