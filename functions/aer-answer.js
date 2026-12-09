// AER answers: the site asks the xAI Grok API directly. Grok may call read-only, parameterized BigQuery queries against
// the public AER / Petrinex copy (Alberta and Saskatchewan) in uniqenergy-de71c.aer and, for people with the Wells mini app,
// our mud man app data in uniqenergy-de71c.wells. It hands back its answer as blocks the AER pages show (text, table,
// file, image, sources) plus files: documents Grok designs itself in HTML/CSS (create_document -> PDF, PNG, JPG, HTML,
// rendered by the sandboxed aerRender function), maps on OpenStreetMap tiles (render_map), and CSV, styled Excel, quick
// chart PNGs and existing report PDFs built from query results. The old fixed PDF template is only a fallback.
// Pure logic with injected fetch, token getter and storage so tests never touch the network.
// Guards: every query is dry-run first and must be one SELECT that reads only the allowed datasets, under a bytes cap; the
// real run sets maximumBytesBilled too. Tool rounds, calls per round, rows returned and the total bytes per answer are capped.
// Inventory Bot data (Xpress, MIM, inventoryBot/*) is not in BigQuery and is never readable here.
// No prices or dollar figures in any block (same checks the AER bot wrapper used).
import { AER_TABLES, WELLS_TABLES } from "./aer-schema.js";
import { CONTENT_TYPES, buildPdf, buildXlsx, chartSvg, mapSvg, svgToPng } from "./aer-files.js";
import { BRAND, assetList, inlineAssets } from "./aer-assets.js";
import { BASEMAPS, SHAPES, layerPoints, mapSpec, renderOsmMap } from "./aer-maps.js";

export const AER_MODEL = "grok-4.3";
export const CHAT_URL = "https://api.x.ai/v1/chat/completions";
export const BQ = Object.freeze({ project: "uniqenergy-de71c", dataset: "aer", location: "northamerica-northeast2" });
export const DATASETS = Object.freeze({ public: ["aer"], withWells: ["aer", "wells"] });
/** Datasets one person may read: the public copy always, our app data only with the Wells mini app. */
export const datasetsFor = (allowedSources = []) => (allowedSources.includes("wells") ? [...DATASETS.withWells] : [...DATASETS.public]);
export const ANSWER_LIMITS = Object.freeze({
  maxRounds: 10, maxCallsPerRound: 4, maxQueryBytes: 3e9, maxAnswerBytes: 20e9, toolRows: 200, toolChars: 40_000,
  csvRows: 20_000, csvBytes: 20 * 1024 * 1024, files: 8, documents: 4, maps: 4, reviews: 2, previewPages: 4, docDataRows: 2000, docHtmlBytes: 6 * 1024 * 1024, reportPdfs: 5, fileBytes: 20 * 1024 * 1024, mapPoints: 300, chartRows: 2000, tableRows: 500, blocks: 30, grokTimeoutMs: 240_000, queryTimeoutMs: 90_000, deadlineMs: 8 * 60_000,
});

const MONEY_KEY = /price|cost|invoice|^gst$|^pst$|^hst$|sale|amount|pricelist|accounting|discount|revenue|dollar|\$/i;
const MONEY_TEXT = /\$\s?\d|\d\s?\$|\b(?:CAD|USD)\b|\bdollars?\b|\bper\s+(?:barrel|bbl|m3|m³|tonne)\s+price/i;
export const hasMoney = (value) => typeof value === "string" && MONEY_TEXT.test(value);
export const moneyKey = (value) => typeof value === "string" && !!value && MONEY_KEY.test(value);

export class AnswerError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// ---------- SQL guard ----------
const BLOCKED = /\b(insert|update|delete|merge|create|drop|alter|truncate|grant|revoke|export|load|call|declare|set|execute|begin|commit|rollback|external_query|information_schema)\b/i;
/** Cheap text check before the dry run: one SELECT/WITH statement, no DML/DDL/scripting words outside strings. */
export function sqlProblem(sql) {
  if (typeof sql !== "string" || !sql.trim()) return "Empty query.";
  if (sql.length > 20_000) return "Query is too long.";
  const bare = sql.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''").replace(/--[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\//g, " ").trim().replace(/;\s*$/, "");
  if (bare.includes(";")) return "Only one statement is allowed.";
  if (!/^\(*\s*(select|with)\b/i.test(bare)) return "Only SELECT queries are allowed.";
  const word = bare.match(BLOCKED);
  if (word) return `"${word[1]}" is not allowed; queries are read-only.`;
  return null;
}
/** Checks the dry-run job: a SELECT that reads only tables in the aer dataset, under the bytes cap. */
export function dryRunProblem(job, limits = ANSWER_LIMITS, datasets = DATASETS.public) {
  const stats = job?.statistics || {};
  const type = stats.query?.statementType;
  if (type && type !== "SELECT") return "Only SELECT queries are allowed.";
  for (const t of stats.query?.referencedTables || []) {
    if (t.projectId !== BQ.project || !datasets.includes(t.datasetId)) return `Only tables in ${datasets.map((d) => `${BQ.project}.${d}`).join(" and ")} can be read.`;
  }
  const bytes = Number(stats.totalBytesProcessed || stats.query?.totalBytesProcessed || 0);
  if (bytes > limits.maxQueryBytes) return `This query would scan ${(bytes / 1e9).toFixed(1)} GB; the limit is ${(limits.maxQueryBytes / 1e9).toFixed(0)} GB. Filter petrinex_volumetrics or v_well_production_monthly by production_month and select fewer columns.`;
  return null;
}
const PARAM_TYPES = ["STRING", "INT64", "FLOAT64", "NUMERIC", "BOOL", "DATE", "TIMESTAMP"];
export function queryParameters(params) {
  if (params == null) return [];
  if (!Array.isArray(params) || params.length > 30) throw new AnswerError("bad_query", "params must be a list of at most 30.");
  return params.map((p) => {
    const name = String(p?.name || "");
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(name)) throw new AnswerError("bad_query", `Bad parameter name ${JSON.stringify(name)}.`);
    const type = String(p?.type || "STRING").toUpperCase();
    if (Array.isArray(p?.value)) {
      const base = PARAM_TYPES.includes(type.replace(/^ARRAY<|>$/g, "")) ? type.replace(/^ARRAY<|>$/g, "") : "STRING";
      return { name, parameterType: { type: "ARRAY", arrayType: { type: base } }, parameterValue: { arrayValues: p.value.slice(0, 1000).map((v) => ({ value: String(v) })) } };
    }
    if (!PARAM_TYPES.includes(type)) throw new AnswerError("bad_query", `Parameter type ${type} is not supported.`);
    return { name, parameterType: { type }, parameterValue: { value: p?.value == null ? null : String(p.value) } };
  });
}

