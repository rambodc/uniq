import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BarChart3, Image as ImageIcon, Bold, Box, ChevronDown, ChevronUp, Gauge, GitBranch, Italic, MapPin, Minus, Plus, Redo2, Replace, SeparatorHorizontal, Sparkles, Table2, Upload, Type, Undo2, X } from "lucide-react";
import RecapChart from "./RecapChart";
import RecapLocationMap from "./RecapLocationMap";
import RecapWellbore2D from "./RecapWellbore2D";
import RecapWellbore3D from "./RecapWellbore3D";
import { uploadRecapImage } from "./imageStore";
import { blockLabel, cleanQuote, type RecapReference } from "./references";
import { createPortal } from "react-dom";
import {
  blockHeight,
  blockWidth,
  imageAlign,
  isVisualBlock,
  RECAP_FONT_SCALES,
  RECAP_FONT_STACKS,
  type RecapBlock,
  type RecapBlockHeight,
  type RecapBlockWidth,
  type RecapDocState,
  type RecapFontFamily,
  type RecapFontSize,
  type RecapImageAlign,
} from "./types";
import {
  groupBlockRows,
  paginateRows,
  CONTENT_W,
  PAGE_GAP,
  PAGE_H,
  PAGE_W,
  PAD_TOP,
  PAD_X,
} from "./pagination";

