import { useEffect, useMemo, useState, type CSSProperties, type PointerEvent as RPointerEvent } from "react";
import { Activity, BarChart3, CalendarClock, CheckCircle2, Droplet, FileText, Flame, Info, Layers, MapPin, ShieldAlert, Waves, Zap } from "lucide-react";
import { COLORS, LEG_COLORS, cumulative, dailyRate, dateLabel, fromFirst, gaps, gor, hasVolume, legLabel, matchLabel, monthLabel, num, points, shortMonth, statusText, timeline, titleCase, trend, uptime, waterCut, type Kind, type Leg, type Point, type WellAer } from "./model";
import "./aer.css";

type Mode = "volume" | "rate" | "cum";
const css = (vars: Record<string, string | number>) => vars as CSSProperties;

function useNarrow() {
  const q = "(max-width: 760px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(q).matches);
  useEffect(() => { const m = window.matchMedia?.(q); if (!m) return; const on = () => setNarrow(m.matches); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, []);
  return narrow;
}

/** AER tab on a well page: production, status, licence, legs, frac and casing from public AER/Petrinex data. */
export default function AerTab({ aer }: { aer: WellAer }) {
  const narrow = useNarrow();
  const prodLegs = useMemo(() => (aer.legs || []).filter((l) => l.prod && l.series), [aer.legs]);
  const [legUwi, setLegUwi] = useState("");
  const leg = prodLegs.find((l) => l.uwi === legUwi);
  const total = useMemo(() => fromFirst(points(aer)), [aer]);
  const last = [...total].reverse().find(hasVolume) || total.at(-1);
  const hasProd = total.length > 0;
  return <div className="wa">
    <div className="wa-banner"><span className="wa-src"><i>AER</i>AER &amp; Petrinex data</span>
      {aer.prodThrough && <span>{aer.noProduction ? "Volumes checked through" : "Production through"} <b>{monthLabel(aer.prodThrough)}</b></span>}
      {aer.builtAt && <span>Updated <b>{dateLabel(aer.builtAt)}</b> · monthly</span>}
      <span className="wa-pill">Matched by {matchLabel(aer.match)} · {aer.uwis?.length || 1} UWI{(aer.uwis?.length || 1) > 1 ? "s" : ""}</span></div>
    {hasProd && last ? <Kpis aer={aer} pts={total} last={last} /> : <Kpis aer={aer} pts={[]} last={null} />}
    <div className="wa-grid2">
      <div className="wa-stack">
        {aer.noProduction ? <NoProductionCard aer={aer} /> : hasProd && <ProductionCard aer={aer} legs={prodLegs} leg={leg} setLeg={setLegUwi} narrow={narrow} />}
        {aer.inj?.vol && <InjectionCard aer={aer} narrow={narrow} />}
      </div>
      <div className="wa-stack"><LicenceCard aer={aer} /><FactsCard aer={aer} /></div>
    </div>
    <TimelineCard aer={aer} />
    {(aer.legs?.length || 0) > 1 && <LegsCard aer={aer} selected={legUwi} onPick={setLegUwi} />}
    <div className="wa-grid2b">{aer.frac?.length ? <FracCard aer={aer} /> : null}<CasingCard aer={aer} /></div>
    <p className="wa-foot"><Info size={14} aria-hidden="true" /><span>Source: Petrinex public volumetrics (monthly, as reported by the operator), AER licence list, ST37, ST49, frac disclosure and casing-failure files. Volumes are metric (m³; gas in e³m³ = 1,000 m³). Months with no volumes are shown as shut-in. Reference only.</span></p>
  </div>;
}

function Ic({ c, children }: { c: string; children: React.ReactNode }) { return <span className="wa-ic" style={css({ "--c": c })}>{children}</span>; }

function Spark({ values, c }: { values: (number | null)[]; c: string }) {
  const v = values.map((x) => x || 0); const mx = Math.max(...v, 1); const w = 220, h = 30;
  if (v.length < 2) return null;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 3 - (x / mx) * (h - 8)).toFixed(1)}`);
  const id = `sp${c.slice(1)}`;
  return <svg className="wa-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".45" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
    <path d={`M${pts.join("L")}L${w},${h}L0,${h}Z`} fill={`url(#${id})`} /><path d={`M${pts.join("L")}`} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" /></svg>;
}