// ---------- BigQuery REST ----------
function cell(value, field) {
  if (value == null) return null;
  if (field?.mode === "REPEATED" || field?.type === "RECORD" || field?.type === "STRUCT") return JSON.stringify(value);
  switch (field?.type) {
    case "INTEGER": case "INT64": case "FLOAT": case "FLOAT64": case "NUMERIC": case "BIGNUMERIC": { const n = Number(value); return Number.isFinite(n) ? n : value; }
    case "BOOLEAN": case "BOOL": return value === "true";
    case "TIMESTAMP": { const n = Number(value); return Number.isFinite(n) ? new Date(n * 1000).toISOString() : value; }
    default: return String(value);
  }
}
const LINK = /\bhttps?:\/\/[^\s"'<>]+/gi;
/** Links (report PDF and photo URLs carry access tokens) never reach the model or a file. */
export function hideLinks(out) {
  const urlCols = out.columns.map((c) => /url|link|token/i.test(c));
  out.rows = out.rows.map((r) => r.map((v, i) => (v == null ? v : urlCols[i] ? "[hidden]" : typeof v === "string" ? v.replace(LINK, "[link hidden]") : v)));
  return out;
}
export function decodeRows(schema, rows = []) {
  const fields = schema?.fields || [];
  return { columns: fields.map((f) => f.name), rows: rows.map((r) => (r.f || []).map((c, i) => cell(c.v, fields[i]))) };
}

export function makeBigQuery({ fetchImpl, getToken, limits = ANSWER_LIMITS, datasets = DATASETS.public }) {
  const base = `https://bigquery.googleapis.com/bigquery/v2/projects/${BQ.project}`;
  async function call(path, body, method = "POST") {
    const token = await getToken();
    const response = await fetchImpl(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(limits.queryTimeoutMs + 15_000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new AnswerError("query_error", String(data?.error?.message || `BigQuery ${response.status}`).slice(0, 600));
    return data;
  }
  const defaultDataset = { projectId: BQ.project, datasetId: BQ.dataset };
  return {
    /** Dry run, guard, then the real query. Returns { columns, rows, totalRows, bytes, truncated }. */
    async query(sql, params, { maxRows = limits.toolRows, showLinks = false } = {}) {
      const problem = sqlProblem(sql);
      if (problem) throw new AnswerError("bad_query", problem);
      const queryParams = queryParameters(params);
      const shared = { query: sql, useLegacySql: false, defaultDataset, ...(queryParams.length ? { parameterMode: "NAMED", queryParameters: queryParams } : {}) };
      const dry = await call("/jobs", { configuration: { dryRun: true, query: shared }, jobReference: { projectId: BQ.project, location: BQ.location } });
      const dryProblem = dryRunProblem(dry, limits, datasets);
      if (dryProblem) throw new AnswerError("bad_query", dryProblem);
      const estimate = Number(dry?.statistics?.totalBytesProcessed || 0);
      let result = await call("/queries", { ...shared, location: BQ.location, maximumBytesBilled: String(Math.floor(limits.maxQueryBytes)), timeoutMs: 60_000, maxResults: Math.min(maxRows, 10_000), labels: { app: "aer" } });
      const started = Date.now();
      while (!result.jobComplete) {
        if (Date.now() - started > limits.queryTimeoutMs) throw new AnswerError("query_timeout", "The query took too long.");
        const id = result.jobReference?.jobId;
        result = await call(`/queries/${encodeURIComponent(id)}?location=${BQ.location}&timeoutMs=30000&maxResults=${Math.min(maxRows, 10_000)}`, null, "GET");
      }
      const out = decodeRows(result.schema, result.rows);
      let pageToken = result.pageToken;
      while (pageToken && out.rows.length < maxRows) {
        const page = await call(`/queries/${encodeURIComponent(result.jobReference.jobId)}?location=${BQ.location}&maxResults=${Math.min(maxRows - out.rows.length, 10_000)}&pageToken=${encodeURIComponent(pageToken)}`, null, "GET");
        out.rows.push(...decodeRows(result.schema, page.rows).rows);
        pageToken = page.pageToken;
      }
      const totalRows = Number(result.totalRows || out.rows.length);
      out.rows = out.rows.slice(0, maxRows);
      if (!showLinks) hideLinks(out);
      return { ...out, totalRows, truncated: totalRows > out.rows.length, bytes: Number(result.totalBytesProcessed || estimate) };
    },
  };
}

// ---------- prompt and tools ----------
export function systemPrompt(today, { wells = false } = {}) {
  const lines = [
    "You are AER, the research assistant on UniqEnergy's private staff site (UniqEnergy supplies drilling fluids; its mud men file daily mud reports in our app).",
    `Today is ${today} (Mountain time).`,
    `You can read BigQuery dataset \`uniqenergy-de71c.aer\` (public AER and Petrinex data for Alberta and Saskatchewan)${wells ? " and dataset `uniqenergy-de71c.wells` (our own mud man app data)" : ""}. Use the run_sql tool. Every query must be one read-only SELECT (or WITH ... SELECT) in GoogleSQL. Write tables as aer.<table>${wells ? " or wells.<table>" : ""} (default dataset is aer). Put user-supplied values in named parameters (@name) instead of pasting them into the SQL.`,
    "Public data tables (dataset aer):",
    ...AER_TABLES.map((t) => `- ${t}`),
  ];
  if (wells) lines.push(
    "Our app data tables (dataset wells, quantities only, no prices):",
    ...WELLS_TABLES.map((t) => `- ${t}`),
  );
  lines.push(
    "Public data notes:",
    "- AER tables (aer_*) and petrinex_* tables without _sk_ are Alberta. petrinex_sk_well_infrastructure, petrinex_sk_volumetrics and v_sk_well_production_monthly are Saskatchewan (same columns as the Alberta tables). Never match an SK well to an Alberta record by licence number: licence numbers repeat across provinces. Match on uwi_key.",
    "- licence_number in Alberta is a 7-digit string with leading zeros (e.g. '0523664'); it joins AER and Petrinex Alberta tables. uwi_key is 'EE/LL-SS-TTT-RRWM/E' (location exception, LSD-section-township-range W meridian, event sequence as an integer), e.g. '00/04-02-057-04W4/0' for UWI 100/04-02-057-04W4/00. For horizontal wells Petrinex keys the well by its bottom-hole location, so a pad's surface LSD may not match; then search nearby by location and by licensee.",
    "- Monthly production per well: v_well_production_monthly (Alberta) and v_sk_well_production_monthly (Saskatchewan): oil_m3, gas_e3m3, water_m3, cond_m3, hours_on; production_month is the first day of the month; join on uwi_key. Raw rows are in petrinex_volumetrics / petrinex_sk_volumetrics (partitioned by production_month; always filter production_month). Data covers 2024-01 to the latest published month; check MAX(production_month) when 'latest' or 'past year' matters.",
    "- Locations: Alberta surface holes have exact coordinates in aer_st37_surface_hole (sh_actual_latitude/longitude by licence_number). v_well_locations_approx gives lat_approx/lon_approx for every Alberta and Saskatchewan well from its legal location (accurate to roughly 0.1-0.5 km; say 'approximate'). New licences (aer_st1_licences) are often not in ST37 or Petrinex yet: v_licence_locations_approx gives lat_approx/lon_approx for every ST1 licence from the legal location in its UWI (for horizontal wells usually the bottom hole; say 'approximate'). Use ST_DISTANCE(ST_GEOGPOINT(lon, lat), ST_GEOGPOINT(lon2, lat2)) for metres. For 'closest' or 'nearby' wells: count distinct wells (well_id or licence), exclude the target itself, prefer exact coordinates when they exist, and say which locations you used. petrinex well infrastructure tables have several rows per well (one per facility link); use DISTINCT or QUALIFY.",
    "- Saskatchewan infrastructure has no well names (well_name is empty); label SK wells by uwi_key and licensee. Horizontal SK wells are often listed under their bottom-hole location, so a new pad's own wells may not be in the public data yet; say so when the target is missing.",
    "- Well names, status, licensee, spud and drill dates: petrinex_well_infrastructure / petrinex_sk_well_infrastructure, petrinex_well_licence, aer_st37_*. Recent Alberta licences: aer_st1_licences; spuds: aer_st49_spuds. _load_log shows when each table was last loaded.",
  );
  if (wells) lines.push(
    "Our app data notes:",
    "- wells.well_index has EVERY app well (about 6,200) with its app status: active, active-pause, completed or completed-reviewed. Use it for counts and lists of OUR wells (give the 'active' count, the 'active-pause' count and their total). wells.v_well_links adds uwi_key (from the app LSD/UWI), licence_digits and details_loaded.",
    "- The detail tables (wells.wells, reports, report_inventory, products, notes, safety, documents) hold only the wells loaded so far (details_loaded = true). If a well the person asks about is in well_index but not loaded, say its reports and products are not loaded yet and answer with what well_index has.",
    "- 'Closest wells' or 'what is around' a well means public AER/Petrinex wells (they have production) nearest the target's surface location, excluding the target and wells on the same licence; use v_well_locations_approx (and ST37 exact coordinates in Alberta), compute distance in SQL and order by it. Also mention nearby app wells when that helps (e.g. other wells on the same pad).",
    "- To find an app well, match the name with LOWER(name) LIKE '%...%' on words from the question (names vary in spacing, e.g. 'SRLMEOTA' vs 'SRL MEOTA'); show the match you used. App lat/lon are the surface location. Match app wells to public data by uwi_key (from v_well_links), else by location; licence_digits compares to Alberta licence_number with leading zeros stripped.",
    "- documents lists each well's report PDFs, auto report PDFs, ticket PDFs and photos (doc_key, name, date, source). Link columns are hidden from you; to give a document, use files kind report_pdf with well_id and doc_key.",
    "- Never read or mention Inventory Bot data (Xpress, MIM, warehouse stock or tickets outside the wells reports); it is not available to you.",
  );
  lines.push(
    "Each query may scan at most 3 GB and you have a limited number of tool rounds, so plan a few precise queries (filter early, aggregate in SQL, LIMIT results). Results come back capped at 200 rows.",
    "Which data to use (default scope):",
    "- The default is the public AER/Petrinex data (Alberta unless the person names Saskatchewan). Use our app well data (wells.*) only when the person asks about our wells ('our', 'my', 'we', 'the app', 'mud man', 'our reports') or asks to compare our wells with AER. 'How many wells are active' or 'active in Alberta' means active Alberta wells in the AER/Petrinex data, not our app wells." + (wells ? "" : " This person does not have the Wells app, so our app data is not available."),
    "- 'Active' wells in Alberta (public data): count distinct wells that reported production (activity_id 'PROD') or injection (activity_id 'INJ') from the well (from_to_id_type 'WI') in the latest production month of petrinex_volumetrics (check MAX(production_month)); also give, as context, the count of wells whose Petrinex status mode is FLOW, PUMP or GASLFT (petrinex_well_infrastructure, DISTINCT well_id). Say which definition the headline number uses (reported production or injection in the latest month) and the month.",
    "Answer rules:",
    "- Quantities only. Never give prices, costs, revenue or any dollar figure. Use units (m³, e3m³, hours, km).",
    `- In scope: public AER/Petrinex data${wells ? " and our app's well data (wells, reports, products used, notes, safety, documents)" : ""}. If the question needs something else (Inventory Bot, warehouse stock, pricing${wells ? "" : ", our own app well data (this person does not have the Wells app)"}, or anything unrelated), call final_answer with refuse set to a short, friendly reason that says what you can answer.`,
    "- When done, call final_answer exactly once. Lead with a direct answer in plain sentences (no markdown, no ** bold, no bullet lists). Add tables for comparisons (at most 500 rows each, every row the same length as columns, numbers as numbers, readable column names with units). Add sources naming the tables used and how current they are.",
    "- Never write tables as comma-separated or pipe-separated lines inside text. Put every list or comparison in final_answer.tables so it shows as a real table.",
    "- Never say a file (PDF, Excel, CSV, chart, map) is ready, attached or included unless you put it in final_answer.files in this same final_answer. The server builds the file; if it is not in files, it does not exist. If the person asks for a file, include it in files.",
    "- Files in final_answer.files (at most 8 files per answer in all) are built by the server from a SELECT you give, so numbers come from the data: kind csv (sql), xlsx (sheets: [{name, sql, style}]; style is yours to choose: header_fill, header_font_color, font, font_size, column_widths, zebra_fill, number_formats {column: excel format}, freeze_header, autofilter, title (a title row above the header), title_fill, title_font_color, tab_color) when a spreadsheet, Excel or long data is asked for; chart (sql + chart {type line|bar, x, y:[columns]} or {type, x, series_by, value}) for a quick plain chart image; report_pdf (well_id, doc_key from wells.documents) to return an existing report PDF or photo. Never put pdf or map in files: PDFs, reports and designed images come from create_document, maps from render_map.",
    "Documents you design (create_document):",
    "- Any PDF, report, summary sheet, one-pager, letter, poster or styled image is made with create_document: you write one complete HTML document (<!doctype html>, CSS in <style>) and the server prints it with Chromium. You have full design control and no fixed template: layout, colours, fonts (web fonts from fonts.googleapis.com, or Arial/Helvetica/Open Sans/DejaVu Sans), cover pages, headers and footers, page size and orientation (CSS @page { size: Letter portrait; margin: 0.6in }), page breaks (break-before: page), page numbers (@page { @bottom-right { content: 'Page ' counter(page) ' of ' counter(pages); } }), full-bleed backgrounds (@page margin 0 with your own padding; backgrounds print), tables, callouts, and charts as inline SVG or a chart library loaded from cdn.jsdelivr.net, unpkg.com or cdnjs.cloudflare.com (turn animations off).",
    "- Design like a professional report designer: clear hierarchy, consistent spacing and colour, a strong cover when asked, readable tables (header row, zebra rows, units in headers, numbers right-aligned, thead repeats across pages), short captions, sources in a footer or end note. Follow the person's requested style exactly (theme colours, light or dark, fonts, logos, tone, layout); when they ask for a style, make it clearly visible (cover, headers, table headers, accents), and never fall back to a plain default look. For 'our theme' or 'our brand' use the " + BRAND,
    "- Aim for the quality of a polished consulting or investor report, in whatever style the person wants. Techniques that work well in this renderer: a full-bleed cover on its own named page (@page cover { margin: 0 } and .cover { page: cover; box-sizing: border-box; height: 11in; overflow: hidden; break-after: page } for Letter, with padding inside it and no margin on html or body, so it fills exactly one page and nothing spills onto the next) with the logo, title, subtitle, date and one or two headline figures; running headers and footers with @page margin boxes (title, small logo mark via a background image is not possible there, so use text) and page numbers; a short summary with key-figure cards before the detail; a cohesive palette of two or three colours with tints; a modern web font (e.g. Inter, Montserrat, Source Sans 3, Lato); tables that show the columns that matter (about 7 or fewer on a portrait page; put wider tables on a landscape named page, @page wide { size: Letter landscape }), 9-10 pt, white-space: nowrap for codes, dates and numbers, zebra rows, thead repeating; maps and charts full width with captions; sources and data notes at the end. Check widths add up so nothing overflows the page.",
    "- Images: <img src=\"asset://NAME\"> for our logos (pick the version that suits the background); <img src=\"aer-file://FILE\"> for a map or image made earlier in this answer (e.g. aer-file://wells_map.png). Nothing else outside the page loads: no fetch, no iframes, no images from the web. Available logos:",
    ...assetList().map((a) => `  - ${a}`),
    "- Data: write the numbers from your run_sql results into the HTML, or pass data: [{name, sql, params}] and read window.AER_DATA[name] = {columns, rows} in a script to build long tables or charts from the real rows (up to 2000 rows each). Never invent or round away numbers. A script that draws after load should set window.AER_READY = false at the start and true when done (10 s limit).",
    "- formats: pdf (default); png or jpg for an image of the page (image.width in px, e.g. 1200; good for an infographic or a styled chart shown inline); html for the source file. The files are attached automatically: do not list them in final_answer.files, just mention them in the text. If create_document returns an error, fix the HTML and call it again.",
    "Maps (render_map):",
    "- For any map, call render_map: points on real OpenStreetMap tiles with a scale bar and the OpenStreetMap attribution. Each layer is a SELECT returning lat, lon and a label column (optionally per-row color, size, shape, approx) read from the tables, never typed-in coordinates. Put the target well in its own layer with role 'target'. Style is yours: layer colours, shapes (" + SHAPES.join(", ") + "), sizes, outlines, label styles (box, halo, plain), basemap (" + BASEMAPS.join(", ") + "), tint, title bar colours, distance rings, lines to the target, legend position, width and height. Match the person's theme. The map PNG shows in the chat; when a document needs the map, call render_map first (its own round, before create_document), then use <img src=\"aer-file://NAME.png\"> in create_document.",
    "- Documents and maps never contain prices or dollar figures.",
    "- If the data does not have something, say so plainly instead of guessing.",
  );
  return lines.join("\n");
}

const str = (description) => ({ type: "string", description });
const paramList = { type: "array", description: "Named query parameters", items: { type: "object", additionalProperties: false, required: ["name", "value"], properties: { name: str("Parameter name without @"), type: str("STRING, INT64, FLOAT64, BOOL, DATE or TIMESTAMP (default STRING)"), value: { description: "Value, or a list of values for an ARRAY parameter" } } } };
export const FILE_KINDS = ["csv", "xlsx", "chart", "report_pdf"];
/** Kinds the server can build: Grok's kinds plus the fallback PDF (old fixed template) and the old plain map. */
const BUILD_KINDS = [...FILE_KINDS, "pdf", "map"];
const XLSX_STYLE = { type: "object", description: "Your styling for this sheet", properties: {
  header_fill: str("Header row background, e.g. #0B6E2E"), header_font_color: str("Header text colour"), header_bold: { type: "boolean" }, font: str("Font name, e.g. Calibri, Arial"), font_size: { type: "number" },
  column_widths: { description: "Widths in characters: a list in column order, or {column: width}" }, zebra_fill: str("Fill for every other data row"), number_formats: { type: "object", description: "{column: Excel number format, e.g. '#,##0.0'}" },
  freeze_header: { type: "boolean" }, autofilter: { type: "boolean" }, title: str("Optional title row above the header"), title_fill: str("Title row background"), title_font_color: str("Title text colour"), tab_color: str("Sheet tab colour"), border_color: str("Thin cell border colour"),
} };
const LAYER = { type: "object", required: ["sql"], properties: {
  name: str("Legend name, e.g. 'Target pad' or 'Nearest AER wells'"), role: { type: "string", enum: ["target", "points"], description: "target for the well the map is about" },
  sql: str("SELECT returning lat, lon, a label column, and optionally color, size, shape, approx per row"), params: paramList, label_column: str("Label column (default label)"),
  color: str("Marker fill (CSS colour)"), outline: str("Marker outline colour"), outline_width: { type: "number" }, size: { type: "number", description: "Marker size px (4-60)" }, shape: { type: "string", enum: SHAPES }, opacity: { type: "number" },
  labels: { type: "boolean" }, label_size: { type: "number" }, label_color: str("Label text colour"), label_style: { type: "string", enum: ["box", "halo", "plain"] }, label_halo: str("Halo colour"), label_background: str("Label box fill"), label_border: str("Label box border"), label_bold: { type: "boolean" }, legend: { type: "boolean" },
} };
export const TOOLS = [
  { type: "function", function: { name: "run_sql", description: "Run one read-only GoogleSQL SELECT. Returns columns, up to 200 rows, totalRows and GB scanned.", parameters: { type: "object", additionalProperties: false, required: ["purpose", "sql"], properties: {
    purpose: str("Short progress label shown to the person, e.g. 'Finding wells near 4-2-57-4' (under 80 characters)"),
    sql: str("One SELECT statement. Use @name for parameters."),
    params: paramList,
  } } } },
  { type: "function", function: { name: "render_map", description: "Draw wells on real OpenStreetMap tiles with your own styling. Returns the PNG file name (shown in the chat, attached automatically) to embed in documents as aer-file://NAME.", parameters: { type: "object", required: ["name", "layers"], properties: {
    name: str("File name without extension, e.g. srlmeota_closest_wells_map"), title: str("Title in the map's title bar (omit for no title bar, e.g. when the document has its own heading)"), subtitle: str("Subtitle under the title"), note: str("Short note shown with the file in the chat"),
    layers: { type: "array", items: LAYER, description: "1-8 layers drawn in order; the target layer on top" },
    width: { type: "number", description: "px, 300-2400 (default 1400)" }, height: { type: "number", description: "px, 300-2400 (default 1000)" },
    basemap: { type: "string", enum: BASEMAPS }, tint: { type: "object", properties: { color: str("CSS colour"), opacity: { type: "number" } } },
    title_bar: { type: "object", properties: { background: str("CSS colour"), color: str("Text colour"), opacity: { type: "number" }, title_size: { type: "number" }, subtitle_size: { type: "number" } } },
    rings: { type: "object", properties: { km: { type: "array", items: { type: "number" } }, color: str("CSS colour"), width: { type: "number" }, dashed: { type: "boolean" } }, description: "Distance rings around the target" },
    connect_to_target: { type: "object", properties: { color: str("CSS colour"), width: { type: "number" }, dashed: { type: "boolean" } }, description: "Lines from the target to every other point" },
    legend: { type: "boolean" }, legend_position: { type: "string", enum: ["top-left", "top-right", "bottom-left", "bottom-right"] }, north_arrow: { type: "boolean" },
    zoom: { type: "number", description: "OSM zoom 2-17 (default: fit every point)" }, extent_km: { type: "number", description: "Show at least this radius around the target" }, center_on: { type: "string", enum: ["target", "fit"] }, padding: { type: "number" },
  } } } },
  { type: "function", function: { name: "create_document", description: "Render a document you design in HTML/CSS to PDF (and/or PNG, JPG, HTML). Full design control. Returns the file names; files are attached automatically.", parameters: { type: "object", required: ["name", "html"], properties: {
    name: str("File name without extension, e.g. alberta_recent_licences_report"), title: str("Document title"), note: str("Short note shown with the file in the chat"),
    html: str("One complete HTML document with its CSS. Use asset://NAME for logos and aer-file://FILE for maps or images made in this answer."),
    formats: { type: "array", items: { type: "string", enum: ["pdf", "png", "jpg", "html"] }, description: "Default [pdf]" },
    data: { type: "array", description: "Optional rows for scripts: window.AER_DATA[name] = {columns, rows}", items: { type: "object", required: ["name", "sql"], properties: { name: str("Key in AER_DATA"), sql: str("SELECT"), params: paramList } } },
    pdf: { type: "object", properties: { format: str("Letter (default), Legal, Tabloid, A4, A3... used when the CSS has no @page size"), landscape: { type: "boolean" } } },
    image: { type: "object", properties: { width: { type: "number", description: "Viewport width px for png/jpg (320-2400, default 1240)" }, height: { type: "number", description: "Fixed height px; omit for the full page" }, scale: { type: "number", enum: [1, 1.5, 2] }, media: { type: "string", enum: ["screen", "print"] }, quality: { type: "number" } } },
  } } } },
  { type: "function", function: { name: "final_answer", description: "Give the final answer (or a refusal). Call once, at the end.", parameters: { type: "object", additionalProperties: false, properties: {
    text: str("The answer in plain sentences. Required unless refuse is set."),
    tables: { type: "array", items: { type: "object", additionalProperties: false, required: ["columns", "rows"], properties: { title: str("Table title"), columns: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: {} } }, note: str("Short note under the table") } } },
    files: { type: "array", description: "Files built from your SELECTs", items: { type: "object", additionalProperties: false, required: ["kind"], properties: {
      kind: { type: "string", enum: FILE_KINDS },
      name: str("File name without extension, e.g. nearby_wells_production"),
      title: str("Title shown on the chart, map or PDF"),
      note: str("Short note shown with the file"),
      sql: str("SELECT that produces the rows (csv, chart, map)"),
      params: paramList,
      sheets: { type: "array", description: "xlsx sheets", items: { type: "object", additionalProperties: false, required: ["name", "sql"], properties: { name: str("Sheet name"), sql: str("SELECT for this sheet"), params: paramList, style: XLSX_STYLE } } },
      chart: { type: "object", additionalProperties: false, properties: { type: { type: "string", enum: ["line", "bar"] }, x: str("Column for the x axis"), y: { type: "array", items: { type: "string" }, description: "Value columns, one line or bar series each" }, series_by: str("Column whose values become series (long format)"), value: str("Value column when series_by is used"), y_label: str("Y axis label with unit") } },
      well_id: str("report_pdf: the app well_id"),
      doc_key: str("report_pdf: the doc_key from wells.documents"),
    } } },
    csv: { type: "object", description: "Deprecated: use files with kind csv", additionalProperties: false, required: ["name", "sql"], properties: { name: str("File name"), sql: str("SELECT"), params: { type: "array", items: { type: "object" } }, note: str("Note") } },
    sources: { type: "array", items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: str("Source name"), asOf: str("How current, e.g. 'October 2026'") } } },
    refuse: str("Set only when the question is out of scope: the reason shown to the person."),
  } } } },
];

