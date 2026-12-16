import { BrandLoader } from "../../core/loaders";
import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { loadIndex, loadWell, type WellRow } from "../data";
import { WellsPage } from "../chrome";
import { useOverview } from "./useOverview";
import { INTERMEDIATE_COLOR, SURFACE_COLOR, mudColor } from "./model";
import { fmt, shortDay } from "./charts";
import type { Cmd3D, View3D } from "./Well3D";
import "./overview.css";
import CleanSwitch from "../CleanSwitch";
import { useCleanView } from "../cleanMode";

const Well3D = lazy(() => import("./Well3D"));

/** /wells/:wellId/3d — the full 3D wellbore on its own page (no overlay). On the Wells map the same page shows inside the
 *  right-hand well panel (`panel`): its Back returns to the panel's well page instead of leaving the map. */
export default function Well3DPage({ panel }: { panel?: { id: string; onBack: () => void } } = {}) {
  const params = useParams();
  const id = panel ? panel.id : decodeURIComponent(params.wellId || "");
  const [well, setWell] = useState<Record<string, unknown> | null | undefined>(undefined);
  const [row, setRow] = useState<WellRow | null>(null);
  useEffect(() => {
    let active = true;
    loadWell(id).then((doc) => { if (active) setWell(doc); }).catch(() => { if (active) setWell(null); });
    loadIndex().then((r) => { if (active) setRow(r.rows.find((x) => x.id === id) || null); }).catch(() => {});
    return () => { active = false; };
  }, [id]);
  const version = well ? String(well.detailSyncedAt || "") : "";
  const model = useOverview(id, well, version);
  const [hidden, setHidden] = useState<number[]>([]);
  const [exag, setExag] = useState(1);
  const [colorBy, setColorBy] = useState<"legs" | "mud">("legs");
  const [casing, setCasing] = useState(true);
  const [progress, setProgress] = useState(true);
  const [cmd, setCmd] = useState<Cmd3D>({ id: 0, kind: "reset" });
  const { mode, setMode, shown, note } = useCleanView(model);
  const view: View3D | null = useMemo(() => (shown ? { visible: shown.legs.map((l) => !hidden.includes(l.index)), exag, colorBy, casing, progress } : null), [shown, hidden, exag, colorBy, casing, progress]);
  const name = row?.name || String(well?.name || "Well");
  const back = `/wells/${encodeURIComponent(id)}/info`;
  const meta = [row?.lsd || String(well?.location || ""), row?.licence || well?.license ? `Licence ${row?.licence || well?.license}` : "", String(well?.operator_name || row?.operator || "")].filter(Boolean).join(" · ");
  const frame = (children: React.ReactNode) => panel
    ? <div className="wo-3dpanel"><button type="button" className="wo-3dback" onClick={panel.onBack}><ArrowLeft size={16} aria-hidden="true" /> Back to {name}</button>{children}</div>
    : <WellsPage title={name} eyebrow="Uniq Wells · Well · 3D view" backTo={back}>{children}</WellsPage>;
  if (well === null) return frame(<p className="portal-empty">This well&apos;s details are not loaded yet. Open its Well Info first.</p>);
  const dens = model?.reports.map((r) => r.density).filter((d): d is number => d != null) || [];
  const lo = dens.length ? Math.min(...dens) : 0, hi = dens.length ? Math.max(...dens) : 0;
  const toggle = (i: number) => setHidden((h) => (h.includes(i) ? h.filter((x) => x !== i) : [...h, i]));
  const allVisible = model ? hidden.length === 0 : false;
  const toggleAll = () => {
    if (!model) return;
    setHidden((h) => (h.length === 0 ? (shown ?? model).legs.map((l) => l.index) : []));
  };
  return frame(<>
    <p className="wx-sub">{meta}</p>
    {!model || !view ? <BrandLoader label="Loading the 3D view…" /> : <div className="wo-open3d">
      <div className="wo-stage-wrap">
        <CleanSwitch mode={mode} onChange={setMode} note={note} />
        <div className="wo-chips" role="toolbar" aria-label="3D view options">
          <span className="wo-chipgrp"><button type="button" className={colorBy === "legs" ? "on" : ""} onClick={() => setColorBy("legs")}>Sections</button><button type="button" className={colorBy === "mud" ? "on" : ""} onClick={() => setColorBy("mud")} disabled={!dens.length}>Mud weight</button></span>
          <span className="wo-chipgrp"><button type="button" className={casing ? "on" : ""} aria-pressed={casing} onClick={() => setCasing(!casing)}>Casing</button><button type="button" className={progress ? "on" : ""} aria-pressed={progress} onClick={() => setProgress(!progress)}>Progress</button></span>
          <span className="wo-chipgrp" aria-label="Vertical exaggeration">{[1, 5, 10].map((k) => <button key={k} type="button" className={exag === k ? "on" : ""} onClick={() => setExag(k)} disabled={!model.lateralTvd && k > 1} title={model.lateralTvd ? "Stretch depth below the top of the lateral zone" : "Needs lateral TVDs"}>{k}×</button>)}</span>
        </div>
        {shown && shown.legs.length > 1 && <div className="wo-chips wo-legchips" role="group" aria-label="Show or hide legs">{shown.legs.map((l) => <button key={l.index} type="button" aria-pressed={!hidden.includes(l.index)} className={`wo-legchip${hidden.includes(l.index) ? "" : " on"}`} style={{ "--c": l.color } as CSSProperties} onClick={() => toggle(l.index)}><i />{l.label}</button>)}
          <button type="button" aria-pressed={allVisible} className={`wo-legchip${allVisible ? " on" : ""}`} onClick={toggleAll}>All</button></div>}
        <div className="wo-stage">
          <Suspense fallback={<BrandLoader label="Loading 3D…" />}><Well3D model={shown ?? model} mode="full" view={view} cmd={cmd} /></Suspense>
          <div className="wo-zoom"><button type="button" aria-label="Zoom in" onClick={() => setCmd({ id: cmd.id + 1, kind: "in" })}>+</button><button type="button" aria-label="Zoom out" onClick={() => setCmd({ id: cmd.id + 1, kind: "out" })}>−</button><button type="button" aria-label="Reset view" onClick={() => setCmd({ id: cmd.id + 1, kind: "reset" })}>⟲</button></div>
          {colorBy === "mud" && dens.length > 0 && <div className="wo-mwleg"><b>Mud weight by depth</b><div className="wo-grad" style={{ background: `linear-gradient(90deg,${mudColor(lo, lo, hi)},${mudColor(lo + (hi - lo) / 3, lo, hi)},${mudColor(lo + (2 * (hi - lo)) / 3, lo, hi)},${mudColor(hi, lo, hi)})` }} /><div className="wo-ends"><span>{fmt(lo)} kg/m³</span><span>{fmt(hi)} kg/m³</span></div></div>}
          {exag > 1 && model.lateralTvd && <p className="wo-exagnote">Depth stretched {exag}× below {fmt(model.lateralTvd[0] - 5)} m TVD</p>}
          <p className="wo-hint3d">Drag to rotate · scroll or pinch to zoom · right-drag to pan</p>
        </div>
        {!model.hasSurvey && <p className="wx-note">These reports have no inclination or TVD, so the hole is drawn straight down.</p>}
        <p className="wx-note">Path built from each daily report&apos;s depth, inclination, azimuth and TVD, so it is approximate between reports. Leg start and TD depths come from the volume tracking sheet.</p>
      </div>
      <aside className="wo-side">
        <section className="wo-card" style={{ "--c": "#1ce7be" } as CSSProperties}><h2>Legs</h2>
          {(shown ?? model).legs.map((l) => <div className={`wo-legstat${hidden.includes(l.index) ? " off" : ""}`} key={l.index} style={{ "--c": l.color } as CSSProperties}>
            <div className="wo-legtitle"><i /><b>{(shown ?? model).legs.length > 1 ? l.label : "Main hole"}</b><small>{l.firstDay ? `${shortDay(l.firstDay)}${l.lastDay && l.lastDay !== l.firstDay ? ` – ${shortDay(l.lastDay)}` : ""}` : "no report at its TD"}</small></div>
            <dl><div><dt>{l.index === 0 ? "Main hole from" : "Kicks off at"}</dt><dd>{l.start != null ? `${fmt(l.start)} m${l.startApprox ? " (est.)" : ""}` : "—"}</dd></div><div><dt>TD</dt><dd>{l.end != null ? `${fmt(l.end)} m` : "—"}</dd></div>
              <div><dt>Drilled</dt><dd>{l.drilled != null ? `${fmt(l.drilled)} m` : "—"}</dd></div><div><dt>Last TVD</dt><dd>{l.lastTvd != null ? `${fmt(l.lastTvd, 1)} m` : "—"}</dd></div>
              <div><dt>Max inc</dt><dd>{l.maxInc != null ? `${fmt(l.maxInc, 1)}°` : "—"}</dd></div><div><dt>Reports</dt><dd>{l.reports.length}</dd></div></dl>
          </div>)}
        </section>
        <section className="wo-card" style={{ "--c": INTERMEDIATE_COLOR } as CSSProperties}><h2>Casing &amp; hole</h2>
          {model.casing.map((c, i) => <div className="wo-sec" key={`${c.type}-${c.setAt}`} style={{ "--c": i === 0 ? SURFACE_COLOR : INTERMEDIATE_COLOR } as CSSProperties}><i /><b>{c.type}</b><small>{c.od ? `${fmt(c.od, 1)} mm` : ""} @ {fmt(c.setAt)} m</small></div>)}
          {model.sections.map((s) => <div className="wo-sec" key={s.name} style={{ "--c": s.color } as CSSProperties}><i /><b>{s.name}</b><small>{s.bit ? `${fmt(s.bit, 1)} mm` : ""} {s.from != null && s.to != null ? `· ${fmt(s.from)}–${fmt(s.to)} m` : ""}</small></div>)}
          {model.lateralTvd && <div className="wo-sec" style={{ "--c": "#5cb3ff" } as CSSProperties}><i /><b>Target zone</b><small>{String(well?.formation || row?.formation || "")} · lateral TVD {fmt(model.lateralTvd[0])}–{fmt(model.lateralTvd[1])} m</small></div>}
          {!model.casing.length && !model.sections.length && <p className="wx-note">No casing or hole sections in the reports.</p>}
        </section>
        <section className="wo-card" style={{ "--c": "#f5b942" } as CSSProperties}><h2>Daily progress</h2><div className="wo-prog">
          {model.reports.filter((r) => r.md != null).map((r) => <div key={r.id} style={{ "--c": model.legs[r.leg]?.color || "#1ce7be" } as CSSProperties}><i>{r.n ?? ""}</i><span><b>{shortDay(r.day)}</b> <small>{r.activity}{model.legs.length > 1 ? ` · leg ${r.leg + 1}` : ""}</small></span><span>{fmt(r.md)} m {r.density != null && <small style={{ color: mudColor(r.density, lo, hi) }}>{fmt(r.density)}</small>}</span></div>)}
        </div></section>
      </aside>
    </div>}
  </>);
}
