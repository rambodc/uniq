import { Spinner } from "../../core/loaders";
import { useFromHere } from "../nav";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Compass, MapPin, Navigation, PieChart, Ruler, Users } from "lucide-react";
import { dayLabel, km, type WellRow } from "../data";
import { loadGeo, mapPosition, STATUS_COLORS, STATUS_LABELS, statusKey, toLngLat, type GeoIndex } from "../geo";
import { fmt } from "../overview/charts";
import { Donut } from "../overview/charts";
import { wellOnMapUrl } from "../mapLink";
import { Bars } from "./svg";
import { Card, Fact } from "./ui";

type Near = { row: WellRow; lat: number; lon: number; km: number; bearing: number };
const bearing = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => { const r = Math.PI / 180; const y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r); const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r); return (Math.atan2(y, x) / r + 360) % 360; };
const compass = (d: number) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(d / 45) % 8];
const RADII = [5, 10, 25] as const;

export default function NearbyTab({ rows, row }: { rows: WellRow[]; row: WellRow | null }) {
  const fromHere = useFromHere();
  const [radius, setRadius] = useState<(typeof RADII)[number]>(10);
  const [geo, setGeo] = useState<GeoIndex | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { loadGeo().then(setGeo).catch(() => setGeo(new Map())); }, []);
  const me = useMemo(() => { const p = row ? mapPosition(row) : null; return row && p ? { row, ...p } : null; }, [row]);
  const all = useMemo<Near[]>(() => {
    if (!me) return [];
    return rows.filter((r) => r.id !== me.row.id).map((r) => ({ r, p: mapPosition(r) })).filter((x): x is { r: WellRow; p: { lat: number; lon: number } } => !!x.p)
      .map(({ r, p }) => ({ row: r, ...p, km: km(me, p), bearing: bearing(me, p) })).filter((n) => n.km <= 25).sort((a, b) => a.km - b.km);
  }, [rows, me]);
  const near = useMemo(() => all.filter((n) => n.km <= radius).slice(0, 40), [all, radius]);
  if (!row || !me) return <p className="wx-note">This well has no usable coordinates in the mud man app, so there is nothing to show nearby.</p>;
  const st = (["active", "paused", "completed", "other"] as const).map((k) => ({ k, n: near.filter((x) => statusKey(x.row.status) === k).length })).filter((x) => x.n);
  const ops = [...near.reduce((m, x) => m.set(x.row.operator || "Unknown", (m.get(x.row.operator || "Unknown") || 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const longest = (id: string) => Math.max(0, ...(geo?.get(id) || []).map((l) => l.md || 0));
  const legsOf = (id: string) => (geo?.get(id) || []).length;
  const tdRows = [{ label: `${row.name} (this well)`, sub: `${legsOf(row.id)} legs`, value: longest(row.id), color: "#ea4335" }, ...near.filter((n) => longest(n.row.id) > 0).slice(0, 6).map((n) => ({ label: n.row.name, sub: `${n.km.toFixed(1)} km · ${legsOf(n.row.id)} legs`, value: longest(n.row.id), color: STATUS_COLORS[statusKey(n.row.status)] }))].filter((x) => x.value);
  return <div className="wo-grid wt-tab">
    <div className="wt-kpis wo-s12">
      <Fact color="#1ce7be" label="Wells within" value={<>{near.length} <small className="wt-of">in {radius} km</small></>} sub={`${near.filter((n) => statusKey(n.row.status) === "active").length} active now`} icon={<MapPin size={22} />} />
      <Fact color="#f5b942" label="Nearest well" value={near[0] ? (near[0].km < 0.05 ? "Same pad" : `${near[0].km.toFixed(1)} km ${compass(near[0].bearing)}`) : "—"} sub={near[0]?.row.name} icon={<Navigation size={22} />} />
      <Fact color="#a78bfa" label="Same operator nearby" value={near.filter((n) => n.row.operator === row.operator).length} sub={row.operator || ""} icon={<Users size={22} />} />
      <Fact color="#6f8dff" label="Same field" value={near.filter((n) => n.row.field && n.row.field === row.field).length} sub={row.field ? `${row.field} field` : ""} icon={<Compass size={22} />} />
    </div>
    <section className="wo-card wo-s8 wt-mapcard" style={{ "--c": "#1ce7be" } as React.CSSProperties}>
      <div className="wo-hd"><h2><span className="wo-ic"><MapPin size={15} /></span>Wells around {row.name}</h2>
        <div className="rp-seg wt-radius" role="group" aria-label="Distance">{RADII.map((r) => <button key={r} type="button" className={r === radius ? "on" : ""} onClick={() => setRadius(r)}>{r} km</button>)}</div></div>
      <NearbyMap me={me} near={near} geo={geo} radius={radius} hover={hover} />
      <div className="wo-legend wt-maplegend"><span style={{ "--c": "#ea4335" } as React.CSSProperties}><i />This well</span>{(["active", "paused", "completed"] as const).map((k) => <span key={k} style={{ "--c": STATUS_COLORS[k] } as React.CSSProperties}><i />{STATUS_LABELS[k]}</span>)}<span className="wo-hint">Lines are each well&apos;s legs</span></div>
    </section>
    <div className="wt-side wo-s4">
      <Card span="" color="#f5b942" title="By status" icon={<PieChart size={15} />}><div className="wt-donut"><Donut parts={st.map((x) => [x.n, STATUS_COLORS[x.k]] as [number, string])} /><ul className="wt-packs">{st.map((x) => <li key={x.k}><i className="wt-dot" style={{ background: STATUS_COLORS[x.k] }} /><span><b>{STATUS_LABELS[x.k]}</b><small>{x.n} wells</small></span></li>)}</ul></div></Card>
      <Card span="" color="#a78bfa" title="Operators nearby" icon={<Users size={15} />}><Bars rows={ops.map(([n, c]) => ({ label: n, value: c, color: n === row.operator ? "#ea4335" : "#a78bfa" }))} unit=" wells" /></Card>
      <Card span="" color="#6f8dff" title="Longest leg" icon={<Ruler size={15} />} hint="Metres MD · closest wells"><Bars rows={tdRows} unit=" m" /></Card>
    </div>
    <Card span="wo-s12" color="#6f8dff" title="Nearby wells" icon={<MapPin size={15} />} hint={`Closest first · ${near.length} within ${radius} km`}>
      <div className="wx-scroll"><table className="wx-table wt-table"><thead><tr><th>#</th><th>Well</th><th>Operator · rig</th><th>Status</th><th>Distance</th><th className="r">Legs · longest</th><th>Spud</th><th>Released</th></tr></thead><tbody>
        {(showAll ? near : near.slice(0, 12)).map((n, i) => <tr key={n.row.id} onMouseEnter={() => setHover(n.row.id)} onMouseLeave={() => setHover(null)} className={hover === n.row.id ? "hot" : ""}>
          <td>{i + 1}</td><td><Link to={fromHere(`/wells/${encodeURIComponent(n.row.id)}`)}><b>{n.row.name}</b></Link><br /><small className="wt-sm">{n.row.lsd}</small></td><td>{n.row.operator || "—"}<br /><small className="wt-sm">{[n.row.contractor, n.row.rig && `Rig ${n.row.rig}`].filter(Boolean).join(" ") || "—"}</small></td>
          <td><span className="rp-secchip" style={{ "--c": STATUS_COLORS[statusKey(n.row.status)] } as React.CSSProperties}><i />{n.row.status.replace("completed-reviewed", "Completed · reviewed").replace(/^active-pause$/, "Paused").replace(/^./, (c) => c.toUpperCase())}</span></td>
          <td><span className="wt-dist"><i style={{ width: `${(n.km / radius) * 100}%` }} /></span> {n.km.toFixed(1)} km {compass(n.bearing)}</td>
          <td className="r">{legsOf(n.row.id) || "—"} · {longest(n.row.id) ? `${fmt(longest(n.row.id))} m` : "—"}</td><td>{dayLabel(n.row.spud)}</td><td>{n.row.released ? dayLabel(n.row.released) : "—"}</td></tr>)}
      </tbody></table></div>
      {near.length > 12 && <button type="button" className="wt-more wt-showall" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${near.length} wells`}</button>}
      {near.length > 0 && <Link className="wt-more" to={wellOnMapUrl(row.id)}>Open the full Wells map →</Link>}
    </Card>
  </div>;
}

function NearbyMap({ me, near, geo, radius, hover }: { me: { row: WellRow; lat: number; lon: number }; near: Near[]; geo: GeoIndex | null; radius: number; hover: string | null }) {
  const box = useRef<HTMLDivElement | null>(null);
  const layer = useRef<{ map: import("leaflet").Map; L: typeof import("leaflet"); dots: Map<string, import("leaflet").CircleMarker> } | null>(null);
  useEffect(() => {
    if (!box.current || !geo) return;
    let map: import("leaflet").Map | null = null, dead = false;
    (async () => {
      const [{ default: L }] = await Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")]);
      if (dead || !box.current) return;
      map = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Esri", maxZoom: 18 }).addTo(map);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, opacity: 0.85 }).addTo(map);
      const bounds: [number, number][] = [[me.lat, me.lon]];
      L.circle([me.lat, me.lon], { radius: radius * 1000, color: "#ffffff", weight: 1, opacity: 0.5, dashArray: "4 6", fill: false, interactive: false }).addTo(map);
      const dots = new Map<string, import("leaflet").CircleMarker>();
      const draw = (id: string, lat: number, lon: number, color: string, w: number, mine: boolean) => {
        for (const leg of geo.get(id) || []) { const pts = leg.pts.map((p) => { const [x, y] = toLngLat(lat, lon, p); return [y, x] as [number, number]; }); pts.forEach((p) => bounds.push(p)); L.polyline(pts, { color, weight: w, opacity: mine ? 1 : 0.9, interactive: false }).addTo(map as import("leaflet").Map); }
      };
      for (const n of near) { const c = STATUS_COLORS[statusKey(n.row.status)]; draw(n.row.id, n.lat, n.lon, c, 2.2, false);
        const dot = L.circleMarker([n.lat, n.lon], { radius: 5, color: "#04121b", weight: 1.5, fillColor: c, fillOpacity: 1 }).addTo(map).bindTooltip(`<b>${n.row.name}</b><br>${n.km.toFixed(1)} km · ${n.row.operator || ""}`, { direction: "top" }); dots.set(n.row.id, dot); if (n.km <= radius) bounds.push([n.lat, n.lon]); }
      draw(me.row.id, me.lat, me.lon, "#ff5a4a", 4, true);
      const pin = L.divIcon({ className: "wo-pin", iconSize: [30, 40], iconAnchor: [15, 38], html: '<svg width="30" height="40" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 1C7 1 1 7 1 15c0 10 14 24 14 24s14-14 14-24C29 7 23 1 15 1z" fill="#ea4335" stroke="#7a1a12" stroke-width="1"/><circle cx="15" cy="15" r="5" fill="#fff"/></svg>' });
      L.marker([me.lat, me.lon], { icon: pin, interactive: false, zIndexOffset: 1000 }).addTo(map);
      map.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 14 });
      layer.current = { map, L, dots };
    })();
    return () => { dead = true; layer.current = null; map?.remove(); };
  }, [me, near, geo, radius]);
  useEffect(() => { const l = layer.current; if (!l) return; l.dots.forEach((d, id) => d.setStyle({ radius: id === hover ? 9 : 5, weight: id === hover ? 3 : 1.5, color: id === hover ? "#fff" : "#04121b" })); }, [hover]);
  return <div className="wt-map"><div ref={box} className="wt-mapbox" role="img" aria-label={`Map of wells near ${me.row.name}`} />{!geo && <p className="wt-maploading"><Spinner size={13} />Loading legs…</p>}</div>;
}
