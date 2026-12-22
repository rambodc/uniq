import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, BarChart3, Bold, Box, ChevronDown, ChevronUp, Gauge, GitBranch, Italic, MapPin, Minus, Plus, Redo2, Replace, SeparatorHorizontal, Table2, Type, Undo2, X } from "lucide-react";
import RecapChart from "./RecapChart";
import RecapLocationMap from "./RecapLocationMap";
import RecapWellbore2D from "./RecapWellbore2D";
import RecapWellbore3D from "./RecapWellbore3D";
import { estimatePageCount, RECAP_FONT_SCALES, RECAP_FONT_STACKS, type RecapBlock, type RecapDocState, type RecapFontFamily, type RecapFontSize } from "./types";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.readAsDataURL(file);
  });
}

export default function RecapDocument({
  docState,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChange,
}: {
  docState: RecapDocState;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onChange: (next: RecapDocState) => void;
}) {
  const [zoom, setZoom] = useState(100);
  const [insertOpen, setInsertOpen] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [replacingBlockId, setReplacingBlockId] = useState<string | null>(null);

  const pageCount = estimatePageCount(docState.blocks);
  const isEmpty = !docState.blocks.length && !docState.reportTitle && !docState.wellName;

  const updateBlock = (id: string, nextBlock: RecapBlock) => {
    onChange({
      ...docState,
      blocks: docState.blocks.map((b) => (b.id === id ? nextBlock : b)),
    });
  };

  const deleteBlock = (id: string) => {
    onChange({
      ...docState,
      blocks: docState.blocks.filter((b) => b.id !== id),
    });
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= docState.blocks.length) return;
    const next = [...docState.blocks];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onChange({ ...docState, blocks: next });
  };

  const appendStarterBlock = (block: RecapBlock) => {
    onChange({
      ...docState,
      reportTitle: docState.reportTitle || "Post-Well Drilling Fluid Recap",
      blocks: [...docState.blocks, block],
    });
  };

  const insertStarter = (kind: "kpi" | "map" | "wb3d" | "wb2d" | "chart" | "table" | "text" | "page_break") => {
    const id = `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    if (kind === "kpi") {
      appendStarterBlock({
        id,
        type: "kpi_row",
        heading: "Key Performance Indicators",
        items: [
          { label: "Total Depth", value: "3,480 m MD", subtext: "1,920 m TVD" },
          { label: "Drilling Days", value: "14.5 Days", subtext: "On schedule" },
          { label: "Total Mud Cost", value: "$148,620", subtext: "Product + services" },
          { label: "Cost per Metre", value: "$42.71 / m", subtext: "18.4 m³ Losses" },
        ],
      });
    } else if (kind === "map") {
      appendStarterBlock({
        id,
        type: "location_map",
        heading: "Well Location Map",
        centerLat: 55.82,
        centerLng: -115.63,
        zoom: 11,
        mapStyle: "terrain",
        targetWell: { name: docState.wellName || "Target Well", lat: 55.82, lng: -115.63 },
        offsetWells: [],
        caption: "Target well and offset UniqEnergy wells",
      });
    } else if (kind === "wb3d") {
      appendStarterBlock({
        id,
        type: "wellbore_3d",
        heading: "3D Wellbore View",
        wellName: docState.wellName || "Wellbore",
        mdTotal: 3480,
        tvdTotal: 1920,
        kopMd: 1300,
        casingStrings: [
          { name: "Surface Csg", depthMd: 420 },
          { name: "Intermediate", depthMd: 1680 },
          { name: "Production", depthMd: 3480 },
        ],
      });
    } else if (kind === "wb2d") {
      appendStarterBlock({
        id,
        type: "wellbore_2d",
        heading: "2D Directional & Casing Schematic",
        wellName: docState.wellName || "Wellbore",
        mdTotal: 3480,
        tvdTotal: 1920,
        kopMd: 1300,
        horizontalDeparture: 1850,
        casingStrings: [
          { name: "Surface Casing", depthMd: 420, depthTvd: 420 },
          { name: "Intermediate Casing", depthMd: 1680, depthTvd: 1600 },
        ],
      });
    } else if (kind === "chart") {
      appendStarterBlock({
        id,
        type: "chart",
        heading: "Depth vs. Days",
        chartType: "line",
        xLabel: "Days from Spud",
        yLabel: "Measured Depth (m)",
        labels: ["Day 1", "Day 3", "Day 6", "Day 9", "Day 12", "Day 15"],
        series: [
          { name: "Actual", values: [420, 1180, 1950, 2560, 3120, 3480] },
          { name: "Plan", values: [400, 1050, 1800, 2400, 2950, 3400], dashed: true },
        ],
      });
    } else if (kind === "table") {
      appendStarterBlock({
        id,
        type: "table",
        heading: "Summary Table",
        columns: ["Interval", "Mud System", "Density (kg/m³)", "Cost"],
        rows: [
          ["Surface", "Gel-Chem", "1,040", "$19,250"],
          ["Intermediate", "Invert Emulsion", "1,140", "$46,970"],
          ["Main Hole", "Invert Emulsion", "1,180", "$82,400"],
        ],
        totalRow: ["Total", "—", "—", "$148,620"],
      });
    } else if (kind === "page_break") {
      appendStarterBlock({ id, type: "page_break" });
    } else {
      appendStarterBlock({ id, type: "text", heading: "Executive Summary", html: "<p>Click here to start typing…</p>" });
    }
  };

  const addBlankTextBlock = () => insertStarter("text");

  const execFormat = (cmd: "bold" | "italic") => {
    if (typeof document !== "undefined") {
      document.execCommand(cmd, false);
    }
  };

  const onReplaceImageSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !replacingBlockId) return;
    const src = await readFileAsDataUrl(file);
    const target = docState.blocks.find((b) => b.id === replacingBlockId);
    if (target && target.type === "image") {
      updateBlock(replacingBlockId, { ...target, src });
    }
    setReplacingBlockId(null);
  };

  return (
    <section className="rc-doc-pane" aria-label="Editable PDF document">
      <div className="rc-doc-toolbar rc-no-print">
        <div className="rc-tool-group">
          <button type="button" className="rc-tool-btn" onClick={onUndo} disabled={!canUndo} title="Undo" aria-label="Undo">
            <Undo2 size={14} />
          </button>
          <button type="button" className="rc-tool-btn" onClick={onRedo} disabled={!canRedo} title="Redo" aria-label="Redo">
            <Redo2 size={14} />
          </button>
          <span className="rc-tool-sep" />
          <button
            type="button"
            className="rc-tool-btn"
            onMouseDown={(e) => { e.preventDefault(); execFormat("bold"); }}
            title="Bold"
            aria-label="Bold"
          >
            <Bold size={14} />
          </button>
          <button
            type="button"
            className="rc-tool-btn"
            onMouseDown={(e) => { e.preventDefault(); execFormat("italic"); }}
            title="Italic"
            aria-label="Italic"
          >
            <Italic size={14} />
          </button>
          <span className="rc-tool-sep" />
          <select
            className="rc-tool-select"
            value={docState.fontFamily || "sans"}
            onChange={(e) => onChange({ ...docState, fontFamily: e.target.value as RecapFontFamily })}
            title="Font"
            aria-label="Font"
          >
            <option value="sans">Sans</option>
            <option value="serif">Serif</option>
            <option value="geometric">Geometric</option>
            <option value="mono">Mono</option>
          </select>
          <select
            className="rc-tool-select"
            value={docState.fontSize || "normal"}
            onChange={(e) => onChange({ ...docState, fontSize: e.target.value as RecapFontSize })}
            title="Font size"
            aria-label="Font size"
          >
            <option value="small">Small</option>
            <option value="normal">Normal</option>
            <option value="large">Large</option>
          </select>
          <span className="rc-tool-sep" />
          <button
            type="button"
            className={`rc-insert-toggle${insertOpen ? " is-open" : ""}`}
            onClick={() => setInsertOpen((v) => !v)}
            aria-expanded={insertOpen}
          >
            <Plus size={13} /> Insert Block {insertOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        <div className="rc-tool-group">
          <button
            type="button"
            className="rc-tool-btn"
            onClick={() => setZoom((z) => Math.max(70, z - 10))}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            className="rc-zoom-readout"
            onClick={() => setZoom(100)}
            title="Reset zoom to 100%"
          >
            {zoom}%
          </button>
          <button
            type="button"
            className="rc-tool-btn"
            onClick={() => setZoom((z) => Math.min(130, z + 10))}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <Plus size={13} />
          </button>
          <span className="rc-tool-sep" />
          <span className="rc-page-pill">
            {pageCount} {pageCount === 1 ? "page" : "pages"}
          </span>
        </div>
      </div>

      {insertOpen && (
        <div className="rc-insert-strip rc-no-print" role="toolbar" aria-label="Insert block">
          <span className="rc-insert-label">INSERT BLOCK</span>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("kpi")}><Gauge size={13} /> KPI Strip</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("map")}><MapPin size={13} /> Location Map</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("wb3d")}><Box size={13} /> 3D Wellbore</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("wb2d")}><GitBranch size={13} /> 2D Schematic</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("chart")}><BarChart3 size={13} /> Charts</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("table")}><Table2 size={13} /> Table</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("text")}><Type size={13} /> Text</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("page_break")}><SeparatorHorizontal size={13} /> Page Break</button>
        </div>
      )}

      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        className="rc-sr-only"
        onChange={onReplaceImageSelected}
      />

      <div className="rc-canvas-scroll">
        <div
          className="rc-paper-scaler"
          style={zoom !== 100 ? { transform: `scale(${zoom / 100})`, transformOrigin: "top center" } : undefined}
        >
          <article
            className="rc-paper"
            style={{
              fontFamily: RECAP_FONT_STACKS[docState.fontFamily || "sans"],
              "--rc-fs": RECAP_FONT_SCALES[docState.fontSize || "normal"],
            } as React.CSSProperties}
          >
            {/* Customer-facing PDF Header with real UniqEnergy logo */}
            <header className="rc-pdf-header">
              <div className="rc-pdf-brand">
                <img src="/brand/uniqenergy-logo-dark-text.png" alt="UniqEnergy" className="rc-pdf-logo" />
              </div>
              <div className="rc-pdf-meta">
                <div
                  className="rc-pdf-report-title rc-editable"
                  contentEditable
                  suppressContentEditableWarning
                  data-placeholder="Post-Well Drilling Fluid Recap"
                  onBlur={(e) => onChange({ ...docState, reportTitle: e.currentTarget.textContent?.trim() || "" })}
                >
                  {docState.reportTitle}
                </div>
                <div
                  className="rc-pdf-well-name rc-editable"
                  contentEditable
                  suppressContentEditableWarning
                  data-placeholder="Well Name / UWI"
                  onBlur={(e) => onChange({ ...docState, wellName: e.currentTarget.textContent?.trim() || "" })}
                >
                  {docState.wellName}
                </div>
                {(docState.subtitle || docState.dateRange) && (
                  <div className="rc-pdf-subline">
                    {docState.subtitle && (
                      <span
                        className="rc-editable"
                        contentEditable
                        suppressContentEditableWarning
                        onBlur={(e) => onChange({ ...docState, subtitle: e.currentTarget.textContent?.trim() || "" })}
                      >
                        {docState.subtitle}
                      </span>
                    )}
                    {docState.subtitle && docState.dateRange && <span className="rc-dot"> · </span>}
                    {docState.dateRange && (
                      <span
                        className="rc-editable"
                        contentEditable
                        suppressContentEditableWarning
                        onBlur={(e) => onChange({ ...docState, dateRange: e.currentTarget.textContent?.trim() || "" })}
                      >
                        {docState.dateRange}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </header>

            {isEmpty ? (
              <div className="rc-blank-state rc-no-print">
                <p className="rc-blank-title">Blank Letter Page</p>
                <p className="rc-blank-copy">
                  Ask Grok on the right to pull any UniqEnergy well, pricing, volumes, charts, or AER offsets onto this page — or start typing directly.
                </p>
                <button type="button" className="rc-blank-btn" onClick={addBlankTextBlock}>
                  <Plus size={14} /> Start typing a section
                </button>
              </div>
            ) : (
              <div className="rc-blocks">
                {docState.blocks.map((block, index) => (
                  <div
                    key={block.id}
                    className={`rc-block rc-block-${block.type}`}
                  >
                    <div className="rc-block-actions rc-no-print" aria-label="Section actions">
                      <button
                        type="button"
                        onClick={() => moveBlock(index, -1)}
                        disabled={index === 0}
                        title="Move section up"
                        aria-label="Move section up"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBlock(index, 1)}
                        disabled={index === docState.blocks.length - 1}
                        title="Move section down"
                        aria-label="Move section down"
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="is-del"
                        onClick={() => deleteBlock(block.id)}
                        title="Delete section"
                        aria-label="Delete section"
                      >
                        <X size={12} />
                      </button>
                    </div>

                    {block.type === "page_break" && (
                      <div className="rc-page-break">
                        <span className="rc-no-print">Page Break</span>
                      </div>
                    )}

                    {block.type === "well_info" && (
                      <div>
                        <div
                          className="rc-block-heading rc-editable"
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => updateBlock(block.id, { ...block, heading: e.currentTarget.textContent?.trim() || "Well Information" })}
                        >
                          {block.heading}
                        </div>
                        <div className="rc-info-grid">
                          {block.items.map((item, i) => (
                            <div key={i} className="rc-info-cell">
                              <span
                                className="rc-info-label rc-editable"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => {
                                  const items = block.items.map((it, idx) => (idx === i ? { ...it, label: e.currentTarget.textContent?.trim() || "" } : it));
                                  updateBlock(block.id, { ...block, items });
                                }}
                              >
                                {item.label}
                              </span>
                              <span
                                className="rc-info-val rc-editable"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => {
                                  const items = block.items.map((it, idx) => (idx === i ? { ...it, value: e.currentTarget.textContent?.trim() || "" } : it));
                                  updateBlock(block.id, { ...block, items });
                                }}
                              >
                                {item.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {block.type === "kpi_row" && (
                      <div>
                        {block.heading && (
                          <div
                            className="rc-block-heading rc-editable"
                            contentEditable
                            suppressContentEditableWarning
                            onBlur={(e) => updateBlock(block.id, { ...block, heading: e.currentTarget.textContent?.trim() || "" })}
                          >
                            {block.heading}
                          </div>
                        )}
                        <div className="rc-kpi-grid" style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, block.items.length))}, minmax(0, 1fr))` }}>
                          {block.items.map((item, i) => (
                            <div key={i} className="rc-kpi-card">
                              <div
                                className="rc-kpi-label rc-editable"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => {
                                  const items = block.items.map((it, idx) => (idx === i ? { ...it, label: e.currentTarget.textContent?.trim() || "" } : it));
                                  updateBlock(block.id, { ...block, items });
                                }}
                              >
                                {item.label}
                              </div>
                              <div
                                className="rc-kpi-value rc-editable"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => {
                                  const items = block.items.map((it, idx) => (idx === i ? { ...it, value: e.currentTarget.textContent?.trim() || "" } : it));
                                  updateBlock(block.id, { ...block, items });
                                }}
                              >
                                {item.value}
                              </div>
                              {item.subtext && (
                                <div
                                  className="rc-kpi-sub rc-editable"
                                  contentEditable
                                  suppressContentEditableWarning
                                  onBlur={(e) => {
                                    const items = block.items.map((it, idx) => (idx === i ? { ...it, subtext: e.currentTarget.textContent?.trim() || "" } : it));
                                    updateBlock(block.id, { ...block, items });
                                  }}
                                >
                                  {item.subtext}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {block.type === "text" && (
                      <div>
                        {block.heading && (
                          <div
                            className="rc-block-heading rc-editable"
                            contentEditable
                            suppressContentEditableWarning
                            onBlur={(e) => updateBlock(block.id, { ...block, heading: e.currentTarget.textContent?.trim() || "" })}
                          >
                            {block.heading}
                          </div>
                        )}
                        <div
                          className="rc-rich-text rc-editable"
                          contentEditable
                          suppressContentEditableWarning
                          dangerouslySetInnerHTML={{ __html: block.html }}
                          onBlur={(e) => updateBlock(block.id, { ...block, html: e.currentTarget.innerHTML })}
                        />
                      </div>
                    )}

                    {block.type === "table" && (
                      <div>
                        {block.heading && (
                          <div
                            className="rc-block-heading rc-editable"
                            contentEditable
                            suppressContentEditableWarning
                            onBlur={(e) => updateBlock(block.id, { ...block, heading: e.currentTarget.textContent?.trim() || "" })}
                          >
                            {block.heading}
                          </div>
                        )}
                        <div className="rc-table-wrap">
                          <table className="rc-table">
                            <thead>
                              <tr>
                                {block.columns.map((col, ci) => (
                                  <th
                                    key={ci}
                                    className="rc-editable"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => {
                                      const columns = block.columns.map((c, idx) => (idx === ci ? e.currentTarget.textContent?.trim() || "" : c));
                                      updateBlock(block.id, { ...block, columns });
                                    }}
                                  >
                                    {col}
                                  </th>
                                ))}
                                <th className="rc-row-del-col rc-no-print" />
                              </tr>
                            </thead>
                            <tbody>
                              {block.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {block.columns.map((_, ci) => (
                                    <td
                                      key={ci}
                                      className="rc-editable"
                                      contentEditable
                                      suppressContentEditableWarning
                                      onBlur={(e) => {
                                        const rows = block.rows.map((r, rIdx) => {
                                          if (rIdx !== ri) return r;
                                          const copy = [...r];
                                          while (copy.length < block.columns.length) copy.push("");
                                          copy[ci] = e.currentTarget.textContent?.trim() || "";
                                          return copy;
                                        });
                                        updateBlock(block.id, { ...block, rows });
                                      }}
                                    >
                                      {row[ci] ?? ""}
                                    </td>
                                  ))}
                                  <td className="rc-row-del-col rc-no-print">
                                    <button
                                      type="button"
                                      className="rc-row-del-btn"
                                      title="Delete row"
                                      aria-label="Delete row"
                                      onClick={() => updateBlock(block.id, { ...block, rows: block.rows.filter((_, idx) => idx !== ri) })}
                                    >
                                      <X size={11} />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                              {block.totalRow && block.totalRow.length > 0 && (
                                <tr className="rc-table-total">
                                  {block.columns.map((_, ci) => (
                                    <td
                                      key={ci}
                                      className="rc-editable"
                                      contentEditable
                                      suppressContentEditableWarning
                                      onBlur={(e) => {
                                        const nextTotal = [...(block.totalRow || [])];
                                        while (nextTotal.length < block.columns.length) nextTotal.push("");
                                        nextTotal[ci] = e.currentTarget.textContent?.trim() || "";
                                        updateBlock(block.id, { ...block, totalRow: nextTotal });
                                      }}
                                    >
                                      {block.totalRow?.[ci] ?? ""}
                                    </td>
                                  ))}
                                  <td className="rc-row-del-col rc-no-print" />
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <button
                          type="button"
                          className="rc-add-row-btn rc-no-print"
                          onClick={() => updateBlock(block.id, { ...block, rows: [...block.rows, block.columns.map(() => "")] })}
                        >
                          <Plus size={11} /> Add row
                        </button>
                      </div>
                    )}

                    {block.type === "chart" && (
                      <RecapChart block={block} onChange={(nextChart) => updateBlock(block.id, nextChart)} />
                    )}

                    {block.type === "location_map" && (
                      <RecapLocationMap block={block} onChange={(nextMap) => updateBlock(block.id, nextMap)} />
                    )}

                    {block.type === "wellbore_3d" && (
                      <RecapWellbore3D block={block} onChange={(nextWb) => updateBlock(block.id, nextWb)} />
                    )}

                    {block.type === "wellbore_2d" && (
                      <RecapWellbore2D block={block} onChange={(nextWb) => updateBlock(block.id, nextWb)} />
                    )}

                    {block.type === "image" && (
                      <figure className={`rc-image-block is-${block.size}`}>
                        {block.heading && (
                          <div
                            className="rc-block-heading rc-editable"
                            contentEditable
                            suppressContentEditableWarning
                            onBlur={(e) => updateBlock(block.id, { ...block, heading: e.currentTarget.textContent?.trim() || "" })}
                          >
                            {block.heading}
                          </div>
                        )}
                        <div className="rc-image-toolbar rc-no-print">
                          {(["small", "medium", "full"] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              className={block.size === sz ? "is-active" : ""}
                              onClick={() => updateBlock(block.id, { ...block, size: sz })}
                            >
                              {sz === "small" ? "Small" : sz === "medium" ? "Medium" : "Full"}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => {
                              setReplacingBlockId(block.id);
                              replaceInputRef.current?.click();
                            }}
                          >
                            <Replace size={11} /> Replace
                          </button>
                        </div>
                        {block.src ? (
                          <img src={block.src} alt={block.caption || block.heading || "Report visual"} />
                        ) : (
                          <div className="rc-image-empty rc-no-print">No image selected</div>
                        )}
                        <figcaption
                          className="rc-image-caption rc-editable"
                          contentEditable
                          suppressContentEditableWarning
                          data-placeholder="Add caption…"
                          onBlur={(e) => updateBlock(block.id, { ...block, caption: e.currentTarget.textContent?.trim() || "" })}
                        >
                          {block.caption || ""}
                        </figcaption>
                      </figure>
                    )}
                  </div>
                ))}
              </div>
            )}
          </article>
        </div>
      </div>
    </section>
  );
}
