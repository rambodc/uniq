import { useState } from "react";
import { AreaChart, BarChart3, ChartPie, Donut, Layers, LineChart, Plus, SlidersHorizontal, Table2, Trash2, TrendingUp } from "lucide-react";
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
  const isPie = chartType === "pie" || chartType === "donut";
  const isArea = chartType === "area";
  const hasData = series.some((sr) => sr.values.some((v) => typeof v === "number" && Number.isFinite(v)));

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
    chartType === "stacked_bar" || isArea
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
    isArea
      ? Math.min(0, rawMin)
      : chartType === "line"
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
  // Generous margins so rotated Y-axis titles and the outermost X labels never clip.
  const padL = chartType === "horizontal_bar" ? 132 : block.yLabel ? 62 : 48;
  const padR = isCombo && comboLineSeries.length ? (block.y2Label ? 62 : 50) : chartType === "horizontal_bar" ? 60 : 30;
  const padT = 18;
  const padB = block.xLabel ? 42 : 32;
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
            <button type="button" className={isArea ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "area" })} title="Area chart">
              <AreaChart size={11} /> Area
            </button>
            <button type="button" className={chartType === "pie" ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "pie" })} title="Pie chart">
              <ChartPie size={11} /> Pie
            </button>
            <button type="button" className={chartType === "donut" ? "is-active" : ""} onClick={() => onChange({ ...block, chartType: "donut" })} title="Donut chart">
              <Donut size={11} /> Donut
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

      {!hasData ? (
        <div className="rc-visual-empty rc-chart-empty">No data yet — edit values below or ask UniqBot to populate from a well</div>
      ) : isPie ? (() => {
        const vals = labels.map((_, li) => {
          const v = series[0]?.values[li];
          return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
        });
        const total = vals.reduce((a, b) => a + b, 0);
        const PW = 560;
        const PH = 220;
        const cx = 150;
        const cy = PH / 2;
        const R = 92;
        const inner = chartType === "donut" ? 54 : 0;
        const pt = (r: number, a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
        let angle = -Math.PI / 2;
        const nonZero = vals.filter((v) => v > 0).length;
        const slices = vals.map((v, li) => {
          if (v <= 0 || total <= 0) return null;
          const frac = v / total;
          const a0 = angle;
          const a1 = angle + frac * Math.PI * 2;
          angle = a1;
          const color = PALETTE[li % PALETTE.length];
          if (nonZero === 1) {
            return chartType === "donut" ? (
              <circle key={li} cx={cx} cy={cy} r={(R + inner) / 2} fill="none" stroke={color} strokeWidth={R - inner} />
            ) : (
              <circle key={li} cx={cx} cy={cy} r={R} fill={color} />
            );
          }
          const large = a1 - a0 > Math.PI ? 1 : 0;
          const [x0, y0] = pt(R, a0);
          const [x1, y1] = pt(R, a1);
          let d: string;
          if (inner > 0) {
            const [ix1, iy1] = pt(inner, a1);
            const [ix0, iy0] = pt(inner, a0);
            d = `M${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)} L${ix1.toFixed(2)},${iy1.toFixed(2)} A${inner},${inner} 0 ${large} 0 ${ix0.toFixed(2)},${iy0.toFixed(2)} Z`;
          } else {
            d = `M${cx},${cy} L${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)} Z`;
          }
          const mid = (a0 + a1) / 2;
          const [lx, ly] = pt(inner > 0 ? (R + inner) / 2 : R * 0.64, mid);
          return (
            <g key={li}>
              <path d={d} fill={color} stroke="#ffffff" strokeWidth="1.4" strokeLinejoin="round" />
              {frac >= 0.06 && (
                <text x={lx} y={ly + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff" style={{ fontSize: "10px" }}>
                  {Math.round(frac * 100)}%
                </text>
              )}
            </g>
          );
        });
        const legendX = 290;
        const rowH = Math.min(24, (PH - 20) / Math.max(1, labels.length));
        const legendTop = cy - (rowH * labels.length) / 2;
        return (
          <svg className="rc-chart-svg rc-chart-pie" viewBox={`0 0 ${PW} ${PH}`} role="img" aria-label={block.heading}>
            {slices}
            {chartType === "donut" && (
              <>
                <text x={cx} y={cy - 2} textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a" style={{ fontSize: "15px" }}>
                  {fmtTick(total)}
                </text>
                <text x={cx} y={cy + 13} textAnchor="middle" fontSize="9" fontWeight="600" fill="#64748b" style={{ fontSize: "9px" }}>
                  Total
                </text>
              </>
            )}
            {labels.map((lbl, li) => {
              const v = vals[li];
              const pct = total > 0 ? (v / total) * 100 : 0;
              const y = legendTop + li * rowH;
              const name = lbl.length > 24 ? lbl.slice(0, 23) + "…" : lbl;
              return (
                <g key={li}>
                  <rect x={legendX} y={y + rowH / 2 - 5} width="10" height="10" rx="2" fill={PALETTE[li % PALETTE.length]} />
                  <text x={legendX + 16} y={y + rowH / 2 + 3.5} fontSize="10.5" fontWeight="600" fill="#1e293b" style={{ fontSize: "10.5px" }}>
                    {name}
                  </text>
                  <text x={PW - 8} y={y + rowH / 2 + 3.5} textAnchor="end" fontSize="10.5" fontWeight="700" fill="#0f172a" style={{ fontSize: "10.5px" }}>
                    {v.toLocaleString(undefined, { maximumFractionDigits: 1 })} ({pct.toFixed(pct >= 10 || pct === 0 ? 0 : 1)}%)
                  </text>
                </g>
              );
            })}
          </svg>
        );
      })() : chartType === "horizontal_bar" ? (
        <svg className="rc-chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={block.heading}>
          {yTicks.map((t, i) => {
            const x = padL + ((t - minVal) / span) * plotW;
            return (
              <g key={i}>
                <line x1={x} x2={x} y1={padT} y2={padT + plotH} stroke="#e2e8f0" strokeWidth="0.8" />
                <text x={x} y={padT + plotH + 14} textAnchor="middle" fontSize="8.5" fill="#64748b" style={{ fontSize: "10px" }}>{fmtTick(t)}</text>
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
                <text x={padL - 8} y={y + barH / 2 + 3} textAnchor="end" fontSize="9" fontWeight="600" fill="#1e293b" style={{ fontSize: "10.5px" }}>
                  {lbl.length > 20 ? lbl.slice(0, 19) + "…" : lbl}
                </text>
                <rect x={padL} y={y} width={barW} height={barH} rx={3} fill={color} opacity={0.92} />
                <text x={padL + barW + 6} y={y + barH / 2 + 3} fontSize="8.8" fontWeight="700" fill="#0f172a" style={{ fontSize: "10px" }}>
                  {num.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                </text>
              </g>
            );
          })}
          {block.xLabel && (
            <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize="8.5" fill="#475569" style={{ fontSize: "10px" }}>{block.xLabel}</text>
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
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="8.5" fill="#64748b" style={{ fontSize: "10px" }}>{fmtTick(t)}</text>
              </g>
            );
          })}

          {/* Right Y axis ticks for combo */}
          {isCombo && comboLineSeries.length > 0 && y2Ticks.map((t, i) => {
            const y = y2For(t);
            return (
              <text key={`r-${i}`} x={W - padR + 6} y={y + 3} textAnchor="start" fontSize="8.5" fill="#c2410c" style={{ fontSize: "10px" }}>
                {fmtTick(t)}
              </text>
            );
          })}

          {/* Left Y axis label */}
          {block.yLabel && (
            <text x={13} y={padT + plotH / 2} textAnchor="middle" fontSize="8" fill="#475569" transform={`rotate(-90 13 ${padT + plotH / 2})`} style={{ fontSize: "10px" }}>
              {block.yLabel}
            </text>
          )}
          {/* Right Y axis label */}
          {isCombo && block.y2Label && (
            <text x={W - 13} y={padT + plotH / 2} textAnchor="middle" fontSize="8" fill="#c2410c" transform={`rotate(90 ${W - 13} ${padT + plotH / 2})`} style={{ fontSize: "10px" }}>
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
              <text key={i} x={x} y={padT + plotH + 14} textAnchor="middle" fontSize="8.5" fill="#64748b" style={{ fontSize: "10px" }}>
                {lbl.length > 14 ? lbl.slice(0, 13) + "…" : lbl}
              </text>
            );
          })}
          {block.xLabel && (
            <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize="8" fill="#475569" style={{ fontSize: "10px" }}>{block.xLabel}</text>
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
                    <text x={x + barW / 2} y={yFor(running) - 4} textAnchor="middle" fontSize="8.2" fontWeight="700" fill="#0f172a" style={{ fontSize: "10px" }}>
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

          {/* Area fill under each line series */}
          {isArea &&
            series.map((sr, si) => {
              const base = yFor(Math.max(minVal, Math.min(maxVal, 0)));
              const pts: { x: number; y: number }[] = [];
              labels.forEach((_, li) => {
                const val = sr.values[li];
                if (typeof val !== "number" || !Number.isFinite(val)) return;
                const x = labels.length === 1 ? padL + plotW / 2 : padL + (li / (labels.length - 1)) * plotW;
                pts.push({ x, y: yFor(val) });
              });
              if (pts.length < 2) return null;
              const d = `M${pts[0].x.toFixed(1)},${base.toFixed(1)} ` + pts.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") + ` L${pts[pts.length - 1].x.toFixed(1)},${base.toFixed(1)} Z`;
              return <path key={`a-${si}`} d={d} fill={PALETTE[si % PALETTE.length]} opacity={series.length > 1 ? 0.22 : 0.3} />;
            })}

          {/* Line series (for line chart, and right-axis line overlay for combo) */}
          {(chartType === "line" || isArea || isCombo) &&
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

      {chartType !== "horizontal_bar" && !isPie && hasData && series.length > 0 && (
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
