/* MOCKUP ONLY (design/dashboard-icons-mockups): dashboard icon directions. Not for production. */
import { useId } from "react";

type Dir = "a" | "b";

const C: Record<string, { top: string; mid: string; bot: string; ink: string; tint: string }> = {
  contact: { top: "#7cc4ff", mid: "#2f9bf6", bot: "#1358c9", ink: "#1565d8", tint: "#e3f1ff" },
  inventoryBot: { top: "#ffd76a", mid: "#f0ae16", bot: "#b87404", ink: "#c07f05", tint: "#fff3d6" },
  wells: { top: "#5fe3d3", mid: "#18b9a9", bot: "#0a6f68", ink: "#0b8478", tint: "#dcf8f4" },
  aer: { top: "#cfa0ff", mid: "#a45cf2", bot: "#6423bd", ink: "#7a35d6", tint: "#f0e5ff" },
  wellPlanner: { top: "#ff9a80", mid: "#f05a3c", bot: "#b62c17", ink: "#d4432a", tint: "#ffe7e1" },
  uniqGroupLogo: { top: "#74e894", mid: "#29c956", bot: "#118a36", ink: "#17963f", tint: "#def8e6" },
  viewer3d: { top: "#ffab7d", mid: "#f2622e", bot: "#b53a12", ink: "#d94e1d", tint: "#ffe8dc" },
  users: { top: "#a6baff", mid: "#6688f0", bot: "#3448b8", ink: "#4663d6", tint: "#e6ebff" },
  builder: { top: "#5fe0a4", mid: "#14b574", bot: "#087a4b", ink: "#0c8f5a", tint: "#dcf6e9" },
};

const W = "#ffffff";
type Pal = { main: string; soft: string; line: string; shade: string; boxL?: string; boxR?: string; drum?: string; drumTop?: string; pallet?: string; top3d?: string; side3dL?: string; side3dR?: string; rigSoft?: string };
const WHITE_PAL: Pal = { main: W, soft: "#eaf3ff", line: "#ffffff", shade: "rgba(0,0,0,.18)" };

