import { useMemo } from "react";
import type { RecapBlock, Wellbore2DPoint } from "./types";

type Wellbore2DBlock = Extract<RecapBlock, { type: "wellbore_2d" }>;

const CASING_COLORS = ["#0f172a", "#0284c7", "#ea580c", "#0c9a78"];

function buildDefaultTrajectory2D(mdTotal: number, tvdTotal: number, kopMd: number, horizDep: number): Wellbore2DPoint[] {
  const pts: Wellbore2DPoint[] = [];
  const kop = Math.max(100, Math.min(tvdTotal * 0.85, kopMd || Math.round(tvdTotal * 0.65)));
  const buildLen = Math.max(250, Math.min(mdTotal - kop, (tvdTotal - kop) * 1.55));
  const landMd = Math.min(mdTotal, kop + buildLen);
  const lateralLen = Math.max(0, mdTotal - landMd);
  const targetDep = horizDep > 0 ? horizDep : Math.max(300, Math.round(lateralLen + (tvdTotal - kop) * 0.7));
  const buildDep = Math.min(targetDep * 0.45, Math.max(120, (tvdTotal - kop) * 0.7));

  for (let i = 0; i <= 8; i++) pts.push({ tvd: (kop * i) / 8, dep: 0 });
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    const a = t * (Math.PI / 2);
    pts.push({ tvd: kop + (tvdTotal - kop) * Math.sin(a), dep: buildDep * (1 - Math.cos(a)) });
  }
  const remDep = Math.max(0, targetDep - buildDep);
  if (remDep > 0) {
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      pts.push({ tvd: tvdTotal + Math.sin(t * Math.PI) * 10, dep: buildDep + remDep * t });
    }
  }
  return pts;
}

