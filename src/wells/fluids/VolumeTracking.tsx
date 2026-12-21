import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Droplets, Info, Layers, TrendingUp } from "lucide-react";
import { SkelCard } from "../../core/loaders";
import { asList, dayLabel, grouped, loadGroup, type DocMap } from "../data";
import { useKeepFrom } from "../nav";
import { Kv } from "../sections/shared";
import { buildReportLosses, type ReportLossRow } from "./volumeModel";

function fmt1(n: number) {
  return Number.isFinite(n) ? n.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—";
}

function pct(part: number, total: number) {
  if (!total || total <= 0) return "0%";
  return `${Math.round((part / total) * 100)}%`;
}

/** Crisp SVG cumulative loss curve across reports. */
function CumulativeChart({ rows }: { rows: ReportLossRow[] }) {
  if (rows.length < 2) return null;
  const maxY = Math.max(1, ...rows.map((r) => r.runningTotal));
  const W = 680, H = 160, padL = 48, padR = 16, padT = 14, padB = 26;
  const iw = W - padL - padR, ih = H - padT - padB;
  const xAt = (i: number) => padL + (rows.length === 1 ? iw / 2 : (i / (rows.length - 1)) * iw);
  const yAt = (v: number) => padT + ih - (Math.max(0, v) / maxY) * ih;
  const pts = rows.map((r, i) => `${xAt(i).toFixed(1)},${yAt(r.runningTotal).toFixed(1)}`).join(" ");
  const area = `${xAt(0).toFixed(1)},${(padT + ih).toFixed(1)} ${pts} ${xAt(rows.length - 1).toFixed(1)},${(padT + ih).toFixed(1)}`;
  const ticks = [0, 0.5, 1].map((t) => ({ v: maxY * t, y: yAt(maxY * t) }));
  const xLabels = [0, Math.floor((rows.length - 1) / 2), rows.length - 1]
    .filter((v, i, a) => a.indexOf(v) === i)
    .map((i) => ({ i, label: rows[i].n != null ? `#${rows[i].n}` : dayLabel(rows[i].date) }));

  return (
    <svg className="vt-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cumulative fluid losses over reports">
      <defs>
        <linearGradient id="vtArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f472b6" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#f472b6" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {ticks.map((t, idx) => (
        <g key={idx}>
          <line x1={padL} x2={W - padR} y1={t.y} y2={t.y} className="vt-grid" />
          <text x={padL - 8} y={t.y + 4} textAnchor="end">{fmt1(t.v)}</text>
        </g>
      ))}
      <polygon points={area} fill="url(#vtArea)" />
      <polyline points={pts} fill="none" stroke="#f472b6" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
      {rows.map((r, i) => r.total > 0 ? <circle key={r.id} cx={xAt(i)} cy={yAt(r.runningTotal)} r="3.2" fill="#f472b6" /> : null)}
      {xLabels.map((xl) => (
        <text key={xl.i} x={xAt(xl.i)} y={H - 6} textAnchor={xl.i === 0 ? "start" : xl.i === rows.length - 1 ? "end" : "middle"}>
          {xl.label}
        </text>
      ))}
    </svg>
  );
}

