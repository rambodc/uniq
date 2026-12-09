// AER answers: the site asks the xAI Grok API directly. Grok may call read-only, parameterized BigQuery queries against
// the public AER / Petrinex copy in uniqenergy-de71c.aer, then hands back its answer as blocks the AER pages already show
// (text, table, file, sources). Pure logic with injected fetch and token getter so tests never touch the network.
// Guards: every query is dry-run first and must be one SELECT that reads only the aer dataset, under a bytes cap; the real
// run sets maximumBytesBilled too. Tool rounds, calls per round, rows returned and the total bytes per answer are capped.
// No prices or dollar figures in any block (same checks the AER bot wrapper used).
import { AER_TABLES } from "./aer-schema.js";

export const AER_MODEL = "grok-4.3";
export const CHAT_URL = "https://api.x.ai/v1/chat/completions";
export const BQ = Object.freeze({ project: "uniqenergy-de71c", dataset: "aer", location: "northamerica-northeast2" });
export const ANSWER_LIMITS = Object.freeze({
  maxRounds: 10, maxCallsPerRound: 4, maxQueryBytes: 3e9, maxAnswerBytes: 20e9, toolRows: 200, toolChars: 40_000,
  csvRows: 20_000, csvBytes: 20 * 1024 * 1024, tableRows: 500, blocks: 30, grokTimeoutMs: 150_000, queryTimeoutMs: 90_000, deadlineMs: 8 * 60_000,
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
export function dryRunProblem(job, limits = ANSWER_LIMITS) {
  const stats = job?.statistics || {};
  const type = stats.query?.statementType;
  if (type && type !== "SELECT") return "Only SELECT queries are allowed.";
  for (const t of stats.query?.referencedTables || []) {
    if (t.projectId !== BQ.project || t.datasetId !== BQ.dataset) return `Only tables in ${BQ.project}.${BQ.dataset} can be read.`;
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
export function decodeRows(schema, rows = []) {
  const fields = schema?.fields || [];
  return { columns: fields.map((f) => f.name), rows: rows.map((r) => (r.f || []).map((c, i) => cell(c.v, fields[i]))) };
}

export function makeBigQuery({ fetchImpl, getToken, limits = ANSWER_LIMITS }) {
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
    async query(sql, params, { maxRows = limits.toolRows } = {}) {
      const problem = sqlProblem(sql);
      if (problem) throw new AnswerError("bad_query", problem);
      const queryParams = queryParameters(params);
      const shared = { query: sql, useLegacySql: false, defaultDataset, ...(queryParams.length ? { parameterMode: "NAMED", queryParameters: queryParams } : {}) };
      const dry = await call("/jobs", { configuration: { dryRun: true, query: shared }, jobReference: { projectId: BQ.project, location: BQ.location } });
      const dryProblem = dryRunProblem(dry, limits);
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
      return { ...out, totalRows, truncated: totalRows > out.rows.length, bytes: Number(result.totalBytesProcessed || estimate) };
    },
  };
}

// ---------- prompt and tools ----------
export function systemPrompt(today) {
  return [
    "You are AER, the research assistant on UniqEnergy's private staff site. You answer questions about public Alberta Energy Regulator (AER) and Petrinex data.",
    `Today is ${today} (Mountain time).`,
    "The only data you can read is the BigQuery dataset `uniqenergy-de71c.aer` (default dataset, so write table names bare, e.g. FROM petrinex_well_infrastructure). Use the run_sql tool. Every query must be one read-only SELECT (or WITH ... SELECT) in GoogleSQL. Put user-supplied values in named parameters (@name) instead of pasting them into the SQL.",
    "Tables and columns:",
    ...AER_TABLES.map((t) => `- ${t}`),
    "Notes:",
    "- licence_number is a 7-digit string with leading zeros (e.g. '0523664'); it joins AER and Petrinex tables most reliably. uwi_key is 'EE/LL-SS-TTT-RRWM/E' (location exception, LSD-section-township-range W meridian, event sequence as an integer), e.g. '00/04-02-057-04W4/0' for UWI 100/04-02-057-04W4/00.",
    "- Monthly production per well: v_well_production_monthly (oil_m3, gas_e3m3, water_m3, cond_m3, hours_on; production_month is the first day of the month; join on uwi_key or well_id). Raw rows are in petrinex_volumetrics (partitioned by production_month; always filter production_month and select only needed columns). Petrinex covers 2024-01 to the latest published month; check MAX(production_month) when the latest month matters.",
    "- Locations: aer_st37_surface_hole has sh_actual_latitude/sh_actual_longitude by licence_number; aer_st37_bottom_hole has bh_latitude/bh_longitude; aer_licence_list has latitude/longitude. Use ST_DISTANCE(ST_GEOGPOINT(lon, lat), ST_GEOGPOINT(lon2, lat2)) for distances in metres. For 'closest' or 'nearby' wells, use surface-hole locations from aer_st37_surface_hole unless asked otherwise, count distinct licences (not well events), exclude the well itself, and say which location you measured from.",
    "- A licence can have several well events (uwi_key event sequences). For production per well, sum all events of the licence unless asked for one event.",
    "- Well names, status, licensee, spud and drill dates: petrinex_well_infrastructure (one row per well event), petrinex_well_licence, aer_st37_*. Recent licences: aer_st1_licences; spuds: aer_st49_spuds. _load_log shows when each table was last loaded.",
    "- Each query may scan at most 3 GB, and you have a limited number of tool rounds, so plan a few precise queries (filter early, aggregate in SQL, LIMIT results). Results come back capped at 200 rows.",
    "Answer rules:",
    "- Quantities only. Never give prices, costs, revenue or any dollar figure. Use units (m³, e3m³, hours, km).",
    "- If the question is not about AER/Petrinex public data (for example UniqEnergy's own inventory, tickets, pricing, or anything unrelated), call final_answer with refuse set to a short, friendly reason.",
    "- When done, call final_answer exactly once. Lead with a direct answer in plain sentences (no markdown headings, no ** bold). Add tables for comparisons (at most 500 rows each, every row the same length as columns, numbers as numbers, readable column names with units). Add a csv (with a SELECT that builds it) only when the person asks for a file/CSV/download or the full data is too long for a table. Add sources naming the tables used and how current they are.",
    "- If the data does not have something, say so plainly instead of guessing.",
  ].join("\n");
}

const str = (description) => ({ type: "string", description });
export const TOOLS = [
  { type: "function", function: { name: "run_sql", description: "Run one read-only GoogleSQL SELECT against the aer dataset. Returns columns, up to 200 rows, totalRows and bytes scanned.", parameters: { type: "object", additionalProperties: false, required: ["purpose", "sql"], properties: {
    purpose: str("Short progress label shown to the person, e.g. 'Finding wells near 4-2-57-4' (under 80 characters)"),
    sql: str("One SELECT statement. Use @name for parameters."),
    params: { type: "array", description: "Named query parameters", items: { type: "object", additionalProperties: false, required: ["name", "value"], properties: { name: str("Parameter name without @"), type: str("STRING, INT64, FLOAT64, BOOL, DATE or TIMESTAMP (default STRING)"), value: { description: "Value, or a list of values for an ARRAY parameter" } } } },
  } } } },
  { type: "function", function: { name: "final_answer", description: "Give the final answer (or a refusal). Call once, at the end.", parameters: { type: "object", additionalProperties: false, properties: {
    text: str("The answer in plain sentences. Required unless refuse is set."),
    tables: { type: "array", items: { type: "object", additionalProperties: false, required: ["columns", "rows"], properties: { title: str("Table title"), columns: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: {} } }, note: str("Short note under the table") } } },
    csv: { type: "object", additionalProperties: false, required: ["name", "sql"], properties: { name: str("File name ending in .csv"), sql: str("SELECT that produces the file rows"), params: { type: "array", items: { type: "object" } }, note: str("What the file holds") } },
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
/** Turns final_answer args into AER blocks (without the file block). Throws AnswerError("rejected") with the reason for the model. */
export function answerBlocks(args, limits = ANSWER_LIMITS) {
  const blocks = [];
  const text = String(args?.text || "").trim();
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
export function csvName(raw) {
  const base = String(raw || "aer_data").replace(/\.csv$/i, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "aer_data";
  if (moneyKey(base)) throw new AnswerError("rejected", "The file name looks like pricing.");
  return `${base}.csv`;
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

// ---------- the loop ----------
/**
 * Runs one answer. deps: { apiKey, fetchImpl, bigQuery, history: [{role, content}], question, context, today, onStep(steps),
 * isOpen() -> bool, saveCsv(name, csvText) -> { path, size }, now() }.
 * Returns { kind: "done", blocks, preview } or { kind: "refused", reason }. Throws AnswerError on failure.
 */
export async function runAnswer(deps, limits = ANSWER_LIMITS) {
  const { apiKey, fetchImpl, bigQuery, question, history = [], context, today, onStep = async () => {}, isOpen = async () => true, saveCsv, model = AER_MODEL } = deps;
  const clock = deps.now || Date.now;
  const started = clock();
  const steps = [{ label: "Reading the question", state: "now" }];
  const setSteps = async () => onStep(steps.slice(-12).map((s) => ({ ...s })));
  const step = async (label) => { for (const s of steps) s.state = "done"; steps.push({ label: label.slice(0, 120), state: "now" }); await setSteps(); };
  await setSteps();
  const messages = [{ role: "system", content: systemPrompt(today) }];
  for (const h of history.slice(-10)) if (h.content) messages.push({ role: h.role === "user" ? "user" : "assistant", content: String(h.content).slice(0, 4000) });
  const about = context?.type === "well" ? `\n\n(This chat is about the well ${context.name}${context.licence ? `, licence ${context.licence}` : ""}${context.lsd ? `, location ${context.lsd}` : ""}.)` : "";
  messages.push({ role: "user", content: question + about });
  let bytes = 0;
  let queries = 0;
  let nudged = false;
  for (let round = 0; round < limits.maxRounds; round++) {
    if (clock() - started > limits.deadlineMs) throw new AnswerError("timeout", "This took too long and was stopped.");
    if (!(await isOpen())) throw new AnswerError("cancelled", "Stopped.");
    const last = round === limits.maxRounds - 1;
    const payload = await grok({ apiKey, fetchImpl, model, messages, toolChoice: last ? { type: "function", function: { name: "final_answer" } } : "auto", timeoutMs: limits.grokTimeoutMs });
    const choice = payload.choices?.[0]?.message;
    if (!choice) throw new AnswerError("grok_error", "Grok returned no answer.");
    const calls = Array.isArray(choice.tool_calls) ? choice.tool_calls : [];
    if (!calls.length) {
      const text = String(choice.content || "").trim();
      if (!nudged && !last) {
        // Grok wrote the answer as plain text: ask once for it through final_answer so tables, the csv and sources come out as blocks.
        nudged = true;
        messages.push({ role: "assistant", content: text });
        messages.push({ role: "user", content: "Now give that answer by calling final_answer: plain sentences in text (no markdown), comparisons in tables, a csv (with its SELECT) if a file was asked for, and sources." });
        continue;
      }
      if (!text) throw new AnswerError("grok_error", "Grok returned an empty answer.");
      await step("Writing the answer");
      const blocks = answerBlocks({ text });
      return { kind: "done", blocks, preview: previewOf(blocks), queries, bytes };
    }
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
          await step("Writing the answer");
          const blocks = answerBlocks(args, limits);
          if (args.csv?.sql && saveCsv) {
            const fileName = csvName(args.csv.name);
            const data = await bigQuery.query(String(args.csv.sql), args.csv.params, { maxRows: limits.csvRows });
            bytes += data.bytes;
            if (data.columns.some((c) => moneyKey(c))) throw new AnswerError("rejected", "The csv has a money column; AER never shows prices.");
            const csv = toCsv(data.columns, data.rows);
            if (Buffer.byteLength(csv) > limits.csvBytes) throw new AnswerError("rejected", "The csv is over 20 MB; narrow it.");
            const saved = await saveCsv(fileName, csv);
            const note = [args.csv.note && !hasMoney(String(args.csv.note)) ? String(args.csv.note).slice(0, 250) : "", data.truncated ? `first ${data.rows.length.toLocaleString("en-US")} rows` : ""].filter(Boolean).join(" · ");
            blocks.push({ type: "file", name: fileName, path: saved.path, size: saved.size, contentType: "text/csv", ...(note ? { note } : {}) });
          }
          const sources = sourcesBlock(args.sources);
          if (sources) blocks.push(sources);
          return { kind: "done", blocks: blocks.slice(0, limits.blocks), preview: previewOf(blocks), queries, bytes };
        } catch (error) {
          if (!(error instanceof AnswerError) || !["rejected", "bad_query", "query_error"].includes(error.code) || last) throw error;
          result = { error: `final_answer was not accepted: ${error.message} Fix it and call final_answer again.` };
        }
      } else if (name === "run_sql") {
        if (queries >= limits.maxRounds * limits.maxCallsPerRound || calls.indexOf(call) >= limits.maxCallsPerRound) result = { error: "Too many queries in this round; use the results you have." };
        else if (bytes > limits.maxAnswerBytes) result = { error: "This answer has used its query budget. Answer with what you have." };
        else {
          const purpose = String(args.purpose || "Querying AER data").replace(/\s+/g, " ").trim();
          await step(hasMoney(purpose) || moneyKey(purpose) ? "Querying AER data" : purpose);
          try {
            queries++;
            const data = await bigQuery.query(String(args.sql || ""), args.params);
            bytes += data.bytes;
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