function Kpis({ aer, pts, last }: { aer: WellAer; pts: Point[]; last: Point | null }) {
  const recent = pts.slice(-24);
  const up = last ? uptime(last) : null; const tOil = trend(pts, "oil");
  const status = statusText(aer.well);
  return <div className="wa-kpis">
    <div className="wa-kpi" style={css({ "--c": COLORS.oil })}><small><Ic c={COLORS.oil}><Zap size={14} /></Ic>Status</small>
      <b className="wa-status"><span className="wa-dot" />{status.charAt(0).toUpperCase() + status.slice(1)}</b>
      <span className="wa-sub">{aer.well?.statusDate ? `since ${dateLabel(aer.well.statusDate)} · AER status` : "AER status"}</span>
      {last && up != null && <span className="wa-sub wa-sub2">Up {num(up)}% in {monthLabel(last.m)} ({num(last.hrs)} h)</span>}</div>
    {aer.noProduction ? <div className="wa-kpi wa-kpi-wide" style={css({ "--c": COLORS.hrs })}><small><Ic c={COLORS.hrs}><Activity size={14} /></Ic>Production</small><b>No production reported yet</b><span className="wa-sub">AER and Petrinex have no volumes for this well since {aer.m0 ? monthLabel(aer.m0) : "Jan 2022"}.</span></div>
    : last ? <>
      <div className="wa-kpi" style={css({ "--c": COLORS.oil })}><small><Ic c={COLORS.oil}><Droplet size={14} /></Ic>Oil · {monthLabel(last.m)}</small><b>{num(last.oil)}<em>m³</em></b>
        <span className="wa-sub">{num(dailyRate(last.oil, last.m), 1)} m³/d{tOil != null && <> · <span className={tOil < 0 ? "wa-down" : "wa-up"}>{tOil < 0 ? "▼" : "▲"} {num(Math.abs(tOil))}%</span> vs prior 3 mo</>}</span><Spark values={recent.map((p) => p.oil)} c={COLORS.oil} /></div>
      <div className="wa-kpi" style={css({ "--c": COLORS.gas })}><small><Ic c={COLORS.gas}><Flame size={14} /></Ic>Gas · {monthLabel(last.m)}</small><b>{num(last.gas, 1)}<em>e³m³</em></b>
        <span className="wa-sub">{gor(last) != null ? `GOR ${num(gor(last))} m³/m³` : "No oil, so no GOR"}</span><Spark values={recent.map((p) => p.gas)} c={COLORS.gas} /></div>
      <div className="wa-kpi" style={css({ "--c": COLORS.water })}><small><Ic c={COLORS.water}><Waves size={14} /></Ic>Water · {monthLabel(last.m)}</small><b>{num(last.water)}<em>m³</em></b>
        <span className="wa-sub">Water cut <b>{num(waterCut(last))}%</b> of liquids</span><Spark values={recent.map((p) => p.water)} c={COLORS.water} /></div>
    </> : <div className="wa-kpi wa-kpi-wide" style={css({ "--c": COLORS.inj })}><small><Ic c={COLORS.inj}><Activity size={14} /></Ic>Injection</small><b>{num(aer.tot?.inj)}<em>m³ injected</em></b><span className="wa-sub">No production volumes reported for this well. It reports injection.</span></div>}
  </div>;
}

function NoProductionCard({ aer }: { aer: WellAer }) {
  return <section className="wa-card" aria-label="Production"><div className="wa-hd"><h2><Ic c={COLORS.hrs}><BarChart3 size={17} /></Ic>Production</h2></div>
    <div className="wa-empty"><b>No production reported yet</b>
      <span className="wa-hint">AER and Petrinex show no oil, gas, water or injection volumes for this well from {aer.m0 ? monthLabel(aer.m0) : "Jan 2022"} to {aer.prodThrough ? monthLabel(aer.prodThrough) : "now"}. That is normal for a new well that is not on production yet, or one that is suspended, abandoned or dry. The licence, status, drilling and other AER details are below. We check again every month.</span></div></section>;
}

