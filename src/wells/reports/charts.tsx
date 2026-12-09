import { useId } from "react";
import { fmt } from "../overview/charts";
import type { Row } from "./model";
export { fmt };

/** Trend of one value across the well's reports; this report is the ringed dot. Rows without a value are skipped. */
export function Spark({ rows, k, n, c, line, lineColor = "#f5b942" }: { rows: Row[]; k: keyof Row; n: number | null; c: string; line?: number | null; lineColor?: string }) {
  const id = useId().replace(/:/g, "");
  const pts = rows.map((r) => ({ n: r.n ?? 0, v: r[k] as number | null })).filter((p) => p.v != null && Number.isFinite(p.v));
  if (pts.length < 2) return <p className="rp-notrend">{pts.length ? "Only one report has this value" : "Not recorded on earlier reports"}</p>;
  const w = 220, h = 46, ns = pts.map((p) => p.n), n0 = Math.min(...ns), n1 = Math.max(...ns);
  const vals = pts.map((p) => p.v as number).concat(line != null ? [line] : []); const lo = Math.min(...vals), hi = Math.max(...vals), sp = hi - lo || 1;
  const x = (v: number) => 4 + ((v - n0) / (n1 - n0 || 1)) * (w - 8), y = (v: number) => h - 8 - ((v - lo) / sp) * (h - 16);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.n).toFixed(1)},${y(p.v as number).toFixed(1)}`).join("");
  const me = pts.find((p) => p.n === n);
  return <svg className="rp-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".35" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
    {line != null && <line x1="0" x2={w} y1={y(line)} y2={y(line)} stroke={lineColor} strokeDasharray="4 3" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />}
    <path d={`${d}L${x(pts[pts.length - 1].n)},${h - 6}L${x(pts[0].n)},${h - 6}Z`} fill={`url(#${id})`} />
    <path d={d} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    {me && <circle cx={x(me.n)} cy={y(me.v as number)} r="4.5" fill="var(--portal-panel-solid)" stroke={c} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}</svg>;
}
/** Half-ring gauge between the lightest and heaviest value on this well (optional marker). */
export function Gauge({ value, lo, hi, c, mark }: { value: number; lo: number; hi: number; c: string; mark?: number | null }) {
  const r = 34, cx = 44, cy = 42, a = (t: number) => Math.PI * (1 - t), P = (t: number) => [cx + r * Math.cos(a(t)), cy - r * Math.sin(a(t))];
  const t = Math.max(0.02, Math.min(1, (value - lo) / (hi - lo || 1))), [x0, y0] = P(0), [x1, y1] = P(1), [xt, yt] = P(t);
  const tm = mark != null && hi > lo ? (mark - lo) / (hi - lo) : null;
  return <svg width="88" height="52" viewBox="0 0 88 52" aria-hidden="true"><path d={`M${x0},${y0}A${r},${r} 0 0 1 ${x1},${y1}`} fill="none" stroke="var(--rp-track)" strokeWidth="9" strokeLinecap="round" />
    <path d={`M${x0},${y0}A${r},${r} 0 0 1 ${xt},${yt}`} fill="none" stroke={c} strokeWidth="9" strokeLinecap="round" />
    {tm != null && tm >= 0 && tm <= 1 && <line x1={P(tm)[0]} y1={P(tm)[1]} x2={cx + (r - 9) * Math.cos(a(tm))} y2={cy - (r - 9) * Math.sin(a(tm))} stroke="#f5b942" strokeWidth="2.5" />}
    <text x="2" y="51" fontSize="7.5" fill="currentColor" opacity=".6">{fmt(lo)}</text><text x="86" y="51" fontSize="7.5" fill="currentColor" opacity=".6" textAnchor="end">{fmt(hi)}</text></svg>;
}
export function PhScale({ ph }: { ph: number }) {
  return <div className="rp-ph"><div><i style={{ left: `calc(${(Math.max(0, Math.min(14, ph)) / 14) * 100}% - 7px)` }} /></div><p><span>0 acidic</span><span>7 neutral</span><span>14 basic</span></p></div>;
}
export function Thermo({ t }: { t: number }) {
  const h = Math.max(2, Math.min(36, (t / 80) * 36));
  return <svg width="30" height="54" viewBox="0 0 30 54" aria-hidden="true"><rect x="11" y="3" width="8" height="38" rx="4" fill="var(--rp-track)" /><rect x="12.5" y={41 - h} width="5" height={h} fill="#ff7a59" /><circle cx="15" cy="45" r="7" fill="#ff7a59" /></svg>;
}
export function DepthMini({ tvd, inc, az }: { tvd: number | null; inc: number | null; az: number | null }) {
  const lateral = (inc ?? 0) > 60;
  const path = lateral ? "M10 8 L10 30 Q10 44 30 44 L210 44" : (inc ?? 0) > 10 ? "M10 8 L10 22 Q14 40 120 46" : "M10 8 L10 46";
  const end = lateral ? [210, 44] : (inc ?? 0) > 10 ? [120, 46] : [10, 46];
  return <svg className="rp-dmini" viewBox="0 0 220 54" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="6" width="220" height="2" fill="#3f8f6b" />
    <path d={path} fill="none" stroke="var(--rp-track)" strokeWidth="6" strokeLinecap="round" /><path d={path} fill="none" stroke="#1ce7be" strokeWidth="3" strokeLinecap="round" /><circle cx={end[0]} cy={end[1]} r="5" fill="#ff8a3d" />
    {tvd != null && <text x="18" y="24" fontSize="9" fill="currentColor" opacity=".65">TVD {fmt(tvd)} m</text>}
    {inc != null && <text x="214" y="36" fontSize="9" fill="currentColor" opacity=".65" textAnchor="end">{fmt(inc, 1)}°{az != null ? ` · az ${fmt(az, 1)}°` : ""}</text>}</svg>;
}
