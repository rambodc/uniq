// Third-person oilfield worker walkthrough: stylized worker, walkable surface & stair raycasting,
// horizontal wall-sliding collision, and third-person follow camera with wall pull-in.
// Engine-only (three); no page chrome so any embedded 3D scene can reuse it.
import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D,
  PerspectiveCamera, Raycaster, SphereGeometry, Vector3,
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
  { id: "lease", label: "Lease", pos: [-14, 0.05, 22], yaw: -0.58 },
  { id: "tanks", label: "Mud Tanks", pos: [11.5, 2.88, -11.0], yaw: 0 },
  { id: "trailers", label: "Trailers", pos: [-45.0, 0.66, 7.8], yaw: 1.57 },
  { id: "rigfloor", label: "Rig Floor", pos: [-1.8, 9.05, 4.5], yaw: -0.35 },
];

export interface WalkController {
  readonly active: boolean;
  readonly root: Group;
  enter(spawn?: WalkSpawnId): void;
  exit(): void;
  jumpTo(spawn: WalkSpawnId): void;
  /** Virtual joystick / D-pad input in [-1, 1] (x right, z forward). */
  setTouchMove(x: number, z: number): void;
  setSprint(on: boolean): void;
  hop(): void;
  /** Advance one frame while active. */
  update(dt: number): void;
  dispose(): void;
}

interface WorkerRig {
  root: Group;
  body: Group;
  legL: Group;
  legR: Group;
  armL: Group;
  armR: Group;
}