function ProductionCard({ aer, legs, leg, setLeg, narrow }: { aer: WellAer; legs: Leg[]; leg?: Leg; setLeg: (u: string) => void; narrow: boolean }) {
  const [mode, setMode] = useState<Mode>("volume");
  const [range, setRange] = useState<"all" | "24">("all");
  const [show, setShow] = useState<Record<Kind | "hrs", boolean>>({ oil: true, water: true, gas: true, hrs: false });
  const all = useMemo(() => (leg ? points(aer, leg) : fromFirst(points(aer))), [aer, leg]);
  const pts = range === "24" ? all.slice(-24) : all;
  const lastIdx = Math.max(0, pts.map(hasVolume).lastIndexOf(true));
  const [hover, setHover] = useState<number | null>(null);
  const hi = hover != null && hover < pts.length ? hover : lastIdx;
  const p = pts[hi];
  const t = aer.tot || {};
  return <section className="wa-card" aria-label="Monthly production">
    <div className="wa-hd"><h2><Ic c={COLORS.oil}><BarChart3 size={17} /></Ic>Monthly production</h2>
      <div className="wa-seg" role="group" aria-label="Chart values">{([["volume", "Volume"], ["rate", "Daily rate"], ["cum", "Cumulative"]] as [Mode, string][]).map(([k, label]) => <button key={k} type="button" className={mode === k ? "on" : ""} aria-pressed={mode === k} onClick={() => setMode(k)}>{label}</button>)}</div></div>
    {legs.length > 1 && <div className="wa-legpick" role="group" aria-label="Which leg">
      <button type="button" className={!leg ? "on" : ""} aria-pressed={!leg} onClick={() => setLeg("")}>All legs (total)</button>
      {legs.map((l) => { const i = (aer.legs || []).findIndex((x) => x.uwi === l.uwi); return <button key={l.uwi} type="button" className={leg?.uwi === l.uwi ? "on" : ""} aria-pressed={leg?.uwi === l.uwi} style={css({ "--c": LEG_COLORS[i % LEG_COLORS.length] })} onClick={() => setLeg(l.uwi)}><i />Leg {legLabel(l.uwi)}</button>; })}</div>}
    <div className="wa-legend">
      {([["oil", "Oil m³", COLORS.oil], ["water", "Water m³", COLORS.water], ["gas", "Gas e³m³", COLORS.gas], ["hrs", "Hours on", COLORS.hrs]] as [Kind | "hrs", string, string][]).map(([k, label, c]) =>
        <button key={k} type="button" className={show[k] ? "" : "off"} aria-pressed={show[k]} style={css({ "--c": c })} onClick={() => setShow({ ...show, [k]: !show[k] })}><i />{label}</button>)}
      <span className="wa-range" role="group" aria-label="Time range"><button type="button" className={range === "all" ? "on" : ""} onClick={() => setRange("all")}>All</button><button type="button" className={range === "24" ? "on" : ""} onClick={() => setRange("24")}>24 mo</button></span>
    </div>
    <Chart pts={pts} mode={mode} show={show} narrow={narrow} hi={hi} onHover={setHover} />
    {p && <div className="wa-readout" aria-live="polite"><b>{monthLabel(p.m)}{p.hrs != null ? ` · ${num(p.hrs)} h on` : ""}</b>
      <span><i style={{ background: COLORS.oil }} />Oil {num(p.oil, 1)} m³ · {num(dailyRate(p.oil, p.m), 1)} m³/d</span>
      <span><i style={{ background: COLORS.gas }} />Gas {num(p.gas, 1)} e³m³</span>
      <span><i style={{ background: COLORS.water }} />Water {num(p.water, 1)} m³ · cut {num(waterCut(p))}%</span>
      {!hasVolume(p) && <span className="wa-down">No volumes reported this month</span>}</div>}
    <p className="wa-hint">{leg ? `Leg ${legLabel(leg.uwi)} only. ` : ""}{num(t.months)} months reported{t.first ? `, ${monthLabel(t.first)} – ${monthLabel(t.last || t.first)}` : ""}. Cumulative since {aer.m0 ? monthLabel(aer.m0) : "the first month"}: <b className="wa-oiltxt">{num(t.oil)} m³ oil</b> · {num(t.gas)} e³m³ gas · {num(t.water)} m³ water.</p>
  </section>;
}

function niceMax(v: number) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }

function Chart({ pts, mode, show, narrow, hi, onHover }: { pts: Point[]; mode: Mode; show: Record<Kind | "hrs", boolean>; narrow: boolean; hi: number; onHover: (i: number | null) => void }) {
  const W = narrow ? 360 : 760, H = narrow ? 260 : 360, pl = 46, pr = 46, pt = 18, pb = 30, iw = W - pl - pr, ih = H - pt - pb;
  const val = (k: Kind) => (mode === "cum" ? cumulative(pts, k) : pts.map((p) => (mode === "rate" ? dailyRate(p[k], p.m) : p[k]) ?? null));
  const oil = val("oil"), water = val("water"), gas = val("gas");
  const mxL = niceMax(Math.max(1, ...(show.oil ? oil : []).map((x) => x || 0), ...(show.water ? water : []).map((x) => x || 0)) * 1.08);
  const mxG = niceMax(Math.max(1, ...gas.map((x) => x || 0)) * 1.08);
  const n = Math.max(pts.length, 1), bw = iw / n, x = (i: number) => pl + i * bw + bw / 2;
  const yl = (v: number) => pt + ih - (v / mxL) * ih, yg = (v: number) => pt + ih - (v / mxG) * ih, yh = (v: number) => pt + ih - (v / 744) * ih;
  const line = (a: (number | null)[], y: (v: number) => number) => { let d = "", pen = false; a.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; };
  const unitL = mode === "rate" ? "m³/d" : "m³", unitG = mode === "rate" ? "e³m³/d" : "e³m³";
  const step = Math.max(1, Math.ceil(n / (narrow ? 5 : 11)));
  const gp = gaps(pts, 1);
  const pk = oil.reduce<number>((b, v, i) => ((v || 0) > (oil[b] || 0) ? i : b), 0);
  const move = (e: RPointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; const i = Math.floor((px - pl) / bw); if (i >= 0 && i < n) onHover(i); };
  return <div className="wa-chart"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monthly oil, water and gas" onPointerMove={move} onPointerDown={move}>
    <defs><linearGradient id="waBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4ff5d2" /><stop offset="1" stopColor="#0e9f86" /></linearGradient>
      <pattern id="waHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="rgba(255,122,89,.07)" /><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,122,89,.35)" strokeWidth="2" /></pattern></defs>
    {[0, 1, 2, 3, 4].map((k) => <g key={k}><line x1={pl} x2={W - pr} y1={yl((mxL * k) / 4)} y2={yl((mxL * k) / 4)} className="wa-grid" />
      <text x={pl - 7} y={yl((mxL * k) / 4) + 4} textAnchor="end" className="wa-axis">{num((mxL * k) / 4, mxL < 10 ? 1 : 0)}</text>
      {show.gas && <text x={W - pr + 7} y={yl((mxL * k) / 4) + 4} className="wa-axis wa-axisg">{num((mxG * k) / 4, mxG < 10 ? 1 : 0)}</text>}</g>)}
    <text x={pl - 7} y={pt - 6} textAnchor="end" className="wa-axis">{unitL}</text>{show.gas && <text x={W - pr + 7} y={pt - 6} className="wa-axis wa-axisg">{unitG}</text>}
    {mode !== "cum" && gp.map((g) => <g key={g.from}><rect x={pl + g.from * bw} y={pt} width={(g.to - g.from + 1) * bw} height={ih} fill="url(#waHatch)" rx="3" />
      {(g.to - g.from + 1) * bw > 70 && <text x={pl + ((g.from + g.to + 1) / 2) * bw} y={pt + ih / 2} textAnchor="middle" className="wa-gaptxt">Shut in · no volumes</text>}</g>)}
    {show.oil && (mode === "cum" ? <path d={line(oil, yl)} fill="none" stroke={COLORS.oil} strokeWidth="3" /> : oil.map((v, i) => (v ? <rect key={i} x={x(i) - bw * 0.34} y={yl(v)} width={Math.max(1, bw * 0.68)} height={pt + ih - yl(v)} rx={narrow ? 1 : 2.5} fill="url(#waBar)" /> : null)))}
    {show.water && <path d={line(water, yl)} fill="none" stroke={COLORS.water} strokeWidth="2.4" strokeLinejoin="round" />}
    {show.gas && <path d={line(gas, yg)} fill="none" stroke={COLORS.gas} strokeWidth="2.4" strokeLinejoin="round" />}
    {show.hrs && mode !== "cum" && <path d={line(pts.map((p) => p.hrs), yh)} fill="none" stroke={COLORS.hrs} strokeWidth="1.8" strokeDasharray="4 4" />}
    {show.oil && mode === "volume" && oil[pk] ? <g><circle cx={x(pk)} cy={yl(oil[pk] || 0)} r="4.5" fill="#fff" stroke={COLORS.oil} strokeWidth="2.5" />
      <text x={x(pk) > W * 0.6 ? x(pk) - 10 : x(pk) + 10} textAnchor={x(pk) > W * 0.6 ? "end" : "start"} y={yl(oil[pk] || 0) - 9} className="wa-peak">Peak {num(oil[pk])} m³ · {monthLabel(pts[pk].m)}</text></g> : null}
    {pts[hi] && <g><line x1={x(hi)} x2={x(hi)} y1={pt} y2={pt + ih} className="wa-cursor" />
      {show.water && water[hi] != null && <circle cx={x(hi)} cy={yl(water[hi] || 0)} r="4" fill={COLORS.water} className="wa-mk" />}
      {show.gas && gas[hi] != null && <circle cx={x(hi)} cy={yg(gas[hi] || 0)} r="4" fill={COLORS.gas} className="wa-mk" />}</g>}
    {pts.map((p, i) => (i % step === 0 ? <text key={p.m} x={x(i)} y={H - 9} textAnchor="middle" className="wa-axis">{shortMonth(p.m)}</text> : null))}
  </svg></div>;
}

