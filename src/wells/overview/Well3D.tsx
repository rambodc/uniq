import { useEffect, useRef, useState } from "react";
import { INTERMEDIATE_COLOR, SURFACE_COLOR, exaggerate, mudColor, pointAt, type OverviewModel, type Point } from "./model";

export type View3D = { visible: boolean[]; exag: number; colorBy: "legs" | "mud"; casing: boolean; progress: boolean };
type Label = { x: number; y: number; z: number; text: string; color: string; below?: boolean };
const fmt = (n: number) => Math.round(n).toLocaleString("en-CA");
const shortDay = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
/** Mud weight colour scale, blue (light) → teal → amber → coral (heavy), over this well's own range. */

/** three.js wellbore. three is imported on first use, so it stays out of the main bundle. */
export type Cmd3D = { id: number; kind: "in" | "out" | "reset" };
export default function Well3D({ model, mode, view, cmd }: { model: OverviewModel; mode: "preview" | "full"; view: View3D; cmd?: Cmd3D }) {
  const host = useRef<HTMLDivElement | null>(null);
  const labelBox = useRef<HTMLDivElement | null>(null);
  const api = useRef<{ zoom: (f: number) => void; reset: () => void } | null>(null);
  const lastCmd = useRef(cmd?.id ?? 0);
  const savedCam = useRef<{ pos: number[]; target: number[] } | null>(null);
  const [error, setError] = useState("");
  const viewKey = JSON.stringify(view);

  useEffect(() => {
    const el = host.current; if (!el) return;
    let disposed = false; let cleanup = () => {};
    (async () => {
      const THREE = await import("three");
      const Orbit = mode === "full" ? (await import("three/examples/jsm/controls/OrbitControls.js")).OrbitControls : null;
      if (disposed) return;
      let renderer: import("three").WebGLRenderer;
      try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false }); } catch { setError("3D needs WebGL, which this browser has turned off."); return; }
      const W = () => Math.max(1, el.clientWidth), H = () => Math.max(1, el.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(W(), H());
      el.prepend(renderer.domElement);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(mode === "full" ? 36 : 32, W() / H(), 1, 200000);
      scene.add(new THREE.AmbientLight(0xffffff, 0.6));
      const sun = new THREE.DirectionalLight(0xffffff, 1.3); sun.position.set(1, 1.4, 0.8); scene.add(sun);
      const fill = new THREE.DirectionalLight(0x7fdcff, 0.45); fill.position.set(-1, -0.5, -0.7); scene.add(fill);

      const legs = model.legs.filter((l) => l.path.length >= 2);
      const top = model.lateralTvd ? model.lateralTvd[0] - 5 : null;
      const V = (p: Point) => new THREE.Vector3(p.e, -exaggerate(p.v, view.exag, top), -p.n);
      const all = legs.flatMap((l) => l.path.map(V)); all.push(new THREE.Vector3(0, 0, 0));
      const box = new THREE.Box3().setFromPoints(all); const size = box.getSize(new THREE.Vector3()); const S = Math.max(size.x, size.y, size.z, 200);
      const R = S * (mode === "full" ? 0.0075 : 0.009);
      const disposables: { dispose: () => void }[] = [];
      const mat = (color: string, extra: Record<string, unknown> = {}) => { const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.4, metalness: 0.15, emissive: new THREE.Color(color), emissiveIntensity: 0.22, ...extra }); disposables.push(m); return m; };
      const curveOf = (pts: Point[]) => { const v: import("three").Vector3[] = []; for (const p of pts) { const q = V(p); if (!v.length || v[v.length - 1].distanceTo(q) > 0.5) v.push(q); } if (v.length < 2) v.push(v[0].clone().add(new THREE.Vector3(0, -1, 0))); return new THREE.CatmullRomCurve3(v, false, "centripetal"); };
      const slice = (path: Point[], a: number, b: number) => { const out = [pointAt(path, a)]; for (const p of path) if (p.md > a && p.md < b) out.push(p); out.push(pointAt(path, b)); return out; };
      const tube = (pts: Point[], r: number, color: string, extra: Record<string, unknown> = {}) => { if (pts.length < 2) return; const g = new THREE.TubeGeometry(curveOf(pts), Math.min(400, pts.length * 12 + 20), r, 14, false); disposables.push(g); scene.add(new THREE.Mesh(g, mat(color, extra))); };
      const ball = (p: Point, r: number, color: string) => { const g = new THREE.SphereGeometry(r, 20, 14); disposables.push(g); const m = new THREE.Mesh(g, mat(color, { emissiveIntensity: 0.7 })); m.position.copy(V(p)); scene.add(m); };
      const labels: Label[] = [];
      const label = (p: Point, text: string, color: string, below = false) => { const v = V(p); labels.push({ x: v.x, y: v.y, z: v.z, text, color, below }); };
      const dens = model.reports.map((r) => r.density).filter((d): d is number => d != null); const lo = Math.min(...dens), hi = Math.max(...dens);

      // ground, grid, target formation band
      const margin = S * 0.12; const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2; const gw = size.x + margin * 2, gd = size.z + margin * 2;
      const gg = new THREE.BoxGeometry(gw, S * 0.01, gd); disposables.push(gg); const ground = new THREE.Mesh(gg, mat("#2f6b3c", { transparent: true, opacity: 0.8, emissiveIntensity: 0.05 })); ground.position.set(cx, -S * 0.005, cz); scene.add(ground);
      const grid = new THREE.GridHelper(Math.max(gw, gd), 20, 0x5be0b0, 0x2a5a4a); (grid.material as import("three").Material).transparent = true; (grid.material as import("three").Material).opacity = 0.3; grid.position.set(cx, 1, cz); scene.add(grid); disposables.push(grid.geometry);
      if (model.lateralTvd) {
        const y1 = exaggerate(model.lateralTvd[0] - 3, view.exag, top), y2 = exaggerate(model.lateralTvd[1] + 3, view.exag, top);
        const bg = new THREE.BoxGeometry(gw, Math.max(2, y2 - y1), gd); disposables.push(bg);
        const band = new THREE.Mesh(bg, mat("#5cb3ff", { transparent: true, opacity: 0.22, depthWrite: false, emissiveIntensity: 0.5 })); band.position.set(cx, -(y1 + y2) / 2, cz); scene.add(band);
        const eg = new THREE.EdgesGeometry(bg); disposables.push(eg); const edges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x5cb3ff, transparent: true, opacity: 0.6 })); edges.position.copy(band.position); scene.add(edges);
      }
      // rig
      const rigH = S * 0.12; const rigM = mat(SURFACE_COLOR, { emissiveIntensity: 0.35 });
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const g = new THREE.CylinderGeometry(R * 0.35, R * 0.55, rigH, 6); disposables.push(g); const m = new THREE.Mesh(g, rigM); m.position.set(x * R * 1.4, rigH / 2, z * R * 1.4); m.rotation.z = -x * 0.08; m.rotation.x = z * 0.08; scene.add(m); }
      const bgeo = new THREE.BoxGeometry(R * 7, R * 1.6, R * 4.5); disposables.push(bgeo); const base = new THREE.Mesh(bgeo, mat("#cfd8dc", { emissiveIntensity: 0.05 })); base.position.y = R * 0.8; scene.add(base);

      // wellbore
      const shoes = model.casing; const surf = shoes[0]?.setAt ?? null; const icp = shoes.length > 1 ? shoes[shoes.length - 1].setAt : null;
      legs.forEach((leg) => {
        if (!view.visible[leg.index]) return;
        const path = leg.path; const endMd = path[path.length - 1].md;
        if (view.colorBy === "mud" && dens.length) {
          const own = leg.reports.filter((r) => r.md != null && r.density != null);
          let prev = path[0].md;
          for (const r of own) { const md = Math.min(r.md as number, endMd); if (md <= prev) continue; tube(slice(path, prev, md), R * (prev < (surf ?? 0) ? 1.7 : prev < (icp ?? 0) ? 1.3 : 1), mudColor(r.density as number, lo, hi)); prev = md; }
          if (prev < endMd) tube(slice(path, prev, endMd), R, "#6b8794");
        } else if (leg.index === 0) {
          const bounds = [surf, icp].filter((x): x is number => x != null && x > 0 && x < endMd); let prev = 0;
          for (const b of bounds) { tube(slice(path, prev, b), R * (b === surf ? 1.7 : 1.3), b === surf ? SURFACE_COLOR : INTERMEDIATE_COLOR); prev = b; }
          tube(slice(path, prev, endMd), R, leg.color);
        } else tube(path, R * 0.85, leg.color);
        ball(path[path.length - 1], R * 2.1, leg.color);
        if (leg.index > 0) ball(path[0], R * 1.5, leg.color);
      });
      // casing shells and shoes
      if (view.casing && legs[0]) shoes.forEach((c, i) => {
        const pts = slice(legs[0].path, 0, Math.min(c.setAt, legs[0].path[legs[0].path.length - 1].md)); const r = R * (2.6 - i * 0.5);
        tube(pts, Math.max(R * 1.4, r), "#dfe7ec", { transparent: true, opacity: 0.25, metalness: 0.7, emissiveIntensity: 0.05, depthWrite: false });
        const curve = curveOf(pts); const end = curve.getPoint(1), tan = curve.getTangent(1);
        const tg = new THREE.TorusGeometry(Math.max(R * 1.4, r) * 1.15, R * 0.3, 8, 32); disposables.push(tg); const ring = new THREE.Mesh(tg, mat("#ffffff", { emissiveIntensity: 0.35 })); ring.position.copy(end); ring.lookAt(end.clone().add(tan)); scene.add(ring);
      });
      // progress markers per report
      if (view.progress) for (const r of model.reports) {
        const leg = model.legs[r.leg]; if (!leg || !view.visible[leg.index] || r.md == null || leg.path.length < 2) continue;
        ball(pointAt(leg.path, r.md), R * 1.1, r.density != null && dens.length ? mudColor(r.density, lo, hi) : leg.color);
      }

      // labels
      const many = legs.length > 6; const full = mode === "full";
      if (legs[0] && view.visible[0]) {
        if (surf != null) label(pointAt(legs[0].path, surf), `Surface csg ${fmt(surf)} m`, SURFACE_COLOR);
        if (icp != null) label(pointAt(legs[0].path, icp), full ? `${shoes[shoes.length - 1].type} ${shoes[shoes.length - 1].od ?? ""}${shoes[shoes.length - 1].od ? " mm" : ""} @ ${fmt(icp)} m` : `ICP ${fmt(icp)} m`, INTERMEDIATE_COLOR, true);
      }
      legs.forEach((leg) => {
        if (!view.visible[leg.index]) return;
        const endP = leg.path[leg.path.length - 1];
        if (!many || full) label(endP, `${legs.length > 1 ? `${leg.label} ` : ""}TD ${fmt(endP.md)} m`, leg.color, leg.index % 2 === 1);
        if (leg.index > 0 && (!many || full) && leg.start != null) label(leg.path[0], `${leg.label} from ${fmt(leg.start)} m${leg.startApprox ? " (est.)" : ""}`, leg.color, leg.index % 2 === 0);
      });
      if (full && view.progress && model.reports.length <= 30 && model.legs.length <= 6) for (const r of model.reports) {
        const leg = model.legs[r.leg]; if (!leg || !view.visible[leg.index] || r.md == null || leg.path.length < 2 || (r.n ?? 0) < 2) continue;
        label(pointAt(leg.path, r.md), `#${r.n} ${shortDay(r.day)} · ${fmt(r.md)} m`, r.density != null && dens.length ? mudColor(r.density, lo, hi) : leg.color, r.leg % 2 === 1);
      }
      if (model.lateralTvd) label({ md: 0, n: -(box.min.z - margin * 0.6), e: box.max.x + margin * 0.6, v: model.lateralTvd[1] }, "Target zone", "#5cb3ff", true);

      // camera: look across the main lateral direction so it spreads left to right
      const center = box.getCenter(new THREE.Vector3());
      const far = legs[0] ? V(legs[0].path[legs[0].path.length - 1]) : new THREE.Vector3(1, 0, 0);
      const dir = new THREE.Vector3(far.x, 0, far.z); if (dir.length() < 1) dir.set(1, 0, 0); dir.normalize();
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      const camDir = side.clone().multiplyScalar(1).add(dir.clone().multiplyScalar(-0.45)).add(new THREE.Vector3(0, mode === "full" ? 0.55 : 0.42, 0)).normalize();
      const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
      // Home view: pull the camera back until the whole wellbore (and the rig) sits inside the frame, whatever its shape.
      // This works for any stage size, so the narrow right panel and a phone get the same complete picture.
      const fitPts = [...all, new THREE.Vector3(0, rigH, 0)];
      const home = () => {
        const v = new THREE.Vector3(); let d = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
        for (let k = 0; k < 6; k++) {
          camera.position.copy(center).add(camDir.clone().multiplyScalar(d)); camera.lookAt(center); camera.updateMatrixWorld();
          let m = 0; for (const p of fitPts) { v.copy(p).project(camera); m = Math.max(m, Math.abs(v.x), Math.abs(v.y)); }
          d *= Math.max(0.3, Math.min(3, m / 0.78));
        }
      };
      home();
      const controls = Orbit ? new Orbit(camera, renderer.domElement) : null;
      if (controls) { controls.target.copy(center); controls.enableDamping = false; controls.update(); if (savedCam.current) { camera.position.fromArray(savedCam.current.pos); controls.target.fromArray(savedCam.current.target); controls.update(); } }

      const tmp = new THREE.Vector3();
      const draw = () => {
        renderer.render(scene, camera);
        const lb = labelBox.current; if (!lb) return;
        // Labels are listed most important first; one that would sit on top of an earlier one is hidden, so nothing piles up.
        const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
        lb.replaceChildren(...labels.map((l) => {
          tmp.set(l.x, l.y, l.z).project(camera);
          const d = document.createElement("div"); d.className = `wo-lbl${l.below ? " below" : ""}`; d.style.setProperty("--c", l.color); d.textContent = l.text;
          const x = ((tmp.x + 1) / 2) * W(), y = ((1 - tmp.y) / 2) * H(), w = l.text.length * 6.6 + 24;
          const r = { x0: x - w / 2 - 3, x1: x + w / 2 + 3, y0: l.below ? y + 6 : y - 30, y1: l.below ? y + 32 : y - 4 };
          const clash = taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0);
          if (clash || tmp.z > 1 || r.x0 < 0 || r.x1 > W() || r.y0 < 0 || r.y1 > H()) d.style.display = "none"; else taken.push(r);
          d.style.left = `${x}px`; d.style.top = `${y}px`; return d;
        }));
        if (controls) savedCam.current = { pos: camera.position.toArray(), target: controls.target.toArray() };
      };
      controls?.addEventListener("change", draw);
      api.current = {
        zoom: (f) => { const t = controls ? controls.target : center; camera.position.sub(t).multiplyScalar(f).add(t); controls?.update(); draw(); },
        reset: () => { savedCam.current = null; home(); if (controls) { controls.target.copy(center); controls.update(); } draw(); },
      };
      const ro = new ResizeObserver(() => { renderer.setSize(W(), H()); camera.aspect = W() / H(); camera.updateProjectionMatrix(); draw(); });
      ro.observe(el);
      draw();
      cleanup = () => { ro.disconnect(); controls?.dispose(); disposables.forEach((d) => d.dispose()); renderer.dispose(); renderer.domElement.remove(); labelBox.current?.replaceChildren(); api.current = null; };
    })().catch(() => setError("The 3D view could not load."));
    return () => { disposed = true; cleanup(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, mode, viewKey]);
  useEffect(() => {
    if (!cmd || cmd.id === lastCmd.current) return;
    lastCmd.current = cmd.id;
    if (cmd.kind === "reset") api.current?.reset(); else api.current?.zoom(cmd.kind === "in" ? 0.8 : 1.25);
  }, [cmd]);
  return <div className="wo-3d-host" ref={host}><div className="wo-3d-labels" ref={labelBox} aria-hidden="true" />{error && <p className="wo-3d-error">{error}</p>}</div>;
}
