// Smart battery saver for the 3D viewer render loop.
//
// Instead of redrawing the scene on every display refresh forever, the scheduler decides after each frame whether
// another frame is needed and how soon:
//   active        - something interactive is happening (drag, damping, camera tween, Walk, Downhole playback): full rate.
//   ambient-30fps - only ambient motion (auto-orbit, mud flow, spinning bit, night beacon): capped at ~30 fps.
//   on-demand     - nothing is animating: frames only while the camera settles or the scene is marked dirty, then stop.
//   sleeping      - idle for `idleSleepMs`, tab hidden, or the 2D Map picker covers the canvas: no rAF at all (GPU 0%).
// The last rendered frame always stays on screen; the WebGL context is never destroyed, so waking is instant.

export type RenderState = "active" | "ambient-30fps" | "on-demand" | "sleeping";

export const DEFAULT_IDLE_SLEEP_MS = 30_000;
export const AMBIENT_FPS = 30;
/** Recent user input keeps full frame rate for this long (covers the tail of a drag / wheel gesture). */
export const INTERACTION_HOLD_MS = 600;
/** Keep rendering full-rate for this long after the last visible scene change, so late async updates are never missed. */
export const SETTLE_MS = 1500;

export interface SceneActivity {
  /** Explicit playback the user started (Downhole sequence Play, follow-the-bit Play): never sleeps mid-run, full rate. */
  playback: boolean;
  /** Camera tween, Walk mode, follow-camera easing, arrow-key elevation, path tracing in progress: full rate. */
  interactive: boolean;
  /** Ambient-only motion: auto-orbit, mud flow, bit spin, beacon pulse, paused Downhole idle motion. */
  ambient: boolean;
}

export interface SchedulerInputs extends SceneActivity {
  now: number;
  /** Milliseconds since the last user input. */
  idleMs: number;
  /** True while a pointer/touch is held down on the canvas. */
  pointerDown: boolean;
  hidden: boolean;
  covered: boolean;
}

export interface FrameDecision {
  state: RenderState;
  render: boolean;
  /** Delay before the next scheduled frame in ms, or null when the loop should stop (sleep / settled on-demand). */
  nextDelayMs: number | null;
}

export function decideFrame(i: SchedulerInputs, idleSleepMs: number, ambientFps = AMBIENT_FPS): FrameDecision {
  if (i.hidden || i.covered) return { state: "sleeping", render: false, nextDelayMs: null };
  if (!i.playback && i.idleMs >= idleSleepMs) return { state: "sleeping", render: false, nextDelayMs: null };
  const recentInput = i.pointerDown || i.idleMs < INTERACTION_HOLD_MS;
  if (i.playback || i.interactive || recentInput) return { state: "active", render: true, nextDelayMs: 0 };
  if (i.ambient) return { state: "ambient-30fps", render: true, nextDelayMs: 1000 / ambientFps };
  return { state: "on-demand", render: true, nextDelayMs: 0 };
}

/** Pixel ratio: phones / touch devices are capped at 1.5, desktop at 2 (and by the quality preset). */
export function cappedPixelRatio(devicePixelRatio: number, mobile: boolean, qualityCap = Infinity): number {
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, qualityCap, mobile ? 1.5 : 2);
}

/** `?idleSleepMs=2500` shortens the idle timer for automated tests; production default stays 30 s. Clamped to 500 ms..30 s. */
export function idleSleepMsFromSearch(search: string, fallback = DEFAULT_IDLE_SLEEP_MS): number {
  try {
    const raw = new URLSearchParams(search).get("idleSleepMs");
    if (raw == null) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.min(fallback, Math.max(500, n));
  } catch { return fallback; }
}

export interface RenderStats {
  state: RenderState;
  rafScheduled: boolean;
  framesRendered: number;
  framesScheduled: number;
  dpr: number;
  idleMs: number;
  idleSleepMs: number;
  hidden: boolean;
  covered: boolean;
}

