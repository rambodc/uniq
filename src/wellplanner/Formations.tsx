import { useMemo } from "react";
import type { AroundData } from "./api";

const TONES = ["#d6ccb9", "#c4b79f", "#b9ac95", "#a89a82", "#998b74", "#8a7c66", "#7d705c", "#6f6352", "#62574a", "#55493e"];
const short = (n: string) => n.replace(/^(Cretaceous|Devonian|Jurassic|Mississippian|Triassic|Permian|Carboniferous)\s+/i, "").split(" / ")[0].replace(/\s*\(.*\)/, "").replace(/\s+/g, " ").trim();
const key = (n: string) => n.trim().toLowerCase();
const targetWord = (zone: string) => (zone.replace(/\b(fm|formation|group|gp|member|mbr|sands?)\b/gi, " ").match(/[A-Za-z]{4,}/) || [""])[0].toLowerCase();
const m = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-US") + " m");

/** Formation depths (TVD) at a licence: the nearest well's own AGS picks and the 5 km average, side by side, down to the target. */
export default function Formations({ data, zone, max }: { data: AroundData | null; zone: string; max: number }) {
  const rows = useMemo(() => {
    if (!data) return [];
    const own = new Map((data.formations.well?.picks || []).map((p) => [key(p.name), p.tvd]));
    const avg = new Map(data.formations.avg.map((p) => [key(p.name), p.tvd]));
    const names = new Map<string, string>();
    for (const p of data.formations.avg) names.set(key(p.name), p.name);
    for (const p of data.formations.well?.picks || []) if (!names.has(key(p.name))) names.set(key(p.name), p.name);
    const all = [...names.entries()].map(([k, name]) => ({ name, own: own.get(k) ?? null, avg: avg.get(k) ?? null })).sort((a, b) => (a.avg ?? a.own ?? 0) - (b.avg ?? b.own ?? 0));
    const w = targetWord(zone);
    const t = w ? all.findIndex((r) => r.name.toLowerCase().includes(w)) : -1;
    const end = t >= 0 ? t + 1 : max;
    return all.slice(Math.max(0, end - max), end).map((r, i, a) => ({ ...r, target: t >= 0 && i === a.length - 1 }));
  }, [data, zone, max]);
  if (!data) return <p className="wp-muted">Loading formations…</p>;
  if (!rows.length) return <p className="wp-muted">No formation picks near this location.</p>;
  const well = data.formations.well;
  return <table className="wp-table wp-fm">
    <thead><tr><th>Formation</th><th className="is-num">{well ? "Nearest well · " + well.km.toFixed(1) + " km" : "Nearest well"}</th><th className="is-num">5 km average</th></tr></thead>
    <tbody>{rows.map((r, i) => <tr key={r.name} className={r.target ? "is-target" : ""}>
      <td><i style={{ background: TONES[i % TONES.length] }} />{short(r.name)}</td><td className="is-num">{m(r.own)}</td><td className="is-num is-dim">{m(r.avg)}</td></tr>)}</tbody>
  </table>;
}