export default function RecapWellbore2D({
  block,
  onChange,
}: {
  block: Wellbore2DBlock;
  onChange: (next: Wellbore2DBlock) => void;
}) {
  const mdTotal = block.mdTotal || 3200;
  const tvdTotal = block.tvdTotal || Math.round(mdTotal * 0.58);
  const kopMd = block.kopMd || Math.round(tvdTotal * 0.65);
  const horizDep = block.horizontalDeparture || Math.max(400, Math.round(mdTotal - tvdTotal + 350));

  const points = useMemo<Wellbore2DPoint[]>(() => {
    if (block.trajectory && block.trajectory.length >= 2) return block.trajectory;
    return buildDefaultTrajectory2D(mdTotal, tvdTotal, kopMd, horizDep);
  }, [block.trajectory, mdTotal, tvdTotal, kopMd, horizDep]);

  const casings = useMemo(() => {
    if (block.casingStrings && block.casingStrings.length) {
      return [...block.casingStrings]
        .sort((a, b) => a.depthMd - b.depthMd)
        .map((c, i) => ({ ...c, color: c.color || CASING_COLORS[i % CASING_COLORS.length] }));
    }
    return [
      { name: "Surface Casing", depthMd: Math.round(tvdTotal * 0.22), depthTvd: Math.round(tvdTotal * 0.22), color: CASING_COLORS[0] },
      { name: "Intermediate Casing", depthMd: Math.round(kopMd + 300), depthTvd: Math.round(tvdTotal * 0.85), color: CASING_COLORS[1] },
      { name: "Production Liner", depthMd: mdTotal, depthTvd: tvdTotal, color: CASING_COLORS[2] },
    ];
  }, [block.casingStrings, mdTotal, tvdTotal, kopMd]);

  const W = 420;
  const H = 310;
  // Wider left margin keeps the rotated "TVD (m)" title clear of the tick labels.
  const padL = 54;
  const padR = 22;
  const padT = 22;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxTvd = Math.ceil(Math.max(tvdTotal, ...points.map((p) => p.tvd), 500) / 250) * 250 + 200;
  const maxDep = Math.ceil(Math.max(horizDep, ...points.map((p) => p.dep), 500) / 250) * 250 + 150;

  const xFor = (dep: number) => padL + (dep / maxDep) * plotW;
  const yFor = (tvd: number) => padT + (tvd / maxTvd) * plotH;

  const tvdTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round((maxTvd * f) / 50) * 50);
  const depTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round((maxDep * f) / 50) * 50);

  const pathD = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xFor(p.dep).toFixed(1)},${yFor(p.tvd).toFixed(1)}`)
    .join(" ");

  const kopPt = points.find((p) => p.tvd >= kopMd) || points[Math.floor(points.length / 3)];
  const isEmpty = !(Number(block.mdTotal) > 0) && !(block.trajectory && block.trajectory.length >= 2);
  if (isEmpty) {
    return (
      <div className="rc-wb-card">
        <div className="rc-visual-head">
          <div
            className="rc-block-heading rc-editable"
            contentEditable
            suppressContentEditableWarning
            onBlur={(e) => onChange({ ...block, heading: e.currentTarget.textContent?.trim() || "2D Directional & Casing Schematic" })}
          >
            {block.heading || "2D Directional & Casing Schematic"}
          </div>
        </div>
        <div className="rc-visual-empty">No well linked yet — ask UniqBot to plot a well or enter details</div>
      </div>
    );
  }

  const tdPt = points[points.length - 1];

  return (
    <div className="rc-wb-card">
      <div className="rc-visual-head">
        <div
          className="rc-block-heading rc-editable"
          contentEditable
          suppressContentEditableWarning
          onBlur={(e) => onChange({ ...block, heading: e.currentTarget.textContent?.trim() || "2D Directional & Casing Schematic" })}
        >
          {block.heading || "2D Directional & Casing Schematic"}
        </div>
        <span className="rc-visual-sub">TVD vs. Departure</span>
      </div>

      <svg className="rc-wb2d-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={block.heading || "2D Directional Schematic"}>
        <rect x={padL} y={padT} width={plotW} height={plotH} fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />

        {/* Gridlines */}
        {tvdTicks.map((t, i) => {
          const y = yFor(t);
          return (
            <g key={`t-${i}`}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#f1f5f9" strokeWidth="1" />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="8.5" fill="#64748b" style={{ fontSize: "10px" }}>{t.toLocaleString()}</text>
            </g>
          );
        })}
        {depTicks.map((d, i) => {
          const x = xFor(d);
          return (
            <g key={`d-${i}`}>
              <line x1={x} x2={x} y1={padT} y2={padT + plotH} stroke="#f1f5f9" strokeWidth="1" />
              <text x={x} y={padT + plotH + 14} textAnchor="middle" fontSize="8.5" fill="#64748b" style={{ fontSize: "10px" }}>{d.toLocaleString()}</text>
            </g>
          );
        })}

        {/* Axis labels */}
        <text x={13} y={padT + plotH / 2} textAnchor="middle" fontSize="9" fontWeight="600" fill="#475569" transform={`rotate(-90 13 ${padT + plotH / 2})`} style={{ fontSize: "10.5px" }}>
          TVD (m)
        </text>
        <text x={padL + plotW / 2} y={H - 6} textAnchor="middle" fontSize="9" fontWeight="600" fill="#475569" style={{ fontSize: "10.5px" }}>
          Horizontal Departure (m)
        </text>

        {/* Formation tops */}
        {(block.formations || []).map((f, i) => {
          if (f.tvd <= 0 || f.tvd > maxTvd) return null;
          const y = yFor(f.tvd);
          return (
            <g key={`f-${i}`}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#d97706" strokeOpacity="0.45" strokeWidth="1" strokeDasharray="4 3" />
              <text x={W - padR - 4} y={y - 3} textAnchor="end" fontSize="8" fontWeight="600" fill="#b45309" style={{ fontSize: "10px" }}>{f.name}</text>
            </g>
          );
        })}

        {/* Main trajectory curve */}
        <path d={pathD} fill="none" stroke="#ea580c" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />

        {/* Casing overlay segments along vertical / build */}
        {casings.slice(0, 2).map((c, idx) => {
          const targetTvd = c.depthTvd ?? Math.min(tvdTotal, c.depthMd);
          const sub = points.filter((p) => p.tvd <= targetTvd + 20);
          if (sub.length < 2) return null;
          const subD = sub.map((p, i) => `${i === 0 ? "M" : "L"}${xFor(p.dep).toFixed(1)},${yFor(p.tvd).toFixed(1)}`).join(" ");
          const shoe = sub[sub.length - 1];
          return (
            <g key={`c-${idx}`}>
              <path d={subD} fill="none" stroke={c.color} strokeWidth={idx === 0 ? 5.2 : 3.6} strokeLinecap="round" />
              <circle cx={xFor(shoe.dep)} cy={yFor(shoe.tvd)} r="3.5" fill={c.color} stroke="#ffffff" strokeWidth="1.2" />
              <text x={xFor(shoe.dep) + 8} y={yFor(shoe.tvd) + 3} fontSize="8.2" fontWeight="600" fill={c.color} style={{ fontSize: "10px" }}>
                {c.name} · {Math.round(c.depthMd).toLocaleString()} m
              </text>
            </g>
          );
        })}

        {/* Surface, KOP, and TD markers */}
        <text x={padL + 4} y={padT - 6} fontSize="8.5" fontWeight="700" fill="#0f172a" style={{ fontSize: "10px" }}>Surface</text>
        {kopPt && (
          <g>
            <circle cx={xFor(kopPt.dep)} cy={yFor(kopPt.tvd)} r="3.6" fill="#0284c7" stroke="#ffffff" strokeWidth="1.2" />
            <text x={xFor(kopPt.dep) + 8} y={yFor(kopPt.tvd) + 3} fontSize="8.2" fontWeight="600" fill="#0369a1" style={{ fontSize: "10px" }}>
              KOP · {Math.round(kopMd).toLocaleString()} m
            </text>
          </g>
        )}
        <g>
          <circle cx={xFor(tdPt.dep)} cy={yFor(tdPt.tvd)} r="4" fill="#ea580c" stroke="#ffffff" strokeWidth="1.4" />
          <text x={Math.min(W - padR - 4, xFor(tdPt.dep))} y={yFor(tdPt.tvd) + 14} textAnchor="end" fontSize="8.5" fontWeight="700" fill="#c2410c" style={{ fontSize: "10px" }}>
            TD {Math.round(mdTotal).toLocaleString()} m MD ({Math.round(tvdTotal).toLocaleString()} m TVD)
          </text>
        </g>
      </svg>

      {block.caption && <div className="rc-visual-caption">{block.caption}</div>}
    </div>
  );
}
