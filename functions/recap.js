import { dlsApprox } from "./wellplanner.js";
// Helpers for the Recap mini app backend (functions/recap-functions.js).
import * as XLSX from "xlsx";
import { extractText, getDocumentProxy } from "unpdf";

export const MODEL = "grok-4.3";
export const CHAT_URL = "https://api.x.ai/v1/chat/completions";
export const RESPONSES_URL = "https://api.x.ai/v1/responses";
export const WEB_SEARCH_MODEL = "grok-4-fast";
export const MAX_TOOL_ROUNDS = 8;
export const COMPACT_MSG_THRESHOLD = 14;
export const COMPACT_CHAR_THRESHOLD = 28_000;
export const KEEP_RECENT_MESSAGES = 8;

const RIG_SUFFIX = new Set([
  "drilling", "energy", "services", "service", "servicing", "well", "company", "co", "corp", "corporation",
  "inc", "ltd", "limited", "lp", "llc", "ulc", "plc",
]);
const PLACEHOLDER = new Set(["", "na", "n/a", "none", "unknown", "-", "—", "tbd"]);

const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const bare = (w) => w.toLowerCase().replace(/[.,]/g, "");

/** "Stampede Drilling" -> "Stampede", "Precision Drilling Corp" -> "Precision". */
export function shortCompany(contractor) {
  const name = clean(contractor);
  if (PLACEHOLDER.has(name.toLowerCase())) return "";
  const words = name.split(" ");
  while (words.length > 1 && RIG_SUFFIX.has(bare(words[words.length - 1]))) words.pop();
  return words.join(" ");
}

