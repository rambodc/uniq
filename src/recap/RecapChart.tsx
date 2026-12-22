import { useState } from "react";
import { BarChart3, Layers, LineChart, Plus, SlidersHorizontal, Table2, Trash2, TrendingUp } from "lucide-react";
import type { ChartSeries, ChartType, RecapBlock } from "./types";

type ChartBlock = Extract<RecapBlock, { type: "chart" }>;

const PALETTE = ["#0c9a78", "#2563eb", "#e07a24", "#7c3aed", "#dc2626", "#0891b2"];

const fmtTick = (n: number) => {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
};

export default function RecapChart({
  block,
  onChange,
}: {
  block: ChartBlock;
  onChange: (next: ChartBlock) => void;
}) {
  const [editingData, setEditingData] = useState(false);

  const labels = block.labels.length ? block.labels : ["Day 1"];
  const series: ChartSeries[] = block.series.length ? block.series : [{ name: "Value", values: [0] }];
  const chartType: ChartType = block.chartType || "line";

  // Combo chart splits bar series (left Y) and line series (right Y)
  const isCombo = chartType === "combo";
  const lineSeriesIndices = isCombo
    ? (() => {
        const explicit = series.map((s, i) => (s.asLine ? i : -1)).filter((i) => i >= 0);
        return explicit.length ? new Set(explicit) : new Set(series.length > 1 ? [series.length - 1] : []);
      })()
    : new Set<number>();

  const barSeries = isCombo ? series.filter((_, i) => !lineSeriesIndices.has(i)) : series;
  const comboLineSeries = isCombo ? series.filter((_, i) => lineSeriesIndices.has(i)) : [];

  // Primary Y range
  const primaryVals =
    chartType === "stacked_bar"
      ? labels.map((_, li) =>
          series.reduce((sum, s) => {
            const v = s.values[li];
            return sum + (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
          }, 0)
        )
      : (isCombo ? barSeries : series)
          .flatMap((s) => s.values)
          .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  const rawMax = primaryVals.length ? Math.max(...primaryVals) : 10;
  const rawMin = primaryVals.length ? Math.min(...primaryVals) : 0;
  const minVal =
    chartType === "line"
      ? rawMin > 0 && rawMax - rawMin < rawMax * 0.45
        ? Math.max(0, rawMin - (rawMax - rawMin) * 0.25)
        : Math.min(0, rawMin)
      : Math.min(0, rawMin);
  const maxVal = rawMax === minVal ? minVal + 10 : rawMax + (rawMax - minVal) * 0.14;
  const span = maxVal - minVal || 1;

  // Secondary Y range (for combo right axis)
  const secVals = comboLineSeries
    .flatMap((s) => s.values)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const secRawMax = secVals.length ? Math.max(...secVals) : 10;
  const secRawMin = secVals.length ? Math.min(...secVals) : 0;
  const secMin = Math.min(0, secRawMin);
  const secMax = secRawMax === secMin ? secMin + 10 : secRawMax + (secRawMax - secMin) * 0.14;
  const secSpan = secMax - secMin || 1;

  const W = 560;
  const H = chartType === "horizontal_bar" ? Math.max(170, 44 + labels.length * 30) : 205;
  const padL = chartType === "horizontal_bar" ? 132 : 46;
  const padR = isCombo && comboLineSeries.length ? 48 : chartType === "horizontal_bar" ? 56 : 16;
  const padT = 16;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yFor = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;
  const y2For = (v: number) => padT + plotH - ((v - secMin) / secSpan) * plotH;
  const ticks = 4;
  const yTicks = Array.from({ length: ticks + 1 }, (_, i) => minVal + (span * i) / ticks);
  const y2Ticks = Array.from({ length: ticks + 1 }, (_, i) => secMin + (secSpan * i) / ticks);

  const updateCell = (rowIdx: number, seriesIdx: number, raw: string) => {
    const trimmed = raw.trim();
    const num = trimmed === "" ? null : Number(trimmed);
    const nextSeries = series.map((s, si) => {
      if (si !== seriesIdx) return s;
      const vals = [...s.values];
      while (vals.length < labels.length) vals.push(null);
      vals[rowIdx] = num !== null && Number.isFinite(num) ? num : null;
      return { ...s, values: vals };
    });
    onChange({ ...block, series: nextSeries });
  };

  const updateLabel = (rowIdx: number, value: string) => {
    const nextLabels = [...labels];
    nextLabels[rowIdx] = value;
    onChange({ ...block, labels: nextLabels });
  };

  const addPoint = () => {
    const nextLabels = [...labels, `Point ${labels.length + 1}`];
    const nextSeries = series.map((s) => ({ ...s, values: [...s.values, 0] }));
    onChange({ ...block, labels: nextLabels, series: nextSeries });
  };

  const removePoint = (rowIdx: number) => {
    if (labels.length <= 1) return;
    const nextLabels = labels.filter((_, i) => i !== rowIdx);
    const nextSeries = series.map((s) => ({ ...s, values: s.values.filter((_, i) => i !== rowIdx) }));
    onChange({ ...block, labels: nextLabels, series: nextSeries });
  };

  const stepLabel = Math.max(1, Math.ceil(labels.length / 10));

  return (
    <div className="rc-chart-wrap">
      <div className="rc-chart-head">
        <div
          className="rc-block-heading rc-editable"
          contentEditable
          suppressContentEditableWarning
          onBlur={(e) => onChange({ ...block, heading: e.currentTarget.textContent?.trim() || "Chart" })}
        >
          {block.heading}
        </div>
        <div className="rc-chart-controls rc-no-print">
          <div className="rc-chart-seg" role="group" aria-label="Chart type">
            <button type="button" className={chartType === "line" ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "line" })} title="Line chart">
              <LineChart size={11} /> Line
            </button>
            <button type="button" className={chartType === "bar" ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "bar" })} title="Bar chart">
              <BarChart3 size={11} /> Bar
            </button>
            <button type="button" className={chartType === "stacked_bar" ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "stacked_bar" })} title="Stacked bar">
              <Layers size={11} /> Stacked
            </button>
            <button type="button" className={chartType === "combo" ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "combo" })} title="Combo bar + line">
              <TrendingUp size={11} /> Combo
            </button>
            <button type="button" className={chartType === "horizontal_bar" ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "horizontal_bar" })} title="Ranked horizontal bar">
              <SlidersHorizontal size={11} /> Ranked
            </button>
          </div>
          <button
            type="button"
            className={`rc-mini-btn${editingData ? " is-active" : ""}`}
            onClick={() => setEditingData((v) => !v)}
          >
            <Table2 size={12} /> {editingData ? "Done" : "Edit data"}
          </button>
        </div>
      </div>

      {chartType === "horizontal_bar" ? (
        <svg className="rc-chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={block.heading}>
          {yTicks.map((t, i) => {
            const x = padL + ((t - minVal) / span) * plotW;
            return (
              <g key={i}>
                <line x1={x} x2={x} y1={padT} y2={padT + plotH} stroke="#e2e8f0" strokeWidth="0.8" />
                <text x={x} y={padT + plotH + 14} textAnchor="middle" fontSize="8.5" fill="#64748b">{fmtTick(t)}</text>
              </g>
            );
          })}
          {labels.map((lbl, li) => {
            const val = series[0]?.values[li];
            const num = typeof val === "number" && Number.isFinite(val) ? val : 0;
            const rowH = plotH / labels.length;
            const barH = Math.max(10, Math.min(20, rowH * 0.62));
            const y = padT + li * rowH + (rowH - barH) / 2;
            const barW = Math.max(2, ((num - minVal) / span) * plotW);
            const color = PALETTE[li % PALETTE.length];
            return (
              <g key={li}>
                <text x={padL - 8} y={y + barH / 2 + 3} textAnchor="end" fontSize="9" fontWeight="600" fill="#1e293b">
                  {lbl.length > 20 ? lbl.slice(0, 19) + "…" : lbl}
                </text>
                <rect x={padL} y={y} width={barW} height={barH} rx={3} fill={color} opacity={0.92} />
                <text x={padL + barW + 6} y={y + barH / 2 + 3} fontSize="8.8" fontWeight="700" fill="#0f172a">
                  {num.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                </text>
              </g>
            );
          })}
          {block.xLabel && (
            <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize="8.5" fill="#475569">{block.xLabel}</text>
          )}
        </svg>
      ) : (
        <svg className="rc-chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={block.heading}>
          {/* Horizontal gridlines & Left Y labels */}
          {yTicks.map((t, i) => {
            const y = yFor(t);
            return (
              <g key={i}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="0.8" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="8.5" fill="#64748b">{fmtTick(t)}</text>
              </g>
            );
          })}

          {/* Right Y axis ticks for combo */}
          {isCombo && comboLineSeries.length > 0 && y2Ticks.map((t, i) => {
            const y = y2For(t);
            return (
              <text key={`r-${i}`} x={W - padR + 6} y={y + 3} textAnchor="start" fontSize="8.5" fill="#c2410c">
                {fmtTick(t)}
              </text>
            );
          })}

          {/* Left Y axis label */}
          {block.yLabel && (
            <text x={11} y={padT + plotH / 2} textAnchor="middle" fontSize="8" fill="#475569" transform={`rotate(-90 11 ${padT + plotH / 2})`}>
              {block.yLabel}
            </text>
          )}
          {/* Right Y axis label */}
          {isCombo && block.y2Label && (
            <text x={W - 10} y={padT + plotH / 2} textAnchor="middle" fontSize="8" fill="#c2410c" transform={`rotate(90 ${W - 10} ${padT + plotH / 2})`}>
              {block.y2Label}
            </text>
          )}

          {/* X axis baseline & labels */}
          <line x1={padL} x2={W - padR} y1={padT + plotH} y2={padT + plotH} stroke="#cbd5e1" strokeWidth="1" />
          {labels.map((lbl, i) => {
            if (i % stepLabel !== 0 && i !== labels.length - 1) return null;
            const isCategory = chartType !== "line";
            const x = isCategory
              ? padL + ((i + 0.5) / labels.length) * plotW
              : labels.length === 1
                ? padL + plotW / 2
                : padL + (i / (labels.length - 1)) * plotW;
            return (
              <text key={i} x={x} y={padT + plotH + 14} textAnchor="middle" fontSize="8.5" fill="#64748b">
                {lbl.length > 14 ? lbl.slice(0, 13) + "…" : lbl}
              </text>
            );
          })}
          {block.xLabel && (
            <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize="8" fill="#475569">{block.xLabel}</text>
          )}

          {/* Stacked bar */}
          {chartType === "stacked_bar" && (() => {
            const groupW = plotW / labels.length;
            const barW = Math.max(10, Math.min(46, groupW * 0.58));
            return labels.map((_, li) => {
              let running = 0;
              const x = padL + li * groupW + (groupW - barW) / 2;
              const rects = series.map((s, si) => {
                const v = s.values[li];
                if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
                const yBot = yFor(running);
                running += v;
                const yTop = yFor(running);
                return (
                  <rect
                    key={`${si}-${li}`}
                    x={x}
                    y={yTop}
                    width={barW}
                    height={Math.max(1, yBot - yTop)}
                    rx={si === series.length - 1 ? 2 : 0}
                    fill={PALETTE[si % PALETTE.length]}
                    opacity={0.92}
                  />
                );
              });
              return (
                <g key={li}>
                  {rects}
                  {running > 0 && (
                    <text x={x + barW / 2} y={yFor(running) - 4} textAnchor="middle" fontSize="8.2" fontWeight="700" fill="#0f172a">
                      {fmtTick(running)}
                    </text>
                  )}
                </g>
              );
            });
          })()}

          {/* Grouped bar (also renders bar part of combo) */}
          {(chartType === "bar" || isCombo) && (() => {
            const activeBars = isCombo ? barSeries : series;
            if (!activeBars.length) return null;
            const groupW = plotW / labels.length;
            const barGap = 2;
            const barW = Math.max(4, Math.min(28, (groupW * 0.72 - barGap * (activeBars.length - 1)) / activeBars.length));
            const groupInner = barW * activeBars.length + barGap * (activeBars.length - 1);
            const zeroY = yFor(Math.max(minVal, Math.min(maxVal, 0)));
            return activeBars.map((s, si) => {
              const origIdx = series.indexOf(s);
              return labels.map((_, li) => {
                const val = s.values[li];
                if (typeof val !== "number" || !Number.isFinite(val)) return null;
                const x = padL + li * groupW + (groupW - groupInner) / 2 + si * (barW + barGap);
                const yVal = yFor(val);
                const top = Math.min(yVal, zeroY);
                const height = Math.max(1.5, Math.abs(zeroY - yVal));
                return (
                  <rect
                    key={`b-${si}-${li}`}
                    x={x}
                    y={top}
                    width={barW}
                    height={height}
                    rx={2}
                    fill={PALETTE[(origIdx >= 0 ? origIdx : si) % PALETTE.length]}
                    opacity={0.88}
                  />
                );
              });
            });
          })()}

          {/* Line series (for line chart, and right-axis line overlay for combo) */}
          {(chartType === "line" || isCombo) &&
            (isCombo ? comboLineSeries : series).map((s, si) => {
              const origIdx = series.indexOf(s);
              const color = isCombo ? "#e07a24" : PALETTE[(origIdx >= 0 ? origIdx : si) % PALETTE.length];
              const pts: { x: number; y: number }[] = [];
              const segments: string[] = [];
              let cur: string[] = [];
              labels.forEach((_, li) => {
                const val = s.values[li];
                if (typeof val !== "number" || !Number.isFinite(val)) {
                  if (cur.length) { segments.push(cur.join(" ")); cur = []; }
                  return;
                }
                const x = isCombo
                  ? padL + ((li + 0.5) / labels.length) * plotW
                  : labels.length === 1
                    ? padL + plotW / 2
                    : padL + (li / (labels.length - 1)) * plotW;
                const y = isCombo ? y2For(val) : yFor(val);
                pts.push({ x, y });
                cur.push(`${cur.length ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
              });
              if (cur.length) segments.push(cur.join(" "));
              return (
                <g key={`l-${si}`}>
                  {segments.map((d, k) => (
                    <path
                      key={k}
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth="2.2"
                      strokeDasharray={s.dashed ? "5 3" : undefined}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                  {pts.length <= 24 &&
                    pts.map((p, k) => <circle key={k} cx={p.x} cy={p.y} r="2.6" fill="#fff" stroke={color} strokeWidth="1.6" />)}
                </g>
              );
            })}
        </svg>
      )}

      {chartType !== "horizontal_bar" && series.length > 0 && (
        <div className="rc-chart-legend">
          {series.map((s, si) => {
            const color = isCombo && lineSeriesIndices.has(si) ? "#e07a24" : PALETTE[si % PALETTE.length];
            return (
              <span key={si} className="rc-legend-item">
                <span className="rc-legend-swatch" style={{ background: color, borderStyle: s.dashed ? "dashed" : "solid" }} />
                {s.name}
              </span>
            );
          })}
        </div>
      )}

      {editingData && (
        <div className="rc-chart-editor rc-no-print">
          <table>
            <thead>
              <tr>
                <th>{block.xLabel || "Label"}</th>
                {series.map((s, si) => (
                  <th key={si}>
                    <input
                      type="text"
                      value={s.name}
                      aria-label={`Series ${si + 1} name`}
                      onChange={(e) => {
                        const next = series.map((item, idx) => (idx === si ? { ...item, name: e.target.value } : item));
                        onChange({ ...block, series: next });
                      }}
                    />
                  </th>
                ))}
                <th style={{ width: 28 }} />
              </tr>
            </thead>
            <tbody>
              {labels.map((lbl, ri) => (
                <tr key={ri}>
                  <td>
                    <input type="text" value={lbl} aria-label={`Row ${ri + 1} label`} onChange={(e) => updateLabel(ri, e.target.value)} />
                  </td>
                  {series.map((s, si) => (
                    <td key={si}>
                      <input
                        type="number"
                        step="any"
                        value={s.values[ri] ?? ""}
                        aria-label={`${s.name} row ${ri + 1}`}
                        onChange={(e) => updateCell(ri, si, e.target.value)}
                      />
                    </td>
                  ))}
                  <td>
                    <button type="button" className="rc-icon-btn" onClick={() => removePoint(ri)} title="Remove point" disabled={labels.length <= 1}>
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="rc-mini-btn" onClick={addPoint}>
            <Plus size={12} /> Add point
          </button>
        </div>
      )}
    </div>
  );
}
