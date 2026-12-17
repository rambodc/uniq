// Camera director: eased fly-to moves, a slow 360° orbit that yields to the user, and ↑/↓ elevation.
// Engine-only (three + OrbitControls); no page chrome, so any page that embeds a scene (Recap, Well Planner) can reuse it.
import { Vector3, type PerspectiveCamera } from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export interface FlyOptions {
  /** Animate (default true). */
  animate?: boolean;
  /** Start a slow 360° orbit around the target when the move ends. */
  orbit?: boolean;
  /** Fixed duration in ms (default: scales with travel, 0.9 to 2.4 s). */
  duration?: number;
  /** Height of the arc in metres (default: scales with travel). */
  arc?: number;
}

export interface DirectorOptions {
  /** Called whenever the director moves the camera (for render invalidation). */
  onMove?: () => void;
  /** Called when orbiting starts or stops (for UI state). */
  onOrbitChange?: (on: boolean) => void;
  /** Return false to ignore ↑/↓ (e.g. while a scripted camera owns the view). */
  canElevate?: () => boolean;
  /** Lowest and highest camera height (metres). */
  minY?: number;
  maxY?: number;
  /** Seconds per full orbit. */
  orbitSeconds?: number;
}

export interface CameraDirector {
  /** A fly-to move is running. */
  readonly busy: boolean;
  readonly orbiting: boolean;
  flyTo(pos: Vector3, target: Vector3, opts?: FlyOptions): void;
  setOrbit(on: boolean): void;
  /** Stop any move and orbit (the user took over). */
  yieldToUser(): void;
  /** Advance one frame. Returns true when the director moved the camera this frame. */
  update(dt: number, now: number): boolean;
  /** ↑/↓ listeners on the window; returns the detach function. */
  attachKeys(target?: Window): () => void;
  dispose(): void;
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const UP = new Vector3(0, 1, 0);

function isTyping(el: EventTarget | null) {
  const n = el as HTMLElement | null;
  if (!n || !n.tagName) return false;
  const tag = n.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || n.isContentEditable;
}

export function createCameraDirector(camera: PerspectiveCamera, controls: OrbitControls, opts: DirectorOptions = {}): CameraDirector {
  let tween: { from: Vector3; to: Vector3; tFrom: Vector3; tTo: Vector3; start: number; dur: number; arc: number; orbit: boolean } | null = null;
  let orbiting = false, elevDir = 0, elevVel = 0;
  const keys = new Set<string>(), off = new Vector3();
  const orbitRate = () => (Math.PI * 2) / (opts.orbitSeconds ?? 48);

  const setOrbiting = (on: boolean) => { if (on === orbiting) return; orbiting = on; opts.onOrbitChange?.(on); };
  const onStart = () => { tween = null; setOrbiting(false); };
  controls.addEventListener("start", onStart);

  function flyTo(pos: Vector3, target: Vector3, o: FlyOptions = {}) {
    setOrbiting(false);
    const travel = camera.position.distanceTo(pos) + controls.target.distanceTo(target) * 0.5;
    if (o.animate === false || travel < 0.01) {
      tween = null; camera.position.copy(pos); controls.target.copy(target); controls.update(); opts.onMove?.();
      if (o.orbit) setOrbiting(true);
      return;
    }
    tween = {
      from: camera.position.clone(), to: pos.clone(), tFrom: controls.target.clone(), tTo: target.clone(), start: performance.now(),
      dur: o.duration ?? Math.min(2400, Math.max(900, 800 + travel * 4)), arc: o.arc ?? Math.min(travel * 0.12, 45), orbit: Boolean(o.orbit),
    };
    opts.onMove?.();
  }

  function update(dt: number, now: number) {
    let moved = false;
    if (tween) {
      const k = Math.min(1, (now - tween.start) / tween.dur), e = ease(k);
      camera.position.lerpVectors(tween.from, tween.to, e).addScaledVector(UP, Math.sin(Math.PI * e) * tween.arc);
      controls.target.lerpVectors(tween.tFrom, tween.tTo, e);
      if (k >= 1) { const orbit = tween.orbit; tween = null; if (orbit) setOrbiting(true); }
      moved = true;
    } else if (orbiting) {
      off.copy(camera.position).sub(controls.target).applyAxisAngle(UP, orbitRate() * dt);
      camera.position.copy(controls.target).add(off);
      moved = true;
    }
    // ↑/↓: ease toward the held direction so starts and stops are smooth; camera and target move together.
    const want = elevDir * Math.min(140, Math.max(8, camera.position.distanceTo(controls.target) * 0.7));
    elevVel += (want - elevVel) * (1 - Math.exp(-dt * 6));
    if (Math.abs(elevVel) > 0.02) {
      let dy = elevVel * dt;
      const y = camera.position.y + dy, lo = opts.minY ?? -Infinity, hi = opts.maxY ?? Infinity;
      if (y < lo) dy = lo - camera.position.y; else if (y > hi) dy = hi - camera.position.y;
      camera.position.y += dy; controls.target.y += dy;
      if (tween) { tween.to.y += dy; tween.tTo.y += dy; }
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
    flyTo, update, attachKeys,
    setOrbit(on) { if (on && tween) tween.orbit = true; else setOrbiting(on); },
    yieldToUser() { tween = null; setOrbiting(false); keys.clear(); syncKeys(); },
    dispose() { controls.removeEventListener("start", onStart); },
  };
}
