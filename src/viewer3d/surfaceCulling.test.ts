import { describe, expect, it } from "vitest";
import { createSurfaceCullingController } from "./surfaceCulling";

describe("createSurfaceCullingController", () => {
  it("culls the surface rig when deep downhole in close follow-bit framing", () => {
    const ctl = createSurfaceCullingController();
    ctl.reset(-80, true);
    const vis = ctl.update({
      dt: 0.016,
      camY: -80,
      targetY: -82,
      camDist: 16,
      fovDeg: 40,
      tweenTargetY: null,
      tweenLookTargetY: null,
      forceVisible: false,
    });
    expect(vis).toBe(false);
    expect(ctl.visible).toBe(false);
  });

  it("maintains hysteresis between cullOffY (-15) and cullOnY (-8) without flickering", () => {
    const ctl = createSurfaceCullingController();
    // Start deep downhole -> culled
    ctl.reset(-40, true);
    expect(ctl.update({
      dt: 0.016, camY: -40, targetY: -42, camDist: 15, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    })).toBe(false);

    // Move statically into the hysteresis band (-12) with zero velocity -> stays culled if frustum top stays below -1
    ctl.reset(-12, false);
    expect(ctl.update({
      dt: 0.016, camY: -12, targetY: -14, camDist: 12, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    })).toBe(false);

    // Cross above cullOnY (-7) -> wakes ON
    ctl.reset(-7, false);
    expect(ctl.update({
      dt: 0.016, camY: -7, targetY: -9, camDist: 12, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    })).toBe(true);

    // Dip slightly back into hysteresis band (-12) -> stays ON (no flicker)
    ctl.reset(-12, true);
    expect(ctl.update({
      dt: 0.016, camY: -12, targetY: -14, camDist: 12, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    })).toBe(true);
  });

  it("wakes early (>= 1.5 s lookahead) when climbing upward toward surface", () => {
    const ctl = createSurfaceCullingController();
    ctl.reset(-40, false);
    // Still culled when stationary at -40
    expect(ctl.update({
      dt: 0.05, camY: -40, targetY: -42, camDist: 16, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    })).toBe(false);

    // Climb upward at 30 m/s over two frames (camY = -38.5 -> -37.0, still well below -15)
    // Predicted Y in 1.5 s is -37 + ~26 * 1.5 = +2 >= -8 -> wakes early!
    ctl.update({
      dt: 0.05, camY: -38.5, targetY: -40.5, camDist: 16, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    });
    const vis = ctl.update({
      dt: 0.05, camY: -37.0, targetY: -39.0, camDist: 16, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    });
    expect(vis).toBe(true);
    expect(ctl.state.predictedY).toBeGreaterThanOrEqual(-8);
  });

  it("wakes immediately on a camera tween heading toward surface", () => {
    const ctl = createSurfaceCullingController();
    ctl.reset(-260, false);
    // Camera is still deep in the lateral at -260, but user clicked Overview (tween target y = 52)
    const vis = ctl.update({
      dt: 0.016,
      camY: -260,
      targetY: -270,
      camDist: 16,
      fovDeg: 40,
      tweenTargetY: 52,
      tweenLookTargetY: 12,
      forceVisible: false,
    });
    expect(vis).toBe(true);
  });

  it("wakes immediately via wakeNow() and holds during transition start", () => {
    const ctl = createSurfaceCullingController();
    ctl.reset(-120, false);
    ctl.wakeNow(1.5);
    expect(ctl.visible).toBe(true);
    // Even if camera hasn't moved yet on the next frame, hold keeps it visible
    expect(ctl.update({
      dt: 0.5, camY: -120, targetY: -122, camDist: 16, fovDeg: 40,
      tweenTargetY: null, tweenLookTargetY: null, forceVisible: false,
    })).toBe(true);
  });

  it("stays visible in Full wellbore and Overview views", () => {
    const ctl = createSurfaceCullingController();
    // Full wellbore has camY = -110, camDist = 260, forceVisible = true
    ctl.reset(-110, false);
    expect(ctl.update({
      dt: 0.016,
      camY: -110,
      targetY: -170,
      camDist: 260,
      fovDeg: 40,
      tweenTargetY: null,
      tweenLookTargetY: null,
      forceVisible: true,
    })).toBe(true);

    // Overview at surface
    expect(ctl.update({
      dt: 0.016,
      camY: 52,
      targetY: 10,
      camDist: 110,
      fovDeg: 40,
      tweenTargetY: null,
      tweenLookTargetY: null,
      forceVisible: true,
    })).toBe(true);
  });
});