function Glyph({ id, p, u }: { id: string; p: Pal; u: (s: string) => string }) {
  const M = p.main;
  switch (id) {
    case "contact": // envelope with a letter rising out and a new-message dot
      return <g>
        <rect x="24" y="14" width="32" height="30" rx="3.5" fill={p.soft} />
        <path d="M30 22h20M30 28h20M30 34h11" stroke={p.line === W ? "#2f7fe0" : p.line} strokeWidth="2.4" strokeLinecap="round" opacity=".9" />
        <path d="M12 34 40 51l28-17v25a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5Z" fill={M} />
        <path d="M12 60 30 46M68 60 50 46" stroke={p.shade} strokeWidth="1.6" strokeLinecap="round" />
        <path d="M12 34 40 51l28-17" fill="none" stroke={p.shade} strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="63" cy="17" r="6" fill="#ff4f45" stroke={M} strokeWidth="2.2" />
      </g>;
    case "inventoryBot": // stacked cartons and an oil drum on a pallet
      return <g>
        {/* back carton */}
        <path d="M31 9 45 16 31 23 17 16Z" fill={p.soft} />
        <path d="M17 16 31 23v14L17 30Z" fill={p.boxL ?? M} opacity={p.boxL ? 1 : .85} />
        <path d="M45 16 31 23v14l14-7Z" fill={p.boxR ?? M} opacity={p.boxR ? 1 : .62} />
        <path d="M28 14.5 31 16l3-1.5v3L31 19l-3-1.5Z" fill="#fff3c4" opacity=".9" />
        {/* front-left carton */}
        <path d="M22 30 36 37 22 44 8 37Z" fill={p.soft} />
        <path d="M8 37 22 44v15L8 52Z" fill={p.boxL ?? M} opacity={p.boxL ? 1 : .92} />
        <path d="M36 37 22 44v15l14-7Z" fill={p.boxR ?? M} opacity={p.boxR ? 1 : .68} />
        {/* oil drum */}
        <path d="M44 37c0-3 5.6-5.4 12.5-5.4S69 34 69 37v18c0 3-5.6 5.4-12.5 5.4S44 58 44 55Z" fill={p.drum ?? "#1f5fbf"} />
        <ellipse cx="56.5" cy="37" rx="12.5" ry="5.4" fill={p.drumTop ?? "#7fb4ff"} />
        <ellipse cx="56.5" cy="37" rx="7" ry="2.8" fill="none" stroke={W} strokeWidth="1.2" opacity=".6" />
        <path d="M44 43.5c0 2.6 5.6 4.6 12.5 4.6S69 46.1 69 43.5M44 50.5c0 2.6 5.6 4.6 12.5 4.6S69 53.1 69 50.5" stroke={W} strokeWidth="1.6" fill="none" opacity=".75" />
        {/* pallet */}
        <rect x="7" y="60" width="66" height="4" rx="1.2" fill={p.pallet ?? "#ffe7b0"} />
        <rect x="10" y="64" width="7" height="5" rx="1" fill={p.pallet ?? "#ffe7b0"} opacity=".85" />
        <rect x="36.5" y="64" width="7" height="5" rx="1" fill={p.pallet ?? "#ffe7b0"} opacity=".85" />
        <rect x="63" y="64" width="7" height="5" rx="1" fill={p.pallet ?? "#ffe7b0"} opacity=".85" />
        <rect x="7" y="68.5" width="66" height="3" rx="1" fill={p.pallet ?? "#ffe7b0"} opacity=".9" />
      </g>;
    case "wells": // derrick above layered ground, wellbore curving into the pay zone
      return <g>
        <path d="M9 45c9-3 15 2 23 0s15-3 23 0 12 1 16-1v22a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4Z" fill="#062e38" opacity=".5" />
        <path d="M9 53c9-2 15 2 23 0s15-2 23 0 11 1 16-1" stroke="#8dfff0" strokeWidth="2" opacity=".6" fill="none" />
        <path d="M9 61c9-2 15 2 23 0s15-2 23 0 11 1 16-1" stroke="#ffcf5a" strokeWidth="2.4" opacity=".9" fill="none" />
        <path d="M22 46 40 11l18 35" fill="none" stroke={M} strokeWidth="3.8" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M27.5 35h25M25 42l18-13M55 42 37 29M31 23.5h18" stroke={M} strokeWidth="2.1" strokeLinecap="round" />
        <rect x="36.5" y="7.5" width="7" height="4" rx="1.2" fill="#ffcf5a" />
        <rect x="17" y="44" width="46" height="4.2" rx="1.6" fill={p.soft} />
        <path d="M40 48.5v5c0 6.5 3.5 8.5 10 8.5H64" fill="none" stroke="#8dfff0" strokeWidth="3.8" strokeLinecap="round" />
        <circle cx="64.5" cy="62" r="3.6" fill="#ffcf5a" stroke={M} strokeWidth="1.6" />
      </g>;
    case "aer": // database of well records with a location pin
      return <g>
        <path d="M13 25v32c0 4 8.5 7.2 19 7.2S51 61 51 57V25" fill={M} />
        <path d="M13 36c0 4 8.5 7.2 19 7.2S51 40 51 36M13 47c0 4 8.5 7.2 19 7.2S51 51 51 47" stroke={p.shade} strokeWidth="1.8" fill="none" />
        <ellipse cx="32" cy="25" rx="19" ry="7" fill={p.soft} />
        <ellipse cx="32" cy="25" rx="11" ry="3.6" fill={p.line === W ? "#b98af5" : p.line} opacity=".5" />
        <path d="M59 30c-6.6 0-11.5 5-11.5 11.2C47.5 50 59 61 59 61s11.5-11 11.5-19.8C70.5 35 65.6 30 59 30Z" fill="#ff5f4d" stroke={M} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="59" cy="41.2" r="4.2" fill={W} />
      </g>;
    case "wellPlanner": // program clipboard with a mud droplet and checklist
      return <g>
        <rect x="16" y="14" width="48" height="56" rx="5.5" fill={p.soft} />
        <rect x="30" y="9" width="20" height="10" rx="3.2" fill="#6e2415" />
        <rect x="35" y="12" width="10" height="3.2" rx="1.6" fill="#ffb8a6" />
        <path d="M40 24c-5 6.6-8.2 10.3-8.2 14.4A8.2 8.2 0 0 0 40 46.6a8.2 8.2 0 0 0 8.2-8.2c0-4.1-3.2-7.8-8.2-14.4Z" fill="#f05a3c" />
        <path d="M36 38.6a4 4 0 0 0 2.6 3.8" stroke="#ffd3c8" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        <path d="m24 54 2.6 2.6 4.6-5M24 62.5l2.6 2.6 4.6-5" stroke="#1fa36b" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M36 54.8h20M36 63.3h14" stroke="#e2a08f" strokeWidth="2.6" strokeLinecap="round" />
      </g>;
    case "uniqGroupLogo": // globe with orbiting company nodes
      return <g>
        <ellipse cx="40" cy="41" rx="31" ry="11.5" transform="rotate(-24 40 41)" fill="none" stroke={M} strokeWidth="2.2" opacity=".85" />
        <circle cx="40" cy="41" r="16" fill={`url(#${u("globe")})`} stroke={M} strokeWidth="1.4" />
        <path d="M25.5 36c5 2 8.5-2 13 0s5.5 5 11 3 6-3 6-3M26.5 47c4.5-2 7.5 1 12 0s7.5-4 13-1" stroke="#d9ffe4" strokeWidth="1.7" fill="none" opacity=".9" />
        <ellipse cx="40" cy="41" rx="6.5" ry="16" fill="none" stroke="#d9ffe4" strokeWidth="1.3" opacity=".7" />
        <path d="M24 41h32" stroke="#d9ffe4" strokeWidth="1.3" opacity=".7" />
        <circle cx="13.5" cy="53.5" r="4.4" fill="#ffd15a" stroke={M} strokeWidth="1.6" />
        <circle cx="67" cy="28.5" r="4.4" fill="#5cb3ff" stroke={M} strokeWidth="1.6" />
        <circle cx="53" cy="15.5" r="3.3" fill="#ff8a5c" stroke={M} strokeWidth="1.4" />
        <circle cx="29" cy="67" r="3.3" fill="#c99bff" stroke={M} strokeWidth="1.4" />
      </g>;
    case "viewer3d": // isometric 3D block of ground with a drilling rig and mud tank
      return <g>
        <path d="M40 38 72 52 40 66 8 52Z" fill={p.top3d ?? "#8a5a3c"} />
        <path d="M8 52 40 66v8L8 60Z" fill={p.side3dL ?? "#5a3522"} />
        <path d="M72 52 40 66v8l32-14Z" fill={p.side3dR ?? "#70432a"} />
        <path d="M40 38 72 52 40 66 8 52Z" fill="none" stroke={W} strokeOpacity=".35" strokeWidth="1.2" />
        {/* strata on the block sides */}
        <path d="M8 56.5 40 70.5M72 56.5 40 70.5" stroke="#ffcf8a" strokeWidth="1.2" opacity=".45" />
        {/* substructure */}
        <path d="M31 53.5h18l-2.5-5h-13Z" fill={p.rigSoft ?? "#ffd9c4"} />
        {/* derrick */}
        <path d="M30 50 37.5 15h5L50 50" fill="none" stroke={M} strokeWidth="3.4" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M33 38h14M31.8 45l16.4-10M48.2 45 31.8 35M35.5 26.5h9" stroke={M} strokeWidth="2" strokeLinecap="round" />
        <rect x="36.5" y="10.5" width="7" height="4.5" rx="1.2" fill="#ffe08a" />
        {/* mud tank */}
        <path d="M52 55 60 51.5l6.5 2.9-8 3.6Z" fill="#7cc4ff" />
        <path d="M52 55v4.6l6.5 2.9v-4.6Z" fill="#1f6fc9" /><path d="M66.5 54.4V59l-6.5 2.9v-4.6Z" fill="#3a90ee" />
      </g>;
    case "users": // ID badge with a person and an access shield
      return <g>
        <rect x="15" y="13" width="40" height="55" rx="5.5" fill={p.soft} />
        <rect x="30" y="9" width="10" height="6.5" rx="2.2" fill="#2a3a99" />
        <circle cx="35" cy="31" r="7.5" fill={p.line === W ? "#6688f0" : p.line} />
        <path d="M22.5 50c1.6-7.4 6.8-10.6 12.5-10.6S46 42.6 47.5 50Z" fill={p.line === W ? "#6688f0" : p.line} />
        <path d="M24 57h22M24 62h14" stroke="#a9baf2" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M58 39 71 44v8.5c0 8-5.3 13.3-13 16-7.7-2.7-13-8-13-16V44Z" fill="#22348f" stroke={M} strokeWidth="2.2" strokeLinejoin="round" />
        <path d="m52 53.5 4.3 4.3 8-8.6" stroke="#7ff0c0" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>;
    case "builder": // hammer and wrench crossed, with a spark
      return <g>
        <g transform="rotate(42 40 43)">
          <rect x="36.6" y="20" width="6.8" height="46" rx="3.4" fill="#ffc27a" />
          <path d="M25 13h21c5 0 9 3 10 8h-7l-3-2.6H25a3 3 0 0 1 0-5.4Z" fill="#e6edf3" />
          <path d="M46 13c5 0 9 3 10 8h-7l-3-2.6Z" fill="#c3ced8" />
        </g>
        <g transform="rotate(-42 40 43)">
          <rect x="36.5" y="24" width="7" height="42" rx="3.5" fill="#f1f5f8" />
          <path d="M29.5 11h21v6.5l-5.5 3.5v-4.5h-10V21l-5.5-3.5Z" fill={W} />
          <circle cx="40" cy="61.5" r="2" fill="#0b7a4b" />
        </g>
        <path d="M63 12v10M58 17h10" stroke="#fff3b0" strokeWidth="2.2" strokeLinecap="round" />
        <path d="m59.5 13.5 7 7M66.5 13.5l-7 7" stroke="#fff3b0" strokeWidth="1.6" strokeLinecap="round" />
      </g>;
  }
  return null;
}