function InjectionCard({ aer, narrow }: { aer: WellAer; narrow: boolean }) {
  const vol = aer.inj?.vol || []; const first = vol.findIndex((v) => v); if (first < 0) return null;
  const pts = vol.slice(first); const months = points({ ...aer, prod: { oil: vol } }).slice(first).map((p) => p.m);
  const W = narrow ? 360 : 760, H = 150, pl = 46, pr = 12, pt = 12, pb = 24, iw = W - pl - pr, ih = H - pt - pb; const mx = niceMax(Math.max(1, ...pts.map((v) => v || 0)) * 1.05);
  const bw = iw / pts.length; const step = Math.max(1, Math.ceil(pts.length / (narrow ? 5 : 11)));
  return <section className="wa-card" aria-label="Injection"><div className="wa-hd"><h2><Ic c={COLORS.inj}><Activity size={17} /></Ic>Injection</h2><span className="wa-hint">{num(aer.tot?.inj)} m³ injected since {monthLabel(months[0])}</span></div>
    <div className="wa-chart"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monthly injected volume">
      {[0, 1, 2].map((k) => <g key={k}><line x1={pl} x2={W - pr} y1={pt + ih - (ih * k) / 2} y2={pt + ih - (ih * k) / 2} className="wa-grid" /><text x={pl - 7} y={pt + ih - (ih * k) / 2 + 4} textAnchor="end" className="wa-axis">{num((mx * k) / 2)}</text></g>)}
      {pts.map((v, i) => (v ? <rect key={i} x={pl + i * bw + bw * 0.16} y={pt + ih - (v / mx) * ih} width={Math.max(1, bw * 0.68)} height={(v / mx) * ih} rx="2" fill={COLORS.inj} opacity=".85" /> : null))}
      {months.map((m, i) => (i % step === 0 ? <text key={m} x={pl + i * bw + bw / 2} y={H - 6} textAnchor="middle" className="wa-axis">{shortMonth(m)}</text> : null))}
    </svg></div></section>;
}

function LicenceCard({ aer }: { aer: WellAer }) {
  const l = aer.lic || {}, w = aer.well || {};
  return <section className="wa-card"><div className="wa-hd"><h2><Ic c="#a78bfa"><FileText size={17} /></Ic>AER licence</h2></div>
    <div className="wa-lic"><div><small>Licence</small><span className="wa-licno">{aer.licence}</span></div>{l.status && <span className="wa-stamp">{titleCase(l.status)}</span>}</div>
    <dl className="wa-kv">
      <dt>Issued</dt><dd>{dateLabel(l.issued)}</dd>
      {l.licensee && <><dt>Licensee (AER)</dt><dd>{titleCase(l.licensee)}</dd></>}
      {l.class && <><dt>Class</dt><dd>{titleCase(l.class)}</dd></>}
      {l.type && <><dt>Type</dt><dd>{titleCase(l.type)}</dd></>}
      {l.substance && <><dt>Substance</dt><dd>{titleCase(l.substance)}</dd></>}
      {l.termFm && <><dt>Target</dt><dd>{titleCase(l.termFm)}</dd></>}
      {l.projTd != null && <><dt>Projected TD</dt><dd>{num(l.projTd)} m{w.td ? <span className="wa-hint"> · drilled {num(w.td)} m</span> : null}</dd></>}
      {l.surface && <><dt>Surface</dt><dd className="wa-mono">{l.surface}</dd></>}
    </dl></section>;
}