export default function VolumeTracking({ id, version }: { id: string; version: string }) {
  const keepFrom = useKeepFrom();
  const [pack, setPack] = useState<{ key: string; tracking: DocMap; reports: DocMap } | null>(null);
  const key = `${id}:vol:${version}`;

  useEffect(() => {
    if (!version) return;
    let active = true;
    Promise.all([
      loadGroup(id, "tracking").catch(() => ({} as DocMap)),
      loadGroup(id, "reports").catch(() => ({} as DocMap)),
    ]).then(([tracking, reports]) => {
      if (active) setPack({ key, tracking, reports });
    });
    return () => { active = false; };
  }, [id, version, key]);

  if (pack?.key !== key) return <SkelCard label="Loading volume tracking…" cards={2} lines={4} />;

  const volume = (pack.tracking.volumeTracking || {}) as Record<string, unknown>;
  const hasSheet = Object.keys(volume).length > 0;
  const rep = buildReportLosses(pack.reports);
  const hasReports = rep.rows.length > 0;

  if (!hasSheet && !hasReports) {
    return <p className="portal-empty">No volume tracking sheet or daily report losses for this well.</p>;
  }

  const totals = (volume.totals || {}) as Record<string, unknown>;
  const sheetTotal = Number(totals.too_TotalLosses);
  const legCount = Number(volume.numberOfLegs) || 0;
  const column = (k: string) => asList<number>(volume[k]);
  const sheetCols: [string, string, number][] = [
    ["Start", "hg_LegStart", 0],
    ["End", "hg_LegEnd", 0],
    ["Drilled", "hg_TotalDrilled", 0],
    ["Leg vol", "hg_LegVolume", 2],
    ["Shaker", "sl_ShakerLosses", 2],
    ["Centrifuge", "sl_CentrifugeLosses", 2],
    ["Surface", "sl_SurfaceLosses", 2],
    ["Formation", "dl_FormationLosses", 2],
    ["Total losses", "o_TotalLosses", 2],
  ];

  const sheetDiff = hasSheet && Number.isFinite(sheetTotal) && hasReports ? Math.round((rep.total - sheetTotal) * 10) / 10 : null;
  const parts = [
    { label: "Downhole", value: rep.downhole, color: "#ff7a59" },
    { label: "Centrifuges", value: rep.centrifuges, color: "#5cb3ff" },
    { label: "Shakers", value: rep.shakers, color: "#1ce7be" },
    ...(rep.hasOther ? [{ label: "Other / washout", value: rep.other, color: "#f5b942" }] : []),
  ].filter((p) => p.value > 0);
  const partSum = parts.reduce((a, p) => a + p.value, 0);

  return (
    <div className="vt-wrap">
      {hasSheet ? (
        <div className="vt-section">
          <div className="vt-sechead">
            <h2><Layers size={18} aria-hidden="true" /> Volume tracking sheet</h2>
            <span className="wx-pill on">Leg-by-leg mudman log</span>
          </div>
          <section className="wx-card">
            <h3>Well totals (m³)</h3>
            <dl className="wx-kv">
              <Kv label="Total drilled (m)" value={grouped(totals.tohg_TotalDrilled, 0)} />
              <Kv label="Leg volume" value={grouped(totals.tohg_LegVolume)} />
              <Kv label="Formation losses" value={grouped(totals.todl_FormationLosses)} />
              <Kv label="Surface losses" value={grouped(totals.tosl_SurfaceLosses)} />
              <Kv label="Total losses" value={grouped(totals.too_TotalLosses)} />
              <Kv label="Cumulative flowback" value={grouped(totals.too_CumulativeFlowback)} />
            </dl>
          </section>
          <section className="wx-card">
            <h3>Per leg (m³)</h3>
            <div className="wx-scroll">
              <table className="wx-table">
                <thead>
                  <tr><th>Leg</th>{sheetCols.map(([label]) => <th key={label}>{label}</th>)}</tr>
                </thead>
                <tbody>
                  {Array.from({ length: legCount + 1 }, (_, leg) => (
                    <tr key={leg}>
                      <td>Leg {leg}</td>
                      {sheetCols.map(([label, colKey, digits]) => <td key={label}>{grouped(column(colKey)[leg], digits)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="vt-banner">
          <Info size={16} aria-hidden="true" />
          <span>No separate leg-by-leg volume tracking sheet was logged for this well — showing cumulative losses summed from the {rep.rows.length} daily reports.</span>
        </div>
      )}

      {hasReports && (
        <div className="vt-section">
          <div className="vt-sechead">
            <h2><Droplets size={18} aria-hidden="true" /> Daily report losses (cumulative)</h2>
            <span className="wx-pill">Summed from {rep.rows.length} reports</span>
            {sheetDiff != null && (
              <span className={`wx-pill ${Math.abs(sheetDiff) < 0.5 ? "on" : "vt-pill-warn"}`}>
                {Math.abs(sheetDiff) < 0.5
                  ? "Matches tracking sheet"
                  : `Sheet ${fmt1(sheetTotal)} vs reports ${fmt1(rep.total)} m³ (${sheetDiff > 0 ? "+" : ""}${fmt1(sheetDiff)})`}
              </span>
            )}
          </div>

          <div className="vt-kpis">
            <div className="vt-kpi" style={{ "--c": "#f472b6" } as CSSProperties}>
              <small>Cumulative total</small>
              <b>{fmt1(rep.total)} <span>m³</span></b>
              <em>{rep.peak ? `Peak: ${fmt1(rep.peak.total)} m³ on ${rep.peak.n != null ? `#${rep.peak.n}` : dayLabel(rep.peak.date)}` : "No losses logged"}</em>
            </div>
            <div className="vt-kpi" style={{ "--c": "#ff7a59" } as CSSProperties}>
              <small>Downhole</small>
              <b>{fmt1(rep.downhole)} <span>m³</span></b>
              <em>{pct(rep.downhole, rep.total)} of total</em>
            </div>
            <div className="vt-kpi" style={{ "--c": "#5cb3ff" } as CSSProperties}>
              <small>Centrifuges</small>
              <b>{fmt1(rep.centrifuges)} <span>m³</span></b>
              <em>{pct(rep.centrifuges, rep.total)} of total</em>
            </div>
            <div className="vt-kpi" style={{ "--c": "#1ce7be" } as CSSProperties}>
              <small>Shakers</small>
              <b>{fmt1(rep.shakers)} <span>m³</span></b>
              <em>{pct(rep.shakers, rep.total)} of total</em>
            </div>
          </div>

          {rep.total > 0 && (
            <section className="wx-card vt-chartcard">
              <div className="vt-cardhd">
                <h3><TrendingUp size={15} aria-hidden="true" /> Cumulative loss curve</h3>
                <span className="wx-note" style={{ margin: 0 }}>Running total across {rep.rows.length} daily reports (m³)</span>
              </div>
              <CumulativeChart rows={rep.rows} />
              {partSum > 0 && (
                <div className="vt-split">
                  <div className="vt-splitbar" aria-label="Loss breakdown">
                    {parts.map((p) => (
                      <i key={p.label} style={{ width: `${(p.value / partSum) * 100}%`, background: p.color }} title={`${p.label}: ${fmt1(p.value)} m³`} />
                    ))}
                  </div>
                  <div className="vt-splitleg">
                    {parts.map((p) => (
                      <span key={p.label}><i style={{ background: p.color }} />{p.label} <b>{fmt1(p.value)} m³</b> ({pct(p.value, partSum)})</span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {rep.notes.length > 0 && (
            <section className="vt-notes" aria-label="Data quality notes">
              <div className="vt-notehd">
                <AlertTriangle size={15} aria-hidden="true" />
                <b>Data quality notes</b>
                <span>Automatic checks on the daily report volumes</span>
              </div>
              <ul>
                {rep.notes.map((n) => (
                  <li key={n.title} className={`vt-note-${n.tone}`}>
                    <b>{n.title}:</b> {n.detail}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="wx-card">
            <div className="vt-cardhd">
              <h3>Report-by-report losses (m³)</h3>
              <span className="wx-note" style={{ margin: 0 }}>Click any report number to open that report</span>
            </div>
            <div className="wx-scroll">
              <table className="wx-table vt-table">
                <thead>
                  <tr>
                    <th>Report</th>
                    <th>Date</th>
                    <th className="r">MD (m)</th>
                    <th className="r">Downhole</th>
                    <th className="r">Shakers</th>
                    <th className="r">Centrifuges</th>
                    {rep.hasOther && <th className="r">Other</th>}
                    <th className="r">Report total</th>
                    <th className="r">Running total</th>
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.rows.map((r) => (
                    <tr key={r.id} className={r.flags.length ? "vt-row-flag" : r.total === 0 ? "vt-row-zero" : ""}>
                      <td>
                        <Link to={keepFrom(`/wells/${encodeURIComponent(id)}/fluids/reports/${encodeURIComponent(r.id)}`)}>
                          {r.n != null ? `#${r.n}` : "Report"}
                        </Link>
                      </td>
                      <td>{dayLabel(r.date)}</td>
                      <td className="r">
                        {r.md != null ? grouped(r.md, 0) : "—"}
                        {r.deltaMd != null && r.deltaMd > 0 ? <small className="vt-dmd"> +{grouped(r.deltaMd, 0)}</small> : null}
                      </td>
                      <td className="r">{r.downhole ? fmt1(r.downhole) : "0.0"}</td>
                      <td className="r">{r.shakers ? fmt1(r.shakers) : "0.0"}</td>
                      <td className="r">{r.centrifuges ? fmt1(r.centrifuges) : "0.0"}</td>
                      {rep.hasOther && <td className="r">{r.other ? fmt1(r.other) : "0.0"}</td>}
                      <td className="r"><b>{fmt1(r.total)}</b></td>
                      <td className="r"><b>{fmt1(r.runningTotal)}</b></td>
                      <td>
                        {r.flags.length > 0 ? (
                          <div className="vt-flags">
                            {r.flags.map((f) => (
                              <span key={f.kind} className={`vt-flag vt-flag-${f.kind}`} title={f.detail}>{f.label}</span>
                            ))}
                          </div>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