/** Extracts rig number on its own, stripping "Rig", "#" and leading company name. */
export function rigNumber(rig, contractor = "") {
  let n = clean(rig);
  if (PLACEHOLDER.has(n.toLowerCase())) return "";
  const co = shortCompany(contractor);
  if (co && n.toLowerCase().startsWith(co.toLowerCase())) {
    const rest = n.slice(co.length).trim();
    if (rest) n = rest;
  }
  n = n.replace(/^rig\b[\s#:-]*/i, "").replace(/^#+\s*/, "").trim();
  return n;
}

/** Formats rig label as "<Short Drilling Co> <Rig #>" (e.g. "Precision 22"). */
export function formatRigLabel(contractor, rig) {
  const co = shortCompany(contractor);
  const num = rigNumber(rig, contractor);
  if (co && num) return `${co} ${num}`;
  return co || num || "";
}

/** Always formats dates WITH the year (e.g., "Dec 14, 2026"). */
export function formatDateWithYear(input) {
  if (!input) return "";
  if (typeof input === "object" && typeof input._seconds === "number") {
    return formatDateWithYear(new Date(input._seconds * 1000).toISOString());
  }
  if (typeof input === "object" && typeof input.seconds === "number") {
    return formatDateWithYear(new Date(input.seconds * 1000).toISOString());
  }
  const s = String(input).trim();
  if (!s) return "";
  const d = new Date(s.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Unpacks a wellsApp/main/wells/{wellId} onedoc-v1 document (+ optional overflow parts). */
export function expandOneDocWell(main, parts = []) {
  if (!main || main.layout !== "onedoc-v1" || !main.x || typeof main.x !== "object") {
    return { root: main || {}, groups: {}, reports: {}, inventory: {} };
  }
  const root = { ...main };
  for (const key of ["x", "layout", "xParts", "xBytes"]) delete root[key];

  const all = {};
  for (const src of [main, ...parts]) {
    for (const [k, v] of Object.entries(src?.x || {})) all[k] = v;
  }
  const joined = {};
  const pieces = {};
  for (const [k, v] of Object.entries(all)) {
    const cut = k.indexOf("~");
    if (cut < 0) joined[k] = v;
    else {
      if (!pieces[k.slice(0, cut)]) pieces[k.slice(0, cut)] = [];
      pieces[k.slice(0, cut)][Number(k.slice(cut + 1))] = v;
    }
  }
  for (const [k, list] of Object.entries(pieces)) joined[k] = list.join("");

  const reports = {};
  try {
    const packed = JSON.parse(joined.reports || '{"sec":[],"r":[]}');
    for (const [rid, flat, refs] of packed.r || []) {
      const data = { ...flat };
      for (const [rk, idx] of Object.entries(refs || {})) data[rk] = packed.sec?.[idx];
      reports[rid] = data;
    }
  } catch { /* ignore malformed */ }

  const inventory = {};
  try {
    const inv = JSON.parse(joined.inv || '{"rows":[],"r":[]}');
    for (const [rid, enc] of inv.r || []) {
      const docs = {};
      for (const [pid, entry] of enc || []) {
        docs[pid] = entry.raw !== undefined
          ? entry.raw
          : { part: entry.part, lines: entry.i ? entry.i.split(",").map((tok) => inv.rows?.[parseInt(tok, 36)]) : [] };
      }
      inventory[rid] = docs;
    }
  } catch { /* ignore malformed */ }

  const groups = { reports };
  for (const key of Object.keys(joined).filter((k) => k.startsWith("g."))) {
    try {
      groups[key.slice(2)] = Object.fromEntries(JSON.parse(joined[key]));
    } catch { /* ignore */ }
  }
  return { root, groups, reports, inventory };
}

/** Strictly validates read-only BigQuery SQL and appends LIMIT 50 if absent. */
export function guardReadOnlySql(rawSql) {
  const sql = String(rawSql || "").trim();
  if (!sql) throw new Error("SQL query is empty.");
  // Strip single-line and block comments before checking leading keyword & forbidden tokens.
  const stripped = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim();
  if (!/^(SELECT|WITH)\b/i.test(stripped)) {
    throw new Error("Only read-only SELECT or WITH queries are allowed.");
  }
  if (/;\s*\S/.test(stripped)) {
    throw new Error("Multiple SQL statements are not allowed.");
  }
  const forbidden = /\b(INSERT|UPDATE|DELETE|MERGE|DROP|CREATE|ALTER|TRUNCATE|GRANT|REVOKE|EXECUTE|CALL|EXPORT|LOAD|COPY)\b/i;
  if (forbidden.test(stripped)) {
    throw new Error("Write, DDL, or administrative SQL statements are blocked.");
  }
  const cleanSql = sql.replace(/;\s*$/, "");
  if (!/\bLIMIT\s+\d+/i.test(stripped)) {
    return `${cleanSql}\nLIMIT 50`;
  }
  return cleanSql;
}

/** Extracts compact text from .xlsx, .xls, or .csv buffers using SheetJS (xlsx). */
export function extractXlsxText(buffer, maxRowsPerSheet = 140) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (!buf.length) return "";
  try {
    const wb = XLSX.read(buf, { type: "buffer", cellDates: true });
    const names = Array.isArray(wb.SheetNames) ? wb.SheetNames : [];
    if (!names.length) return "";
    const out = [];
    for (const sheetName of names.slice(0, 8)) {
      const sheet = wb.Sheets[sheetName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
      const lines = [];
      for (const row of rows.slice(0, maxRowsPerSheet)) {
        if (!Array.isArray(row)) continue;
        const cells = row.map((c) => clean(c));
        if (cells.some((c) => c !== "")) lines.push(cells.join(" | "));
      }
      if (lines.length) out.push(`[Sheet: ${sheetName}]\n${lines.join("\n")}`);
    }
    return out.join("\n\n").slice(0, 24_000);
  } catch {
    return "";
  }
}

/** Extracts text and page count from a PDF buffer using unpdf (PDF.js). Handles CID/ToUnicode fonts & compressed streams. */
export async function extractPdfWithMeta(buffer, maxChars = 28_000) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (!buf.length) return { text: "", pageCount: 0 };
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const pageCount = Number(pdf.numPages) || 0;
    const extracted = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(extracted?.text)
      ? extracted.text
      : typeof extracted?.text === "string"
        ? [extracted.text]
        : [];
    const formatted = pages
      .map((p, idx) => {
        const cleaned = String(p || "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
        return cleaned ? `--- Page ${idx + 1} ---\n${cleaned}` : "";
      })
      .filter(Boolean)
      .join("\n\n");
    return { text: formatted.slice(0, maxChars), pageCount };
  } catch {
    return { text: "", pageCount: 0 };
  }
}

/** Backwards-compatible wrapper returning extracted PDF text string. */
export async function extractPdfText(buffer) {
  const { text } = await extractPdfWithMeta(buffer);
  return text;
}

/** Normalizes and validates a Recap docState object. */
export function normalizeDocState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    title: typeof s.title === "string" && s.title.trim() ? s.title.trim().slice(0, 140) : "Untitled Recap",
    reportTitle: typeof s.reportTitle === "string" ? s.reportTitle.slice(0, 180) : "",
    wellName: typeof s.wellName === "string" ? s.wellName.slice(0, 180) : "",
    subtitle: typeof s.subtitle === "string" ? s.subtitle.slice(0, 220) : "",
    dateRange: typeof s.dateRange === "string" ? s.dateRange.slice(0, 120) : "",
    ...(["sans", "serif", "geometric", "mono"].includes(s.fontFamily) ? { fontFamily: s.fontFamily } : {}),
    ...(["small", "normal", "large"].includes(s.fontSize) ? { fontSize: s.fontSize } : {}),
    blocks: Array.isArray(s.blocks) ? s.blocks.map(normalizeBlock).filter(Boolean) : [],
  };
}

let blockSeq = 1;
const nextBlockId = () => `blk_${Date.now().toString(36)}_${(blockSeq++).toString(36)}`;

function normalizeBlockBody(b) {
  if (!b || typeof b !== "object") return null;
  const id = typeof b.id === "string" && b.id.trim() ? b.id.trim() : nextBlockId();
  const type = String(b.type || "");
  if (type === "page_break") return { id, type: "page_break" };
  if (type === "well_info") {
    return {
      id,
      type: "well_info",
      heading: clean(b.heading) || "Well Information",
      items: Array.isArray(b.items)
        ? b.items.map((it) => ({ label: clean(it?.label), value: clean(it?.value) })).filter((it) => it.label || it.value)
        : [],
    };
  }
  if (type === "text") {
    return {
      id,
      type: "text",
      heading: clean(b.heading),
      html: sanitizeHtml(typeof b.html === "string" ? b.html : (typeof b.text === "string" ? `<p>${escapeHtml(b.text)}</p>` : "")),
    };
  }
  if (type === "kpi_row") {
    return {
      id,
      type: "kpi_row",
      heading: clean(b.heading),
      items: Array.isArray(b.items)
        ? b.items.slice(0, 6).map((it) => ({
            label: clean(it?.label),
            value: clean(it?.value),
            subtext: clean(it?.subtext),
          }))
        : [],
    };
  }
  if (type === "table") {
    const columns = Array.isArray(b.columns) ? b.columns.map((c) => clean(c)) : [];
    const rows = Array.isArray(b.rows)
      ? b.rows.map((r) => (Array.isArray(r) ? r.map((c) => clean(c)) : []))
      : [];
    const out = { id, type: "table", heading: clean(b.heading), columns, rows };
    if (Array.isArray(b.totalRow) && b.totalRow.length) out.totalRow = b.totalRow.map((c) => clean(c));
    return out;
  }
  if (type === "chart") {
    const validTypes = ["line", "bar", "stacked_bar", "combo", "horizontal_bar", "area", "pie", "donut"];
    const chartType = validTypes.includes(b.chartType) ? b.chartType : "line";
    const labels = Array.isArray(b.labels) ? b.labels.map((l) => clean(l)) : [];
    const series = Array.isArray(b.series)
      ? b.series.map((s) => ({
          name: clean(s?.name) || "Series",
          values: Array.isArray(s?.values) ? s.values.map((v) => (v === null || v === "" ? null : Number(v))) : [],
          ...(s?.dashed ? { dashed: true } : {}),
          ...(s?.asLine ? { asLine: true } : {}),
        }))
      : [];
    return {
      id,
      type: "chart",
      heading: clean(b.heading) || "Chart",
      chartType,
      xLabel: clean(b.xLabel),
      yLabel: clean(b.yLabel),
      ...(clean(b.y2Label) ? { y2Label: clean(b.y2Label) } : {}),
      labels,
      series,
    };
  }
  if (type === "location_map") {
    const toNum = (v, fb = null) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
    const target = b.targetWell && typeof b.targetWell === "object"
      ? {
          name: clean(b.targetWell.name) || "Target Well",
          uwi: clean(b.targetWell.uwi),
          lat: toNum(b.targetWell.lat, 0),
          lng: toNum(b.targetWell.lng, 0),
        }
      : undefined;
    const offsetWells = Array.isArray(b.offsetWells)
      ? b.offsetWells.slice(0, 12).map((w) => ({
          name: clean(w?.name) || "Offset Well",
          uwi: clean(w?.uwi),
          lat: toNum(w?.lat, null),
          lng: toNum(w?.lng, null),
          ...(toNum(w?.distanceKm, null) !== null ? { distanceKm: toNum(w.distanceKm) } : {}),
        })).filter((w) => w.lat !== null && w.lng !== null)
      : [];
    // No linked well and no centre → keep 0/0 so the block shows its blank state instead of a sample Alberta location.
    const centerLat = toNum(b.centerLat, target?.lat ?? offsetWells[0]?.lat ?? 0);
    const centerLng = toNum(b.centerLng, target?.lng ?? offsetWells[0]?.lng ?? 0);
    // Fractional zooms are kept (the map auto-fits tightly and users can zoom by halves).
    const zoom = Math.max(3, Math.min(18, Math.round(toNum(b.zoom, 11) * 1000) / 1000));
    const mapStyle = b.mapStyle === "satellite" ? "satellite" : "terrain";
    return {
      id,
      type: "location_map",
      heading: clean(b.heading) || "Well Location Map",
      centerLat,
      centerLng,
      zoom,
      mapStyle,
      ...(target ? { targetWell: target } : {}),
      offsetWells,
      ...(clean(b.caption) ? { caption: clean(b.caption) } : {}),
    };
  }
  if (type === "wellbore_3d") {
    const toNum = (v, fb = null) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
    // 0 = blank block (manually inserted, no well linked yet) — never invent sample depths.
    const mdRaw = toNum(b.mdTotal, null);
    const blank = mdRaw === null ? !(Array.isArray(b.trajectory) && b.trajectory.length >= 2) : mdRaw <= 0;
    const mdTotal = blank ? 0 : Math.max(100, mdRaw);
    const tvdTotal = blank ? 0 : Math.max(100, Math.min(mdTotal, toNum(b.tvdTotal, Math.round(mdTotal * 0.58))));
    const kopMd = toNum(b.kopMd, null);
    const casingStrings = Array.isArray(b.casingStrings)
      ? b.casingStrings.slice(0, 8).map((c) => ({
          name: clean(c?.name) || "Casing",
          depthMd: toNum(c?.depthMd, 0),
          ...(clean(c?.color) ? { color: clean(c.color) } : {}),
        })).filter((c) => c.depthMd > 0)
      : [];
    const trajectory = Array.isArray(b.trajectory)
      ? b.trajectory.slice(0, 120).map((p) => ({
          md: toNum(p?.md, 0),
          tvd: toNum(p?.tvd, 0),
          ns: toNum(p?.ns, 0),
          ew: toNum(p?.ew, 0),
        }))
      : undefined;
    return {
      id,
      type: "wellbore_3d",
      heading: clean(b.heading) || "3D Wellbore View",
      wellName: clean(b.wellName),
      mdTotal,
      tvdTotal,
      ...(kopMd !== null && kopMd > 0 ? { kopMd } : {}),
      casingStrings,
      ...(trajectory && trajectory.length >= 2 ? { trajectory } : {}),
      ...(clean(b.caption) ? { caption: clean(b.caption) } : {}),
    };
  }
  if (type === "wellbore_2d") {
    const toNum = (v, fb = null) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
    // 0 = blank block (manually inserted, no well linked yet) — never invent sample depths.
    const mdRaw = toNum(b.mdTotal, null);
    const blank = mdRaw === null ? !(Array.isArray(b.trajectory) && b.trajectory.length >= 2) : mdRaw <= 0;
    const mdTotal = blank ? 0 : Math.max(100, mdRaw);
    const tvdTotal = blank ? 0 : Math.max(100, Math.min(mdTotal, toNum(b.tvdTotal, Math.round(mdTotal * 0.58))));
    const kopMd = toNum(b.kopMd, null);
    const horizontalDeparture = toNum(b.horizontalDeparture, null);
    const casingStrings = Array.isArray(b.casingStrings)
      ? b.casingStrings.slice(0, 8).map((c) => ({
          name: clean(c?.name) || "Casing",
          depthMd: toNum(c?.depthMd, 0),
          ...(toNum(c?.depthTvd, null) !== null ? { depthTvd: toNum(c.depthTvd) } : {}),
          ...(clean(c?.color) ? { color: clean(c.color) } : {}),
        })).filter((c) => c.depthMd > 0)
      : [];
    const formations = Array.isArray(b.formations)
      ? b.formations.slice(0, 10).map((f) => ({
          name: clean(f?.name),
          tvd: toNum(f?.tvd, null),
        })).filter((f) => f.name && f.tvd !== null && f.tvd > 0)
      : undefined;
    const trajectory = Array.isArray(b.trajectory)
      ? b.trajectory.slice(0, 120).map((p) => ({
          tvd: toNum(p?.tvd, 0),
          dep: toNum(p?.dep, 0),
        }))
      : undefined;
    return {
      id,
      type: "wellbore_2d",
      heading: clean(b.heading) || "2D Directional & Casing Schematic",
      wellName: clean(b.wellName),
      mdTotal,
      tvdTotal,
      ...(kopMd !== null && kopMd > 0 ? { kopMd } : {}),
      ...(horizontalDeparture !== null && horizontalDeparture >= 0 ? { horizontalDeparture } : {}),
      casingStrings,
      ...(formations && formations.length ? { formations } : {}),
      ...(trajectory && trajectory.length >= 2 ? { trajectory } : {}),
      ...(clean(b.caption) ? { caption: clean(b.caption) } : {}),
    };
  }
  if (type === "image") {
    const size = ["small", "medium", "full"].includes(b.size) ? b.size : undefined;
    return {
      id,
      type: "image",
      heading: clean(b.heading),
      src: typeof b.src === "string" ? b.src.trim() : "",
      caption: clean(b.caption),
      ...(size ? { size } : {}),
    };
  }
  return null;
}

const VISUAL_BLOCK_TYPES = new Set(["image", "chart", "location_map", "wellbore_3d", "wellbore_2d"]);

/** Keeps optional layout fields (width / height / align) that Grok or the editor set on a block. */
export function normalizeBlock(b) {
  const out = normalizeBlockBody(b);
  if (!out || out.type === "page_break") return out;
  if (b.width === "half" || b.width === "full") out.width = b.width;
  else delete out.width;
  if (VISUAL_BLOCK_TYPES.has(out.type) && ["sm", "md", "lg"].includes(b.height)) out.height = b.height;
  else delete out.height;
  if (out.type === "image") {
    if (["left", "center", "right"].includes(b.align)) out.align = b.align;
    else delete out.align;
    if (!out.src && typeof b.url === "string" && b.url.trim()) out.src = b.url.trim();
    if (out.src && !/^(https:\/\/|data:image\/)/i.test(out.src)) out.src = "";
  } else {
    delete out.align;
  }
  if (out.type === "location_map") {
    // Keep the user's own map framing and label placement when Grok edits the document.
    if (b.viewCustom === true) out.viewCustom = true;
    if (b.labelOffsets && typeof b.labelOffsets === "object" && !Array.isArray(b.labelOffsets)) {
      const cleanOffsets = {};
      for (const [k, v] of Object.entries(b.labelOffsets).slice(0, 20)) {
        const dx = Number(v && v.dx), dy = Number(v && v.dy);
        if (typeof k === "string" && k.length <= 120 && Number.isFinite(dx) && Number.isFinite(dy)) cleanOffsets[k] = { dx, dy };
      }
      if (Object.keys(cleanOffsets).length) out.labelOffsets = cleanOffsets;
    }
    if (Array.isArray(b.hiddenLabels)) {
      const list = b.hiddenLabels.filter((k) => typeof k === "string" && k.length <= 120).slice(0, 20);
      if (list.length) out.hiddenLabels = list;
    }
  }
  return out;
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Keeps only safe formatting tags for Recap text blocks. */
export function sanitizeHtml(html) {
  return String(html || "")
    .replace(/<(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

/** Applies one of the 5 document mutation tools to docState and returns a compact summary. */
export function applyDocMutation(docState, toolName, args = {}) {
  if (toolName === "set_document_header") {
    if (typeof args.title === "string" && args.title.trim()) docState.title = args.title.trim().slice(0, 140);
    if (typeof args.reportTitle === "string") docState.reportTitle = args.reportTitle.slice(0, 180);
    if (typeof args.wellName === "string") docState.wellName = args.wellName.slice(0, 180);
    if (typeof args.subtitle === "string") docState.subtitle = args.subtitle.slice(0, 220);
    if (typeof args.dateRange === "string") docState.dateRange = args.dateRange.slice(0, 120);
    return { ok: true, header: { title: docState.title, reportTitle: docState.reportTitle, wellName: docState.wellName, dateRange: docState.dateRange } };
  }
  if (toolName === "append_blocks") {
    const incoming = (Array.isArray(args.blocks) ? args.blocks : []).map(normalizeBlock).filter(Boolean);
    if (!incoming.length) return { ok: false, error: "No valid blocks provided." };
    const afterId = typeof args.afterBlockId === "string" ? args.afterBlockId.trim() : "";
    if (afterId) {
      const idx = docState.blocks.findIndex((b) => b.id === afterId);
      if (idx >= 0) {
        docState.blocks.splice(idx + 1, 0, ...incoming);
      } else {
        docState.blocks.push(...incoming);
      }
    } else {
      docState.blocks.push(...incoming);
    }
    return { ok: true, addedIds: incoming.map((b) => b.id), totalBlocks: docState.blocks.length };
  }
  if (toolName === "update_block") {
    const id = String(args.blockId || "").trim();
    const idx = docState.blocks.findIndex((b) => b.id === id);
    if (idx < 0) return { ok: false, error: `Block '${id}' not found.` };
    const merged = normalizeBlock({ ...docState.blocks[idx], ...(args.patch || {}), id });
    if (!merged) return { ok: false, error: "Invalid block patch." };
    docState.blocks[idx] = merged;
    return { ok: true, updatedId: id };
  }
  if (toolName === "delete_blocks") {
    const ids = new Set(Array.isArray(args.blockIds) ? args.blockIds.map(String) : []);
    const before = docState.blocks.length;
    docState.blocks = docState.blocks.filter((b) => !ids.has(b.id));
    return { ok: true, removed: before - docState.blocks.length, totalBlocks: docState.blocks.length };
  }
  if (toolName === "reorder_blocks") {
    const order = Array.isArray(args.blockIds) ? args.blockIds.map(String) : [];
    const byId = new Map(docState.blocks.map((b) => [b.id, b]));
    const next = [];
    for (const id of order) {
      if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
    }
    for (const rest of byId.values()) next.push(rest);
    docState.blocks = next;
    return { ok: true, blockIds: docState.blocks.map((b) => b.id) };
  }
  return { ok: false, error: `Unknown doc tool: ${toolName}` };
}

/** Checks if message history should be compacted into memorySummary. */
export function needsCompaction(messages) {
  if (!Array.isArray(messages) || messages.length <= COMPACT_MSG_THRESHOLD) {
    const chars = (messages || []).reduce((sum, m) => sum + String(m?.content || "").length, 0);
    return chars > COMPACT_CHAR_THRESHOLD && (messages || []).length > KEEP_RECENT_MESSAGES;
  }
  return true;
}

// ---------- Uniq Wells readers (field names match src/wells/reports/model.ts, pricingFromDoc.ts, fluids/docsModel.ts) ----------
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const numOrNull = (v) => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const posOrNull = (v) => { const n = numOrNull(v); return n != null && n > 0 ? n : null; };
const round2 = (n) => (n == null ? null : Math.round(n * 100) / 100);
const listOf = (v) => {
  if (Array.isArray(v)) return v.filter(Boolean);
  if (v && typeof v === "object") return Object.keys(v).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((k) => v[k]).filter(Boolean);
  return [];
};
/** Inventory part lines: stored either as lines: [...] or as a value: { key: line } map. */
const invLines = (d) => (Array.isArray(d?.lines) ? d.lines : Object.values(obj(d?.value))).filter((x) => x && typeof x === "object");

/** The mud check that matches the report's fluid system (falls back to the first filled one). Same as mudOf() in src/wells/reports/model.ts. */
function mudOf(report) {
  const map = obj(report?.mudProperties);
  const t = String(report?.propertyType || "").toLowerCase();
  const key = t.includes("brine") ? "brine" : t.includes("oil") ? "oilbased" : t.includes("weight") && !t.includes("unweight") ? "waterbasedweighted" : "waterbasedunweighted";
  return obj(map[key] && Object.keys(map[key]).length > 2 ? map[key] : Object.values(map).find((m) => m && Object.keys(m).length > 2));
}
const mudTaken = (m) => !!(m.time || numOrNull(m.phStripMeter) != null || numOrNull(m.ph) != null || posOrNull(m.temprature));

/** "2026-09-16_13-31-44" / ISO / JS date strings -> "Sep 16, 2026". */
function dayWithYear(v) {
  const s = String(v || "");
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return formatDateWithYear(m ? m[1] : v);
}

function sortedReportEntries(reportsMap) {
  return Object.entries(reportsMap || {})
    .map(([rid, r]) => ({ rid, ...obj(r) }))
    .sort((a, b) => (numOrNull(a.reportNumber) ?? 0) - (numOrNull(b.reportNumber) ?? 0)
      || String(a.reportDay || "").localeCompare(String(b.reportDay || "")) || a.rid.localeCompare(b.rid));
}

const VOLUME_KEYS = ["downhole", "cuttings", "shakersCentrifuge", "holeEnlargement", "other", "totalVol", "totalStorageVol"];

/** One clean row per daily mud report. */
export function summarizeWellReports(reportsMap) {
  return sortedReportEntries(reportsMap).map((r) => {
    const info = obj(obj(r.drilling).drillinginfo);
    const m = mudOf(r);
    const taken = mudTaken(m);
    const v = obj(r.volumes);
    const c = obj(r.costs);
    const md = posOrNull(info.depthMD);
    let tvd = posOrNull(m.depthTVD);
    if (tvd != null && md != null && tvd > md + 1) tvd = null;
    const volumes = {};
    for (const k of VOLUME_KEYS) { const n = numOrNull(v[k]); if (n) volumes[k] = n; }
    const notes = obj(r.notes);
    const summary = String(notes.summary || "").trim();
    const recommendation = String(notes.recommendation || notes.recommendations || "").trim();
    const services = obj(r.services);
    const otherServices = (Array.isArray(r.otherServices) ? r.otherServices : []).filter((o) => o && typeof o === "object")
      .map((o) => ({ description: String(o.description || o.name || ""), quantity: o.quantity ?? null, ticketNumber: String(o.ticketNumber || ""), price: numOrNull(o.price) }));
    return {
      reportId: r.rid,
      reportNumber: numOrNull(r.reportNumber),
      date: dayWithYear(r.reportDay || r.date),
      section: String(r.holeSectionType || ""),
      fluidSystem: String(r.propertyType || ""),
      activity: String(info.activity || ""),
      depthMd: md,
      depthTvd: tvd,
      inclination: numOrNull(info.inclination),
      density: posOrNull(m.density),
      funnelViscosity: posOrNull(m.funnelViscosity),
      pv: taken ? numOrNull(m.plasticVis) : null,
      yp: taken ? numOrNull(m.yieldPoint) : null,
      fluidLoss: taken ? numOrNull(m.fluidLoss) : null,
      ph: taken ? (numOrNull(m.phStripMeter) ?? numOrNull(m.ph)) : null,
      temp: taken ? posOrNull(m.temprature) : null,
      losses: numOrNull(v.totalLosses),
      activeVolume: numOrNull(v.totalTankVol),
      ...(Object.keys(volumes).length ? { volumes } : {}),
      dailyProductCost: numOrNull(c.dailyProductCost),
      dailyServiceCost: numOrNull(c.dailyServiceCost),
      dailyTotalCost: numOrNull(c.dailyTotalCost),
      cumProductCost: numOrNull(c.totalProductCost),
      cumServiceCost: numOrNull(c.totalServiceCost),
      cumTotalCost: numOrNull(c.totalDailyCosts),
      ...(services.description || numOrNull(services.price) != null ? { dailyService: { description: String(services.description || ""), price: numOrNull(services.price) } } : {}),
      ...(otherServices.length ? { otherServices } : {}),
      notes: summary.slice(0, 600),
      ...(recommendation ? { recommendations: recommendation.slice(0, 600) } : {}),
    };
  });
}

/** Chemical usage + pricing across the well, plus well cost totals and a per-report cost breakdown. */
export function summarizeWellProducts(expanded) {
  const reports = sortedReportEntries(expanded?.reports);
  const inventory = obj(expanded?.inventory);
  const priceKey = (name, unit) => String(name || "").trim().toLowerCase() + "|" + String(unit || "").trim().toLowerCase();
  const prices = new Map();
  const remember = (l) => {
    const p = numOrNull(l?.price);
    if (!l?.productname || p == null || !(p > 0)) return;
    prices.set(priceKey(l.productname, l.unit), p);
    if (!prices.has(priceKey(l.productname, ""))) prices.set(priceKey(l.productname, ""), p);
  };
  for (const inv of Object.values(inventory)) {
    for (const part of ["initials", "used", "remainingInventoryAfterReport"]) for (const l of invLines(obj(inv)[part])) remember(l);
  }
  for (const l of invLines(obj(expanded?.groups?.inventory).remainingAtEnd)) remember(l);

  const byName = new Map();
  const byReport = [];
  for (const r of reports) {
    const used = [];
    for (const l of invLines(obj(inventory[r.rid]).used)) {
      const qty = numOrNull(l.used) || 0;
      if (!(qty > 0)) continue;
      const name = String(l.productname || l.name || l.productName || "").trim();
      if (!name) continue;
      const unit = String(l.unit || "").trim();
      const price = numOrNull(l.price) ?? prices.get(priceKey(name, unit)) ?? prices.get(priceKey(name, "")) ?? null;
      const key = priceKey(name, unit);
      const prev = byName.get(key) || { name, unit, used: 0, unitPrice: null };
      prev.used += qty;
      if (prev.unitPrice == null && price != null && price > 0) prev.unitPrice = price;
      byName.set(key, prev);
      used.push({ name, unit, used: qty });
    }
    const c = obj(r.costs);
    if (used.length || Object.keys(c).length) {
      byReport.push({
        reportNumber: numOrNull(r.reportNumber),
        date: dayWithYear(r.reportDay || r.date),
        dailyProductCost: numOrNull(c.dailyProductCost),
        dailyServiceCost: numOrNull(c.dailyServiceCost),
        dailyTotalCost: numOrNull(c.dailyTotalCost),
        cumTotalCost: numOrNull(c.totalDailyCosts),
        productsUsed: used,
      });
    }
  }

  // Fall back to the well's derived products totals if no per-report used lines were stored.
  if (!byName.size) {
    for (const p of Object.values(obj(expanded?.groups?.products))) {
      const used = numOrNull(p?.totalUsed) || 0;
      if (!(used > 0) || !p?.name) continue;
      const unit = String(p.unit || "").trim();
      byName.set(priceKey(p.name, unit), { name: String(p.name), unit, used, unitPrice: prices.get(priceKey(p.name, unit)) ?? prices.get(priceKey(p.name, "")) ?? null });
    }
  }

  const products = [...byName.values()]
    .map((p) => ({ name: p.name, unit: p.unit, used: round2(p.used), unitPrice: round2(p.unitPrice), totalCost: p.unitPrice != null ? round2(p.used * p.unitPrice) : null }))
    .sort((a, b) => (b.totalCost || 0) - (a.totalCost || 0) || (b.used || 0) - (a.used || 0));

  const withCosts = reports.filter((r) => Object.keys(obj(r.costs)).length);
  const last = obj(withCosts[withCosts.length - 1]?.costs);
  const lineTotal = products.reduce((s, p) => s + (p.totalCost || 0), 0);
  const chemicalCost = numOrNull(last.totalProductCost) ?? (lineTotal ? lineTotal : null);
  const servicesCost = numOrNull(last.totalServiceCost);
  const totalWellCost = numOrNull(last.totalDailyCosts) ?? (chemicalCost != null || servicesCost != null ? (chemicalCost || 0) + (servicesCost || 0) : null);
  return {
    chemicalCost: round2(chemicalCost),
    servicesCost: round2(servicesCost),
    totalWellCost: round2(totalWellCost),
    productCount: products.length,
    products: products.slice(0, 45),
    byReport: byReport.slice(0, 60),
  };
}

/** Every PDF/photo entry stored on the well (groups.documents pages -> entries). */
function documentEntries(expanded) {
  return Object.values(obj(expanded?.groups?.documents)).flatMap((page) => listOf(obj(page).entries)).filter((e) => e && typeof e === "object");
}
const docCategory = (e) => {
  const s = String(e.source || "");
  if (s === "pdfs" || s === "pdfsAutoReportSubmitted") return "mudReport";
  if (s === "tickets") return "ticket";
  if (s === "wellphotos") return "photo";
  return "file";
};

/** Tickets: ticket PDFs in groups.documents plus received / returned / transfer tickets in groups.inventory. */
export function summarizeWellTickets(expanded) {
  const out = [];
  for (const e of documentEntries(expanded)) {
    if (docCategory(e) !== "ticket") continue;
    out.push({ name: String(e.name || e.key || ""), date: dayWithYear(e.date), kind: e.money ? "costSummary" : "ticketPdf", pdfUrl: e.pdfUrl || "" });
  }
  const inv = obj(expanded?.groups?.inventory);
  for (const kind of ["received", "returned", "transfers"]) {
    for (const t of listOf(obj(inv[kind]).entries)) {
      if (!t || typeof t !== "object") continue;
      out.push({
        name: String(t.ticket || t.description || ""),
        date: dayWithYear(t.date),
        kind: String(t.kind || kind),
        reportNumber: numOrNull(t.reportNumber),
        description: String(t.description || "").slice(0, 200),
        products: listOf(t.products).map((p) => ({ name: String(p.name || ""), qty: numOrNull(p.qty), unit: String(p.unit || "").trim() })),
      });
    }
  }
  return out.slice(0, 60);
}

/** Documents: mud report PDFs, files and photos (tickets are listed by summarizeWellTickets). */
export function summarizeWellDocuments(expanded) {
  return documentEntries(expanded)
    .filter((e) => docCategory(e) !== "ticket")
    .map((e) => ({ name: String(e.name || e.key || ""), category: e.money ? "costSummary" : docCategory(e), date: dayWithYear(e.date), pdfUrl: e.pdfUrl || "" }))
    .slice(0, 80);
}

/**
 * Recap tool convert_lsd_to_latlng: converts up to 50 Alberta DLS locations / UWIs
 * (e.g. "10-25-067-11W5", "100/10-25-067-11W5/00") to approximate lat/lng using the same
 * survey maths Well Planner uses (dlsApprox in wellplanner.js).
 */
export function convertLsdLocations(locations) {
  const list = Array.isArray(locations) ? locations : (typeof locations === "string" ? [locations] : []);
  return list.slice(0, 50).map((raw) => {
    const location = String(raw ?? "").trim().slice(0, 80);
    if (!location) return { location, lat: null, lng: null, ok: false, error: "Empty location." };
    const hit = dlsApprox(location);
    if (!hit) return { location, lat: null, lng: null, ok: false, error: "Could not read this as an LSD-Section-Township-Range W Meridian location." };
    return { location, lat: hit.lat, lng: hit.lon, ok: true };
  });
}

/** Surface coordinates of a Uniq Wells document. wellsApp/main/wells stores longitude as `lon`. */
export function wellLatLng(root = {}, derived = (root && typeof root.derived === "object" && root.derived) || {}) {
  const num = (v) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
  const r = root || {};
  const d = derived || {};
  return {
    lat: num(r.lat) ?? num(r.latitude) ?? num(r.surfaceLat) ?? num(d.lat) ?? null,
    lng: num(r.lng) ?? num(r.lon) ?? num(r.longitude) ?? num(r.surfaceLng) ?? num(d.lng) ?? num(d.lon) ?? null,
  };
}

/**
 * Cleans the `references` array sent by the Recap editor (blocks / highlighted text the
 * user pointed UniqBot at). Returns [] when omitted or malformed.
 */
export function sanitizeReferences(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const r of raw.slice(0, 20)) {
    if (!r || typeof r !== "object") continue;
    const blockId = typeof r.blockId === "string" ? r.blockId.trim().slice(0, 120) : "";
    if (!blockId) continue;
    const quotedText = typeof r.quotedText === "string" ? r.quotedText.replace(/\s+/g, " ").trim().slice(0, 400) : "";
    const key = `${blockId}\u0000${quotedText}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      blockId,
      blockType: typeof r.blockType === "string" ? r.blockType.trim().slice(0, 40) : "",
      blockLabel: typeof r.blockLabel === "string" ? r.blockLabel.trim().slice(0, 160) : "",
      ...(quotedText ? { quotedText } : {}),
    });
    if (out.length >= 10) break;
  }
  return out;
}

/**
 * Builds the [REFERENCED IN DOCUMENT] context block placed alongside the user's message.
 * Lists each referenced blockId, its type/label, its current position in docState.blocks,
 * and any highlighted text. Returns "" when there are no references.
 */
export function formatReferencedContext(references, blocks = []) {
  if (!Array.isArray(references) || !references.length) return "";
  const list = Array.isArray(blocks) ? blocks : [];
  const lines = [
    "[REFERENCED IN DOCUMENT]",
    "The user pointed at these exact parts of the PDF. Words like \"this\", \"it\", \"this one\", \"here\" in the user's message refer to them:",
  ];
  references.forEach((r, i) => {
    let where;
    if (r.blockId === "header") {
      where = "the document header (use set_document_header)";
    } else {
      const idx = list.findIndex((b) => b && b.id === r.blockId);
      where = idx >= 0 ? `position ${idx + 1} of ${list.length} (index ${idx})` : "no longer in the document (it may have been deleted or replaced)";
    }
    const cur = r.blockId === "header" ? null : list.find((b) => b && b.id === r.blockId);
    const type = (cur && cur.type) || r.blockType || "unknown";
    const label = r.blockLabel || (cur && cur.heading) || type;
    let line = `${i + 1}. blockId "${r.blockId}" — type: ${type}, label: "${label}", ${where}`;
    if (cur && cur.type === "image" && isSafeHttpsUrl(cur.src)) line += `, imageSrc: "${cur.src}"`;
    if (r.quotedText) line += `, highlighted text: "${r.quotedText}"`;
    lines.push(line);
  });
  return lines.join("\n");
}

/**
 * Validates that a string is a safe public https:// URL (blocks localhost/private IP ranges).
 */
export function isSafeHttpsUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2000 || !/^https:\/\//i.test(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (!h || h === "localhost" || h === "::1" || h === "[::1]" || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Sanitizes an array (or single string) of source image URLs for image-to-image editing/combining.
 */
export function sanitizeSourceImageUrls(raw, max = 4) {
  const list = Array.isArray(raw) ? raw : (typeof raw === "string" ? [raw] : []);
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (!isSafeHttpsUrl(item)) continue;
    const url = item.trim();
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(url);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Extracts safe https:// image URLs from referenced document blocks of type "image".
 */
export function collectReferencedImageUrls(references, blocks = [], max = 4) {
  if (!Array.isArray(references) || !references.length) return [];
  const list = Array.isArray(blocks) ? blocks : [];
  const out = [];
  const seen = new Set();
  for (const r of references) {
    if (!r || !r.blockId || r.blockId === "header") continue;
    const cur = list.find((b) => b && b.id === r.blockId);
    if (!cur || cur.type !== "image" || !isSafeHttpsUrl(cur.src)) continue;
    const url = cur.src.trim();
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({
      blockId: cur.id,
      label: r.blockLabel || cur.heading || cur.caption || "Referenced image",
      url,
    });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Builds a multimodal user message content array with detail: "high" for Grok vision,
 * deduplicating image URLs and capping at maxImages.
 */
export function buildUserMultimodalContent(userText, imageUrls = [], maxImages = 6) {
  const unique = [];
  const seen = new Set();
  for (const img of Array.isArray(imageUrls) ? imageUrls : []) {
    const url = typeof img === "string" ? img.trim() : String(img?.url || "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    unique.push(url);
    if (unique.length >= maxImages) break;
  }
  if (!unique.length) return userText;
  return [
    { type: "text", text: userText },
    ...unique.map((url) => ({ type: "image_url", image_url: { url, detail: "high" } })),
  ];
}

/**
 * Converts sanitized chat history messages into LLM messages, preserving previously uploaded
 * image URLs in text notes and attaching up to maxHistoryImages recent images as multimodal
 * vision parts so follow-up turns ("fix that image I just shared") can see and edit them.
 */
export function buildHistoryLlmMessages(history = [], maxHistoryImages = 4) {
  const list = Array.isArray(history) ? history : [];
  const visionSlots = new Map();
  const seenVision = new Set();
  let remaining = Math.max(0, maxHistoryImages);
  for (let i = list.length - 1; i >= 0 && remaining > 0; i--) {
    const m = list[i];
    if (!m || m.role !== "user" || !Array.isArray(m.attachments)) continue;
    const urls = [];
    for (const a of m.attachments) {
      if (remaining <= 0) break;
      if (!a || !isSafeHttpsUrl(a.storageUrl)) continue;
      const mime = String(a.mimeType || "").toLowerCase();
      const name = String(a.name || "").toLowerCase();
      if (!mime.startsWith("image/") && !/\.(png|jpe?g|webp|gif)$/.test(name)) continue;
      const url = a.storageUrl.trim();
      if (seenVision.has(url)) continue;
      seenVision.add(url);
      urls.push(url);
      remaining--;
    }
    if (urls.length) visionSlots.set(i, urls);
  }

  return list.map((m, i) => {
    const baseText = String(m.content || "");
    const atts = m.role === "user" && Array.isArray(m.attachments) ? m.attachments : [];
    const notes = [];
    for (const a of atts) {
      if (!a || !isSafeHttpsUrl(a.storageUrl)) continue;
      const mime = String(a.mimeType || "").toLowerCase();
      const name = String(a.name || "image").slice(0, 120);
      if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name)) {
        notes.push(`[Previously attached image: ${name} — REAL URL: ${a.storageUrl.trim()}]`);
      }
    }
    const text = notes.length ? [baseText, ...notes].filter(Boolean).join("\n\n") : baseText;
    const imgs = visionSlots.get(i);
    if (imgs && imgs.length) {
      return { role: m.role, content: buildUserMultimodalContent(text, imgs, imgs.length) };
    }
    return { role: m.role, content: text };
  });
}

function cleanSourceTitle(rawTitle, url) {
  const t = String(rawTitle || "").replace(/\s+/g, " ").trim();
  if (t && !/^\d+$/.test(t)) return t.slice(0, 160);
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./i, "");
  } catch {
    return url.slice(0, 80);
  }
}

/**
 * Parses an xAI /v1/responses web_search payload into { summary, sources: [{ title, url }] }.
 */
export function parseWebSearchResponse(data, maxSummaryChars = 8000, maxSources = 10) {
  const output = Array.isArray(data?.output) ? data.output : [];
  const textParts = [];
  const sources = [];
  const seenUrls = new Set();

  const pushSource = (url, title) => {
    if (sources.length >= maxSources || typeof url !== "string") return;
    const u = url.trim();
    if (!/^https?:\/\//i.test(u) || seenUrls.has(u)) return;
    seenUrls.add(u);
    sources.push({ title: cleanSourceTitle(title, u), url: u });
  };

  for (const item of output) {
    if (!item || item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (!part || part.type !== "output_text") continue;
      if (typeof part.text === "string" && part.text.trim()) {
        textParts.push(part.text.trim());
      }
      if (Array.isArray(part.annotations)) {
        for (const ann of part.annotations) {
          if (ann && ann.type === "url_citation" && ann.url) {
            pushSource(ann.url, ann.title);
          }
        }
      }
    }
  }

  if (Array.isArray(data?.citations)) {
    for (const c of data.citations) {
      if (typeof c === "string") pushSource(c, "");
      else if (c && typeof c === "object" && c.url) pushSource(c.url, c.title);
    }
  }

  const rawSummary = textParts.join("\n\n");
  const summary = rawSummary
    .replace(/\[\[\d+\]\]\(https?:\/\/[^)\s]+\)/g, "")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, maxSummaryChars);

  return { summary, sources };
}