export default function DashIconMock({ id, dir }: { id: string; dir: Dir }) {
  const uid = useId().replace(/:/g, "");
  const c = C[id] ?? C.contact;
  const u = (s: string) => uid + s;
  const ref = (s: string) => `url(#${u(s)})`;
  const pal: Pal = dir === "a" ? WHITE_PAL : { main: c.ink, soft: "#ffffff", line: c.ink, shade: "rgba(0,0,0,.16)", boxL: "#e9a51a", boxR: "#c9850a", drum: "#1f5fbf", drumTop: "#7fb4ff", pallet: "#a8702a", top3d: "#9a6642", side3dL: "#5e3823", side3dR: "#76482d" };
  // On the porcelain tiles the coloured glyphs need their own soft/white parts: keep soft = white, shade subtle.
  return <svg className={`dim-icon dim-${dir}`} viewBox="0 0 80 80" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id={u("bg")} x1="0" y1="0" x2="0.25" y2="1">
        <stop offset="0" stopColor={c.top} /><stop offset="0.5" stopColor={c.mid} /><stop offset="1" stopColor={c.bot} />
      </linearGradient>
      <linearGradient id={u("porc")} x1="0" y1="0" x2="0.2" y2="1">
        <stop offset="0" stopColor="#ffffff" /><stop offset="0.55" stopColor={c.tint} /><stop offset="1" stopColor={c.tint} />
      </linearGradient>
      <radialGradient id={u("pglow")} cx="0.5" cy="1" r="0.75">
        <stop offset="0" stopColor={c.mid} stopOpacity=".38" /><stop offset="1" stopColor={c.mid} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={u("globe")} cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#b9f7ff" /><stop offset="0.5" stopColor="#3fb6ff" /><stop offset="1" stopColor="#1657c9" /></radialGradient>
      <clipPath id={u("clip")}><rect x="2" y="2" width="76" height="76" rx="18" /></clipPath>
      <filter id={u("sh")} x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" floodColor="#000" floodOpacity=".26" /></filter>
      <filter id={u("sh2")} x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.4" stdDeviation="1.2" floodColor={c.ink} floodOpacity=".28" /></filter>
    </defs>
    {dir === "a" ? <>
      <rect x="2" y="2" width="76" height="76" rx="18" fill={ref("bg")} />
      <g clipPath={ref("clip")}>
        <ellipse cx="30" cy="4" rx="46" ry="26" fill="#fff" opacity=".22" />
        <path d="M2 60c20 8 56 8 76 0v18H2Z" fill="#000" opacity=".08" />
      </g>
      <rect x="2.6" y="2.6" width="74.8" height="74.8" rx="17.4" fill="none" stroke="#fff" strokeOpacity=".38" strokeWidth="1.2" />
      <g filter={ref("sh")}><Glyph id={id} p={pal} u={u} /></g>
    </> : <>
      <rect x="2" y="2" width="76" height="76" rx="18" fill={ref("porc")} />
      <g clipPath={ref("clip")}><rect x="2" y="2" width="76" height="76" fill={ref("pglow")} /></g>
      <rect x="2.7" y="2.7" width="74.6" height="74.6" rx="17.3" fill="none" stroke={c.mid} strokeOpacity=".45" strokeWidth="1.4" />
      <g filter={ref("sh2")}><Glyph id={id} p={pal} u={u} /></g>
      <rect x="2" y="66" width="76" height="12" fill={c.mid} clipPath={ref("clip")} opacity=".0" />
    </>}
  </svg>;
}