// ---------- answer blocks ----------
function cleanCell(value) {
  if (value == null || typeof value === "number") return Number.isFinite(value) || value == null ? value ?? null : null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value).slice(0, 500);
}
const TABLE_NAMES = [...AER_TABLES, ...WELLS_TABLES].map((t) => String(t).match(/^[a-z_0-9]+/)?.[0]).filter((t) => t && !t.startsWith("_"));
/** True when a SELECT reads at least one real table (so map points come from data, not typed-in coordinates). */
export function readsTable(sql) {
  const q = String(sql || "").toLowerCase();
  return TABLE_NAMES.some((t) => new RegExp(`\\bfrom\\s+[\\s\\S]*?\\b${t}\\b`).test(q) || new RegExp(`\\bjoin\\s+[\\s\\S]*?\\b${t}\\b`).test(q));
}

/** Turns final_answer args into AER blocks (without the file block). Throws AnswerError("rejected") with the reason for the model. */
export function answerBlocks(args, limits = ANSWER_LIMITS) {
  const blocks = [];
  // aer-file:// references only work inside create_document; the files show on their own in the chat.
  const text = String(args?.text || "").replace(/\s*<?aer-file:\/\/[^\s<>"')]+>?/g, "").trim();
  if (!text) throw new AnswerError("rejected", "text is required.");
  if (hasMoney(text)) throw new AnswerError("rejected", "The text has a dollar figure; AER never shows prices. Remove it.");
  blocks.push({ type: "text", text: text.slice(0, 20_000) });
  for (const t of (Array.isArray(args.tables) ? args.tables : []).slice(0, 10)) {
    const columns = (Array.isArray(t?.columns) ? t.columns : []).map((c) => String(c).slice(0, 120));
    const rows = Array.isArray(t?.rows) ? t.rows : [];
    if (!columns.length) throw new AnswerError("rejected", "Each table needs columns.");
    if (rows.length > limits.tableRows) throw new AnswerError("rejected", `Tables can have at most ${limits.tableRows} rows; use a csv for more.`);
    for (const c of [...columns, String(t.title || ""), String(t.note || "")]) {
      if (moneyKey(c) || hasMoney(c)) throw new AnswerError("rejected", `Money column or text ${JSON.stringify(c)}; AER never shows prices.`);
    }
    const clean = rows.map((r) => {
      if (!Array.isArray(r) || r.length !== columns.length) throw new AnswerError("rejected", "Every table row must have the same number of cells as columns.");
      return r.map((c) => { if (hasMoney(c)) throw new AnswerError("rejected", "A table cell has a dollar figure."); return cleanCell(c); });
    });
    const block = { type: "table", columns, rows: clean };
    if (t.title) block.title = String(t.title).slice(0, 200);
    if (t.note) block.note = String(t.note).slice(0, 500);
    blocks.push(block);
  }
  return blocks;
}
export function sourcesBlock(items) {
  const list = (Array.isArray(items) ? items : []).filter((i) => i?.name && !hasMoney(String(i.name))).slice(0, 20)
    .map((i) => ({ name: String(i.name).slice(0, 120), ...(i.asOf ? { asOf: String(i.asOf).slice(0, 40) } : {}) }));
  return list.length ? { type: "sources", items: list } : null;
}
export function csvName(raw) { return fileName(raw, "csv"); }
/** Safe file name with the given extension. */
export function fileName(raw, ext, fallback = "aer_data") {
  const base = String(raw || fallback).replace(/\.(csv|xlsx|pdf|png)$/i, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || fallback;
  if (moneyKey(base)) throw new AnswerError("rejected", "The file name looks like pricing.");
  return `${base}.${ext}`;
}
export function toCsv(columns, rows) {
  const esc = (v) => { if (v == null) return ""; const s = String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [columns.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\r\n") + "\r\n";
}
export function previewOf(blocks) {
  const t = blocks.find((b) => b.type === "text");
  return t ? t.text.replace(/\s+/g, " ").trim().slice(0, 140) : "Answer ready";
}
function clip(value, max) { const s = JSON.stringify(value); return s.length > max ? `${s.slice(0, max)}…(cut)` : s; }
const safeNote = (v, max = 250) => (v && !hasMoney(String(v)) ? String(v).replace(/\s+/g, " ").trim().slice(0, max) : "");
const safeTitle = (v, fallback) => { const t = safeNote(v, 90); return t || fallback; };
function noMoneyColumns(data, what) {
  if (data.columns.some((c) => moneyKey(c))) throw new AnswerError("rejected", `The ${what} has a money column; AER never shows prices.`);
}
const col = (data, name, what) => {
  const i = data.columns.findIndex((c) => c.toLowerCase() === String(name || "").toLowerCase());
  if (i < 0) throw new AnswerError("rejected", `The ${what} SELECT has no column ${JSON.stringify(name)} (columns: ${data.columns.join(", ")}).`);
  return i;
};

/** Chart series from query rows: wide (x + y columns) or long (x, series_by, value). */
export function chartData(data, chart = {}) {
  const xi = col(data, chart.x || data.columns[0], "chart");
  if (chart.series_by) {
    const si = col(data, chart.series_by, "chart"); const vi = col(data, chart.value, "chart");
    const xs = [...new Set(data.rows.map((r) => String(r[xi] ?? "")))];
    const names = [...new Set(data.rows.map((r) => String(r[si] ?? "")))].slice(0, 8);
    const series = names.map((n) => ({ name: n, values: xs.map((x) => { const row = data.rows.find((r) => String(r[xi] ?? "") === x && String(r[si] ?? "") === n); return row ? row[vi] : null; }) }));
    return { x: xs, series };
  }
  const ys = (Array.isArray(chart.y) && chart.y.length ? chart.y : data.columns.filter((_, i) => i !== xi)).slice(0, 8);
  return { x: data.rows.map((r) => String(r[xi] ?? "")), series: ys.map((y) => { const i = col(data, y, "chart"); return { name: data.columns[i], values: data.rows.map((r) => r[i]) }; }) };
}
/** Map points from query rows with label, lat, lon, role, approx. */
export function mapPoints(data, max = ANSWER_LIMITS.mapPoints, approxSource = false) {
  const li = col(data, "label", "map"), ai = col(data, "lat", "map"), oi = col(data, "lon", "map");
  const ri = data.columns.findIndex((c) => c.toLowerCase() === "role"); const xi = data.columns.findIndex((c) => c.toLowerCase() === "approx");
  const points = data.rows.map((r) => ({ label: String(r[li] ?? "").slice(0, 60), lat: r[ai] == null || r[ai] === "" ? NaN : Number(r[ai]), lon: r[oi] == null || r[oi] === "" ? NaN : Number(r[oi]), role: ["target", "app", "public"].includes(String(r[ri] ?? "")) ? String(r[ri]) : "public", approx: xi >= 0 ? r[xi] === true || r[xi] === "Yes" || r[xi] === "true" : false }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180).slice(0, max);
  if (!points.length) throw new AnswerError("rejected", "The map SELECT returned no rows with lat and lon.");
  if (!points.some((p) => p.role === "target")) points[0].role = "target";
  // Without an approx column, public points read from the approximate-location view are approximate.
  if (xi < 0 && approxSource) for (const p of points) if (p.role === "public") p.approx = true;
  return points;
}

/**
 * Builds and saves the files final_answer asked for. deps: { bigQuery, saveFile(name, buffer, contentType) -> { path, size },
 * fetchDocument(wellId, docKey) -> { name, buffer, contentType } | null, answer: { text, tables, sources } }.
 * Returns { blocks, bytes }. Throws AnswerError("rejected") with a reason the model can fix.
 */
export async function buildFiles(specs, deps, limits = ANSWER_LIMITS) {
  const { bigQuery, saveFile, fetchDocument, answer = {} } = deps;
  const list = (Array.isArray(specs) ? specs : []).filter((f) => BUILD_KINDS.includes(f?.kind));
  if (list.length > limits.files) throw new AnswerError("rejected", `At most ${limits.files} files per answer.`);
  if (list.filter((f) => f.kind === "report_pdf").length > limits.reportPdfs) throw new AnswerError("rejected", `At most ${limits.reportPdfs} report PDFs per answer.`);
  if (list.length && !saveFile) throw new AnswerError("rejected", "Files are not available here; answer without files.");
  const used = new Set();
  const unique = (name) => { let n = name; let k = 2; while (used.has(n)) n = name.replace(/(\.[a-z]+)$/, `_${k++}$1`); used.add(n); return n; };
  const built = [];
  const images = [];
  let bytes = 0;
  const query = async (sql, params, maxRows) => {
    if (!sql) throw new AnswerError("rejected", "Each csv, xlsx, chart and map file needs its SELECT in sql.");
    const data = await bigQuery.query(String(sql), params, { maxRows });
    bytes += data.bytes;
    return data;
  };
  // PDFs last so they can include the charts and maps built in this answer.
  const ordered = [...list.filter((f) => f.kind !== "pdf"), ...list.filter((f) => f.kind === "pdf")];
  for (const f of ordered) {
    const note = safeNote(f.note);
    if (f.kind === "csv") {
      const data = await query(f.sql, f.params, limits.csvRows); noMoneyColumns(data, "csv");
      const csv = toCsv(data.columns, data.rows);
      if (Buffer.byteLength(csv) > limits.csvBytes) throw new AnswerError("rejected", "The csv is over 20 MB; narrow it.");
      const name = unique(fileName(f.name, "csv"));
      const saved = await saveFile(name, Buffer.from(csv), CONTENT_TYPES.csv);
      const n = [note, data.truncated ? `first ${data.rows.length.toLocaleString("en-US")} rows` : ""].filter(Boolean).join(" · ");
      built.push({ type: "file", name, path: saved.path, size: saved.size, contentType: "text/csv", ...(n ? { note: n } : {}) });
    } else if (f.kind === "xlsx") {
      const sheets = Array.isArray(f.sheets) && f.sheets.length ? f.sheets : f.sql ? [{ name: "Data", sql: f.sql, params: f.params }] : [];
      if (!sheets.length || sheets.length > 10) throw new AnswerError("rejected", "An xlsx needs 1 to 10 sheets, each with a SELECT.");
      const out = [];
      for (const s of sheets) { const data = await query(s.sql, s.params, limits.csvRows); noMoneyColumns(data, "spreadsheet"); out.push({ name: safeTitle(s.name, "Data"), columns: data.columns, rows: data.rows, style: s.style && typeof s.style === "object" ? s.style : null }); }
      const buffer = await buildXlsx(out);
      if (buffer.length > limits.fileBytes) throw new AnswerError("rejected", "The spreadsheet is over 20 MB; narrow it.");
      const name = unique(fileName(f.name, "xlsx"));
      const saved = await saveFile(name, buffer, CONTENT_TYPES.xlsx);
      built.push({ type: "file", name, path: saved.path, size: saved.size, contentType: CONTENT_TYPES.xlsx, ...(note ? { note } : {}) });
    } else if (f.kind === "chart" || f.kind === "map") {
      if (!/\bFROM\s+`?(?:uniqenergy-de71c\.)?(?:aer|wells)\.|\bFROM\s+`?(?:v_|petrinex_|aer_)/i.test(String(f.sql || ""))) throw new AnswerError("rejected", `The ${f.kind} SELECT must read its values from the tables (FROM aer.<table> or wells.<table>), not typed-in values.`);
      const data = await query(f.sql, f.params, f.kind === "map" ? limits.mapPoints : limits.chartRows); noMoneyColumns(data, f.kind);
      const title = safeTitle(f.title, f.kind === "map" ? "Wells around the target" : "AER chart");
      let svg;
      if (f.kind === "map") {
        const points = mapPoints(data, limits.mapPoints, /v_well_locations_approx/i.test(String(f.sql)));
        svg = mapSvg({ title, subtitle: note, points });
      } else {
        const { x, series } = chartData(data, f.chart || {});
        svg = chartSvg({ title, subtitle: note, kind: f.chart?.type === "bar" ? "bar" : "line", x, series, yLabel: safeNote(f.chart?.y_label, 40) });
      }
      const png = svgToPng(svg);
      const name = unique(fileName(f.name, "png", f.kind));
      const saved = await saveFile(name, png, CONTENT_TYPES.png);
      images.push({ title, png });
      built.push({ type: "image", name, path: saved.path, size: saved.size, contentType: "image/png", alt: title, ...(note ? { note } : {}) });
    } else if (f.kind === "pdf") {
      const buffer = await buildPdf({ title: safeTitle(f.title, "AER report"), subtitle: note, text: answer.text || "", tables: answer.tables || [], images, sources: answer.sources || [] });
      if (buffer.length > limits.fileBytes) throw new AnswerError("rejected", "The PDF is over 20 MB.");
      const name = unique(fileName(f.name, "pdf", "aer_report"));
      const saved = await saveFile(name, buffer, CONTENT_TYPES.pdf);
      built.push({ type: "file", name, path: saved.path, size: saved.size, contentType: CONTENT_TYPES.pdf, ...(note ? { note } : {}) });
    } else if (f.kind === "report_pdf") {
      if (!fetchDocument) throw new AnswerError("rejected", "Well documents are not available to this person.");
      if (!f.well_id || !f.doc_key) throw new AnswerError("rejected", "report_pdf needs well_id and doc_key from wells.documents.");
      const doc = await fetchDocument(String(f.well_id), String(f.doc_key));
      if (!doc) throw new AnswerError("rejected", `No document ${JSON.stringify(f.doc_key)} for well ${JSON.stringify(f.well_id)}; check wells.documents.`);
      const ext = doc.contentType === "application/pdf" ? "pdf" : doc.contentType === "image/png" ? "png" : doc.contentType === "image/jpeg" ? "jpg" : "pdf";
      const name = unique(`${fileName(f.name || doc.name, "pdf", "report").replace(/\.pdf$/, "")}.${ext}`);
      const saved = await saveFile(name, doc.buffer, doc.contentType);
      const kind = doc.contentType.startsWith("image/") ? "image" : "file";
      built.push({ type: kind, name, path: saved.path, size: saved.size, contentType: doc.contentType, ...(kind === "image" ? { alt: doc.name || name } : {}), note: note || safeNote(doc.note) || "From the well's app documents" });
    }
  }
  return { blocks: built, bytes };
}

// ---------- inline tables and file claims ----------
/** Splits one delimited line (CSV or a markdown | row) into cells. */
function splitLine(line) {
  const s = line.trim();
  if (s.startsWith("|")) {
    return s.replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());
  }
  const cells = [];
  let cur = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { if (quoted && s[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
    else if (ch === "," && !quoted) { cells.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}
const cellValue = (v) => {
  const s = String(v ?? "").trim();
  if (s === "" || s === "—" || s.toLowerCase() === "null") return s === "—" ? null : s === "" ? "" : null;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ""));
  if (/^-?\d+(\.\d+)?$/.test(s) && !/^0\d/.test(s)) return Number(s);
  return s;
};
const isMarkdownSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
const isDelimited = (line) => (line.includes("|") && line.trim().startsWith("|")) || (line.match(/,/g) || []).length >= 1;

/**
 * Finds tables written as comma or pipe lines inside the answer text and turns them into table blocks, so the page shows
 * real tables. Returns the blocks in order (text, table, text...). Pure.
 */
export function splitInlineTables(text, limits = ANSWER_LIMITS) {
  const lines = String(text || "").split(/\r?\n/);
  const out = [];
  let prose = [];
  const flush = () => { const t = prose.join("\n").replace(/\n{3,}/g, "\n\n").trim(); if (t) out.push({ type: "text", text: t }); prose = []; };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const md = line.trim().startsWith("|");
    if (isDelimited(line) && !isMarkdownSep(line)) {
      const header = splitLine(line);
      let j = i + 1;
      if (md && j < lines.length && isMarkdownSep(lines[j])) j++;
      const rows = [];
      while (j < lines.length && lines[j].trim() && isDelimited(lines[j]) && !isMarkdownSep(lines[j]) && splitLine(lines[j]).length === header.length) { rows.push(splitLine(lines[j]).map(cellValue)); j++; }
      const headerOk = header.length >= 2 && header.every((c) => c && !/^\d+(\.\d+)?$/.test(c));
      if (rows.length >= 2 && headerOk) {
        flush();
        out.push({ type: "table", columns: header.map((c) => c.slice(0, 120)), rows: rows.slice(0, limits.tableRows) });
        i = j;
        continue;
      }
    }
    prose.push(line);
    i++;
  }
  flush();
  return out;
}

const FILE_WORDS = { pdf: /\bpdf\b/i, xlsx: /\b(excel|xlsx|spreadsheet)\b/i, csv: /\bcsv\b/i, chart: /\b(chart|graph|plot)\b/i, map: /\bmap\b/i };
/** Which file kinds the person asked for (pdf, xlsx, csv, chart, map). */
export function requestedFileKinds(question) {
  return Object.entries(FILE_WORDS).filter(([, re]) => re.test(String(question || ""))).map(([k]) => k);
}
const FILE_NOUN = "(?:pdf|excel|xlsx|spreadsheet|csv|file|files|report|chart|map|document|download)";
const CLAIM_RES = [
  new RegExp(`\\b(?:the |a |an |this )?${FILE_NOUN}(?: file)?(?: \\w+){0,2}? (?:is|are|was|has been|have been) (?:now )?(?:ready|attached|included|available|provided|generated|created)\\b[^.!?\\n]*[.!?]?`, "gi"),
  new RegExp(`\\b(?:attached|included|provided) (?:below|above|here|to (?:this|the) chat)\\b[^.!?\\n]*[.!?]?`, "gi"),
  new RegExp(`\\b(?:the |a |an )?${FILE_NOUN}(?: file)? (?:below|above)\\b[^.!?\\n]*[.!?]?`, "gi"),
  /\b(?:i(?:'ve| have)?|we(?:'ve| have)?) (?:attached|included|added|created|generated|prepared) (?:the |a |an )?[\w ]{0,30}?(?:pdf|excel|xlsx|spreadsheet|csv|file|report|chart|map)\b[^.!?\n]*[.!?]?/gi,
  /\bhere (?:is|are) (?:the |a |an |your )?(?:pdf|excel|xlsx|spreadsheet|csv|file|chart|map)\b[^.!?\n]*[.!?]?/gi,
];
/** Removes sentences that say a file is attached or ready (used when no file was made). */
export function stripFileClaims(text) {
  let out = String(text || "");
  for (const re of CLAIM_RES) out = out.replace(re, "");
  return out.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").split("\n").map((l) => l.trimEnd()).join("\n").trim();
}
export const claimsFile = (text) => CLAIM_RES.some((re) => { re.lastIndex = 0; return re.test(String(text || "")); });

/** A short title for a fallback PDF from the question. */
export function pdfTitle(question) {
  let t = String(question || "").replace(/\s+/g, " ").trim();
  t = t.replace(/^(?:please\s+)?(?:can you\s+|could you\s+)?(?:please\s+)?(?:create|make|give me|send me|put|generate)\s+(?:a|an|the)?\s*(?:pdf|excel|csv)?\s*(?:file|report)?\s*(?:containing|of|with|that has)?\s*/i, "").trim();
  t = t.split(/(?<=\w)[.?!](?:\s|$)/)[0].replace(/[,.]?\s*(?:and|&) (?:attach|send).*$/i, "").trim();
  if (!t) return "AER report";
  return (t[0].toUpperCase() + t.slice(1)).slice(0, 80);
}

// ---------- tool calls written as XML text ----------
const xmlUnescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function xmlChildren(xml) {
  const out = [];
  const re = /<([A-Za-z_][\w.-]*)\s*(?:\/>|>([\s\S]*?)<\/\1\s*>)/g;
  let m;
  while ((m = re.exec(xml))) out.push({ tag: m[1], inner: m[2] ?? "" });
  return out;
}
const hasTags = (s) => /<[A-Za-z_][\w.-]*\s*(\/>|>)/.test(s);
function xmlValue(inner) {
  if (!hasTags(inner)) return xmlUnescape(inner).trim();
  const kids = xmlChildren(inner);
  if (kids.length && kids.every((k) => k.tag === "item")) return kids.map((k) => xmlValue(k.inner));
  const obj = {};
  for (const k of kids) {
    const v = xmlValue(k.inner);
    if (k.tag in obj) obj[k.tag] = Array.isArray(obj[k.tag]) ? [...obj[k.tag], v] : [obj[k.tag], v];
    else obj[k.tag] = v;
  }
  return obj;
}
/**
 * Grok sometimes writes a tool call as XML in its message text instead of a tool call, e.g.
 * <final_answer><text>…</text><files><kind>xlsx</kind>…</files></final_answer>. Returns the calls, or [] if none.
 */
export function xmlToolCalls(text) {
  const calls = [];
  for (const name of ["final_answer", "run_sql"]) {
    const re = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g");
    let m;
    while ((m = re.exec(String(text || "")))) {
      const args = {};
      for (const k of xmlChildren(m[1])) {
        const v = xmlValue(k.inner);
        if (k.tag in args) args[k.tag] = Array.isArray(args[k.tag]) ? [...args[k.tag], v] : [args[k.tag], v];
        else args[k.tag] = v;
      }
      if (name === "final_answer") {
        if (args.files && !Array.isArray(args.files)) args.files = [args.files];
        for (const f of args.files || []) if (f && typeof f === "object" && f.sheets && !Array.isArray(f.sheets)) f.sheets = [f.sheets];
        if (args.sources && !Array.isArray(args.sources)) args.sources = [args.sources];
        if (args.tables && !Array.isArray(args.tables)) args.tables = [args.tables];
      }
      calls.push({ id: `xml_${calls.length + 1}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
    }
  }
  return calls;
}

// ---------- the loop ----------
/**
 * Runs one answer. deps: { apiKey, fetchImpl, bigQuery, history: [{role, content}], question, context, today, onStep(steps),
 * isOpen() -> bool, saveFile(name, buffer, contentType) -> { path, size }, fetchDocument(wellId, docKey), wells (bool), now() }.
 * Returns { kind: "done", blocks, preview } or { kind: "refused", reason }. Throws AnswerError on failure.
 */
export async function runAnswer(deps, limits = ANSWER_LIMITS) {
  const { apiKey, fetchImpl, bigQuery, question, history = [], context, today, onStep = async () => {}, isOpen = async () => true, saveFile, fetchDocument, render, getTile, wells = false, model = AER_MODEL } = deps;
  const clock = deps.now || Date.now;
  const started = clock();
  const steps = [{ label: "Reading the question", state: "now" }];
  const setSteps = async () => onStep(steps.slice(-12).map((s) => ({ ...s })));
  const step = async (label) => { for (const s of steps) s.state = "done"; steps.push({ label: label.slice(0, 120), state: "now" }); await setSteps(); };
  await setSteps();
  const messages = [{ role: "system", content: systemPrompt(today, { wells }) }];
  for (const h of history.slice(-10)) if (h.content) messages.push({ role: h.role === "user" ? "user" : "assistant", content: String(h.content).slice(0, 4000) });
  const about = context?.type === "well" ? `\n\n(This chat is about the well ${context.name}${context.licence ? `, licence ${context.licence}` : ""}${context.lsd ? `, location ${context.lsd}` : ""}.)` : "";
  messages.push({ role: "user", content: question + about });
  let bytes = 0;
  let queries = 0;
  let nudged = false;
  let fileNudges = 0;
  const asked = requestedFileKinds(question);
  const queryLog = []; // successful run_sql results, newest last, for files built from the data
  // Files made by render_map and create_document during the answer: chat blocks, their kinds, and the bytes of images
  // (so a document can embed a map made earlier as aer-file://NAME).
  const toolFiles = [];
  const toolKinds = new Map();
  const made = new Map();
  const toolNames = new Set();
  const toolName = (name) => { let n = name; let k = 2; while (toolNames.has(n)) n = name.replace(/(\.[a-z]+)$/, `_${k++}$1`); toolNames.add(n); return n; };
  let documents = 0, maps = 0, reviews = 0, reviewOpen = false;
  let pendingReview = null; // { name, images } from the last create_document, shown to Grok after this round's tool results
  const docFiles = new Map(); // document base name -> file names, so a corrected document replaces the earlier one
  const rejected = (message) => new AnswerError("rejected", message);
  const toolQuery = async (sql, params, maxRows, what) => {
    if (!sql) throw rejected(`Each ${what} SELECT needs sql.`);
    if (bytes > limits.maxAnswerBytes) throw rejected("This answer has used its query budget.");
    const data = await bigQuery.query(String(sql), params, { maxRows });
    bytes += data.bytes; queries++;
    noMoneyColumns(data, what);
    if (data.rows.some((r) => r.some((c) => hasMoney(c)))) throw rejected(`The ${what} rows have a dollar figure; AER never shows prices.`);
    return data;
  };
  const textOf = (v) => [v?.title, v?.subtitle, v?.note, ...(Array.isArray(v?.layers) ? v.layers.map((l) => l?.name) : [])].filter(Boolean).map(String);

  async function renderMapTool(args) {
    if (!getTile || !saveFile) throw rejected("Maps are not available here; answer without a map.");
    if (maps >= limits.maps) throw rejected(`At most ${limits.maps} maps per answer.`);
    if (toolFiles.length >= limits.files) throw rejected(`At most ${limits.files} files per answer.`);
    if (textOf(args).some((t) => hasMoney(t) || moneyKey(t))) throw rejected("The map text has a dollar figure or pricing word; remove it.");
    const layersIn = (Array.isArray(args.layers) ? args.layers : []).filter((l) => l && typeof l === "object").slice(0, 8);
    if (!layersIn.length) throw rejected("render_map needs layers, each with a SELECT returning lat, lon and label.");
    let room = limits.mapPoints;
    const layers = [];
    for (const l of layersIn) {
      if (room <= 0) break;
      if (!readsTable(l.sql)) throw rejected("Each map layer must SELECT its lat and lon from a table (e.g. v_well_locations_approx, v_licence_locations_approx, aer_licence_list or wells.v_well_links, filtered by uwi_key, licence_number or well_id), not typed-in coordinates.");
      const data = await toolQuery(l.sql, l.params, room, "map layer");
      let points;
      try { points = layerPoints(data, l.label_column, room); } catch (error) { throw rejected(error.message); }
      room -= points.length;
      if (points.length) layers.push({ layer: l, points });
    }
    if (!layers.length) throw rejected("The map SELECTs returned no rows with lat and lon.");
    let out;
    try { out = await renderOsmMap(mapSpec(args, layers), getTile); } catch (error) { throw rejected(`The map could not be drawn: ${error.message}`); }
    maps++;
    const name = toolName(fileName(args.name, "png", "wells_map"));
    const saved = await saveFile(name, out.png, CONTENT_TYPES.png);
    made.set(name, { buffer: out.png, contentType: "image/png" });
    const note = safeNote(args.note);
    toolFiles.push({ type: "image", name, path: saved.path, size: saved.size, contentType: "image/png", alt: safeTitle(args.title, "Wells map"), ...(note ? { note } : {}) });
    toolKinds.set(name, "map");
    return { ok: true, file: name, embed: `aer-file://${name}`, attached: "The PNG is attached to the answer automatically.", zoom: out.zoom, points: out.points, ...(out.failedTiles ? { warning: `${out.failedTiles} of ${out.tiles} map tiles failed to load.` } : {}) };
  }

  async function createDocumentTool(args) {
    if (!render || !saveFile) throw rejected("Documents are not available here; answer without one.");
    if (documents >= limits.documents) throw rejected(`At most ${limits.documents} create_document calls per answer.`);
    let html = typeof args.html === "string" ? args.html : "";
    if (!html.trim()) throw rejected("create_document needs html: one complete HTML document.");
    if (Buffer.byteLength(html) > limits.docHtmlBytes) throw rejected("The HTML is too large; use data: [{name, sql}] for long tables instead of writing every row.");
    if (textOf(args).some((t) => hasMoney(t))) throw rejected("The document title or note has a dollar figure; remove it.");
    const formats = [...new Set((Array.isArray(args.formats) && args.formats.length ? args.formats : ["pdf"]).map((f) => String(f).toLowerCase().replace("jpeg", "jpg")))].filter((f) => ["pdf", "png", "jpg", "html"].includes(f));
    if (!formats.length) throw rejected("formats must be pdf, png, jpg or html.");
    if (toolFiles.length + formats.length > limits.files) throw rejected(`At most ${limits.files} files per answer.`);
    const data = {};
    for (const d of (Array.isArray(args.data) ? args.data : []).slice(0, 8)) {
      const key = String(d?.name || "").replace(/[^A-Za-z0-9_]/g, "_").slice(0, 40) || `data${Object.keys(data).length + 1}`;
      const rows = await toolQuery(d.sql, d.params, limits.docDataRows, "document data");
      data[key] = { columns: rows.columns, rows: rows.rows, totalRows: rows.totalRows };
    }
    if (Object.keys(data).length) {
      const script = `<script>window.AER_DATA = ${JSON.stringify(data).replace(/</g, "\\u003c")};</script>`;
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + script) : script + html;
    }
    const inlined = inlineAssets(html, made);
    if (inlined.missing.length) throw rejected(`Unknown image reference${inlined.missing.length > 1 ? "s" : ""} ${inlined.missing.slice(0, 5).join(", ")}. Logos: ${assetList().map((a) => a.split(" ")[0]).join(", ")}. Files made in this answer: ${[...made.keys()].map((n) => `aer-file://${n}`).join(", ") || "none yet (call render_map first)"}.`);
    const visible = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
    if (hasMoney(visible)) throw rejected("The document text has a dollar figure; AER never shows prices. Remove it.");
    const renderFormats = formats.filter((f) => f !== "html");
    const wantReview = reviews < limits.reviews && formats.includes("pdf");
    const out = await render({ html: inlined.html, formats: renderFormats.length ? renderFormats : ["text"], pdf: args.pdf || {}, image: args.image || {}, previews: wantReview ? limits.previewPages : 0 });
    if (hasMoney(out.text)) throw rejected("The rendered document shows a dollar figure; AER never shows prices. Remove it.");
    documents++;
    const base = fileName(args.name, "pdf", "aer_document").replace(/\.pdf$/, "");
    // Same name again = a corrected version: it replaces the earlier files instead of adding more.
    for (const old of docFiles.get(base) || []) {
      const i = toolFiles.findIndex((b) => b.name === old);
      if (i >= 0) toolFiles.splice(i, 1);
      toolKinds.delete(old); made.delete(old); toolNames.delete(old);
    }
    docFiles.set(base, []);
    const note = safeNote(args.note);
    const files = [];
    for (const f of formats) {
      const name = toolName(`${base}.${f}`);
      docFiles.get(base).push(name);
      if (f === "pdf") {
        const saved = await saveFile(name, out.pdf, CONTENT_TYPES.pdf);
        const n = [note, out.pages ? `${out.pages} page${out.pages === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
        toolFiles.push({ type: "file", name, path: saved.path, size: saved.size, contentType: CONTENT_TYPES.pdf, ...(n ? { note: n } : {}) });
        toolKinds.set(name, "pdf");
        files.push({ name, pages: out.pages, bytes: saved.size });
      } else if (f === "png" || f === "jpg") {
        const type = f === "png" ? "image/png" : "image/jpeg";
        const saved = await saveFile(name, out[f], type);
        made.set(name, { buffer: out[f], contentType: type });
        toolFiles.push({ type: "image", name, path: saved.path, size: saved.size, contentType: type, alt: safeTitle(args.title, name), ...(note ? { note } : {}) });
        toolKinds.set(name, "image");
        files.push({ name, height: out.imageHeight, bytes: saved.size });
      } else {
        const body = Buffer.from(inlined.html);
        const saved = await saveFile(name, body, CONTENT_TYPES.html);
        toolFiles.push({ type: "file", name, path: saved.path, size: saved.size, contentType: "text/html", note: note || "HTML source; open in a browser" });
        toolKinds.set(name, "html");
        files.push({ name, bytes: saved.size });
      }
    }
    const previews = (Array.isArray(out.previews) ? out.previews : []).filter((u) => /^data:image\/jpeg;base64,/.test(u)).slice(0, limits.previewPages);
    const ink = Array.isArray(out.previewInk) ? out.previewInk : [];
    if (wantReview && previews.length) pendingReview = { name: files[0]?.name || base, pages: out.pages, images: previews, sparse: ink.map((v, i) => (Number(v) < 0.01 ? i + 1 : 0)).filter(Boolean) };
    return { ok: true, files, attached: "These files are attached to the answer automatically; do not list them in final_answer.files.", ...(pendingReview ? { review: "Images of the first pages follow in the next message." } : {}), rendered_text_start: String(out.text || "").replace(/\s+/g, " ").slice(0, 400), ...(out.blocked?.length ? { blocked_requests: out.blocked, hint: "Only fonts.googleapis.com, fonts.gstatic.com, cdn.jsdelivr.net, unpkg.com and cdnjs.cloudflare.com load; use asset:// or aer-file:// for images." } : {}) };
  }
  const toolKindSet = () => new Set([...toolKinds.values()]);

  /** Orders blocks, splits inline comma/pipe tables out of text, makes sure requested files exist, and removes false file claims. */
  async function finish(blocks, sources, specs) {
    const expanded = [];
    for (const b of blocks) {
      if (b.type !== "text") { expanded.push(b); continue; }
      for (const part of splitInlineTables(b.text, limits)) {
        if (part.type === "table") {
          if ([...part.columns, ...part.rows.flat()].some((c) => moneyKey(String(c ?? "")) || hasMoney(c))) { expanded.push({ type: "text", text: [part.columns.join(", "), ...part.rows.map((r) => r.join(", "))].join("\n") }); continue; }
        }
        expanded.push(part);
      }
    }
    let files = { blocks: [], bytes: 0 };
    // A PDF with no table of its own gets the last query's rows, so the PDF holds the list the person asked for.
    const lastQuery = [...queryLog].reverse().find((q) => q.rows.length && !q.columns.some((c) => moneyKey(c)));
    if (specs.some((f) => f?.kind === "pdf") && !expanded.some((b) => b.type === "table") && lastQuery) {
      expanded.push({ type: "table", columns: lastQuery.columns, rows: lastQuery.rows.slice(0, limits.tableRows) });
    }
    if (specs.length) {
      files = await buildFiles(specs, { bigQuery, saveFile, fetchDocument, answer: { text: expanded.filter((b) => b.type === "text").map((b) => b.text).join("\n\n"), tables: expanded.filter((b) => b.type === "table"), sources: sources?.items || [] } }, { ...limits, files: Math.max(0, limits.files - toolFiles.length) });
      bytes += files.bytes;
    }
    files.blocks.unshift(...toolFiles);
    const kindsMade = () => files.blocks.map((b) => (b.contentType === "application/pdf" ? "pdf" : /\.xlsx$/i.test(b.name) ? "xlsx" : /\.csv$/i.test(b.name) ? "csv" : b.type === "image" ? "image" : "other"));
    // Fallback: a requested PDF/Excel/CSV that Grok did not produce is built here from the answer's table or the last query.
    const have = () => { const k = kindsMade(); return new Set([...k, ...(k.includes("image") ? ["chart", "map"] : [])]); };
    const missing = asked.filter((k) => ["pdf", "xlsx", "csv"].includes(k) && !have().has(k));
    let fallbackFailed = false;
    if (missing.length && saveFile) {
      let table = expanded.find((b) => b.type === "table");
      if (!table) {
        const q = [...queryLog].reverse().find((q) => q.rows.length && !q.columns.some((c) => moneyKey(c)));
        if (q) { table = { type: "table", columns: q.columns, rows: q.rows.slice(0, limits.tableRows) }; expanded.push(table); }
      }
      if (table) {
        await step("Making the file");
        const text = expanded.filter((b) => b.type === "text").map((b) => b.text).join("\n\n");
        const title = pdfTitle(question);
        const fb = missing.map((k) => (k === "pdf" ? { kind: "pdf", name: "aer_report", title } : k === "xlsx" ? { kind: "xlsx", name: "aer_data", sheets: [{ name: table.title || "Data", sql: "__table__" }] } : { kind: "csv", name: "aer_data", sql: "__table__" }));
        // Serve the table itself to the file builders without another BigQuery query.
        const tableQuery = { query: async (sql, params, opts) => (sql === "__table__" ? { columns: table.columns, rows: table.rows, totalRows: table.rows.length, truncated: false, bytes: 0 } : bigQuery.query(sql, params, opts)) };
        try {
          const extra = await buildFiles(fb, { bigQuery: tableQuery, saveFile, fetchDocument, answer: { text, tables: [table], sources: sources?.items || [] } }, limits);
          files.blocks.push(...extra.blocks);
        } catch (error) {
          fallbackFailed = true;
          console.error("AER fallback file failed", error instanceof Error ? error.message.slice(0, 200) : "error");
        }
      } else fallbackFailed = true;
    }
    const anyFile = files.blocks.length > 0;
    if (!anyFile) {
      for (const b of expanded) if (b.type === "text" && claimsFile(b.text)) b.text = stripFileClaims(b.text) || "Here is what I found.";
      if (fallbackFailed || asked.some((k) => ["pdf", "xlsx", "csv"].includes(k))) expanded.push({ type: "text", text: "I could not make the file for this answer. Ask again and I will try once more." });
    }
    const images = files.blocks.filter((b) => b.type === "image");
    const docs = files.blocks.filter((b) => b.type === "file");
    const body = expanded.filter((b) => b.type !== "text" || b.text);
    // Order: first text, images, the rest of the answer (tables, more text), file chips, sources.
    const firstText = body.findIndex((b) => b.type === "text");
    const all = firstText < 0 ? [...images, ...body, ...docs] : [...body.slice(0, firstText + 1), ...images, ...body.slice(firstText + 1), ...docs];
    if (sources) all.push(sources);
    return { kind: "done", blocks: all.slice(0, limits.blocks + limits.files), preview: previewOf(all), queries, bytes, files: files.blocks.map((b) => b.name) };
  }
  for (let round = 0; round < limits.maxRounds; round++) {
    if (clock() - started > limits.deadlineMs) throw new AnswerError("timeout", "This took too long and was stopped.");
    if (!(await isOpen())) throw new AnswerError("cancelled", "Stopped.");
    const last = round === limits.maxRounds - 1;
    const payload = await grok({ apiKey, fetchImpl, model, messages, toolChoice: last ? { type: "function", function: { name: "final_answer" } } : "auto", timeoutMs: limits.grokTimeoutMs });
    const choice = payload.choices?.[0]?.message;
    if (!choice) throw new AnswerError("grok_error", "Grok returned no answer.");
    let calls = Array.isArray(choice.tool_calls) ? choice.tool_calls : [];
    if (!calls.length && /<(final_answer|run_sql)>/.test(String(choice.content || ""))) {
      calls = xmlToolCalls(choice.content);
      if (calls.length) choice.content = "";
    }
    if (!calls.length) {
      const text = String(choice.content || "").trim();
      if (reviewOpen && !last) {
        // Grok wrote its design review as text: have it act on it.
        reviewOpen = false;
        messages.push({ role: "assistant", content: text || "(review)" });
        messages.push({ role: "user", content: "Act on that review now: if it found any problem, call create_document with the same name and the corrected HTML; if everything passed, call final_answer." });
        continue;
      }
      if (!nudged && !last) {
        // Grok wrote the answer as plain text: ask once for it through final_answer so tables, files and sources come out as blocks.
        nudged = true;
        messages.push({ role: "assistant", content: text });
        messages.push({ role: "user", content: "Now give that answer by calling final_answer: plain sentences in text (no markdown), comparisons in tables, any files that were asked for (each with its SELECT), and sources." });
        continue;
      }
      if (!text) throw new AnswerError("grok_error", "Grok returned an empty answer.");
      await step("Writing the answer");
      const blocks = answerBlocks({ text });
      return finish(blocks, null, []);
    }
    reviewOpen = false;
    messages.push({ role: "assistant", content: choice.content || "", tool_calls: calls });
    const final = calls.find((c) => c.function?.name === "final_answer");
    for (const call of calls) {
      let args = {};
      try { args = JSON.parse(call.function?.arguments || "{}") || {}; } catch { args = {}; }
      const name = call.function?.name;
      let result;
      if (name === "final_answer" && call === final) {
        try {
          if (args.refuse && !args.text) {
            const reason = String(args.refuse).trim().slice(0, 600);
            if (hasMoney(reason)) throw new AnswerError("rejected", "The reason has a dollar figure.");
            return { kind: "refused", reason, queries, bytes };
          }
          const blocks = answerBlocks(args, limits);
          // Files create_document and render_map already made are attached; drop any final_answer entry that repeats one.
          const madeBase = new Set([...toolNames].map((n) => n.replace(/\.[a-z]+$/, "").toLowerCase()));
          const repeats = (f) => !!f && typeof f === "object" && [f.name, f.doc_key].some((n) => n && madeBase.has(String(n).replace(/\.[a-z]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "_").toLowerCase()));
          const specs = [...(Array.isArray(args.files) ? args.files : []), ...(args.csv?.sql ? [{ kind: "csv", ...args.csv }] : [])].filter((f) => !repeats(f));
          const wrongKinds = specs.filter((f) => f?.kind === "pdf" || f?.kind === "map");
          if (wrongKinds.length) throw new AnswerError("rejected", "final_answer.files cannot contain pdf or map. Make PDFs with create_document and maps with render_map (they are attached automatically), then call final_answer without them.");
          const tk = toolKindSet();
          const satisfied = (k) => specs.some((f) => f?.kind === k) || (k === "pdf" && (tk.has("pdf") || specs.some((f) => f?.kind === "report_pdf"))) || (k === "map" && tk.has("map")) || (k === "chart" && (tk.has("image") || tk.has("map")));
          const missing = asked.filter((k) => !satisfied(k));
          if (missing.length && fileNudges < 2 && !last) {
            // The person asked for a file but none was made: send it back so the file is really made.
            fileNudges++;
            const how = missing.map((k) => (k === "pdf" ? "pdf: call create_document" : k === "map" ? "map: call render_map" : k === "chart" ? "chart: create_document with png, or files kind chart" : `${k}: add files kind ${k} with its SELECT`)).join("; ");
            result = { error: `The person asked for ${missing.join(" and ")} but it was not made (${how}). Do that, then call final_answer again.` };
          } else {
            await step(specs.length ? "Making the files" : "Writing the answer");
            return await finish(blocks, sourcesBlock(args.sources), specs);
          }
        } catch (error) {
          if (!(error instanceof AnswerError) || !["rejected", "bad_query", "query_error"].includes(error.code) || last) throw error;
          result = { error: `final_answer was not accepted: ${error.message} Fix it and call final_answer again.` };
        }
      } else if (name === "render_map" || name === "create_document") {
        await step(name === "render_map" ? "Drawing the map" : "Designing the document");
        try {
          result = name === "render_map" ? await renderMapTool(args) : await createDocumentTool(args);
        } catch (error) {
          if (!(error instanceof AnswerError)) throw error;
          result = { error: error.message };
        }
      } else if (name === "run_sql") {
        if (queries >= limits.maxRounds * limits.maxCallsPerRound || calls.indexOf(call) >= limits.maxCallsPerRound) result = { error: "Too many queries in this round; use the results you have." };
        else if (bytes > limits.maxAnswerBytes) result = { error: "This answer has used its query budget. Answer with what you have." };
        else {
          const purpose = String(args.purpose || "Querying the data").replace(/\s+/g, " ").trim();
          await step(hasMoney(purpose) || moneyKey(purpose) ? "Querying the data" : purpose);
          try {
            queries++;
            const data = await bigQuery.query(String(args.sql || ""), args.params);
            bytes += data.bytes;
            queryLog.push({ sql: String(args.sql || ""), params: args.params, columns: data.columns, rows: data.rows });
            result = { columns: data.columns, rows: data.rows, totalRows: data.totalRows, truncated: data.truncated, gbScanned: +(data.bytes / 1e9).toFixed(3) };
          } catch (error) {
            if (!(error instanceof AnswerError)) throw error;
            result = { error: error.message };
          }
        }
      } else {
        result = { error: name === "final_answer" ? "Call final_answer only once." : `Unknown tool ${name}.` };
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: clip(result, limits.toolChars) });
    }
    if (pendingReview && !last) {
      // Design review: Grok sees the real pages of the PDF it just made and fixes what is off before answering.
      reviews++;
      reviewOpen = true;
      const { name, pages, images, sparse } = pendingReview;
      const flag = sparse.length ? ` Measured: page${sparse.length > 1 ? "s" : ""} ${sparse.join(", ")} ${sparse.length > 1 ? "are" : "is"} blank or nearly blank; fix that (usually content spilling a few lines onto a new page, a cover taller than its page, or a forced page break).` : "";
      pendingReview = null;
      messages.push({ role: "user", content: [
        { type: "text", text: `Here ${images.length === 1 ? "is page 1" : `are pages 1-${images.length}`} of ${name} (${pages || "?"} pages in all) as rendered. Review them as a critical senior designer would before this goes to a client; first drafts usually need fixes. Check each: (1) the requested style, colours, theme and logo are clearly there; (2) the cover fills its whole page edge to edge, the same size as the other pages, with nothing cut off; (3) tables are not cramped: zoom in on them; if any name, code or licensee wraps onto three or more lines, or the text is too small to read, it fails (drop or merge minor columns, use a landscape page, give long-text columns more width); (4) no blank or near-empty pages, no overflow past the margins; (5) maps and figures are large and readable. First reply with one short line per check: PASS, or FIX and what exactly is wrong. Then, if any check needs a fix, call create_document again with the same name and corrected HTML (it replaces this version); never mention the review to the person. Only if every check passes, call final_answer.${flag}` },
        ...images.map((url) => ({ type: "image_url", image_url: { url, detail: "high" } })),
      ] });
    }
  }
  throw new AnswerError("too_many_steps", "The answer needed too many steps.");
}

export async function grok({ apiKey, fetchImpl, model, messages, toolChoice = "auto", timeoutMs = ANSWER_LIMITS.grokTimeoutMs }) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetchImpl(CHAT_URL, { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, messages, tools: TOOLS, tool_choice: toolChoice }), signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      if (attempt === 2) throw new AnswerError("grok_error", "Grok did not answer in time.");
      continue;
    }
    if (response.ok) return response.json();
    if (response.status !== 429 && response.status < 500) throw new AnswerError("grok_error", `Grok request failed (${response.status}).`);
    if (attempt === 2) throw new AnswerError("grok_error", `Grok is unavailable (${response.status}).`);
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
  throw new AnswerError("grok_error", "Grok is unavailable.");
}