function FactsCard({ aer }: { aer: WellAer }) {
  const w = aer.well || {};
  const rows: [string, string | undefined][] = [["Field", titleCase(w.field)], ["Pool", w.pool ? titleCase(w.pool) : undefined], ["Scheme", w.scheme], ["Facility", w.fac ? titleCase(w.fac) : undefined], ["Main UWI", w.uwi], ["KB elevation", w.kb != null ? `${num(w.kb, 1)} m` : undefined], ["Max TVD", w.tvd != null ? `${num(w.tvd)} m` : undefined]];
  return <section className="wa-card"><div className="wa-hd"><h2><Ic c="#5cb3ff"><MapPin size={17} /></Ic>Key facts</h2></div>
    <dl className="wa-kv">{rows.filter(([, v]) => v).map(([k, v]) => <div className="wa-kvrow" key={k}><dt>{k}</dt><dd className={k === "Main UWI" ? "wa-mono" : ""}>{v}</dd></div>)}</dl></section>;
}

function TimelineCard({ aer }: { aer: WellAer }) {
  const ev = timeline(aer); if (!ev.length) return null;
  const when = (e: (typeof ev)[number]) => (e.month ? monthLabel(e.date.slice(0, 7)) : dateLabel(e.date));
  return <section className="wa-card"><div className="wa-hd"><h2><Ic c="#f5b942"><CalendarClock size={17} /></Ic>Well timeline</h2><span className="wa-hint">From AER licence, ST49, ST37 and Petrinex dates</span></div>
    <ol className="wa-tl">{ev.map((e, i) => <li key={`${e.date}${e.title}`} className={e.gap ? "gap" : ""} style={css({ "--c": e.color, "--n": (ev[i + 1] || e).color })}><i>{i + 1}</i><b>{e.title}</b><small>{when(e)}</small>{e.sub && <small>{e.sub}</small>}</li>)}</ol></section>;
}

function LegsCard({ aer, selected, onPick }: { aer: WellAer; selected: string; onPick: (u: string) => void }) {
  const legs = aer.legs || []; const prodCount = legs.filter((l) => l.prod).length;
  const withBh = legs.map((l, i) => ({ l, i })).filter(({ l }) => l.bh);
  const lat0 = withBh.reduce((s, { l }) => s + (l.bh?.lat || 0), 0) / Math.max(1, withBh.length), lon0 = withBh.reduce((s, { l }) => s + (l.bh?.lon || 0), 0) / Math.max(1, withBh.length);
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320, ky = 110570;
  const P = withBh.map(({ l, i }) => ({ l, i, e: ((l.bh?.lon || 0) - lon0) * kx, n: ((l.bh?.lat || 0) - lat0) * ky }));
  const sh = aer.lic?.lat != null && aer.lic?.lon != null ? { e: (aer.lic.lon - lon0) * kx, n: (aer.lic.lat - lat0) * ky } : null;
  const ext = Math.max(60, ...P.map((p) => Math.max(Math.abs(p.e), Math.abs(p.n))), ...(sh ? [Math.abs(sh.e), Math.abs(sh.n)] : [])) * 1.15;
  const S = 240, px = (e: number) => S / 2 + (e / ext) * (S / 2), py = (n: number) => S / 2 - (n / ext) * (S / 2);
  return <section className="wa-card"><div className="wa-hd"><h2><Ic c="#f472b6"><Layers size={17} /></Ic>{legs.length} legs on this licence</h2><span className="wa-hint">{prodCount > 1 ? "AER reports production on more than one leg; pick a leg to chart it" : "AER reports production on the main leg"}</span></div>
    <div className="wa-legsgrid">
      {P.length > 0 && <svg className="wa-bhmap" viewBox={`0 0 ${S} ${S}`} role="img" aria-label="Bottom-hole locations of each leg">
        <rect width={S} height={S} rx="18" className="wa-bhbg" />
        {[1, 2, 3].map((k) => <g key={k}><line x1={(k * S) / 4} x2={(k * S) / 4} y1="10" y2={S - 10} className="wa-grid" /><line y1={(k * S) / 4} y2={(k * S) / 4} x1="10" x2={S - 10} className="wa-grid" /></g>)}
        {sh && P.map((p) => <path key={`l${p.l.uwi}`} d={`M${px(sh.e)},${py(sh.n)}L${px(p.e)},${py(p.n)}`} stroke={LEG_COLORS[p.i % 8]} strokeWidth={p.l.prod ? 3 : 2} strokeDasharray={p.l.prod ? undefined : "5 4"} fill="none" strokeLinecap="round" />)}
        {P.map((p) => <circle key={p.l.uwi} cx={px(p.e)} cy={py(p.n)} r={p.l.prod ? 7 : 5} fill={LEG_COLORS[p.i % 8]} stroke="#03131d" strokeWidth="2" />)}
        {sh && <g><circle cx={px(sh.e)} cy={py(sh.n)} r="9" fill="#fff" stroke="#f5b942" strokeWidth="4" /><text x={px(sh.e) + (px(sh.e) > S * 0.7 ? -13 : 13)} textAnchor={px(sh.e) > S * 0.7 ? "end" : "start"} y={py(sh.n) + 4} className="wa-shtxt">Surface</text></g>}
        <text x={S - 14} y={S - 12} textAnchor="end" className="wa-axis">{num(ext * 2)} m across · N ↑</text>
      </svg>}
      <div className="wa-legs">{legs.map((l, i) => {
        const pick = l.prod && l.series && prodCount > 1;
        const body = <><span className="wa-legdot" /><span className="wa-mono">{l.uwi}</span><span className="wa-legm"><b>{num(l.td)}</b> m MD{l.tvd ? <span className="wa-hidem"> · TVD {num(l.tvd)}</span> : null}</span>
          <span className="wa-legst">{l.prod ? <span className="wa-tag" style={css({ "--c": COLORS.oil })}>Producing</span> : <span className="wa-noprod">{aer.noProduction ? "No production reported" : "No production reported (AER reports on main leg)"}</span>}</span></>;
        return pick ? <button type="button" key={l.uwi} className={`wa-leg prod pick${selected === l.uwi ? " on" : ""}`} aria-pressed={selected === l.uwi} style={css({ "--c": LEG_COLORS[i % 8] })} onClick={() => onPick(selected === l.uwi ? "" : l.uwi)}>{body}</button>
          : <div key={l.uwi} className={`wa-leg${l.prod ? " prod" : ""}`} style={css({ "--c": LEG_COLORS[i % 8] })}>{body}</div>;
      })}</div>
    </div></section>;
}

