// Pure helpers for the Recap mini app backend (functions/recap-functions.js).
// Zero external dependencies — uses only Node 22 built-ins (zlib).
import zlib from "node:zlib";

export const MODEL = "grok-4.3";
export const CHAT_URL = "https://api.x.ai/v1/chat/completions";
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

/** Extracts compact text from a .xlsx buffer using pure Node zlib (no external packages). */
export function extractXlsxText(buffer, maxRowsPerSheet = 120) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const files = unzipEntries(buf);
  const sharedStringsXml = files.get("xl/sharedStrings.xml") || "";
  const sharedStrings = [];
  if (sharedStringsXml) {
    const siMatches = sharedStringsXml.match(/<si[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const texts = [...si.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]));
      sharedStrings.push(texts.join(""));
    }
  }

  const sheetNames = [...files.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (!sheetNames.length) return "";
  const out = [];
  for (const sheetPath of sheetNames.slice(0, 6)) {
    const xml = files.get(sheetPath) || "";
    const rows = [];
    const rowMatches = xml.match(/<row\b[\s\S]*?<\/row>/g) || [];
    for (const rowXml of rowMatches.slice(0, maxRowsPerSheet)) {
      const cells = [];
      const cellMatches = rowXml.match(/<c\b[\s\S]*?(?:<\/c>|\/>)/g) || [];
      for (const cellXml of cellMatches) {
        const typeMatch = cellXml.match(/\bt="([^"]+)"/);
        const cellType = typeMatch ? typeMatch[1] : "";
        if (cellType === "inlineStr") {
          const t = cellXml.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/);
          cells.push(t ? decodeXml(t[1]) : "");
        } else {
          const v = cellXml.match(/<v>([\s\S]*?)<\/v>/);
          if (!v) { cells.push(""); continue; }
          if (cellType === "s") {
            const idx = Number(v[1]);
            cells.push(Number.isFinite(idx) ? (sharedStrings[idx] ?? "") : "");
          } else {
            cells.push(decodeXml(v[1]));
          }
        }
      }
      if (cells.some((c) => c.trim() !== "")) rows.push(cells.join(" | "));
    }
    if (rows.length) {
      const label = sheetPath.split("/").pop().replace(/\.xml$/i, "");
      out.push(`[Sheet: ${label}]\n${rows.join("\n")}`);
    }
  }
  return out.join("\n\n").slice(0, 18_000);
}

function decodeXml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/** Minimal ZIP reader for XLSX files (supports stored=0 and deflate=8). */
function unzipEntries(buf) {
  const map = new Map();
  // Find End of Central Directory signature 0x06054b50
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return map;
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdEntries = buf.readUInt16LE(eocd + 10);
  let pos = cdOffset;
  for (let i = 0; i < cdEntries && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    if (!name.endsWith(".xml")) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const slice = buf.subarray(dataStart, dataStart + compSize);
    try {
      const raw = method === 0 ? slice : method === 8 ? zlib.inflateRawSync(slice) : null;
      if (raw) map.set(name, raw.toString("utf8"));
    } catch { /* skip unreadable entry */ }
  }
  return map;
}

/** Lightweight text extraction from PDF buffers (uncompressed & FlateDecode streams). */
export function extractPdfText(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const latin = buf.toString("latin1");
  const chunks = [];
  const collectTextOps = (str) => {
    // Match (...) Tj and [...] TJ PDF text operators
    for (const m of str.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g)) {
      const t = unescapePdfString(m[1]).trim();
      if (t) chunks.push(t);
    }
    for (const m of str.matchAll(/\[([^\]]+)\]\s*TJ/g)) {
      const parts = [...m[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)]
        .map((p) => unescapePdfString(p[1]))
        .join("");
      if (parts.trim()) chunks.push(parts.trim());
    }
  };
  collectTextOps(latin);
  // Also inflate FlateDecode streams
  let idx = 0;
  let streamsChecked = 0;
  while (streamsChecked < 60) {
    const sStart = latin.indexOf("stream", idx);
    if (sStart < 0) break;
    const sEnd = latin.indexOf("endstream", sStart + 6);
    if (sEnd < 0) break;
    streamsChecked++;
    let bodyStart = sStart + 6;
    if (buf[bodyStart] === 0x0d && buf[bodyStart + 1] === 0x0a) bodyStart += 2;
    else if (buf[bodyStart] === 0x0a || buf[bodyStart] === 0x0d) bodyStart += 1;
    const slice = buf.subarray(bodyStart, sEnd);
    try {
      const inflated = zlib.inflateSync(slice).toString("latin1");
      if (inflated.includes("Tj") || inflated.includes("TJ")) collectTextOps(inflated);
    } catch { /* not zlib or non-text stream */ }
    idx = sEnd + 9;
  }
  return chunks.join(" ").replace(/\s+/g, " ").trim().slice(0, 18_000);
}

function unescapePdfString(s) {
  return s
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\([()\\])/g, "$1")
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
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

export function normalizeBlock(b) {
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
    const chartType = b.chartType === "bar" ? "bar" : "line";
    const labels = Array.isArray(b.labels) ? b.labels.map((l) => clean(l)) : [];
    const series = Array.isArray(b.series)
      ? b.series.map((s) => ({
          name: clean(s?.name) || "Series",
          values: Array.isArray(s?.values) ? s.values.map((v) => (v === null || v === "" ? null : Number(v))) : [],
          ...(s?.dashed ? { dashed: true } : {}),
        }))
      : [];
    return {
      id,
      type: "chart",
      heading: clean(b.heading) || "Chart",
      chartType,
      xLabel: clean(b.xLabel),
      yLabel: clean(b.yLabel),
      labels,
      series,
    };
  }
  if (type === "image") {
    const size = ["small", "medium", "full"].includes(b.size) ? b.size : "medium";
    return {
      id,
      type: "image",
      heading: clean(b.heading),
      src: typeof b.src === "string" ? b.src : "",
      caption: clean(b.caption),
      size,
    };
  }
  return null;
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
