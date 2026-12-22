import { useState } from "react";
import { BarChart3, LineChart, Plus, Table2, Trash2 } from "lucide-react";
import type { ChartSeries, RecapBlock } from "./types";

type ChartBlock = Extract<RecapBlock, { type: "chart" }>;

const PALETTE = ["#0c9a78", "#2563eb", "#e07a24", "#7c3aed", "#dc2626", "#0891b2"];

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

  const allVals = series.flatMap((s) => s.values).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const rawMax = allVals.length ? Math.max(...allVals) : 10;
  const rawMin = allVals.length ? Math.min(...allVals) : 0;
  const minVal = block.chartType === "bar" ? Math.min(0, rawMin) : rawMin > 0 && rawMax - rawMin < rawMax * 0.45 ? Math.max(0, rawMin - (rawMax - rawMin) * 0.25) : Math.min(0, rawMin);
  const maxVal = rawMax === minVal ? minVal + 10 : rawMax + (rawMax - minVal) * 0.12;
  const span = maxVal - minVal || 1;

  const W = 560;
  const H = 195;
  const padL = 44;
  const padR = 14;
  const padT = 14;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yFor = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;
  const ticks = 4;
  const yTicks = Array.from({ length: ticks + 1 }, (_, i) => minVal + (span * i) / ticks);

  const fmtTick = (n: number) => {
    if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    if (Number.isInteger(n)) return String(n);
    return n.toFixed(1);
  };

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
            <button
              type="button"
              className={block.chartType === "line" ? "is-active" : ""}
              onClick={() => onChange({ ...block, chartType: "line" })}
              title="Line chart"
            >
              <LineChart size={12} /> Line
            </button>
            <button
              type="button"
              className={block.chartType === "bar" ? "is-active" : ""}
              onClick={() => onChange({ ...block, chartType: "bar" })}
              title="Bar chart"
            >
              <BarChart3 size={12} /> Bar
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

      <svg className="rc-chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={block.heading}>
        {/* Horizontal gridlines & Y labels */}
        {yTicks.map((t, i) => {
          const y = yFor(t);
          return (
            <g key={i}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="0.8" />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="8.5" fill="#64748b">
                {fmtTick(t)}
              </text>
            </g>
          );
        })}

        {/* Y axis label */}
        {block.yLabel && (
          <text
            x={11}
            y={padT + plotH / 2}
            textAnchor="middle"
            fontSize="8"
            fill="#475569"
            transform={`rotate(-90 11 ${padT + plotH / 2})`}
          >
            {block.yLabel}
          </text>
        )}

        {/* X axis baseline & labels */}
        <line x1={padL} x2={W - padR} y1={padT + plotH} y2={padT + plotH} stroke="#cbd5e1" strokeWidth="1" />
        {labels.map((lbl, i) => {
          if (i % stepLabel !== 0 && i !== labels.length - 1) return null;
          const x =
            block.chartType === "bar"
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
          <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize="8" fill="#475569">
            {block.xLabel}
          </text>
        )}

        {/* Series */}
        {block.chartType === "bar"
          ? (() => {
              const groupW = plotW / labels.length;
              const barGap = 2;
              const barW = Math.max(4, Math.min(28, (groupW * 0.76 - barGap * (series.length - 1)) / series.length));
              const groupInner = barW * series.length + barGap * (series.length - 1);
              const zeroY = yFor(Math.max(minVal, Math.min(maxVal, 0)));
              return series.map((s, si) =>
                labels.map((_, li) => {
                  const val = s.values[li];
                  if (typeof val !== "number" || !Number.isFinite(val)) return null;
                  const x = padL + li * groupW + (groupW - groupInner) / 2 + si * (barW + barGap);
                  const yVal = yFor(val);
                  const top = Math.min(yVal, zeroY);
                  const height = Math.max(1.5, Math.abs(zeroY - yVal));
                  return (
                    <rect
                      key={`${si}-${li}`}
                      x={x}
                      y={top}
                      width={barW}
                      height={height}
                      rx={2}
                      fill={PALETTE[si % PALETTE.length]}
                      opacity={0.9}
                    />
                  );
                })
              );
            })()
          : series.map((s, si) => {
              const color = PALETTE[si % PALETTE.length];
              const pts: { x: number; y: number }[] = [];
              const segments: string[] = [];
              let cur: string[] = [];
              labels.forEach((_, li) => {
                const val = s.values[li];
                if (typeof val !== "number" || !Number.isFinite(val)) {
                  if (cur.length) { segments.push(cur.join(" ")); cur = []; }
                  return;
                }
                const x = labels.length === 1 ? padL + plotW / 2 : padL + (li / (labels.length - 1)) * plotW;
                const y = yFor(val);
                pts.push({ x, y });
                cur.push(`${cur.length ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
              });
              if (cur.length) segments.push(cur.join(" "));
              return (
                <g key={si}>
                  {segments.map((d, k) => (
                    <path
                      key={k}
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth="2"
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

      {series.length > 0 && (
        <div className="rc-chart-legend">
          {series.map((s, si) => (
            <span key={si} className="rc-legend-item">
              <span
                className="rc-legend-swatch"
                style={{
                  background: PALETTE[si % PALETTE.length],
                  borderStyle: s.dashed ? "dashed" : "solid",
                }}
              />
              {s.name}
            </span>
          ))}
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