function FracCard({ aer }: { aer: WellAer }) {
  const list = aer.frac || [];
  return <section className="wa-card"><div className="wa-hd"><h2><Ic c="#ff7a59"><Activity size={17} /></Ic>Frac &amp; water use</h2><span className="wa-hint">AER frac disclosure</span></div>
    {list.map((f) => <div key={`${f.s}${f.e}`} className="wa-frac"><div className="wa-stat3"><div><small>Stages</small><b>{num(f.stages)}</b></div><div><small>Water</small><b>{num(f.waterM3)} <em>m³</em></b></div><div><small>Ingredients</small><b>{num(f.ingredients)}</b></div></div>
      <p className="wa-hint">Fracked {dateLabel(f.s)}{f.e && f.e !== f.s ? ` – ${dateLabel(f.e)}` : ""}{f.stages && f.waterM3 ? ` · ${num(f.waterM3 / f.stages)} m³ per stage` : ""}</p></div>)}</section>;
}

function CasingCard({ aer }: { aer: WellAer }) {
  const list = aer.casing || [];
  return <section className="wa-card"><div className="wa-hd"><h2><Ic c={list.length ? COLORS.bad : COLORS.oil}>{list.length ? <ShieldAlert size={17} /> : <CheckCircle2 size={17} />}</Ic>Casing &amp; integrity</h2><span className="wa-hint">AER casing failure list</span></div>
    {list.length ? list.map((c, i) => <div key={i} className="wa-bad"><b>{titleCase(c.type) || "Casing failure"}{c.top != null ? ` at ${num(c.top)}${c.bottom != null && c.bottom !== c.top ? `–${num(c.bottom)}` : ""} mKB` : ""}</b>
      <span className="wa-hint">Detected {dateLabel(c.detected)}{c.resolution ? ` · ${titleCase(c.resolution)}` : ""}{c.resolved ? ` ${dateLabel(c.resolved)}` : ""}{c.status ? ` · report ${c.status.toLowerCase()}` : ""}</span></div>)
      : <div className="wa-ok"><CheckCircle2 size={22} aria-hidden="true" /><div><b>No casing failures reported</b><span className="wa-hint">Checked against licence {aer.licence}</span></div></div>}</section>;
}
