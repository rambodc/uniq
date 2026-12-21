// Smart surface-rig culling state machine with hysteresis and predictive upward lookahead.
// Keeps surface geometry & materials pre-warmed on the GPU (toggles .visible only, never disposes),
// culls the heavy surface rig when deep downhole, and wakes >= 1.5 s before the rig re-enters frame.

export interface SurfaceCullingConfig {
  /** Camera Y below which surface rig may cull off (scene units; ground = 0). */
  cullOffY: number;
  /** Camera Y above which surface rig wakes back on (hysteresis: cullOffY < cullOnY). */
  cullOnY: number;
  /** Estimated top-of-frustum Y at wellbore plane below which culling is allowed. */
  visibleTopOffY: number;
  /** Estimated top-of-frustum Y at wellbore plane above which surface rig wakes on. */
  visibleTopOnY: number;
  /** Seconds of upward velocity lookahead for early wake-up (>= 1.5 s prevents pop-in). */
  lookaheadSec: number;
}

export const DEFAULT_SURFACE_CULLING_CONFIG: SurfaceCullingConfig = {
  cullOffY: -15,
  cullOnY: -8,
  visibleTopOffY: -6,
  visibleTopOnY: -1,
  lookaheadSec: 1.5,
};

export interface SurfaceCullingInput {
  /** Frame delta time in seconds. */
  dt: number;
  /** Current camera world Y. */
  camY: number;
  /** Current camera look target world Y. */
  targetY: number;
  /** Distance from camera to look target (or wellbore plane). */
  camDist: number;
  /** Vertical field of view in degrees. */
  fovDeg: number;
  /** Active camera tween destination Y, or null if no tween is running. */
  tweenTargetY: number | null;
  /** Active camera tween look-target Y, or null if no tween is running. */
  tweenLookTargetY: number | null;
  /** Force surface rig visible (e.g. Overview, Inside mast, Rig floor, Full wellbore, Walk). */
  forceVisible: boolean;
}

export interface SurfaceCullingState {
  readonly visible: boolean;
  readonly velocityY: number;
  readonly predictedY: number;
  readonly visibleTopY: number;
  readonly holdRemainingSec: number;
}

export interface SurfaceCullingController {
  readonly visible: boolean;
  readonly state: SurfaceCullingState;
  /** Immediately wake the surface rig (e.g. on surface camera preset click) and hold briefly. */
  wakeNow(holdSec?: number): void;
  /** Advance one frame and return whether the surface rig should be visible. */
  update(input: SurfaceCullingInput): boolean;
  /** Reset velocity history (e.g. after instant camera teleport). */
  reset(camY: number, visible?: boolean): void;
}

export function createSurfaceCullingController(
  partialConfig: Partial<SurfaceCullingConfig> = {},
): SurfaceCullingController {
  const cfg: SurfaceCullingConfig = { ...DEFAULT_SURFACE_CULLING_CONFIG, ...partialConfig };
  let visible = true;
  let lastCamY: number | null = null;
  let velocityY = 0;
  let predictedY = 0;
  let visibleTopY = 0;
  let holdRemainingSec = 0;

  function wakeNow(holdSec = 1.5) {
    visible = true;
    holdRemainingSec = Math.max(holdRemainingSec, holdSec);
  }

  function reset(camY: number, initialVisible = true) {
    lastCamY = camY;
    velocityY = 0;
    predictedY = camY;
    visibleTopY = camY;
    visible = initialVisible;
    holdRemainingSec = 0;
  }

  function update(input: SurfaceCullingInput): boolean {
    const dt = Math.max(0, Math.min(input.dt, 0.25));
    if (holdRemainingSec > 0) holdRemainingSec = Math.max(0, holdRemainingSec - dt);

    // Track vertical velocity with light smoothing for jitter, but fast response to upward motion.
    if (lastCamY !== null && dt > 1e-4) {
      const rawVy = (input.camY - lastCamY) / dt;
      // Respond immediately to upward spikes so early wake-up never lags; smooth downward noise.
      const alpha = rawVy > velocityY ? 0.65 : 1 - Math.exp(-dt * 10);
      velocityY += (rawVy - velocityY) * alpha;
    } else if (lastCamY === null) {
      velocityY = 0;
    }
    lastCamY = input.camY;

    const halfFovRad = (Math.max(10, Math.min(120, input.fovDeg)) * Math.PI) / 360;
    const halfSpanY = Math.max(0, input.camDist) * Math.tan(halfFovRad);
    visibleTopY = Math.max(input.camY, input.targetY) + halfSpanY;
    predictedY = input.camY + Math.max(0, velocityY) * cfg.lookaheadSec;

    const tweenHeadingUp =
      (input.tweenTargetY !== null && input.tweenTargetY >= cfg.cullOnY) ||
      (input.tweenLookTargetY !== null && input.tweenLookTargetY >= cfg.cullOnY);

    const mustWake =
      input.forceVisible ||
      holdRemainingSec > 0 ||
      tweenHeadingUp ||
      input.camY >= cfg.cullOnY ||
      predictedY >= cfg.cullOnY ||
      visibleTopY >= cfg.visibleTopOnY;

    if (mustWake) {
      visible = true;
      return visible;
    }

    const canCull =
      input.camY < cfg.cullOffY &&
      visibleTopY < cfg.visibleTopOffY &&
      predictedY < cfg.cullOnY;

    if (canCull) {
      visible = false;
    }
    return visible;
  }

  return {
    get visible() { return visible; },
    get state(): SurfaceCullingState {
      return { visible, velocityY, predictedY, visibleTopY, holdRemainingSec };
    },
    wakeNow,
    update,
    reset,
  };
}
