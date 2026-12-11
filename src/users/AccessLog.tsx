import type { Map as MlMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import { Calendar, ChevronRight, Globe, ScanFace, MapPin, Monitor, RefreshCw, Search, ShieldCheck, Smartphone, Trash2, TriangleAlert, User } from "lucide-react";
import { loadMaplibre } from "../core/maplibre";
import { PageShell } from "../auth/Shell";
import { ICONS, miniAppById, type MiniAppId } from "../auth/miniApps";
import { getAccessEntry, listAccessLog, messageOf, type AccessLogRow } from "../core/api";
import { FREQUENCY_TEXT } from "../photocheck/parts";
import "./users.css";
import "../photocheck/photocheck.css";

const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const STREET = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}";
const TZ = "America/Edmonton";
const fmt = (iso: string | null, opts: Intl.DateTimeFormatOptions) => (iso ? new Date(iso).toLocaleString("en-CA", { timeZone: TZ, ...opts }) : "");
const when = (iso: string | null) => fmt(iso, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const dayOf = (iso: string | null) => { const d = fmt(iso, { year: "numeric", month: "2-digit", day: "2-digit" }); const today = fmt(new Date().toISOString(), { year: "numeric", month: "2-digit", day: "2-digit" }); const y = fmt(new Date(Date.now() - 86_400_000).toISOString(), { year: "numeric", month: "2-digit", day: "2-digit" }); return d === today ? "Today" : d === y ? "Yesterday" : fmt(iso, { weekday: "long", month: "short", day: "numeric", year: "numeric" }); };
const placeText = (e: AccessLogRow) => (e.locSource === "gps" && e.geo ? `${e.geo.lat.toFixed(4)}, ${e.geo.lon.toFixed(4)}` : e.ipArea?.label || "Unknown area");
const deviceText = (e: AccessLogRow) => [e.device?.kind, e.device?.browser].filter(Boolean).join(" · ") || "Unknown device";

function AppChip({ app }: { app: MiniAppId }) {
  const mini = miniAppById(app); const I = ICONS[mini.icon];
  return <span className="pc-appchip" style={{ "--accent": mini.accent } as CSSProperties}><I size={14} aria-hidden="true" />{mini.name}</span>;
}
const DeviceIcon = ({ e }: { e: AccessLogRow }) => (e.device?.mobile ? <Smartphone size={14} aria-hidden="true" /> : <Monitor size={14} aria-hidden="true" />);
const Place = ({ e }: { e: AccessLogRow }) => <span className={`pc-place${e.locSource === "ip" ? " is-ip" : ""}`}>{e.locSource === "ip" ? <Globe size={14} aria-hidden="true" /> : <MapPin size={14} aria-hidden="true" />}{placeText(e)}{e.locSource === "ip" && <em>IP area</em>}</span>;
const blocked = (e: AccessLogRow) => e.face?.result === "mismatch";
const FACE_TEXT = { match: "Face matched", enrolled: "Reference enrolled", unsure: "Unsure match", mismatch: "Face doesn't match" } as const;
const unsure = (e: AccessLogRow) => e.face?.result === "unsure";
const FaceTag = ({ e }: { e: AccessLogRow }) => (e.face ? <span className={`pc-face${blocked(e) ? " is-bad" : unsure(e) ? " is-unsure" : e.face.result === "enrolled" ? " is-new" : ""}`}>{blocked(e) || unsure(e) ? <TriangleAlert size={14} aria-hidden="true" /> : <ScanFace size={14} aria-hidden="true" />}{FACE_TEXT[e.face.result]}</span> : null);
const Thumb = ({ e }: { e: AccessLogRow }) => (e.thumb ? <img className="pc-thumb" src={e.thumb} alt="" loading="lazy" /> : <span className="pc-thumb" aria-hidden="true" />);

/** `/users/access-log` (super admins): every photo check, newest first. Rows open their own page. */
export function AccessLogList() {
  const [rows, setRows] = useState<AccessLogRow[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    listAccessLog().then((result) => { if (active) { setRows(result.rows); setError(""); } }, (cause: unknown) => { if (active) setError(messageOf(cause, "The access log could not be loaded.")); });
    return () => { active = false; };
  }, [attempt]);
  const apps = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.app))), [rows]);
  const q = query.trim().toLowerCase();
  const shown = (rows ?? []).filter((e) => (filter === "all" || (filter === "ip" ? e.locSource === "ip" : filter === "mismatch" ? blocked(e) : filter === "unsure" ? unsure(e) : e.app === filter)) && (!q || `${e.name} ${e.email} ${placeText(e)} ${deviceText(e)}`.toLowerCase().includes(q)));
  const days = Array.from(new Set(shown.map((e) => dayOf(e.at))));
  const filters: [string, string, number][] = [["all", "All", rows?.length ?? 0], ...apps.map((a) => [a, miniAppById(a).name, (rows ?? []).filter((r) => r.app === a).length] as [string, string, number]), ["unsure", "Unsure match", (rows ?? []).filter(unsure).length], ["mismatch", "Face mismatch", (rows ?? []).filter(blocked).length], ["ip", "IP area only", (rows ?? []).filter((r) => r.locSource === "ip").length]];
  return <PageShell title="Access log" eyebrow="User Access · super admins" appId="users" back backTo="/users">
    <p className="portal-lead users-lead">Every photo check: who opened which mini app, when and where. Checks whose face did not match are flagged and opened nothing; close-but-unsure faces are let in and flagged &ldquo;Unsure match&rdquo;. Photos are deleted automatically after 90 days.</p>
    <div className="users-toolbar">
      <label className="users-search"><Search size={18} aria-hidden="true" /><span className="users-sr">Search</span><input type="search" placeholder="Search name, place or device" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    </div>
    <div className="users-filters" role="group" aria-label="Filter log">
      {filters.map(([id, label, n]) => <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? "users-filter is-active" : "users-filter"} onClick={() => setFilter(id)}>{label}<span>{n}</span></button>)}
    </div>
    {error ? <div className="users-state is-error" role="alert"><TriangleAlert size={22} aria-hidden="true" /><p>{error}</p><button type="button" className="users-btn" onClick={() => setAttempt((n) => n + 1)}><RefreshCw size={16} aria-hidden="true" />Try again</button></div>
      : rows == null ? <div className="users-state" role="status"><span className="users-spinner" aria-hidden="true" /><p>Loading the log…</p></div>
      : shown.length === 0 ? <div className="users-state"><p>{rows.length ? "No checks match." : "No photo checks yet."}</p></div>
      : days.map((day) => <section key={day} className="pc-day"><h2>{day}</h2>
        <ul className="pc-log">{shown.filter((e) => dayOf(e.at) === day).map((e, i) => <li key={`${e.app}/${e.id}`} style={{ "--i": Math.min(i, 12) } as CSSProperties}>
          <Link to={`/users/access-log/${e.app}/${encodeURIComponent(e.id)}`} className={`pc-logrow${blocked(e) ? " is-blocked" : unsure(e) ? " is-unsure" : ""}`}>
            <Thumb e={e} />
            <span className="pc-who"><strong>{e.name}</strong><small>{e.email}</small></span>
            <span className="pc-when"><Calendar size={14} aria-hidden="true" />{when(e.at)}</span>
            <Place e={e} />
            <span className="pc-dev"><DeviceIcon e={e} />{deviceText(e)}</span>
            <FaceTag e={e} />
            <AppChip app={e.app} />
            <ChevronRight size={18} className="pc-go" aria-hidden="true" />
          </Link></li>)}</ul></section>)}
    <p className="pc-retain"><Trash2 size={14} aria-hidden="true" />Photos and their log lines are removed automatically 90 days after they are taken.</p>
  </PageShell>;
}

