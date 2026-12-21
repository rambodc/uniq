// Camera director: obstacle-aware 3D path-planned fly-to moves, glitch-free handoff into a slow 360° orbit
// with smooth ease-in acceleration from zero velocity, yielding cleanly to user drag/wheel, and ↑/↓ elevation.
// Engine-only (three + OrbitControls); no page chrome so any page embedding the 3D scene can reuse it.
import { Vector3, type PerspectiveCamera } from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export interface FlyOptions {
  /** Animate (default true). */
  animate?: boolean;
  /** Start a slow 360° orbit around the target when the move ends. */
  orbit?: boolean;
  /** Fixed duration in ms (default: scales smoothly with travel, 1.5 to 3.4 s). */
  duration?: number;
  /** Extra vertical clearance for the planned arc (metres). */
  arc?: number;
}

export interface DirectorOptions {
  onMove?: () => void;
  onOrbitChange?: (on: boolean) => void;
  canElevate?: () => boolean;
  minY?: number;
  maxY?: number;
  /** Full 360° revolution time in seconds (default 104 s — 50% slower than 52 s). */
  orbitSeconds?: number;
}

export interface CameraDirector {
  readonly busy: boolean;
  readonly orbiting: boolean;
  readonly tweenTargetY: number | null;
  readonly tweenLookTargetY: number | null;
  flyTo(pos: Vector3, target: Vector3, opts?: FlyOptions): void;
  setOrbit(on: boolean): void;
  yieldToUser(): void;
  update(dt: number, now: number): boolean;
  attachKeys(target?: Window): () => void;
  dispose(): void;
}

/** Quintic smootherstep ease-in-out: zero velocity and zero acceleration at start and end. */
const ease = (k: number) => k * k * k * (k * (k * 6 - 15) + 10);
const UP = new Vector3(0, 1, 0);
/** Gentle ease-in acceleration ramp time (ms) when auto-orbit starts or resumes. */
const ORBIT_RAMP_MS = 4500;

function isTyping(el: EventTarget | null) {
  const n = el as HTMLElement | null;
  if (!n || !n.tagName) return false;
  const tag = n.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || n.isContentEditable;
}

/** Flush OrbitControls residual damping momentum so a fly-to never fights old velocity or snaps on completion. */
function flushControls(controls: OrbitControls) {
  const prev = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = prev;
}

/** Shortest horizontal distance from segment AB to vertical axis (cx, cz). */
function segDistToAxisXZ(a: Vector3, b: Vector3, cx: number, cz: number) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((cx - a.x) * dx + (cz - a.z) * dz) / lenSq)) : 0;
  const px = a.x + dx * t, pz = a.z + dz * t;
  return { dist: Math.hypot(px - cx, pz - cz), px, pz, py: a.y + (b.y - a.y) * t };
}

/**
 * Computes an obstacle-aware quadratic Bezier control point between from and to so the camera
 * glides cleanly around the derrick mast and mud tanks without abrupt side-swings.
 */
function planWaypoint(from: Vector3, to: Vector3, extraArc?: number): Vector3 {
  const mid = from.clone().add(to).multiplyScalar(0.5);
  const travel = from.distanceTo(to);
  const bothSurface = from.y >= -1 && to.y >= -1;

  const lift = extraArc ?? Math.min(24, Math.max(1.4, travel * 0.09));
  mid.y += lift;

  if (bothSurface) {
    // 1. Avoid flying through the derrick mast & substructure (x=0, z=0, radius ~10 m, height 0..56 m)
    const mast = segDistToAxisXZ(from, to, 0, 0);
    if (mast.dist < 10.5 && mast.py < 56 && travel > 14) {
      let ox = mast.px, oz = mast.pz;
      if (Math.hypot(ox, oz) < 0.5) { ox = -(to.z - from.z); oz = to.x - from.x; }
      const olen = Math.hypot(ox, oz) || 1;
      const push = (13.0 - mast.dist) * 1.15;
      mid.x += (ox / olen) * push;
      mid.z += (oz / olen) * push;
      mid.y = Math.max(mid.y, Math.min(34, Math.max(from.y, to.y) + 6));
    }

    // 2. Avoid clipping through the mud tank row (x ~ 11.5, z: -23..23, y: 0..6)
    const segMinX = Math.min(from.x, to.x), segMaxX = Math.max(from.x, to.x);
    if (segMinX < 14.5 && segMaxX > 8.5 && mid.z > -24 && mid.z < 24 && mid.y < 8.0) {
      mid.y = Math.max(mid.y, 8.8);
    }

    // 3. Never dip underground on surface flights
    if (mid.y < 2.2) mid.y = 2.2;
  }

  return mid;
}

