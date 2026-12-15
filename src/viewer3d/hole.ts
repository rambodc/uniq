// The wellbore path used by "Follow the hole". The hole length is a parameter so a longer (or shorter) hole can be drawn later.
import { CatmullRomCurve3, Vector3 } from "three";
import type { Vec3 } from "./models";

export interface HolePath { curve: CatmullRomCurve3; length: number; /** Height of the surface the depth is measured from. */ surfaceY: number }

/** Builds a smooth path from the surface down. Points above the surface are dropped. `holeLength` trims the path, or extends its last section straight. */
export function buildHolePath(points: Vec3[], holeLength?: number, surfaceY = 0): HolePath {
  const pts: Vector3[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = new Vector3(...points[i]);
    if (p.y > surfaceY) continue;
    if (!pts.length && i > 0) { const a = new Vector3(...points[i - 1]); pts.push(a.clone().lerp(p, (surfaceY - a.y) / (p.y - a.y))); }
    if (!pts.length || pts[pts.length - 1].distanceToSquared(p) > 0.25) pts.push(p);
  }
  let curve = new CatmullRomCurve3(pts, false, "centripetal");
  let length = curve.getLength();
  if (holeLength && holeLength > length + 1) {
    const end = curve.getPointAt(1), dir = curve.getTangentAt(1);
    curve = new CatmullRomCurve3([...pts, end.clone().addScaledVector(dir, holeLength - length)], false, "centripetal");
    length = curve.getLength();
  }
  const usable = holeLength ? Math.min(holeLength, length) : length;
  return { curve, length: usable, surfaceY };
}

/** Point and direction at a measured depth (metres along the hole). */
export function atDepth(hole: HolePath, md: number) {
  const full = hole.curve.getLength(), u = Math.min(1, Math.max(0, md / full));
  return { point: hole.curve.getPointAt(u), tangent: hole.curve.getTangentAt(u) };
}