const newBlockId = () => `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

export default function RecapDocument({
  docState,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChange,
  uid = "",
  draftId = "",
  onReference,
}: {
  docState: RecapDocState;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onChange: (next: RecapDocState) => void;
  /** Owner + draft, used to store uploaded photos in Firebase Storage. */
  uid?: string;
  draftId?: string;
  /** Called when the user references a block or highlighted text for the UniqBot chat. */
  onReference?: (ref: RecapReference) => void;
}) {
  const [zoom, setZoom] = useState(100);
  const [insertOpen, setInsertOpen] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  const [dropBlockId, setDropBlockId] = useState<string | null>(null);
  const [selPop, setSelPop] = useState<{ x: number; y: number; below: boolean; ref: RecapReference } | null>(null);
  const selPopRef = useRef<HTMLDivElement>(null);
  const onReferenceRef = useRef(onReference);
  const docStateRef = useRef(docState);
  useEffect(() => {
    onReferenceRef.current = onReference;
    docStateRef.current = docState;
  });

  // Floating "Add to chat" pill for text highlighted inside a block or the document header.
  useEffect(() => {
    if (!onReference) return;
    let raf = 0;
    const compute = () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return setSelPop(null);
      const raw = sel.toString();
      if (!raw.trim()) return setSelPop(null);
      const range = sel.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
      if (!el || !el.closest(".rc-pages-inner")) return setSelPop(null);
      const blockEl = el.closest<HTMLElement>("[data-block-id]");
      const headerEl = el.closest(".rc-pdf-header");
      let ref: RecapReference | null = null;
      if (blockEl?.dataset.blockId) {
        const b = docStateRef.current.blocks.find((x) => x.id === blockEl.dataset.blockId);
        if (b) ref = { blockId: b.id, blockType: b.type, blockLabel: blockLabel(b), quotedText: cleanQuote(raw) };
      } else if (headerEl) {
        ref = { blockId: "header", blockType: "header", blockLabel: "Document Header", quotedText: cleanQuote(raw) };
      }
      if (!ref) return setSelPop(null);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 || r.height > 0);
      const rect = rects[0] || range.getBoundingClientRect();
      let below = rect.top < 48;
      let y = below ? rect.bottom + 8 : rect.top - 8;
      // Keep the pill clear of the block's floating hover toolbar.
      const bar = (blockEl || headerEl)?.querySelector(".rc-block-actions")?.getBoundingClientRect();
      if (!below && bar && bar.width > 0) {
        const pillTop = y - 32;
        const pillLeft = rect.left + rect.width / 2 - 55;
        const pillRight = pillLeft + 110;
        if (pillRight > bar.left - 4 && pillLeft < bar.right + 4 && y > bar.top - 2 && pillTop < bar.bottom + 2) y = bar.top - 6;
      }
      if (!below && y - 32 < 4) { below = true; y = rect.bottom + 8; }
      setSelPop({ x: rect.left + rect.width / 2, y, below, ref });
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(compute);
    };
    const onDown = (e: PointerEvent) => {
      if (selPopRef.current?.contains(e.target as Node)) return;
      setSelPop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelPop(null);
    };
    document.addEventListener("selectionchange", schedule);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("selectionchange", schedule);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [onReference]);

  const addSelectionToChat = () => {
    if (!selPop || !onReferenceRef.current) return;
    onReferenceRef.current(selPop.ref);
    setSelPop(null);
    window.getSelection()?.removeAllRanges();
  };

  const referenceBlock = (block: RecapBlock) => {
    onReferenceRef.current?.({ blockId: block.id, blockType: block.type, blockLabel: blockLabel(block) });
  };
  const [imageError, setImageError] = useState("");
  const docRef = useRef(docState);
  useEffect(() => {
    docRef.current = docState;
  }, [docState]);
  const [replacingBlockId, setReplacingBlockId] = useState<string | null>(null);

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

  const insertStarter = (kind: "kpi" | "map" | "wb3d" | "wb2d" | "chart" | "table" | "text" | "page_break" | "image") => {
    const id = newBlockId();
    // Manually inserted blocks start blank/neutral — never with sample well numbers.
    if (kind === "kpi") {
      appendStarterBlock({
        id,
        type: "kpi_row",
        heading: "Key Performance Indicators",
        items: [
          { label: "Metric 1", value: "0", subtext: "" },
          { label: "Metric 2", value: "0", subtext: "" },
          { label: "Metric 3", value: "0", subtext: "" },
        ],
      });
    } else if (kind === "map") {
      appendStarterBlock({
        id,
        type: "location_map",
        heading: "Well Location Map",
        centerLat: 0,
        centerLng: 0,
        zoom: 11,
        mapStyle: "terrain",
        offsetWells: [],
      });
    } else if (kind === "wb3d") {
      appendStarterBlock({
        id,
        type: "wellbore_3d",
        heading: "3D Wellbore View",
        wellName: docState.wellName || "",
        mdTotal: 0,
        tvdTotal: 0,
        casingStrings: [],
      });
    } else if (kind === "wb2d") {
      appendStarterBlock({
        id,
        type: "wellbore_2d",
        heading: "2D Directional & Casing Schematic",
        wellName: docState.wellName || "",
        mdTotal: 0,
        tvdTotal: 0,
        casingStrings: [],
      });
    } else if (kind === "chart") {
      appendStarterBlock({
        id,
        type: "chart",
        heading: "Chart",
        chartType: "line",
        labels: ["Item 1", "Item 2", "Item 3"],
        series: [{ name: "Series 1", values: [null, null, null] }],
      });
    } else if (kind === "table") {
      appendStarterBlock({
        id,
        type: "table",
        heading: "Table",
        columns: ["Column 1", "Column 2", "Column 3"],
        rows: [
          ["", "", ""],
          ["", "", ""],
        ],
      });
    } else if (kind === "image") {
      appendStarterBlock({ id, type: "image", src: "", caption: "", height: "md", align: "center" });
    } else if (kind === "page_break") {
      appendStarterBlock({ id, type: "page_break" });
    } else {
      appendStarterBlock({ id, type: "text", heading: "Text", html: "<p>Click here to start typing…</p>" });
    }
  };

  const addBlankTextBlock = () => insertStarter("text");

  const execFormat = (cmd: "bold" | "italic") => {
    if (typeof document !== "undefined") {
      document.execCommand(cmd, false);
    }
  };

  const latestBlock = (id: string) => docRef.current.blocks.find((b) => b.id === id);

  const onReplaceImageSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const blockId = replacingBlockId;
    setReplacingBlockId(null);
    if (!file || !blockId) return;
    await uploadImageFileToBlock(blockId, file);
  };

  const uploadImageFileToBlock = async (blockId: string, file: File) => {
    if (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) {
      setImageError(`"${file.name}" is not a photo. Please drop a PNG, JPG, WebP or HEIC photo.`);
      return;
    }
    setImageError("");
    setUploadingBlockId(blockId);
    try {
      const { url } = await uploadRecapImage(uid, draftId, file, file.name);
      const target = latestBlock(blockId);
      if (target && target.type === "image") updateBlock(blockId, { ...target, src: url });
    } catch {
      setImageError(`Could not add "${file.name}". Please try a PNG, JPG, WebP or HEIC photo.`);
    } finally {
      setUploadingBlockId(null);
    }
  };

  const pickImageFor = (blockId: string) => {
    setReplacingBlockId(blockId);
    replaceInputRef.current?.click();
  };

  const setLayout = (block: RecapBlock, patch: { width?: RecapBlockWidth; height?: RecapBlockHeight; align?: RecapImageAlign }) => {
    if (block.type === "page_break") return;
    updateBlock(block.id, { ...block, ...patch } as RecapBlock);
  };


  const renderBlock = (block: RecapBlock, index: number) => (
                  <div
                    key={block.id}
                    data-block-id={block.id}
                    className={`rc-block rc-block-${block.type} ${blockWidth(block) === "half" ? "is-half" : "is-full"}${isVisualBlock(block) ? ` rc-h-${blockHeight(block)}` : ""}`}
                  >
                    <div className="rc-block-actions rc-no-print" aria-label="Section actions">
                      {block.type !== "page_break" && (
                        <>
                          <span className="rc-seg" role="group" aria-label="Block width">
                            {(["full", "half"] as const).map((w) => (
                              <button
                                key={w}
                                type="button"
                                className={`rc-seg-btn${blockWidth(block) === w ? " is-active" : ""}`}
                                onClick={() => setLayout(block, { width: w })}
                                title={w === "full" ? "Full width" : "Half width (two halves sit side by side)"}
                                aria-pressed={blockWidth(block) === w}
                              >
                                {w === "full" ? "Full" : "Half"}
                              </button>
                            ))}
                          </span>
                          {isVisualBlock(block) && (
                            <span className="rc-seg" role="group" aria-label="Block height">
                              {(["sm", "md", "lg"] as const).map((h) => (
                                <button
                                  key={h}
                                  type="button"
                                  className={`rc-seg-btn${blockHeight(block) === h ? " is-active" : ""}`}
                                  onClick={() => setLayout(block, { height: h })}
                                  title={h === "sm" ? "Small height" : h === "md" ? "Medium height" : "Large height"}
                                  aria-pressed={blockHeight(block) === h}
                                >
                                  {h === "sm" ? "S" : h === "md" ? "M" : "L"}
                                </button>
                              ))}
                            </span>
                          )}
                          {block.type === "image" && (
                            <>
                              <span className="rc-seg" role="group" aria-label="Image alignment">
                                {(["left", "center", "right"] as const).map((al) => (
                                  <button
                                    key={al}
                                    type="button"
                                    className={`rc-seg-btn${imageAlign(block) === al ? " is-active" : ""}`}
                                    onClick={() => setLayout(block, { align: al })}
                                    title={`Align ${al}`}
                                    aria-pressed={imageAlign(block) === al}
                                  >
                                    {al === "left" ? "L" : al === "center" ? "C" : "R"}
                                  </button>
                                ))}
                              </span>
                              <button
                                type="button"
                                className="rc-seg-btn"
                                onClick={() => pickImageFor(block.id)}
                                title={block.src ? "Replace photo" : "Upload photo"}
                                aria-label={block.src ? "Replace photo" : "Upload photo"}
                                disabled={uploadingBlockId === block.id}
                              >
                                {block.src ? <Replace size={11} /> : <Upload size={11} />}
                              </button>
                            </>
                          )}
                          <span className="rc-act-sep" />
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => moveBlock(index, -1)}
                        disabled={index === 0}
                        title={blockWidth(block) === "half" ? "Move left / up" : "Move section up"}
                        aria-label="Move section up"
                      >
                        {blockWidth(block) === "half" ? <ArrowLeft size={12} /> : <ArrowUp size={12} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBlock(index, 1)}
                        disabled={index === docState.blocks.length - 1}
                        title={blockWidth(block) === "half" ? "Move right / down" : "Move section down"}
                        aria-label="Move section down"
                      >
                        {blockWidth(block) === "half" ? <ArrowRight size={12} /> : <ArrowDown size={12} />}
                      </button>
                      {onReference && block.type !== "page_break" && (
                        <button
                          type="button"
                          className="rc-ai-ref-btn"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => referenceBlock(block)}
                          title="Reference in UniqBot chat"
                          aria-label="Reference in UniqBot chat"
                        >
                          <Sparkles size={12} />
                        </button>
                      )}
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
                        <div className="rc-kpi-grid">
                          {block.items.map((item, i) => (
                            <div key={i} className="rc-kpi-card">
                              {block.items.length > 1 && (
                                <button
                                  type="button"
                                  className="rc-kpi-remove rc-no-print"
                                  title="Remove this KPI"
                                  aria-label={`Remove KPI ${i + 1}`}
                                  onClick={() => updateBlock(block.id, { ...block, items: block.items.filter((_, idx) => idx !== i) })}
                                >
                                  ×
                                </button>
                              )}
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
                        {block.items.length < 6 && (
                          <button
                            type="button"
                            className="rc-kpi-add rc-no-print"
                            onClick={() =>
                              updateBlock(block.id, {
                                ...block,
                                items: [...block.items, { label: `Metric ${block.items.length + 1}`, value: "0", subtext: "" }],
                              })
                            }
                          >
                            + Add KPI
                          </button>
                        )}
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
                      <figure className={`rc-image-block is-align-${imageAlign(block)}`}>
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
                        {uploadingBlockId === block.id ? (
                          <div className="rc-image-empty rc-image-uploading rc-no-print">Uploading photo…</div>
                        ) : block.src ? (
                          <img src={block.src} alt={block.caption || block.heading || "Report visual"} />
                        ) : (
                          <button
                            type="button"
                            className={`rc-image-empty rc-image-pick rc-no-print${dropBlockId === block.id ? " is-drop" : ""}`}
                            onClick={() => pickImageFor(block.id)}
                            onDragOver={(e) => { e.preventDefault(); setDropBlockId(block.id); }}
                            onDragLeave={() => setDropBlockId(null)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDropBlockId(null);
                              const file = e.dataTransfer.files?.[0];
                              if (file) void uploadImageFileToBlock(block.id, file);
                            }}
                          >
                            <Upload size={14} /> Upload photo <span className="rc-image-pick-hint">or drop a photo here</span>
                          </button>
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
  );

  // ---------- True 8.5" x 11" pagination ----------
  const rows = useMemo(() => groupBlockRows(docState.blocks), [docState.blocks]);
  const blockById = useMemo(() => new Map(docState.blocks.map((b, i) => [b.id, { block: b, index: i }])), [docState.blocks]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const blankRef = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLDivElement>());
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [headerHeight, setHeaderHeight] = useState(70);
  const [blankHeight, setBlankHeight] = useState(0);
  const [fitScale, setFitScale] = useState(1);

  const measure = () => {
    const next: Record<string, number> = {};
    rowEls.current.forEach((el, key) => {
      next[key] = el.offsetHeight;
    });
    setHeights((prev) => {
      const keys = Object.keys(next);
      const same = keys.length === Object.keys(prev).length && keys.every((k) => Math.abs((prev[k] ?? -1) - next[k]) < 0.5);
      return same ? prev : next;
    });
    const hd = headerRef.current;
    if (hd) {
      const mb = parseFloat(getComputedStyle(hd).marginBottom) || 0;
      const h = hd.offsetHeight + mb;
      setHeaderHeight((prev) => (Math.abs(prev - h) < 0.5 ? prev : h));
    }
    const bl = blankRef.current;
    const bh = bl ? bl.offsetHeight : 0;
    setBlankHeight((prev) => (Math.abs(prev - bh) < 0.5 ? prev : bh));
  };

  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") {
      const t = window.setTimeout(measure, 0);
      return () => window.clearTimeout(t);
    }
    const ro = new ResizeObserver(() => measure());
    rowEls.current.forEach((el) => ro.observe(el));
    if (headerRef.current) ro.observe(headerRef.current);
    if (blankRef.current) ro.observe(blankRef.current);
    return () => ro.disconnect();
  });

  useEffect(() => {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts) return;
    let alive = true;
    void fonts.ready.then(() => { if (alive) measure(); });
    return () => { alive = false; };
  }, []);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      const cs = getComputedStyle(el);
      const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const fit = avail > 0 ? Math.min(1, avail / PAGE_W) : 1;
      setFitScale((prev) => (Math.abs(prev - fit) < 0.002 ? prev : fit));
    };
    if (typeof ResizeObserver === "undefined") {
      const t = window.setTimeout(update, 0);
      return () => window.clearTimeout(t);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pages = useMemo(
    () => paginateRows({ rows, heights, headerHeight, blankHeight: isEmpty ? blankHeight : 0 }),
    [rows, heights, headerHeight, blankHeight, isEmpty],
  );
  const pageCount = pages.length;
  const scale = fitScale * (zoom / 100);
  const rowByKey = useMemo(() => new Map(rows.filter((r) => r.kind === "row").map((r) => [r.kind === "row" ? r.key : "", r])), [rows]);
  const stackScreenH = pageCount * PAGE_H + (pageCount - 1) * PAGE_GAP;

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
            value={docState.fontSize || "small"}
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
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("image")}><ImageIcon size={13} /> Photo</button>
          <button type="button" className="rc-insert-chip" onClick={() => insertStarter("page_break")}><SeparatorHorizontal size={13} /> Page Break</button>
        </div>
      )}

      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,.heic,.heif"
        className="rc-sr-only"
        onChange={onReplaceImageSelected}
      />

      {imageError && <div className="rc-doc-image-error rc-no-print">{imageError}</div>}

      <div className="rc-canvas-scroll" ref={canvasRef}>
        <div className="rc-pages-column" style={{ width: PAGE_W * scale }}>
          <div className="rc-pages-outer" style={{ width: PAGE_W * scale, height: stackScreenH * scale }}>
            <div
              className="rc-pages-inner rc-paper"
              style={{
                width: PAGE_W,
                height: stackScreenH,
                transform: scale !== 1 ? `scale(${scale})` : undefined,
                transformOrigin: "top left",
                fontFamily: RECAP_FONT_STACKS[docState.fontFamily || "sans"],
                "--rc-fs": RECAP_FONT_SCALES[docState.fontSize || "small"],
                "--rc-stack-print-h": `${pageCount * PAGE_H}px`,
              } as React.CSSProperties}
            >
              {pages.map((page, pi) => (
                <section
                  key={pi}
                  className="rc-page-sheet"
                  data-page={pi + 1}
                  aria-label={`Page ${pi + 1} of ${pageCount}`}
                  style={{
                    "--rc-top-screen": `${pi * (PAGE_H + PAGE_GAP)}px`,
                    "--rc-top-print": `${pi * PAGE_H}px`,
                  } as React.CSSProperties}
                >
                  {pi === 0 && (
                    <header className="rc-pdf-header" ref={headerRef}>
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
                  )}

                  {pi === 0 && isEmpty && (
                    <div className="rc-blank-state rc-no-print" ref={blankRef}>
                      <p className="rc-blank-title">Blank Letter Page</p>
                      <p className="rc-blank-copy">
                        Ask UniqBot on the right to pull any UniqEnergy well, pricing, volumes, charts, or AER offsets onto this page — or start typing directly.
                      </p>
                      <button type="button" className="rc-blank-btn" onClick={addBlankTextBlock}>
                        <Plus size={14} /> Start typing a section
                      </button>
                    </div>
                  )}

                  <footer className="rc-page-footer" aria-hidden="true">
                    <span className="rc-page-footer-left">
                      UniqEnergy{` · ${docState.reportTitle || "Post-Well Drilling Fluid Recap"}`}
                      {docState.wellName ? ` · ${docState.wellName}` : ""}
                    </span>
                    <span className="rc-page-footer-right">Page {pi + 1} of {pageCount}</span>
                  </footer>
                </section>
              ))}

              {pages.map((page, pi) =>
                pi > 0 && page.startedByBreak ? (
                  <div
                    key={`brk_${page.startedByBreak}`}
                    className="rc-manual-break rc-no-print"
                    style={{ top: pi * (PAGE_H + PAGE_GAP) - PAGE_GAP / 2 }}
                  >
                    <span className="rc-manual-break-pill">
                      <SeparatorHorizontal size={12} /> Manual page break
                      <button
                        type="button"
                        className="rc-manual-break-remove"
                        title="Remove this page break"
                        aria-label="Remove manual page break"
                        onClick={() => deleteBlock(page.startedByBreak as string)}
                      >
                        <X size={11} /> Remove
                      </button>
                    </span>
                  </div>
                ) : null,
              )}

              <div className="rc-page-rows">
                {pages.map((page, pi) =>
                  page.rows.map((placed) => {
                    const row = rowByKey.get(placed.key);
                    if (!row || row.kind !== "row") return null;
                    const contentTop = PAD_TOP + (pi === 0 ? headerHeight + (isEmpty ? blankHeight : 0) : 0) + placed.top;
                    return (
                      <div
                        key={placed.key}
                        ref={(el) => {
                          if (el) rowEls.current.set(placed.key, el);
                          else rowEls.current.delete(placed.key);
                        }}
                        className={`rc-page-row${row.half ? " is-half-row" : ""}`}
                        data-row-key={placed.key}
                        style={{
                          left: PAD_X,
                          width: CONTENT_W,
                          "--rc-top-screen": `${pi * (PAGE_H + PAGE_GAP) + contentTop}px`,
                          "--rc-top-print": `${pi * PAGE_H + contentTop}px`,
                          ...(placed.scale < 1 ? { transform: `scale(${placed.scale})`, transformOrigin: "top left" } : {}),
                        } as React.CSSProperties}
                      >
                        {row.ids.map((id) => {
                          const entry = blockById.get(id);
                          return entry ? renderBlock(entry.block, entry.index) : null;
                        })}
                      </div>
                    );
                  }),
                )}
              </div>
            </div>
          </div>

          <div className="rc-insert-below rc-no-print" role="toolbar" aria-label="Insert block at end">
            <span className="rc-insert-label">INSERT BLOCK</span>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("kpi")}><Gauge size={13} /> KPI Strip</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("map")}><MapPin size={13} /> Location Map</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("wb3d")}><Box size={13} /> 3D Wellbore</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("wb2d")}><GitBranch size={13} /> 2D Schematic</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("chart")}><BarChart3 size={13} /> Charts</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("table")}><Table2 size={13} /> Table</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("text")}><Type size={13} /> Text</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("image")}><ImageIcon size={13} /> Photo</button>
            <button type="button" className="rc-insert-chip" onClick={() => insertStarter("page_break")}><SeparatorHorizontal size={13} /> Page Break</button>
          </div>
        </div>
      </div>
      {selPop &&
        createPortal(
          <div
            ref={selPopRef}
            className={`rc-add-to-chat rc-no-print${selPop.below ? " is-below" : ""}`}
            style={{ left: selPop.x, top: selPop.y }}
            role="toolbar"
            aria-label="Add selection to UniqBot chat"
          >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => e.preventDefault()}
              onClick={addSelectionToChat}
            >
              <Sparkles size={12} /> Add to chat
            </button>
          </div>,
          document.body
        )}
    </section>
  );
}