/** Clean stylized oilfield worker (~1.78 m tall): hard hat, high-vis safety vest, FR coveralls, work boots. */
function buildWorker(): WorkerRig {
  const root = new Group();
  root.name = "Walk_Worker";
  const body = new Group();
  root.add(body);

  const mat = (color: string, roughness = 0.65, metalness = 0.05) => new MeshStandardMaterial({ color, roughness, metalness });
  const mCoverall = mat("#1f3a5c", 0.78);
  const mVest = mat("#d6f52e", 0.55);
  const mStripe = mat("#e8eef5", 0.25, 0.35);
  const mBoot = mat("#2a1f1a", 0.75);
  const mSkin = mat("#d8a484", 0.7);
  const mHat = mat("#f5b81d", 0.32, 0.08);
  const mGlove = mat("#333840", 0.75);

  const add = (parent: Object3D, geo: BoxGeometry | CylinderGeometry | SphereGeometry, m: MeshStandardMaterial, x: number, y: number, z: number) => {
    const mesh = new Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Legs (pivoted at hip y = 0.84)
  const makeLeg = (sx: number) => {
    const g = new Group();
    g.position.set(sx * 0.11, 0.84, 0);
    add(g, new CylinderGeometry(0.075, 0.068, 0.72, 12), mCoverall, 0, -0.36, 0);
    add(g, new BoxGeometry(0.12, 0.14, 0.24), mBoot, 0, -0.77, -0.03);
    body.add(g);
    return g;
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // Torso (coveralls + high-vis safety vest + reflective stripes)
  add(body, new BoxGeometry(0.38, 0.56, 0.22), mCoverall, 0, 1.12, 0);
  add(body, new BoxGeometry(0.40, 0.44, 0.24), mVest, 0, 1.14, 0);
  add(body, new BoxGeometry(0.41, 0.045, 0.25), mStripe, 0, 1.03, 0);
  add(body, new BoxGeometry(0.41, 0.045, 0.25), mStripe, 0, 1.17, 0);
  for (const sx of [-0.11, 0.11]) add(body, new BoxGeometry(0.045, 0.38, 0.252), mStripe, sx, 1.17, 0);

  // Arms (pivoted at shoulder y = 1.35)
  const makeArm = (sx: number) => {
    const g = new Group();
    g.position.set(sx * 0.25, 1.35, 0);
    add(g, new CylinderGeometry(0.056, 0.05, 0.52, 10), mCoverall, 0, -0.26, 0);
    add(g, new SphereGeometry(0.055, 10, 8), mGlove, 0, -0.54, 0);
    body.add(g);
    return g;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Neck + Head + Yellow Hard Hat
  add(body, new CylinderGeometry(0.055, 0.06, 0.09, 10), mSkin, 0, 1.44, 0);
  add(body, new SphereGeometry(0.115, 14, 12), mSkin, 0, 1.57, 0);
  add(body, new SphereGeometry(0.132, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), mHat, 0, 1.60, 0);
  add(body, new CylinderGeometry(0.155, 0.16, 0.02, 18), mHat, 0, 1.615, -0.02);
  add(body, new BoxGeometry(0.045, 0.04, 0.22), mHat, 0, 1.72, 0);

  return { root, body, legL, legR, armL, armR };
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
  const worker = buildWorker();
  worker.root.visible = false;

  let active = false;
  const pos = new Vector3(-14, 0.05, 22);
  let vy = 0;
  let grounded = true;
  let yaw = -0.58;
  let charYaw = -0.58;
  let pitch = 0.26;
  let camDist = 4.6;
  let walkCycle = 0;
  let touchX = 0, touchZ = 0, touchSprint = false;
  const keys = new Set<string>();

  const ray = new Raycaster();
  const downDir = new Vector3(0, -1, 0);
  const upAxis = new Vector3(0, 1, 0);
  const tmpOrigin = new Vector3(), tmpDir = new Vector3(), tmpNormal = new Vector3();
  const shoulder = new Vector3(), desiredCam = new Vector3(), camDir = new Vector3();
  const forward = new Vector3(), right = new Vector3(), move = new Vector3();

  let colliders: Mesh[] = [];
  function refreshColliders() {
    colliders = [];
    modelRoot.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || !m.visible || SKIP_WALK.test(o.name)) return;
      colliders.push(m);
    });
  }

  /** Find walkable surface height beneath (x, z) starting from y + stepUp downward (avoids hitting trailer roofs). */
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

  /** Horizontal collision check at waist and chest heights; returns blocking wall normal if obstructed. */
  function hitWall(from: Vector3, dir: Vector3, dist: number): Vector3 | null {
    const radius = 0.34;
    const checkDist = dist + radius;
    const heights = [0.78, 1.32];
    const angles = [0, 0.55, -0.55];
    for (const h of heights) {
      for (const a of angles) {
        tmpDir.copy(dir).applyAxisAngle(upAxis, a).normalize();
        tmpOrigin.set(from.x, from.y + h, from.z);
        ray.set(tmpOrigin, tmpDir);
        ray.near = 0.02;
        ray.far = checkDist;
        const hits = ray.intersectObjects(colliders, false);
        for (const hit of hits) {
          if (!hit.face) continue;
          tmpNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
          if (Math.abs(tmpNormal.y) > 0.55) continue;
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
    const g = sampleGround(pos.x, pos.y, pos.z, 0.8, 3.0);
    if (g !== null) pos.y = g;
    vy = 0;
    grounded = true;
    yaw = sp.yaw;
    charYaw = sp.yaw;
    pitch = id === "trailers" ? 0.16 : 0.28;
    camDist = id === "trailers" ? 2.4 : 4.6;
    syncVisual(0);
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
    yaw -= dx * 0.0065;
    pitch = Math.max(-0.35, Math.min(1.15, pitch + dy * 0.0055));
    opts.onMove?.();
  };
  const onPointerUp = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) drag = null; };
  const onWheel = (e: WheelEvent) => {
    if (!active) return;
    e.preventDefault();
    camDist = Math.max(1.6, Math.min(9.5, camDist + e.deltaY * 0.004));
    opts.onMove?.();
  };
  domElement.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  domElement.addEventListener("wheel", onWheel, { passive: false });

  function syncVisual(speed: number) {
    worker.root.position.copy(pos);
    worker.root.rotation.y = charYaw;
    const amp = Math.min(0.65, speed * 0.14);
    worker.legL.rotation.x = Math.sin(walkCycle) * amp;
    worker.legR.rotation.x = -Math.sin(walkCycle) * amp;
    worker.armL.rotation.x = -Math.sin(walkCycle) * amp * 0.85;
    worker.armR.rotation.x = Math.sin(walkCycle) * amp * 0.85;
    worker.body.position.y = grounded ? Math.abs(Math.sin(walkCycle)) * amp * 0.06 : 0.04;

    // Third-person camera with collision pull-in so it never clips behind walls inside trailers
    shoulder.set(pos.x, pos.y + 1.48, pos.z);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    desiredCam.set(
      shoulder.x + Math.sin(yaw) * cosP * camDist,
      shoulder.y + sinP * camDist,
      shoulder.z + Math.cos(yaw) * cosP * camDist,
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
        const pull = Math.max(0.75, hits[0].distance - 0.3);
        desiredCam.copy(shoulder).addScaledVector(camDir, pull);
      }
    }
    camera.position.copy(desiredCam);
    camera.lookAt(shoulder);
  }

  function update(dt: number) {
    if (!active) return;
    if (keys.has("q")) yaw += 1.9 * dt;
    if (keys.has("e")) yaw -= 1.9 * dt;

    let inF = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0) + touchZ;
    let inR = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0) + touchX;
    const mag = Math.hypot(inF, inR);
    if (mag > 1) { inF /= mag; inR /= mag; }

    const sprinting = keys.has("shift") || touchSprint;
    const maxSpeed = sprinting ? 5.8 : 2.9;
    let actualSpeed = 0;

    if (mag > 0.05) {
      forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      move.set(0, 0, 0).addScaledVector(forward, inF).addScaledVector(right, inR);
      const stepLen = move.length() * maxSpeed * dt;
      if (stepLen > 1e-4) {
        move.normalize();
        const wall = hitWall(pos, move, stepLen);
        if (wall) {
          const dot = move.dot(wall);
          if (dot < 0) move.addScaledVector(wall, -dot);
          if (move.lengthSq() > 0.02) {
            move.normalize();
            if (!hitWall(pos, move, stepLen * 0.85)) {
              pos.addScaledVector(move, stepLen * 0.85);
              actualSpeed = maxSpeed * 0.85;
            }
          }
        } else {
          pos.addScaledVector(move, stepLen);
          actualSpeed = maxSpeed * Math.min(1, mag);
        }
        const wantYaw = Math.atan2(-move.x, -move.z);
        let diff = wantYaw - charYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        charYaw += diff * (1 - Math.exp(-dt * 12));
        opts.onMove?.();
      }
    }

    pos.x = Math.max(-160, Math.min(160, pos.x));
    pos.z = Math.max(-160, Math.min(160, pos.z));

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

    if (actualSpeed > 0.1) walkCycle += dt * (sprinting ? 13.5 : 8.5);
    else walkCycle *= Math.exp(-dt * 10);

    syncVisual(actualSpeed);
  }

  return {
    get active() { return active; },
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
