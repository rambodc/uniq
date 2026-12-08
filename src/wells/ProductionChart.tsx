import type { AerSummary } from "./data";

/** Monthly oil bars with a water-cut line (Petrinex volumes; no prices). */
export function ProductionChart({ production }: { production: NonNullable<AerSummary["production"]> }) {
  const months = production.months;
  if (!months.length) return null;
  const W = 760, H = 220, L = 44, R = 36, T = 12, B = 26;
  const pw = W - L - R, ph = H - T - B;
  const oil = production.oil.map((v) => Number(v) || 0);
  const cut = months.map((_, i) => { const o = Number(production.oil[i]) || 0; const w = Number(production.water[i]) || 0; return o + w > 0 ? (w / (o + w)) * 100 : null; });
  const max = Math.max(1, ...oil);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const x = (i: number) => L + (pw * (i + 0.5)) / months.length;
  const y = (v: number) => T + ph * (1 - v / top);
  const yc = (v: number) => T + ph * (1 - v / 100);
  const bw = Math.max(2, (pw / months.length) * 0.64);
  const line = cut.map((v, i) => (v == null ? "" : `${x(i).toFixed(1)},${yc(v).toFixed(1)}`)).filter(Boolean).join(" ");
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  return <figure style={{ margin: 0 }}>
    <svg className="wx-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Monthly oil, ${months.length} months to ${production.lastMonth}`}>
      {ticks.map((t) => <g key={t}><line className="ax" x1={L} x2={W - R} y1={y(t)} y2={y(t)} /><text x={L - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
      {oil.map((v, i) => <rect key={months[i]} className="bar" x={x(i) - bw / 2} y={y(v)} width={bw} height={Math.max(0, T + ph - y(v))} rx={1.5}><title>{`20${months[i].slice(0, 2)}-${months[i].slice(2)}: ${v.toFixed(1)} m³ oil`}</title></rect>)}
      {line && <polyline className="wc" points={line} />}
      {months.map((m, i) => (m.endsWith("01") || i === 0) && <text key={m} x={x(i)} y={H - 8} textAnchor="middle">20{m.slice(0, 2)}</text>)}
      <text x={W - R + 6} y={yc(100) + 4}>100%</text><text x={W - R + 6} y={yc(0) + 4}>0%</text>
    </svg>
    <figcaption className="wx-legend"><span><i style={{ background: "#17b8a8" }} />Oil (m³/month)</span><span><i style={{ background: "#e5a50e" }} />Water cut (%)</span></figcaption>
  </figure>;
}
function niceStep(max: number) {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || pow * 10;
}
