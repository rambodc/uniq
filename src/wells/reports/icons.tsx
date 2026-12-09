import type { CSSProperties, ReactNode } from "react";
import type { Activity, Pack } from "./model";

const G = ({ children, size = 20 }: { children: ReactNode; size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

export const ACTIVITY: Record<Activity, { c1: string; c2: string; glyph: ReactNode }> = {
  Drilling: { c1: "#ffb35c", c2: "#ff6a3d", glyph: <><path d="M8 3h8l-1 5H9z" fill="currentColor" fillOpacity=".25" /><path d="M9 8h6l-1.2 6h-3.6z" /><path d="M10.8 14 12 21l1.2-7" /><path d="M9.5 10.8h5" /></> },
  Tripping: { c1: "#7cc7ff", c2: "#3b82f6", glyph: <><path d="M12 3v18" strokeWidth={3} /><path d="M5 8l3-3 3 3M8 5v8" /><path d="M13 16l3 3 3-3M16 19v-8" /></> },
  Circulating: { c1: "#5ef2d0", c2: "#0fa88a", glyph: <><path d="M20 12a8 8 0 0 1-13.7 5.6" /><path d="M4 12a8 8 0 0 1 13.7-5.6" /><path d="M18 3v4h-4M6 21v-4h4" /><path d="M12 9.5c1.4 1.7 2 2.7 2 3.6a2 2 0 0 1-4 0c0-.9.6-1.9 2-3.6z" fill="currentColor" /></> },
  "Running Casing": { c1: "#c4b5fd", c2: "#7c3aed", glyph: <><rect x="5" y="3" width="14" height="18" rx="2" /><rect x="8.5" y="3" width="7" height="18" rx="1.5" fill="currentColor" fillOpacity=".25" /><path d="M5 8h14M5 16h14" /></> },
  WOC: { c1: "#fda4af", c2: "#e11d48", glyph: <><path d="M7 3h10M7 21h10" /><path d="M8 3c0 5 8 5 8 9s-8 4-8 9" /><path d="M16 3c0 5-8 5-8 9s8 4 8 9" /><path d="M9.5 19h5" strokeWidth={3} /></> },
  "Rigging Up": { c1: "#d9f99d", c2: "#65a30d", glyph: <><path d="M7 21 12 3l5 18" /><path d="M8.6 15h6.8M9.6 10.5h4.8M8.6 15l5.8-4.5M15.4 15 9.6 10.5" /><path d="M4 21h16" /></> },
  Other: { c1: "#cbd5e1", c2: "#64748b", glyph: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></> },
};
export function ActTile({ kind, size = 48, title }: { kind: Activity; size?: number; title?: string }) {
  const a = ACTIVITY[kind];
  return <span className="rp-act" style={{ "--a1": a.c1, "--a2": a.c2, width: size, height: size } as CSSProperties} title={title} aria-hidden="true"><G size={Math.round(size * 0.56)}>{a.glyph}</G></span>;
}

export type PropKey = "density" | "visc" | "depth" | "yp" | "temp" | "fl" | "ph" | "wave" | "bit" | "flow" | "alert" | "list";
const PROPS: Record<PropKey, ReactNode> = {
  density: <><path d="M5 20h14" /><path d="M12 4v4" /><path d="M4 9h16l-2 5H6z" fill="currentColor" fillOpacity=".2" /><circle cx="12" cy="4" r="1.6" fill="currentColor" /></>,
  visc: <><path d="M5 4h14l-5 8v6l-4 2v-8z" fill="currentColor" fillOpacity=".2" /><path d="M12 20v1" /></>,
  depth: <><path d="M3 6h18" /><path d="M12 6v9c0 3 2 4 5 4h3" /><circle cx="20" cy="19" r="1.6" fill="currentColor" /></>,
  yp: <><path d="M4 20V4" /><path d="M4 20h16" /><path d="M4 14c4 0 6-2 8-6s4-4 8-4" /><circle cx="4" cy="14" r="1.8" fill="currentColor" /></>,
  temp: <><path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z" fill="currentColor" fillOpacity=".2" /><path d="M12 9v7" /></>,
  fl: <><path d="M12 3c3.5 4.2 5.5 7.2 5.5 10a5.5 5.5 0 0 1-11 0c0-2.8 2-5.8 5.5-10z" fill="currentColor" fillOpacity=".2" /><path d="M9 14a3 3 0 0 0 3 3" /></>,
  ph: <><path d="M9 3h6" /><path d="M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" /><path d="M7.5 15h9" /></>,
  wave: <path d="M3 12c3-6 6-6 9 0s6 6 9 0" />,
  bit: <><path d="M8 3h8l-1 5H9z" /><path d="M9 8h6l-1.2 6h-3.6z" /><path d="M12 14v7" /></>,
  flow: <><path d="M4 7h11a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h11" /><path d="M17 16l3 3-3 3" /></>,
  alert: <><path d="M12 3 2 20h20z" fill="currentColor" fillOpacity=".2" /><path d="M12 10v4M12 17h.01" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1.2" fill="currentColor" /><circle cx="4.5" cy="12" r="1.2" fill="currentColor" /><circle cx="4.5" cy="18" r="1.2" fill="currentColor" /></>,
};
export const PropIcon = ({ k, size = 20 }: { k: PropKey; size?: number }) => <G size={size}>{PROPS[k]}</G>;

export const PACK: Record<Pack, { c1: string; c2: string; label: string; glyph: ReactNode }> = {
  sack: { c1: "#ffd18a", c2: "#e08a1e", label: "Sacks", glyph: <><path d="M7 5c0-1 1-2 2-2h6c1 0 2 1 2 2l2 13c.2 1.5-.8 3-2.5 3h-9C5.8 21 4.8 19.5 5 18z" fill="currentColor" fillOpacity=".22" /><path d="M8 6h8M9 11h6" /></> },
  pail: { c1: "#7cc7ff", c2: "#2563eb", label: "Pails", glyph: <><path d="M5 7h14l-1.6 13a1.5 1.5 0 0 1-1.5 1.3H8.1a1.5 1.5 0 0 1-1.5-1.3z" fill="currentColor" fillOpacity=".22" /><path d="M4 7h16" /><path d="M7 7a5 5 0 0 1 10 0" /></> },
  litre: { c1: "#5ef2d0", c2: "#0d9488", label: "Litres", glyph: <><path d="M9 3h5v3l3 3v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9l3-3z" fill="currentColor" fillOpacity=".22" /><path d="M6 13h11" /><path d="M14 3h3" /></> },
  other: { c1: "#e2e8f0", c2: "#64748b", label: "Units", glyph: <><rect x="4" y="6" width="16" height="14" rx="2" fill="currentColor" fillOpacity=".2" /><path d="M4 10h16M10 6V3h4v3" /></> },
};
export function PackTile({ pack, size = 46 }: { pack: Pack; size?: number }) {
  const p = PACK[pack];
  return <span className="rp-pack" style={{ "--a1": p.c1, "--a2": p.c2, width: size, height: size } as CSSProperties} aria-hidden="true"><G size={Math.round(size * 0.56)}>{p.glyph}</G></span>;
}

export function Triplex({ on }: { on: boolean }) {
  return <svg width="34" height="26" viewBox="0 0 34 26" aria-hidden="true"><rect x="1" y="16" width="32" height="8" rx="2" fill={on ? "#ff5f6d" : "#64748b"} />
    {[0, 1, 2].map((i) => <rect key={i} x={4 + i * 10} y={on ? 3 + i * 2 : 6} width="6" height="12" rx="1.5" fill={on ? ["#ffb35c", "#ff8a3d", "#ff6a3d"][i] : "#94a3b8"} />)}</svg>;
}
/** Bit face drawn from the recorded nozzle count (no nozzles recorded → plain face). */
export function BitFace({ nozzles, label }: { nozzles: number; label: string }) {
  const blades = Math.max(3, Math.min(8, nozzles || 5));
  return <svg width="116" height="124" viewBox="0 0 120 128" aria-hidden="true"><defs><radialGradient id="rp-bf"><stop offset="0" stopColor="#ffd18a" /><stop offset="1" stopColor="#e08a1e" /></radialGradient></defs>
    <circle cx="60" cy="60" r="54" fill="url(#rp-bf)" />
    {Array.from({ length: blades }, (_, i) => { const a = (i / blades) * Math.PI * 2 - Math.PI / 2; const p = (d: number, o = 0) => `${60 + d * Math.cos(a + o)} ${60 + d * Math.sin(a + o)}`;
      return <g key={i}><path d={`M60 60 L${p(52, -0.28)} A52 52 0 0 1 ${p(52, 0.28)}Z`} fill="#b45309" opacity=".55" />{[20, 32, 44].map((r) => <circle key={r} cx={60 + r * Math.cos(a)} cy={60 + r * Math.sin(a)} r="3.4" fill="#e5e7eb" />)}
        {i < nozzles && <circle cx={60 + 30 * Math.cos(a + Math.PI / blades)} cy={60 + 30 * Math.sin(a + Math.PI / blades)} r="5" fill="#0b4f6c" stroke="#5cb3ff" strokeWidth="2" />}</g>; })}
    <circle cx="60" cy="60" r="7" fill="#7c2d12" /><text x="60" y="124" textAnchor="middle" fontSize="10" fill="currentColor" opacity=".7">{label}</text></svg>;
}
export function AnnulusArt({ casingLabel }: { casingLabel: string }) {
  return <svg viewBox="0 0 200 260" className="rp-annart" aria-hidden="true"><defs>
    <marker id="rp-ar" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#1ce7be" /></marker>
    <marker id="rp-ad" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#5cb3ff" /></marker></defs>
    <rect x="30" y="14" width="140" height="236" rx="14" fill="#2a1f4a" /><rect x="44" y="14" width="112" height="236" fill="rgba(28,231,190,.18)" />
    {casingLabel && <><rect x="44" y="14" width="8" height="70" fill="#f5b942" /><rect x="148" y="14" width="8" height="70" fill="#f5b942" /><text x="160" y="98" fontSize="9" fill="#f5b942" textAnchor="end">{casingLabel}</text></>}
    <rect x="82" y="14" width="36" height="216" rx="4" fill="#5cb3ff" opacity=".9" /><rect x="88" y="14" width="24" height="216" fill="#0b2d45" /><path d="M76 228h48l-6 22H82z" fill="#ff8a3d" />
    {[44, 104, 164].map((y) => <g key={y}><path d={`M100 ${y}v30`} stroke="#5cb3ff" strokeWidth="3" markerEnd="url(#rp-ad)" /><path d={`M64 ${y + 40}v-30`} stroke="#1ce7be" strokeWidth="3" markerEnd="url(#rp-ar)" /><path d={`M136 ${y + 40}v-30`} stroke="#1ce7be" strokeWidth="3" markerEnd="url(#rp-ar)" /></g>)}
    <text x="100" y="10" textAnchor="middle" fontSize="9.5" fill="currentColor" opacity=".7">down the pipe · up the annulus</text></svg>;
}