export interface SchedulerDeps {
  /** Draw one frame. */
  render: () => void;
  /** What the scene is doing right now (called before each decision). */
  activity: () => SceneActivity;
  /** Fingerprint of everything visible; a change means the scene needs redrawing. */
  signature: () => string;
  dpr: () => number;
  idleSleepMs?: number;
  now?: () => number;
  raf?: (cb: (t: number) => void) => number;
  caf?: (id: number) => void;
  setTimer?: (cb: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
}

export function createRenderScheduler(deps: SchedulerDeps) {
  const now = deps.now ?? (() => performance.now());
  const raf = deps.raf ?? ((cb) => requestAnimationFrame(cb));
  const caf = deps.caf ?? ((id) => cancelAnimationFrame(id));
  const setTimer = deps.setTimer ?? ((cb, ms) => setTimeout(cb, ms) as unknown as number);
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id));
  const idleSleepMs = deps.idleSleepMs ?? DEFAULT_IDLE_SLEEP_MS;

  let started = false, disposed = false;
  let hidden = false, covered = false;
  let rafId: number | null = null, timerId: number | null = null;
  let lastInput = now(), pointerDown = false;
  let forcedSleep = false;
  let lastSig = "", lastChangeAt = now();
  let state: RenderState = "active";
  let framesRendered = 0, framesScheduled = 0;
  let lastAmbientRender = -Infinity;

  const cancelPending = () => {
    if (rafId != null) { caf(rafId); rafId = null; }
    if (timerId != null) { clearTimer(timerId); timerId = null; }
  };
  const schedule = (delayMs: number) => {
    if (rafId != null || timerId != null || disposed) return;
    framesScheduled++;
    if (delayMs <= 1) rafId = raf(tick);
    else timerId = setTimer(() => { timerId = null; if (!disposed) rafId = raf(tick); }, Math.max(0, delayMs - 4));
  };
  const inputs = (t: number): SchedulerInputs => ({
    ...deps.activity(), now: t, idleMs: forcedSleep ? Infinity : t - lastInput, pointerDown, hidden, covered,
  });

  function tick() {
    rafId = null;
    if (disposed || !started) return;
    const t = now();
    const pre = decideFrame(inputs(t), idleSleepMs);
    if (pre.state === "sleeping") { state = "sleeping"; return; }
    const sig = deps.signature();
    if (sig !== lastSig) { lastSig = sig; lastChangeAt = t; }
    const settled = pre.state === "on-demand" && t - lastChangeAt >= SETTLE_MS;
    if (!settled) {
      if (pre.state !== "ambient-30fps" || t - lastAmbientRender >= 1000 / AMBIENT_FPS - 2) {
        deps.render();
        framesRendered++;
        if (pre.state === "ambient-30fps") lastAmbientRender = t;
        // Rendering itself can change derived state (labels, culling); fold that into the signature baseline.
        const after = deps.signature();
        if (after !== lastSig) { lastSig = after; lastChangeAt = now(); }
      }
    }
    state = pre.state;
    if (settled) return; // on-demand and settled: stop the loop until something wakes it
    if (pre.state === "ambient-30fps") {
      const wait = Math.max(0, 1000 / AMBIENT_FPS - (now() - lastAmbientRender));
      schedule(wait);
    } else schedule(0);
  }

  /** Re-evaluate and restart the loop if frames are needed. */
  const kick = () => {
    if (disposed || !started) return;
    const d = decideFrame(inputs(now()), idleSleepMs);
    if (d.state === "sleeping") { cancelPending(); state = "sleeping"; return; }
    if (rafId == null && timerId == null) { state = d.state; schedule(0); }
    else if (d.state === "active" && timerId != null) { clearTimer(timerId); timerId = null; rafId = raf(tick); }
  };

  return {
    get idleSleepMs() { return idleSleepMs; },
    start() { if (disposed) return; started = true; hidden = typeof document !== "undefined" ? document.hidden : false; lastChangeAt = now(); kick(); },
    stop() { started = false; cancelPending(); },
    /** User input: resets the idle timer and wakes the loop. */
    noteInput() { lastInput = now(); forcedSleep = false; lastChangeAt = now(); kick(); },
    setPointerDown(on: boolean) { pointerDown = on; if (on) this.noteInput(); },
    /** Scene/setting change without user input (e.g. async load finished): redraw, but does not reset the idle timer. */
    invalidate() { lastChangeAt = now(); lastSig = ""; if (state !== "sleeping") kick(); },
    setHidden(on: boolean) { hidden = on; if (on) { cancelPending(); state = "sleeping"; } else { lastChangeAt = now(); kick(); } },
    setCovered(on: boolean) { covered = on; if (on) { cancelPending(); state = "sleeping"; } else { lastInput = now(); forcedSleep = false; lastChangeAt = now(); kick(); } },
    forceIdleSleep() { forcedSleep = true; cancelPending(); state = "sleeping"; },
    stats(): RenderStats {
      const t = now();
      return {
        state, rafScheduled: rafId != null || timerId != null, framesRendered, framesScheduled,
        dpr: deps.dpr(), idleMs: Math.round(forcedSleep ? idleSleepMs : t - lastInput), idleSleepMs, hidden, covered,
      };
    },
    dispose() { disposed = true; cancelPending(); },
  };
}
export type RenderScheduler = ReturnType<typeof createRenderScheduler>;
