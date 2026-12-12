import { useEffect, useRef, useState } from "react";
import type * as T from "three";
import { fmt } from "./charts";

export type TankData = { tankVol: number | null; target: number | null; storage: { name: string; vol: number }[]; annular: number | null; pipe: number | null; losses: number | null; td: number | null; shoe: number | null; lateral: boolean };
export type CasingData = { strings: { label: string; od: number | null; setAt: number; color: string }[]; hole: number | null; td: number | null };
export type StringData = { parts: { type: string; length: number; od: number | null; id: number | null }[]; bit: number | null };
export type SceneProps = { kind: "tanks"; data: TankData } | { kind: "casing"; data: CasingData } | { kind: "string"; data: StringData };
type Label = { pos: [number, number, number]; html: string; c: string; cls?: string };
const hex = (c: string) => parseInt(c.replace("#", ""), 16);
const PART_COLORS: Record<string, string> = { "drill pipe": "#5cb3ff", dp: "#5cb3ff", hwdp: "#a78bfa", bha: "#ff8a3d", dc: "#f472b6", "drill collar": "#f472b6", motor: "#22d3ee", mwd: "#a3e635" };
export const partColor = (t: string) => PART_COLORS[t.trim().toLowerCase()] || "#94a3b8";

/** Small static three.js scenes for the report page (three is loaded on demand). Labels are HTML placed over the canvas. */
export default function Report3D(props: SceneProps & { compact?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const { kind, compact } = props; const data = props.data;
  useEffect(() => {
    let disposed = false; let cleanup = () => {};
    import("three").then((THREE) => {
      const el = host.current; const lab = labelsRef.current; if (disposed || !el || !lab) return;
      let renderer: T.WebGLRenderer;
      try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setFailed(true); return; }
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); el.prepend(renderer.domElement);
      const scene = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(compact ? 42 : 36, 1, 0.1, 800);
      scene.add(new THREE.HemisphereLight(0xcfefff, 0x1a2630, 1.15)); const d1 = new THREE.DirectionalLight(0xffffff, 1.6); d1.position.set(8, 14, 10); scene.add(d1); const d2 = new THREE.DirectionalLight(0x88ccff, 0.5); d2.position.set(-10, 6, -6); scene.add(d2);
      const mat = (c: string | number, o: T.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: typeof c === "string" ? hex(c) : c, metalness: 0.35, roughness: 0.5, ...o });
      const labels: Label[] = []; const label = (pos: [number, number, number], html: string, c: string, cls = "") => labels.push({ pos, html, c, cls });
      let dir = new THREE.Vector3(0, 0.3, 1); let fitK = 0.7;
      const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] as string);

      if (kind === "tanks") {
        const t = data as TankData; dir = new THREE.Vector3(-0.02, 0.4, 1); fitK = compact ? 1.05 : 0.64;
        const ground = new THREE.Mesh(new THREE.BoxGeometry(28, 0.3, 13), mat("#2f6b52", { roughness: 0.9, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false })); ground.position.set(2.5, -0.15, 0); scene.add(ground);
        const grid = new THREE.GridHelper(28, 14, 0x2f6f5f, 0x1d3f38); grid.scale.z = 13 / 28; grid.position.set(2.5, 0.01, 0); scene.add(grid);
        const W = 8, D = 5, H = 4.4, x0 = -6.5;
        const box = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), mat("#8aa4b2", { metalness: 0.6, roughness: 0.35, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })); box.position.set(x0, H / 2, 0); scene.add(box);
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, D)), new THREE.LineBasicMaterial({ color: 0xcfe1e8 })); edges.position.copy(box.position); scene.add(edges);
        if (t.tankVol != null && t.tankVol > 0) {
          const fill = t.target ? Math.min(1, t.tankVol / t.target) : 1; const fh = Math.max(0.08, H * fill);
          const mud = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, fh, D - 0.1), mat("#b07a3a", { metalness: 0.1, roughness: 0.25, emissive: 0x3a2205, emissiveIntensity: 0.4 })); mud.position.set(x0, fh / 2, 0); scene.add(mud);
          label([x0 - 1, Math.min(Math.max(fh - 0.4, 0.6), 2), D / 2 + 0.3], t.target ? `${compact ? "Surface tanks" : "Active surface tanks"}<small>${fmt(t.tankVol, 1)} m³ · ${Math.round((t.tankVol / t.target) * 100)}%${compact ? "" : ` of ${fmt(t.target)} m³ target`}</small>` : `Surface tanks<small>${fmt(t.tankVol, 1)} m³ · capacity not recorded</small>`, "#f5b942", "big");
        } else label([x0, H / 2, D / 2], `Surface tanks<small>no tank volume recorded</small>`, "#94a3b8");
        if (t.target && !compact) { const tg = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(W, D)), new THREE.LineDashedMaterial({ color: 0x1ce7be, dashSize: 0.3, gapSize: 0.2 })); tg.rotation.x = -Math.PI / 2; tg.position.set(x0, H, 0); tg.computeLineDistances(); scene.add(tg); label([x0 + W / 2, H + 0.1, D / 2], `${fmt(t.target)} m³ target`, "#1ce7be"); }
        t.storage.slice(0, 6).forEach((s, i) => { const g = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.2, 28), mat("#64748b", { transparent: true, opacity: s.vol > 0 ? 0.7 : 0.25 })); g.position.set(-10.6 + i * 1.9, 1.1, -4.8); scene.add(g); if (!compact && t.storage.length <= 2) label([-10.6 + i * 1.9, 2.6, -4.8], `${esc(s.name || `Storage ${i + 1}`)}<small>${fmt(s.vol, 1)} m³</small>`, "#94a3b8"); });
        if (!compact && t.storage.length > 2) label([-10.6 + (Math.min(6, t.storage.length) - 1) * 0.95, 2.6, -4.8], `${t.storage.length} storage tanks<small>${fmt(t.storage.reduce((a, s) => a + s.vol, 0), 1)} m³</small>`, "#94a3b8");
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 6.6, 12), mat("#5cb3ff")); pipe.rotation.z = Math.PI / 2; pipe.position.set(1.2, 0.5, 0); scene.add(pipe);
        const earth = new THREE.Mesh(new THREE.BoxGeometry(13, 9, 6), mat("#3b2a5e", { transparent: true, opacity: 0.55, roughness: 1, metalness: 0, depthWrite: false })); earth.position.set(9.6, -4.7, 0); scene.add(earth);
        const pts = t.lateral ? [[4.5, 0.2], [4.5, -4.5], [5.4, -6.8], [8, -7.4], [15.5, -7.4]] : [[4.5, 0.2], [4.5, -4], [4.5, -8.6]];
        const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, "catmullrom", 0.2);
        scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.62, 24, false), mat("#1ce7be", { transparent: true, opacity: 0.55, emissive: 0x0a5a4a, emissiveIntensity: 0.5 })));
        scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.3, 18, false), mat("#5cb3ff", { emissive: 0x123a66, emissiveIntensity: 0.5 })));
        if (t.shoe) { const csg = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 2.4, 28, 1, true), mat("#f5b942", { side: THREE.DoubleSide, transparent: true, opacity: 0.8 })); csg.position.set(4.5, -1, 0); scene.add(csg); if (!compact) label([5.6, -1.6, 0.9], `Surface csg ${fmt(t.shoe)} m`, "#f5b942"); }
        const end = pts[pts.length - 1];
        if ((t.losses || 0) > 0) { for (let i = 0; i < 26; i++) { const r = 0.35 + ((i * 37) % 10) / 16; const b = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat("#ff3b4e", { transparent: true, opacity: 0.25, emissive: 0x5a0010, emissiveIntensity: 0.6, depthWrite: false })); const f = ((i * 53) % 26) / 26; b.position.set(t.lateral ? 9 + f * 6.5 : 4.5 + Math.sin(i) * 1.4, t.lateral ? -7.4 + Math.sin(i * 2.1) * 0.7 : -5 - f * 3.5, Math.cos(i * 1.7) * 1.2); scene.add(b); }
          label(t.lateral ? [12.5, -6.3, 1.5] : [6.5, -6, 1.5], compact ? `Lost ${fmt(t.losses, 1)} m³` : `Lost to formation<small>${fmt(t.losses, 1)} m³ total</small>`, "#ff5f6d", "big"); }
        if (!compact) label([4.5, 1.4, 0], "Wellhead", "#5cb3ff");
        if (t.annular != null) label([compact ? 1.2 : 3.4, -4.4, 0.7], `Annulus ${fmt(t.annular, 1)} m³`, "#1ce7be");
        if (t.pipe != null && !compact) label(t.lateral ? [8.2, -8.3, 0.8] : [3.2, -7.5, 0.8], `Pipe ${fmt(t.pipe, 1)} m³`, "#5cb3ff", "below");
        if (t.td != null) label([end[0] - (compact ? 2 : 0), end[1] - 0.5, 0], `TD ${fmt(t.td)} m`, "#ff8a3d", "below");
      } else if (kind === "casing") {
        const c = data as CasingData; dir = new THREE.Vector3(0.39, 0.2, 1); fitK = 0.92;
        const td = c.td || Math.max(...c.strings.map((s) => s.setAt), 1); const Y = (d: number) => -Math.sqrt(Math.max(0, d) / td) * 9.2;
        const cut = (r: number, top: number, bottom: number, col: string, op = 1) => { const len = top - bottom; const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 48, 1, true, Math.PI * 0.15, Math.PI * 1.55), mat(col, { side: THREE.DoubleSide, transparent: op < 1, opacity: op })); m.position.y = (top + bottom) / 2; scene.add(m); };
        cut(1.9, 0, -11, "#3b2a5e", 0.18);
        const maxOd = Math.max(...c.strings.map((s) => s.od || 0), c.hole || 0, 1);
        c.strings.forEach((s, i) => { const r = 0.55 + ((s.od || maxOd * (0.9 - i * 0.12)) / maxOd) * 0.75; cut(r, 0, Y(s.setAt), s.color, i ? 0.85 : 1); const sh = new THREE.Mesh(new THREE.TorusGeometry(r, 0.09, 10, 40), mat(s.color)); sh.rotation.x = Math.PI / 2; sh.position.y = Y(s.setAt); scene.add(sh); label([r + 1.3, Y(s.setAt), 0], `${esc(s.label)} @ ${fmt(s.setAt)} m`, s.color); });
        const deepest = Math.max(0, ...c.strings.map((s) => s.setAt));
        if (c.td && c.td > deepest) { const r = 0.5 + ((c.hole || maxOd * 0.6) / maxOd) * 0.6; cut(r, Y(deepest), Y(c.td), "#1ce7be", 0.55); label([r + 1.3, Y(c.td) + 0.3, 0], `${c.hole ? `${fmt(c.hole)} mm hole · ` : ""}TD ${fmt(c.td)} m`, "#1ce7be"); }
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, -Y(c.td || deepest), 20), mat("#5cb3ff")); pipe.position.y = Y(c.td || deepest) / 2; scene.add(pipe);
        const g = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 6), mat("#24453a", { roughness: 0.9, metalness: 0 })); g.position.y = 0.1; scene.add(g);
      } else {
        const s = data as StringData; dir = new THREE.Vector3(0, 0.17, 1); fitK = compact ? 1.05 : 0.62;
        let x = -9; const total = 18; const wts = s.parts.map((p) => Math.sqrt(p.length)), sum = wts.reduce((a, b) => a + b, 0) || 1; const maxOd = Math.max(...s.parts.map((p) => p.od || 0), 1);
        s.parts.forEach((p, i) => { const len = (wts[i] / sum) * total, r = ((p.od || maxOd) / maxOd) * 0.62, col = partColor(p.type);
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.max(0.1, len - 0.08), 36), mat(col, { metalness: 0.7, roughness: 0.3 })); tube.rotation.z = Math.PI / 2; tube.position.x = x + len / 2; scene.add(tube);
          const tj = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.18, r * 1.18, 0.18, 36), mat("#cfe1e8", { metalness: 0.9, roughness: 0.2 })); tj.rotation.z = Math.PI / 2; tj.position.x = x + len - 0.05; scene.add(tj);
          const name = /^(dp|drill pipe)$/i.test(p.type.trim()) ? "Drill pipe" : p.type;
          label([x + len / 2, r + 0.15, 0], `${esc(name)}<small>${fmt(p.length, 1)} m${p.od ? ` · ${fmt(p.od)}${p.id ? `/${fmt(p.id)}` : ""} mm` : ""}</small>`, col, i % 2 ? "below" : ""); x += len; });
        const b = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.4, 30), mat("#f5b942", { metalness: 0.6 })); b.rotation.z = -Math.PI / 2; b.position.x = x + 0.7; scene.add(b);
        label([x + 0.9, -1, 0], `Bit${s.bit ? ` ${fmt(s.bit)} mm` : ""}`, "#f5b942", s.parts.length % 2 ? "" : "below"); label([-9, -0.9, 0], "Surface", "#94a3b8");
      }

      const box = new THREE.Box3().setFromObject(scene); const sph = box.getBoundingSphere(new THREE.Sphere()); dir.normalize();
      const draw = () => {
        const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
        renderer.setSize(w, h); cam.aspect = w / h;
        const vf = THREE.MathUtils.degToRad(cam.fov) / 2, hf = Math.atan(Math.tan(vf) * cam.aspect);
        cam.position.copy(sph.center).addScaledVector(dir, (sph.radius / Math.sin(Math.min(vf, hf))) * fitK); cam.lookAt(sph.center); cam.updateProjectionMatrix();
        renderer.render(scene, cam);
        lab.replaceChildren(...labels.map((l) => { const p = new THREE.Vector3(...l.pos).project(cam); const d = document.createElement("div"); d.className = `rp-lbl ${l.cls || ""}`; d.style.setProperty("--c", l.c); d.style.left = `${((p.x + 1) / 2) * w}px`; d.style.top = `${((1 - p.y) / 2) * h}px`; d.innerHTML = l.html; return d; }));
      };
      draw(); const ro = new ResizeObserver(draw); ro.observe(el);
      cleanup = () => { ro.disconnect(); scene.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose?.(); const mm = m.material as T.Material | T.Material[] | undefined; (Array.isArray(mm) ? mm : mm ? [mm] : []).forEach((x) => x.dispose()); }); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); lab.replaceChildren(); };
    }).catch(() => setFailed(true));
    return () => { disposed = true; cleanup(); };
  }, [kind, data, compact]);
  return <div className="rp-stage-host" ref={host}><div className="rp-labels" ref={labelsRef} />{failed && <p className="rp-3dfail">3D view needs WebGL, which this browser has turned off.</p>}</div>;
}