function EntryMap({ e }: { e: AccessLogRow }) {
  const box = useRef<HTMLDivElement>(null);
  const ip = e.locSource === "ip";
  const lat = ip ? e.ipArea?.lat : e.geo?.lat, lon = ip ? e.ipArea?.lon : e.geo?.lon;
  useEffect(() => {
    if (!box.current || lat == null || lon == null) return;
    let cancelled = false, map: MlMap | null = null;
    // The CSS must also be loaded on demand (never a static import): in the main stylesheet it would sit before the Wells map's own CSS and break the cluster marker positions.
    void Promise.all([loadMaplibre(), import("maplibre-gl/dist/maplibre-gl.css")]).then(([maplibregl]) => {
      if (cancelled || !box.current) return;
      const dark = document.querySelector(".portal-root")?.getAttribute("data-theme") === "dark";
      const made = new maplibregl.Map({ container: box.current, center: [lon, lat], zoom: ip ? 8.6 : 15, attributionControl: false, interactive: false,
        style: { version: 8, sources: { b: { type: "raster", tiles: [dark ? SAT : STREET], tileSize: 256, maxzoom: 18 } }, layers: [{ id: "b", type: "raster", source: "b" }] } });
      map = made;
      made.on("load", () => {
        const r = ip ? 25000 : Math.max(15, e.geo?.accuracyM ?? 30);
        const ring = { type: "Feature" as const, properties: {}, geometry: { type: "Polygon" as const, coordinates: [Array.from({ length: 65 }, (_, i) => { const a = (i / 64) * 2 * Math.PI; return [lon + (r * Math.cos(a)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (r * Math.sin(a)) / 111320]; })] } };
        made.addSource("acc", { type: "geojson", data: ring });
        made.addLayer({ id: "accf", type: "fill", source: "acc", paint: { "fill-color": ip ? "#f5b942" : "#17b8a8", "fill-opacity": 0.22 } });
        made.addLayer({ id: "accl", type: "line", source: "acc", paint: { "line-color": ip ? "#f5b942" : "#17b8a8", "line-width": 2, ...(ip ? { "line-dasharray": [2, 2] } : {}) } });
      });
    }, () => undefined);
    return () => { cancelled = true; map?.remove(); };
  }, [ip, lat, lon, e.geo?.accuracyM]);
  if (lat == null || lon == null) return <div className="pc-map pc-map-none"><span className="pc-map-tag">No location for this check</span></div>;
  return <div className="pc-map"><div ref={box} className="pc-map-in" /><span className={`pc-pin${ip ? " is-ip" : ""}`}><i /></span><span className="pc-map-tag">{ip ? "Approximate (from IP)" : `Browser location ±${e.geo?.accuracyM ?? "?"} m`}</span></div>;
}

/** `/users/access-log/:app/:id`: the large photo, a small map, and the facts. Its own page with Back, no modal. */
export function AccessLogEntry() {
  const { app = "", id = "" } = useParams();
  const [data, setData] = useState<Awaited<ReturnType<typeof getAccessEntry>> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    getAccessEntry(app as MiniAppId, id).then((result) => { if (active) setData(result); }, (cause: unknown) => { if (active) setError(messageOf(cause, "That entry could not be loaded.")); });
    return () => { active = false; };
  }, [app, id]);
  const e = data?.entry;
  return <PageShell title="Access entry" eyebrow={e ? `Access log · ${e.name}` : "Access log"} appId="users" back backTo="/users/access-log">
    {error ? <div className="users-state is-error" role="alert"><TriangleAlert size={22} aria-hidden="true" /><p>{error}</p><Link className="users-btn" to="/users/access-log">Back to the log</Link></div>
      : !e ? <div className="users-state" role="status"><span className="users-spinner" aria-hidden="true" /><p>Loading the entry…</p></div>
      : <div className="pc-entry">
        <figure className="pc-big">{data.photo ? <img src={data.photo} alt={e.name} /> : <span className="pc-map-tag">The photo was deleted.</span>}<figcaption><Trash2 size={14} aria-hidden="true" />Deleted automatically on {fmt(e.expiresAt, { month: "short", day: "numeric", year: "numeric" })}</figcaption></figure>
        <div className="pc-entry-side">
          <div className="pc-who-card"><span className="pc-whoicon"><User size={18} aria-hidden="true" /></span><div><strong>{e.name}</strong><small>{e.email}</small></div>{blocked(e) ? <span className="user-badge is-danger">Blocked</span> : unsure(e) ? <span className="user-badge is-warn">Allowed · unsure match</span> : <span className="user-badge is-ok">Allowed</span>}</div>
          <EntryMap e={e} />
          <dl className="pc-facts">
            {e.face && <div><dt>Face match</dt><dd><FaceTag e={e} /><small>{e.face.result === "enrolled" ? "First check: this photo became their reference face." : `Distance ${e.face.distance?.toFixed(3) ?? "?"} (${e.face.threshold ?? "?"} or less matches${e.face.result === "unsure" || e.face.unsureMax ? `; up to ${e.face.unsureMax ?? 0.55} is let in as unsure` : ""}).${blocked(e) ? " Wells did not open." : unsure(e) ? " Let in, but flagged for review. The reference face was not changed." : ""}`}</small></dd></div>}
            <div><dt>Mini app</dt><dd><AppChip app={e.app} /></dd></div>
            <div><dt>When</dt><dd>{when(e.at)}</dd></div>
            <div><dt>Location</dt><dd><Place e={e} /><small>{e.locSource === "ip" ? "Location was blocked, so this is the approximate area of the network address." : `Browser location, accurate to ±${e.geo?.accuracyM ?? "?"} m.`}</small></dd></div>
            <div><dt>Device</dt><dd>{[e.device?.kind, e.device?.browser, e.device?.os].filter(Boolean).join(" · ") || "Unknown"}{e.viaQr && <small>Taken on their phone with the code from a computer.</small>}</dd></div>
            <div><dt>Network address</dt><dd>{e.ip || "Unknown"}</dd></div>
            <div><dt>Check</dt><dd><span><ShieldCheck size={15} aria-hidden="true" /> {e.frequency ? FREQUENCY_TEXT[e.frequency].replace(/^./, (c) => c.toUpperCase()) : "Photo check"}{data.consentAt ? ` · consent agreed ${fmt(data.consentAt, { month: "short", day: "numeric", year: "numeric" })}` : ""}</span></dd></div>
          </dl>
        </div>
      </div>}
  </PageShell>;
}
