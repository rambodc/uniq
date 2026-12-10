// Small inline-SVG charts for the Nearby / Products / Inventory tabs (no chart library; same look as the Overview charts).
import { fmt } from "../overview/charts";
export const axis = (iso: string, year = true) => { const d = new Date(`${iso}T12:00:00`); return Number.isNaN(d.getTime()) ? "" : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}${year ? ` '${String(d.getFullYear()).slice(2)}` : ""}`; };
export type Key = { key: string; label: string; color: string };
const nice = (max: number) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); const m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };

/** Stacked columns, one per report. cols[i].v[key] stacks bottom-up in keys order. */
export function Stacked({ cols, keys, h = 210, unit = "", money = false }: { cols: { label: string; v: Record<string, number> }[]; keys: Key[]; h?: number; unit?: string; money?: boolean }) {
  const W = 720, L = 44, R = 8, T = 10, B = 28, iw = W - L - R, ih = h - T - B;
  const tot = cols.map((c) => keys.reduce((a, k) => a + (c.v[k.key] || 0), 0));
  const top = nice(Math.max(1, ...tot)), bw = Math.min(40, iw / Math.max(1, cols.length) - 5), step = iw / Math.max(1, cols.length);
  const every = Math.ceil(cols.length / 12);
  const f = (n: number) => (money ? `$${fmt(n)}` : fmt(n));
  return <svg className="wt-svg" viewBox={`0 0 ${W} ${h}`} role="img" aria-label="Stacked column chart">
    {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t}><line x1={L} x2={W - R} y1={T + ih * (1 - t)} y2={T + ih * (1 - t)} className="wt-grid" /><text x={L - 6} y={T + ih * (1 - t) + 3} textAnchor="end">{f(top * t)}</text></g>)}
    {cols.map((c, i) => { let y = T + ih; const x = L + step * i + (step - bw) / 2; return <g key={i}>{keys.map((k) => { const v = c.v[k.key] || 0; if (v <= 0) return null; const hh = (v / top) * ih; y -= hh; return <rect key={k.key} x={x} y={y} width={bw} height={Math.max(1, hh - 0.5)} rx={1.5} fill={k.color}><title>{`${c.label} · ${k.label}: ${f(v)}${unit}`}</title></rect>; })}
      {i % every === 0 && <text x={x + bw / 2} y={h - 10} textAnchor="middle">{c.label}</text>}</g>; })}
  </svg>;
}
/** Line (+ soft area) over the report index; optional second series drawn as dashed. */
export function Area({ pts, color, h = 190, money = false, marks = [] }: { pts: { label: string; y: number | null }[]; color: string; h?: number; money?: boolean; marks?: { i: number; label: string }[] }) {
  const W = 720, L = 48, R = 10, T = 14, B = 28, iw = W - L - R, ih = h - T - B;
  const ys = pts.map((p) => p.y).filter((v): v is number => v != null); const max = nice(Math.max(1, ...ys));
  const x = (i: number) => L + (pts.length < 2 ? iw / 2 : (iw * i) / (pts.length - 1)), y = (v: number) => T + ih * (1 - v / max);
  const real = pts.map((p, i) => (p.y == null ? null : [x(i), y(p.y)] as [number, number]));
  const path = real.filter(Boolean).map((p, i) => `${i ? "L" : "M"}${p![0].toFixed(1)},${p![1].toFixed(1)}`).join(" ");
  const first = real.find(Boolean), last = [...real].reverse().find(Boolean);
  const every = Math.ceil(pts.length / 10), f = (n: number) => (money ? `$${fmt(n)}` : fmt(n));
  return <svg className="wt-svg" viewBox={`0 0 ${W} ${h}`} role="img" aria-label="Line chart">
    <defs><linearGradient id={`g${color.slice(1)}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".38" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
    {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t}><line x1={L} x2={W - R} y1={T + ih * (1 - t)} y2={T + ih * (1 - t)} className="wt-grid" /><text x={L - 6} y={T + ih * (1 - t) + 3} textAnchor="end">{f(max * t)}</text></g>)}
    {first && last && <path d={`${path} L${last[0]},${T + ih} L${first[0]},${T + ih} Z`} fill={`url(#g${color.slice(1)})`} />}
    <path d={path} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" />
    {real.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={2.8} fill={color}><title>{`${pts[i].label}: ${f(pts[i].y as number)}`}</title></circle>)}
    {marks.map((m) => <g key={m.i}><line x1={x(m.i)} x2={x(m.i)} y1={T} y2={T + ih} stroke="#f5b942" strokeDasharray="3 3" strokeWidth={1.2} /><text x={x(m.i)} y={T + 9} textAnchor="middle" fill="#f5b942" style={{ fill: "#f5b942", fontWeight: 700 }}>{m.label}</text></g>)}
    {pts.map((p, i) => i % every === 0 && <text key={i} x={x(i)} y={h - 10} textAnchor="middle">{p.label}</text>)}
  </svg>;
}
/** Tiny sparkline of a number series. */
export function Mini({ v, color, w = 90, h = 26 }: { v: number[]; color: string; w?: number; h?: number }) {
  const max = Math.max(1e-9, ...v); const step = w / Math.max(1, v.length);
  return <svg className="wt-mini" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">{v.map((n, i) => <rect key={i} x={i * step + 1} y={h - (n / max) * (h - 2) - 1} width={Math.max(2, step - 2)} height={Math.max(n > 0 ? 2 : 0.8, (n / max) * (h - 2))} rx={1} fill={n > 0 ? color : "currentColor"} opacity={n > 0 ? 1 : 0.25} />)}</svg>;
}
/** Horizontal bar rows (HTML, so labels wrap and bars stay crisp). */
export function Bars({ rows, money = false, unit = "" }: { rows: { label: string; sub?: string; value: number; color: string; icon?: React.ReactNode; extra?: React.ReactNode }[]; money?: boolean; unit?: string }) {
  const max = Math.max(1e-9, ...rows.map((r) => r.value));
  return <ul className="wt-bars">{rows.map((r) => <li key={r.label + (r.sub || "")}>
    {r.icon}<span className="wt-bl"><b>{r.label}</b>{r.sub && <small>{r.sub}</small>}</span>
    <span className="wt-track"><i style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: r.color }} /></span>
    <span className="wt-bv">{money ? `$${fmt(r.value)}` : fmt(r.value, 1)}{unit}</span>{r.extra}</li>)}</ul>;
}
export const Legend = ({ keys }: { keys: Key[] }) => <div className="wo-legend">{keys.map((k) => <span key={k.key} style={{ "--c": k.color } as React.CSSProperties}><i />{k.label}</span>)}</div>;
