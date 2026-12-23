import { useEffect, useMemo, useRef, useState } from "react";
import type { RecapBlock, Wellbore3DPoint } from "./types";

type Wellbore3DBlock = Extract<RecapBlock, { type: "wellbore_3d" }>;

const CASING_COLORS = ["#e2e8f0", "#38bdf8", "#f59e0b", "#10b981", "#a78bfa"];

function buildDefaultTrajectory3D(mdTotal: number, tvdTotal: number, kopMd: number): Wellbore3DPoint[] {
  const pts: Wellbore3DPoint[] = [];
  const kop = Math.max(100, Math.min(tvdTotal * 0.85, kopMd || Math.round(tvdTotal * 0.65)));
  const buildLen = Math.max(250, Math.min(mdTotal - kop, (tvdTotal - kop) * 1.55));
  const landMd = Math.min(mdTotal, kop + buildLen);
  const lateralLen = Math.max(0, mdTotal - landMd);

  // Vertical section: 0 -> kop
  for (let i = 0; i <= 10; i++) {
    const md = (kop * i) / 10;
    pts.push({ md, tvd: md, ns: 0, ew: 0 });
  }
  // Build section: kop -> landMd
  const buildDep = Math.max(120, Math.sqrt(Math.max(0, buildLen * buildLen - (tvdTotal - kop) * (tvdTotal - kop))));
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    const angle = t * (Math.PI / 2);
    const md = kop + buildLen * t;
    const tvd = kop + (tvdTotal - kop) * Math.sin(angle);
    const dep = buildDep * (1 - Math.cos(angle));
    pts.push({ md, tvd, ns: dep * 0.78, ew: dep * 0.62 });
  }
  // Lateral section: landMd -> mdTotal
  if (lateralLen > 0) {
    const last = pts[pts.length - 1];
    for (let i = 1; i <= 14; i++) {
      const t = i / 14;
      const md = landMd + lateralLen * t;
      const d = lateralLen * t;
      pts.push({ md, tvd: tvdTotal + Math.sin(t * Math.PI) * 12, ns: last.ns + d * 0.78, ew: last.ew + d * 0.62 });
    }
  }
  return pts;
}

