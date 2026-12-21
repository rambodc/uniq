import { SkelCard } from "../../core/loaders";
import { lazy, Suspense, useMemo, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Box, Expand, Flag, Layers } from "lucide-react";
import type { WellRow } from "../data";
import { CalendarStrip, DepthGauge, Strata, fmt, shortDay } from "./charts";
import { INTERMEDIATE_COLOR, SURFACE_COLOR, type OverviewModel } from "./model";
import type { View3D } from "./Well3D";
import { useFromHere } from "../nav";
import "./overview.css";
import { rigLabel } from "../rigLabel";
import CleanSwitch from "../CleanSwitch";
import { useCleanView } from "../cleanMode";

const MapTile = lazy(() => import("./MapTile"));
const Well3D = lazy(() => import("./Well3D"));
type Well = Record<string, unknown>;
const href3d = (id: string) => `/wells/${encodeURIComponent(id)}/3d`;
const dayOf = (v: unknown) => { const m = String(v ?? "").match(/\d{4}-\d{2}-\d{2}/); return m ? m[0] : null; };
const longDay = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const duration = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a || !b) return null; const ms = Date.parse(b) - Date.parse(a); if (!Number.isFinite(ms) || ms < 0) return null;
  const h = Math.round(ms / 36e5); return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h`;
};
export const previewView = (model: OverviewModel): View3D => ({ visible: model.legs.map(() => true), exag: 1, colorBy: "legs", casing: true, progress: false });

/** First thing on the overview: who drilled it. Plain on purpose: the drilling company, and the rig as "<Company> <Number>" (e.g. "Stampede 3").
 *  The mud system sits beside it only when the well's summary actually records one. */
export function DrillingCard({ well, model }: { well: Well; model?: OverviewModel | null }) {
  const company = String(well.contractor_name || "").trim(); const rig = rigLabel(well.contractor_name, well.rig_name);
  const mud = model?.mudSystems || [];
  return <section className="wo-drill" aria-label="Drilling company"><small>Drilling company</small><b>{company || "Not recorded"}</b>{rig && <span>{rig}</span>}
    {mud.length > 0 && <span className="wo-mudsys"><small>Mud system</small><b>{mud.join(" · ")}</b></span>}</section>;
}

/** The top row on every tab: Spud → release, Total depth, Formation · field, and the map. */
export function TopRow({ id, row, well, model }: { id: string; row: WellRow | null; well: Well | null | undefined; model: OverviewModel | null }) {
  const derived = (well?.derived || {}) as Record<string, unknown>;
  const spud = dayOf(derived.spudDay) || dayOf(row?.spud) || dayOf(well?.spud_date);
  const release = dayOf(derived.releasedDay) || dayOf(row?.released) || dayOf(well?.released_date);
  const onWell = duration(well?.spud_date ? new Date(String(well.spud_date)).toISOString() : null, well?.released_date ? new Date(String(well.released_date)).toISOString() : null);
  const td = Number(well?.totalDepth) || row?.td || model?.totalDepth || null;
  const legs = model?.legs || [];
  const formation = row?.formation || String(well?.formation || ""); const field = row?.field || String(well?.fieldName || "");
  const lat = row?.lat ?? (well?.lat != null ? Number(well.lat) : null); const lon = row?.lon ?? (well?.lon != null ? Number(well.lon) : null);
  const place = String(well?.address || row?.province || "");
  return <section className="wo-toprow">
    <div className="wo-fact" style={{ "--c": SURFACE_COLOR } as CSSProperties}><div><small>Spud → Release</small><b>{spud ? longDay(spud) : "—"} → {release ? longDay(release) : "—"}</b>
      <span className="wo-sub">{onWell ? <><em>{onWell}</em> on location</> : release ? "" : "Not released yet"}{model?.reports.length ? ` · ${model.reports.length} reports` : ""}</span></div>
      {model && <div className="wo-full"><CalendarStrip model={model} /></div>}</div>
    <div className="wo-fact" style={{ "--c": INTERMEDIATE_COLOR } as CSSProperties}><div><small>Total depth</small><b>{td ? `${fmt(td)} m MD` : "—"}</b>
      {legs.length > 1 && <span className="wo-sub"><em>{legs.length} legs</em>{legs.length <= 3 ? ` · ${legs.map((l, i) => fmt(i === 0 ? l.end : l.drilled)).join(" + ")} m` : ""}</span>}
      {model?.landingTvd != null && <span className="wo-sub">TVD ≈ {fmt(model.landingTvd)} m</span>}</div>{legs.length > 0 && <DepthGauge legs={legs} />}</div>
    <div className="wo-fact" style={{ "--c": "#1ce7be" } as CSSProperties}><div><small>Formation · Field</small><b>{formation || "—"}</b><span className="wo-sub">{field ? <><em>{field}</em> field</> : ""}{place ? `${field ? " · " : ""}${place}` : ""}</span></div><Strata /></div>
    <Suspense fallback={<div className="wo-maptile" />}><MapTile id={id} lat={lat} lon={lon} legs={legs} label={place || formation || "Well"} /></Suspense>
  </section>;
}

export function Card({ title, icon: Icon, color, hint, span, children, id }: { title: string; icon: typeof Box; color: string; hint?: ReactNode; span: string; children: ReactNode; id?: string }) {
  return <section className={`wo-card ${span}`} style={{ "--c": color } as CSSProperties} id={id}><div className="wo-hd"><h2><span className="wo-ic"><Icon size={15} aria-hidden="true" /></span>{title}</h2>{hint && <span className="wo-hint">{hint}</span>}</div>{children}</section>;
}


/** Milestones in date order (stable: same-day steps keep their recorded order; undated steps go last). */
export function sortSteps<T extends { day: string | null }>(steps: T[]): T[] {
  return steps.map((s, i) => [s, i] as const).sort(([a, i], [b, j]) => (a.day && b.day ? a.day.localeCompare(b.day) || i - j : a.day ? -1 : b.day ? 1 : i - j)).map(([s]) => s);
}

/** Well story: the very first section of the overview, above the drilling company. */
export function WellStory({ model }: { model: OverviewModel | null }) {
  if (!model || model.steps.length <= 1) return null;
  const steps = sortSteps(model.steps);
  return <div className="wo-grid wo-story-top"><Card title="Well story" icon={Flag} color="#f5b942" span="wo-s12" hint="From the reports' dates and depths">
    <div className="wo-steps" style={{ "--n": steps.length } as CSSProperties}>{steps.map((s, i) => <div className="wo-step" key={`${s.label}-${i}`} style={{ "--c": s.color } as CSSProperties}><span className="wo-dotn">{i + 1}</span><b>{s.label}</b><small>{[s.detail, s.day ? shortDay(s.day) : ""].filter(Boolean).join(" · ")}</small></div>)}</div>
  </Card></div>;
}


/** Well Info: the wellbore in 3D beside the hole sections and casing. Well facts only; everything about the mud lives under Fluids. */
export default function WellboreBody({ id, model, }: { id: string; model: OverviewModel | null }) {
  const fromHere = useFromHere();
  const { mode, setMode, shown, note } = useCleanView(model);
  const view = useMemo(() => (shown ? previewView(shown) : null), [shown]);
  if (!model || !shown || !view) return <SkelCard label="Loading the overview…" cards={2} lines={4} />;
  if (!model || !shown || !view) return <SkelCard label="Loading the well…" cards={2} lines={4} />;
  const m = shown; const legs = m.legs;
  const maxMd = Math.max(1, ...legs.map((l) => l.end || 0), ...m.sections.map((s) => s.to || 0));
  return <div className="wo-grid">
    <div className="wo-s12"><CleanSwitch mode={mode} onChange={setMode} note={note} /></div>
    <Card title="Wellbore in 3D" icon={Box} color="#1ce7be" span="wo-s7" hint={m.hasSurvey ? `Built from ${m.reports.filter((r) => r.md != null).length} daily-report surveys` : "No direction data in the reports; drawn straight down"}>
      {legs.length && legs[0].path.length >= 2 ? <Link className="wo-3d wo-3d-preview" to={fromHere(href3d(id))} aria-label="Open the full 3D view"><Suspense fallback={null}><Well3D model={m} mode="preview" view={view} /></Suspense><span className="wo-expand"><Expand size={13} aria-hidden="true" /> Open 3D view</span></Link> : <p className="wx-note">No depth data in the reports yet.</p>}
      <div className="wo-legend"><span style={{ "--c": SURFACE_COLOR } as CSSProperties}><i />Surface</span><span style={{ "--c": INTERMEDIATE_COLOR } as CSSProperties}><i />Intermediate</span>
        {legs.slice(0, 8).map((l) => <span key={l.index} style={{ "--c": l.color } as CSSProperties}><i />{legs.length > 1 ? l.label : "Main hole"}</span>)}{legs.length > 8 && <span>+{legs.length - 8} legs</span>}
        {m.lateralTvd && <span style={{ "--c": "#5cb3ff" } as CSSProperties}><i />Target zone</span>}</div>
    </Card>

    <Card title="Hole sections & casing" icon={Layers} color="#a78bfa" span="wo-s5" hint={legs.length > 1 ? `Multilateral · ${legs.length} legs` : undefined}>
      {m.sections.length ? <>
        <svg className="wo-secbar" viewBox="0 0 420 16" preserveAspectRatio="none" aria-hidden="true">{m.sections.map((s, i) => { const a = ((s.from || 0) / maxMd) * 420, b = ((s.to || s.from || 0) / maxMd) * 420; const color = i === m.sections.length - 1 && !/surf|inter/i.test(s.name) ? legs[0]?.color || s.color : s.color; return <rect key={s.name} x={a} y={2} width={Math.max(1, b - a)} height={12} rx={3} fill={color} />; })}</svg>
        {legs.length > 1 && <svg className="wo-legbars" viewBox={`0 0 420 ${Math.min(legs.length, 12) * 6}`} preserveAspectRatio="none" aria-hidden="true">{legs.slice(0, 12).map((l, i) => <rect key={l.index} x={((l.start || 0) / maxMd) * 420} y={i * 6} width={Math.max(2, (((l.end || 0) - (l.start || 0)) / maxMd) * 420)} height={4} rx={2} fill={l.color} />)}</svg>}
        <div className="wo-axis"><span>0 m</span><span>{fmt(maxMd)} m MD</span></div>
        {m.sections.map((s, i) => { const shoe = m.casing[i]; const color = i === m.sections.length - 1 && !/surf|inter/i.test(s.name) ? legs[0]?.color || s.color : s.color;
          return <div className="wo-sec" key={s.name} style={{ "--c": color } as CSSProperties}><i /><b>{s.name}</b><small>{[s.bit ? `${fmt(s.bit, 1)} mm hole` : "", s.from != null && s.to != null ? `${fmt(s.from)}–${fmt(s.to)} m` : ""].filter(Boolean).join(" · ")}</small><span>{shoe && i < m.sections.length - 1 ? `${shoe.od ? `${fmt(shoe.od, 1)} mm ` : ""}csg @ ${fmt(shoe.setAt)} m` : legs.length > 1 ? `${legs.length} legs` : "Open hole"}</span></div>; })}
        {legs.length > 1 && legs.length <= 4 && legs.map((l) => <div className="wo-sec" key={l.index} style={{ "--c": l.color } as CSSProperties}><i /><b>{l.label}</b><small>{l.start != null ? `from ${fmt(l.start)} m${l.startApprox ? " (est.)" : ""}` : ""} → {fmt(l.end)} m</small><span>{l.drilled != null ? `${fmt(l.drilled)} m drilled` : ""}</span></div>)}
      </> : <p className="wx-note">No hole sections in the reports yet.</p>}
    </Card>
  </div>;
}