export function createCameraDirector(camera: PerspectiveCamera, controls: OrbitControls, opts: DirectorOptions = {}): CameraDirector {
  let tween: {
    from: Vector3; ctrl: Vector3; to: Vector3;
    tFrom: Vector3; tTo: Vector3;
    start: number; dur: number; orbit: boolean; surface: boolean;
  } | null = null;
  let orbiting = false, orbitStartedAt = 0, elevDir = 0, elevVel = 0;
  const keys = new Set<string>(), off = new Vector3();
  const orbitRate = () => (Math.PI * 2) / (opts.orbitSeconds ?? 104);

  const setOrbiting = (on: boolean) => {
    if (on === orbiting) return;
    orbiting = on;
    if (on) orbitStartedAt = performance.now();
    opts.onOrbitChange?.(on);
  };
  const onStart = () => { tween = null; setOrbiting(false); };
  controls.addEventListener("start", onStart);

  function flyTo(pos: Vector3, target: Vector3, o: FlyOptions = {}) {
    setOrbiting(false);
    flushControls(controls);
    const travel = camera.position.distanceTo(pos) + controls.target.distanceTo(target) * 0.5;
    if (o.animate === false || travel < 0.05) {
      tween = null;
      camera.position.copy(pos);
      controls.target.copy(target);
      camera.lookAt(target);
      flushControls(controls);
      opts.onMove?.();
      if (o.orbit) setOrbiting(true);
      return;
    }
    const from = camera.position.clone();
    const to = pos.clone();
    const ctrl = planWaypoint(from, to, o.arc);
    tween = {
      from, ctrl, to,
      tFrom: controls.target.clone(),
      tTo: target.clone(),
      start: performance.now(),
      dur: o.duration ?? Math.min(3400, Math.max(1500, 1300 + travel * 10)),
      orbit: Boolean(o.orbit),
      surface: from.y >= -1 && to.y >= -1,
    };
    opts.onMove?.();
  }

  function update(dt: number, now: number) {
    let moved = false;
    if (tween) {
      const k = Math.min(1, (now - tween.start) / tween.dur);
      const e = ease(k);
      const inv = 1 - e;
      camera.position.set(
        inv * inv * tween.from.x + 2 * inv * e * tween.ctrl.x + e * e * tween.to.x,
        inv * inv * tween.from.y + 2 * inv * e * tween.ctrl.y + e * e * tween.to.y,
        inv * inv * tween.from.z + 2 * inv * e * tween.ctrl.z + e * e * tween.to.z,
      );
      if (tween.surface && camera.position.y < 1.5) camera.position.y = 1.5;
      controls.target.lerpVectors(tween.tFrom, tween.tTo, e);
      camera.lookAt(controls.target);

      if (k >= 1) {
        const wantOrbit = tween.orbit;
        camera.position.copy(tween.to);
        controls.target.copy(tween.tTo);
        camera.lookAt(controls.target);
        tween = null;
        flushControls(controls);
        if (wantOrbit) setOrbiting(true);
      }
      moved = true;
    } else if (orbiting) {
      const rampK = Math.min(1, Math.max(0, (now - orbitStartedAt) / ORBIT_RAMP_MS));
      const rampMul = ease(rampK);
      const angle = orbitRate() * rampMul * dt;
      if (angle > 1e-7) {
        off.copy(camera.position).sub(controls.target).applyAxisAngle(UP, angle);
        camera.position.copy(controls.target).add(off);
        camera.lookAt(controls.target);
      }
      moved = true;
    }

    const want = elevDir * Math.min(140, Math.max(8, camera.position.distanceTo(controls.target) * 0.7));
    elevVel += (want - elevVel) * (1 - Math.exp(-dt * 6));
    if (Math.abs(elevVel) > 0.02) {
      let dy = elevVel * dt;
      const y = camera.position.y + dy, lo = opts.minY ?? -Infinity, hi = opts.maxY ?? Infinity;
      if (y < lo) dy = lo - camera.position.y; else if (y > hi) dy = hi - camera.position.y;
      camera.position.y += dy; controls.target.y += dy;
      if (tween) { tween.to.y += dy; tween.ctrl.y += dy; tween.tTo.y += dy; }
      moved = true;
    } else elevVel = 0;

    if (moved) opts.onMove?.();
    return moved;
  }

  function syncKeys() { elevDir = (keys.has("ArrowUp") ? 1 : 0) - (keys.has("ArrowDown") ? 1 : 0); }
  function attachKeys(target: Window = window) {
    const down = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      if (e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target) || isTyping(document.activeElement)) return;
      if (opts.canElevate && !opts.canElevate()) return;
      e.preventDefault();
      if (!keys.has(e.key)) { keys.add(e.key); tween = null; setOrbiting(false); syncKeys(); }
    };
    const up = (e: KeyboardEvent) => { if (keys.delete(e.key)) syncKeys(); };
    const blur = () => { keys.clear(); syncKeys(); };
    target.addEventListener("keydown", down); target.addEventListener("keyup", up); target.addEventListener("blur", blur);
    return () => { target.removeEventListener("keydown", down); target.removeEventListener("keyup", up); target.removeEventListener("blur", blur); };
  }

  return {
    get busy() { return tween !== null; },
    get orbiting() { return orbiting; },
    get tweenTargetY() { return tween ? tween.to.y : null; },
    get tweenLookTargetY() { return tween ? tween.tTo.y : null; },
    flyTo, update, attachKeys,
    setOrbit(on) { if (on && tween) tween.orbit = true; else setOrbiting(on); },
    yieldToUser() { tween = null; setOrbiting(false); keys.clear(); syncKeys(); },
    dispose() { controls.removeEventListener("start", onStart); },
  };
}