export default function RecapWellbore3D({
  block,
  onChange,
}: {
  block: Wellbore3DBlock;
  onChange: (next: Wellbore3DBlock) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [sizeTick, setSizeTick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setSizeTick((t) => t + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);
  const [rot, setRot] = useState({ yaw: -0.62, pitch: 0.34 });
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  const mdTotal = block.mdTotal || 3200;
  const tvdTotal = block.tvdTotal || Math.round(mdTotal * 0.58);
  const kopMd = block.kopMd || Math.round(tvdTotal * 0.65);

  const points = useMemo<Wellbore3DPoint[]>(() => {
    if (block.trajectory && block.trajectory.length >= 2) return block.trajectory;
    return buildDefaultTrajectory3D(mdTotal, tvdTotal, kopMd);
  }, [block.trajectory, mdTotal, tvdTotal, kopMd]);

  const casings = useMemo(() => {
    if (block.casingStrings && block.casingStrings.length) {
      return [...block.casingStrings]
        .sort((a, b) => a.depthMd - b.depthMd)
        .map((c, i) => ({ ...c, color: c.color || CASING_COLORS[i % CASING_COLORS.length] }));
    }
    return [
      { name: "Surface Csg", depthMd: Math.round(tvdTotal * 0.22), color: CASING_COLORS[0] },
      { name: "Intermediate", depthMd: Math.round(kopMd + 300), color: CASING_COLORS[1] },
      { name: "Production", depthMd: mdTotal, color: CASING_COLORS[2] },
    ];
  }, [block.casingStrings, mdTotal, tvdTotal, kopMd]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 420;
    const H = 310;
    // Match the canvas backing store to its displayed box so resizing (Full/Half, S/M/L) stays sharp and undistorted.
    const cssW = canvas.clientWidth || W;
    const cssH = canvas.clientHeight || H;
    const fit = Math.min(cssW / W, cssH / H) || 1;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    ctx.setTransform(dpr * fit, 0, 0, dpr * fit, ((cssW - W * fit) / 2) * dpr, ((cssH - H * fit) / 2) * dpr);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const bgFill = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bgFill.addColorStop(0, "#0b1a2a");
    bgFill.addColorStop(1, "#07121e");
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    // Dark navy technical background
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0b1a2a");
    bg.addColorStop(1, "#07121e");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const maxTvd = Math.max(tvdTotal, ...points.map((p) => p.tvd), 500);
    const maxHoriz = Math.max(
      maxTvd * 0.65,
      ...points.map((p) => Math.max(Math.abs(p.ns), Math.abs(p.ew)))
    );

    const cx = W * 0.48;
    const cy = H * 0.56;
    const scale = 128;

    const proj = (nx: number, ny: number, nz: number) => {
      // Rotate around Y (yaw)
      const cosY = Math.cos(rot.yaw);
      const sinY = Math.sin(rot.yaw);
      const x1 = nx * cosY - nz * sinY;
      const z1 = nx * sinY + nz * cosY;
      // Rotate around X (pitch)
      const cosP = Math.cos(rot.pitch);
      const sinP = Math.sin(rot.pitch);
      const y2 = ny * cosP - z1 * sinP;
      const z2 = ny * sinP + z1 * cosP;
      const persp = 3.6 / (3.6 + z2 * 0.55);
      return { x: cx + x1 * scale * persp, y: cy + y2 * scale * persp };
    };

    // Draw 3D wireframe depth cube
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 0.8;
    const gridLevels = [-0.65, 0, 0.65];
    for (const gy of gridLevels) {
      const c1 = proj(-0.85, gy, -0.85);
      const c2 = proj(0.85, gy, -0.85);
      const c3 = proj(0.85, gy, 0.85);
      const c4 = proj(-0.85, gy, 0.85);
      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y); ctx.lineTo(c2.x, c2.y); ctx.lineTo(c3.x, c3.y); ctx.lineTo(c4.x, c4.y); ctx.closePath();
      ctx.stroke();
    }
    for (const gx of [-0.85, 0.85]) {
      for (const gz of [-0.85, 0.85]) {
        const top = proj(gx, -0.65, gz);
        const bot = proj(gx, 0.65, gz);
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(bot.x, bot.y); ctx.stroke();
      }
    }

    // TVD depth labels on right edge of cube
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, sans-serif";
    const depthLabels = [
      { y: -0.65, label: "0 m" },
      { y: 0, label: `${Math.round(maxTvd / 2).toLocaleString()} m` },
      { y: 0.65, label: `${Math.round(maxTvd).toLocaleString()} m TVD` },
    ];
    for (const dl of depthLabels) {
      const p = proj(0.92, dl.y, -0.85);
      ctx.fillText(dl.label, p.x + 4, p.y + 3);
    }

    // Map well points into cube space
    const meanNs = points.reduce((s, p) => s + p.ns, 0) / points.length;
    const meanEw = points.reduce((s, p) => s + p.ew, 0) / points.length;
    const mapped = points.map((p) => {
      const nx = ((p.ew - meanEw) / maxHoriz) * 1.1;
      const nz = ((p.ns - meanNs) / maxHoriz) * 1.1;
      const ny = -0.65 + (p.tvd / maxTvd) * 1.3;
      return { raw: p, ...proj(nx, ny, nz) };
    });

    const colorForMd = (md: number) => {
      for (const c of casings) {
        if (md <= c.depthMd) return c.color;
      }
      return casings[casings.length - 1]?.color || "#f59e0b";
    };

    // Draw glow + colored wellbore segments
    for (let i = 1; i < mapped.length; i++) {
      const a = mapped[i - 1];
      const b = mapped[i];
      const col = colorForMd(b.raw.md);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Key points: Surface, KOP, TD
    const surf = mapped[0];
    const tdPt = mapped[mapped.length - 1];
    const kopPt = mapped.find((m) => m.raw.md >= kopMd) || mapped[Math.floor(mapped.length / 3)];

    const drawMarker = (pt: { x: number; y: number }, fill: string, label: string, dx = 10, dy = 3) => {
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = "#f8fafc";
      ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(label, pt.x + dx, pt.y + dy);
    };

    drawMarker(surf, "#10b981", "Surface", 9, 3);
    if (kopPt) drawMarker(kopPt, "#38bdf8", `KOP ${Math.round(kopMd).toLocaleString()} m`, 9, -4);
    drawMarker(tdPt, "#f59e0b", `TD ${Math.round(mdTotal).toLocaleString()} m MD`, -72, -10);

    // Legend box top-left
    const legH = 14 + casings.length * 16;
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(12, 12, 152, legH, 6);
    ctx.fill();
    ctx.stroke();
    casings.forEach((c, idx) => {
      const y = 26 + idx * 16;
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(20, y - 3); ctx.lineTo(34, y - 3); ctx.stroke();
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 9px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(`${c.name} · ${Math.round(c.depthMd).toLocaleString()} m`, 40, y);
    });
      void sizeTick;
  }, [points, casings, rot, mdTotal, tvdTotal, kopMd, sizeTick]);


  const isEmpty = !(Number(block.mdTotal) > 0) && !(block.trajectory && block.trajectory.length >= 2);
  if (isEmpty) {
    return (
      <div className="rc-wb-card">
        <div className="rc-visual-head">
          <div
            className="rc-block-heading rc-editable"
            contentEditable
            suppressContentEditableWarning
            onBlur={(e) => onChange({ ...block, heading: e.currentTarget.textContent?.trim() || "3D Wellbore View" })}
          >
            {block.heading || "3D Wellbore View"}
          </div>
        </div>
        <div className="rc-visual-empty">No well linked yet — ask UniqBot to plot a well or enter details</div>
      </div>
    );
  }

  return (
    <div className="rc-wb-card">
      <div className="rc-visual-head">
        <div
          className="rc-block-heading rc-editable"
          contentEditable
          suppressContentEditableWarning
          onBlur={(e) => onChange({ ...block, heading: e.currentTarget.textContent?.trim() || "3D Wellbore View" })}
        >
          {block.heading || "3D Wellbore View"}
        </div>
        <span className="rc-visual-sub">Interactive</span>
      </div>
      <div className="rc-wb3d-stage">
        <canvas
          ref={canvasRef}
          className="rc-wb3d-canvas"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = { x: e.clientX, y: e.clientY, yaw: rot.yaw, pitch: rot.pitch };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current) return;
            const dx = e.clientX - dragRef.current.x;
            const dy = e.clientY - dragRef.current.y;
            setRot({
              yaw: dragRef.current.yaw + dx * 0.01,
              pitch: Math.max(-0.9, Math.min(1.1, dragRef.current.pitch + dy * 0.008)),
            });
          }}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
        />
        <span className="rc-wb3d-hint rc-no-print">Drag to rotate · Snapshots cleanly to PDF</span>
      </div>
      {block.caption && <div className="rc-visual-caption">{block.caption}</div>}
    </div>
  );
}
