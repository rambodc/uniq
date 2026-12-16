// Well Planner mini app callables (wellPlanner). One Firestore collection: wellPlanner/main (settings) with the subcollections
// programs/{licence} (one doc per licence: status, mud system and its approval, page values, proposals, program prices and the
// change log; never copies AER, well, mud report or inventory data), mudSystems/{id} and templates/{id}. Revision copies and
// PDFs live in Storage under wellPlanner/{licence}/. AER licences (BigQuery aer.*), UniqEnergy wells (wellsApp/main/index and
// BigQuery wells.*) and AGS formation tops (BigQuery ags.gfa_v4_picks) are read live and never written.
// The browser never reads wellPlanner directly: prices leave the server only for people whose Show pricing switch is on.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { applicationDefault } from "firebase-admin/app";
import { callable, db, requireMiniApp } from "./core.js";
import { cleanMudSystem, dlsApprox, mudTotals, nearby, priceChanges, productKey, titleCase, NEARBY_KM } from "./wellplanner.js";

const APP = "wellPlanner";
const BQ_PROJECT = "uniqenergy-de71c";
const BQ_LOCATION = "northamerica-northeast2";
export const main = () => db.collection("wellPlanner").doc("main");
export const programs = () => main().collection("programs");
export const mudSystems = () => main().collection("mudSystems");
export const templates = () => main().collection("templates");
export const DEFAULT_SETTINGS = { licenceDays: 45 };
const LICENCE_RE = /^[A-Z0-9]{4,12}$/;
export const licenceId = (v) => {
  const s = String(v ?? "").trim().toUpperCase();
  if (!LICENCE_RE.test(s)) throw new HttpsError("invalid-argument", "That licence number is not valid.");
  return s;
};
export const who = (access) => ({ uid: access.uid, name: [access.profile?.firstName, access.profile?.lastName].filter(Boolean).join(" ") || access.email });
const nowIso = () => new Date().toISOString();

// ---------- BigQuery (read-only, parameterised) ----------
let tokenCache = { at: 0, token: "" };
async function accessToken() {
  if (Date.now() - tokenCache.at < 30 * 60_000 && tokenCache.token) return tokenCache.token;
  const { access_token: token } = await applicationDefault().getAccessToken();
  tokenCache = { at: Date.now(), token };
  return token;
}
const bqParam = (name, value) => (Array.isArray(value)
  ? { name, parameterType: { type: "ARRAY", arrayType: { type: typeof value[0] === "number" ? "FLOAT64" : "STRING" } }, parameterValue: { arrayValues: value.map((v) => ({ value: String(v) })) } }
  : { name, parameterType: { type: typeof value === "number" ? (Number.isInteger(value) ? "INT64" : "FLOAT64") : "STRING" }, parameterValue: { value: String(value) } });
const bqCell = (v, f) => {
  if (v == null) return null;
  if (f?.mode === "REPEATED") return (v || []).map((x) => bqCell(x.v, { ...f, mode: "NULLABLE" }));
  if (["INTEGER", "INT64", "FLOAT", "FLOAT64", "NUMERIC"].includes(f?.type)) return Number(v);
  if (f?.type === "BOOLEAN") return v === "true";
  return v;
};
/** Runs one read-only query and returns plain objects. */
export async function bq(sql, params = {}, { maxRows = 5000 } = {}) {
  const base = "https://bigquery.googleapis.com/bigquery/v2/projects/" + BQ_PROJECT;
  const headers = { Authorization: "Bearer " + await accessToken(), "Content-Type": "application/json" };
  const queryParameters = Object.entries(params).map(([k, v]) => bqParam(k, v));
  let res = await fetch(base + "/queries", { method: "POST", headers, body: JSON.stringify({ query: sql, useLegacySql: false, location: BQ_LOCATION, parameterMode: "NAMED", queryParameters, timeoutMs: 45_000, maxResults: maxRows, maximumBytesBilled: String(40e9), labels: { app: "wellplanner" } }), signal: AbortSignal.timeout(60_000) });
  let data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error("BigQuery: " + String(data?.error?.message || res.status).slice(0, 300));
  for (let i = 0; !data.jobComplete && i < 10; i++) {
    res = await fetch(base + "/queries/" + encodeURIComponent(data.jobReference.jobId) + "?location=" + BQ_LOCATION + "&timeoutMs=20000&maxResults=" + maxRows, { headers, signal: AbortSignal.timeout(30_000) });
    data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error("BigQuery: " + String(data?.error?.message || res.status).slice(0, 300));
  }
  if (!data.jobComplete) throw new Error("BigQuery took too long.");
  const fields = data.schema?.fields || [];
  return (data.rows || []).map((r) => Object.fromEntries(fields.map((f, i) => [f.name, bqCell(r.f[i]?.v, f)])));
}

// ---------- live data (cached per instance) ----------
const cache = new Map();
export async function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}
/** Every UniqEnergy well with a location, from the Wells index (wellsApp/main/index, read-only). */
export const uniqWells = () => cached("wells", 10 * 60_000, async () => {
  const pages = await db.collection("wellsApp").doc("main").collection("index").get();
  const out = [];
  for (const page of pages.docs) for (const r of page.data().rows || []) {
    const lat = Number(r.lat), lon = Number(r.lon);
    if (!r.id || !Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) continue;
    out.push({ id: String(r.id), name: String(r.name || "").trim(), lat, lon, operator: String(r.operator || "").trim(), spud: r.spud || null, td: Number(r.td) || null, formation: r.formation || null, last: r.lastReport || null, reports: Number(r.reports) || 0 });
  }
  return out;
});
const LICENCE_SQL = "SELECT s.licence_number AS licence, ANY_VALUE(s.well_name) AS name, ANY_VALUE(s.licensee) AS operator, ANY_VALUE(s.lic_date) AS issued, ANY_VALUE(s.field) AS field, ANY_VALUE(s.terminating_zone) AS zone, ANY_VALUE(s.drilling_operation) AS drilling, ANY_VALUE(s.well_type) AS well_type, ANY_VALUE(s.substance) AS substance, ANY_VALUE(s.purpose) AS purpose, ANY_VALUE(s.projected_depth_m) AS md, ANY_VALUE(s.uwi_raw) AS uwi, ANY_VALUE(s.mineral_rights) AS mineral_rights, ANY_VALUE(s.aer_class) AS aer_class, ANY_VALUE(s.ns_dir) AS ns_dir, ANY_VALUE(s.ns_offset_m) AS ns_m, ANY_VALUE(s.ew_dir) AS ew_dir, ANY_VALUE(s.ew_offset_m) AS ew_m, ANY_VALUE(s.field_centre) AS field_centre, ANY_VALUE(l.latitude) AS lat, ANY_VALUE(l.longitude) AS lon FROM aer.aer_st1_licences s LEFT JOIN aer.aer_licence_list l ON l.licence_number = s.licence_number";
const cleanLicence = (r) => ({
  licence: r.licence, name: titleCase(r.name), operator: titleCase(r.operator), issued: r.issued, field: titleCase(r.field), zone: titleCase(r.zone),
  horizontal: /HORIZ/i.test(r.drilling || ""), wellType: titleCase([r.drilling && /HORIZ/i.test(r.drilling) ? "Horizontal" : "", r.well_type].filter(Boolean).join(" ")),
  substance: titleCase(r.substance), purpose: titleCase(r.purpose), md: r.md, uwi: r.uwi, mineralRights: titleCase(r.mineral_rights), aerClass: r.aer_class, fieldCentre: titleCase(r.field_centre),
  surfaceOffsets: r.ns_m != null ? r.ns_dir + " " + r.ns_m + " m, " + r.ew_dir + " " + r.ew_m + " m" : "", lsd: (String(r.uwi || "").match(/\/(\d{2}-\d{2}-\d{3}-\d{2}W\d)\//) || [])[1] || "",
  ...(typeof r.lat === "number" && typeof r.lon === "number" ? { lat: r.lat, lon: r.lon, approx: false } : { ...(dlsApprox(r.uwi) || { lat: null, lon: null }), approx: true }),
});
/** New AER well licences of the last N days (BigQuery aer.aer_st1_licences + licence list coordinates). */
export const recentLicences = (days) => cached("lic" + days, 10 * 60_000, async () => (await bq(LICENCE_SQL + " WHERE s.lic_date >= DATE_SUB(CURRENT_DATE('America/Edmonton'), INTERVAL @days DAY) GROUP BY s.licence_number ORDER BY issued DESC, licence DESC", { days })).map(cleanLicence));
/** One licence's AER facts, read live every time they are needed. */
export async function licenceFacts(licence) {
  return cached("one" + licence, 10 * 60_000, async () => {
    const rows = await bq(LICENCE_SQL + " WHERE s.licence_number = @licence GROUP BY s.licence_number", { licence });
    return rows[0] ? cleanLicence(rows[0]) : null;
  });
}

// What a well ran, from the products it used (BigQuery wells.products, quantities only).
export const SYSTEMS = { "floc-polymer": "Floc water → Polymer", polymer: "Polymer (all hole)", "gel-chem": "Gel-chem (bentonite)", "kcl-polymer": "KCl polymer", invert: "Invert (oil-based)" };
export function classify(products) {
  const used = (re) => products.filter((p) => re.test(p.name)).reduce((a, p) => a + (p.used || 0), 0);
  if (used(/^(UniMul|Vesta-Mul|e-Mul)/i) > 0) return "invert";
  const pac = used(/^(UniPAC LVD|Uniq-PAC LV)/i), visc = used(/^(Zan HD|UniPAC HVD)/i);
  if (used(/^Potash/i) > 0 && (pac > 0 || visc > 0)) return "kcl-polymer";
  if (used(/^Calcium Chloride Powder/i) > 0 && pac > 0) return "floc-polymer";
  if (used(/^Bentonite/i) >= 15 && pac === 0) return "gel-chem";
  if (pac > 0) return "polymer";
  return null;
}
/** The closest UniqEnergy wells to a point, with what each one ran and its top products. */
export async function nearbyWells(lat, lon) {
  const close = nearby(await uniqWells(), lat, lon, NEARBY_KM, 12);
  if (!close.length) return [];
  let rows = [];
  try { rows = await bq("SELECT well_id, TRIM(name) AS name, TRIM(unit) AS unit, total_used AS used FROM wells.products WHERE well_id IN UNNEST(@ids) AND total_used > 0", { ids: close.map((w) => w.id) }); } catch (e) { console.warn("wellplanner nearby products", String(e?.message || e).slice(0, 200)); }
  return close.map((w) => {
    const products = rows.filter((r) => r.well_id === w.id).sort((a, b) => b.used - a.used);
    const system = classify(products);
    return { id: w.id, name: w.name, km: w.km, operator: w.operator, spud: w.spud, td: w.td, formation: w.formation, lat: w.lat, lon: w.lon, system, systemName: system ? SYSTEMS[system] : null, products: products.slice(0, 25).map((p) => ({ name: p.name, unit: p.unit, used: Math.round(p.used * 10) / 10 })) };
  });
}

// ---------- settings ----------
export async function settings() {
  const snap = await main().get();
  const d = snap.exists ? snap.data() : {};
  return { licenceDays: [30, 45, 60, 90].includes(d.licenceDays) ? d.licenceDays : DEFAULT_SETTINGS.licenceDays };
}

/** About 100 AER wells spudded in the last 120 days (surface locations), for the home map. */
/** About 100 AER wells spudded in the last 120 days (surface locations), with a short summary for the map panel. */
const recentSpuds = () => cached("spuds120v2", 30 * 60_000, async () => {
  try {
    const rows = await bq("SELECT s.licence_number AS licence, ANY_VALUE(sp.well_name) AS name, ANY_VALUE(s.licensee) AS operator, ANY_VALUE(sp.activity_date) AS spud, ANY_VALUE(g.final_total_depth) AS td, ANY_VALUE(l.terminating_zone) AS zone, ANY_VALUE(s.sh_actual_latitude) AS lat, ANY_VALUE(s.sh_actual_longitude) AS lon FROM aer.aer_st49_spuds sp JOIN aer.aer_st37_surface_hole s USING (licence_number) LEFT JOIN aer.aer_st37_well_geometry g USING (licence_number) LEFT JOIN aer.aer_st1_licences l USING (licence_number) WHERE s.sh_actual_latitude IS NOT NULL AND sp.activity_date >= DATE_SUB(CURRENT_DATE('America/Edmonton'), INTERVAL 120 DAY) GROUP BY s.licence_number ORDER BY spud DESC LIMIT 100", {});
    return rows.map((r) => ({ licence: r.licence, name: titleCase(r.name), operator: titleCase(r.operator), spud: r.spud, td: r.td ? Math.round(r.td) : null, formation: titleCase(r.zone), lat: Math.round(r.lat * 1e4) / 1e4, lon: Math.round(r.lon * 1e4) / 1e4 }));
  } catch (e) { console.warn("wellplanner spuds", String(e?.message || e).slice(0, 200)); return []; }
});

export const wpHome = onCall({ ...callable, timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  await requireMiniApp(request, APP);
  const s = await settings();
  const [licences, wells, progSnap, spuds] = await Promise.all([recentLicences(s.licenceDays), uniqWells(), programs().select("status", "updatedAt").get(), recentSpuds()]);
  const status = {};
  for (const d of progSnap.docs) status[d.id] = { status: d.get("status") || "draft", updatedAt: d.get("updatedAt") || null };
  // Programs for licences older than the window still show on the list.
  const missing = Object.keys(status).filter((id) => !licences.some((l) => l.licence === id)).slice(0, 50);
  const extra = [];
  for (const id of missing) { try { const f = await licenceFacts(id); if (f) extra.push(f); } catch { /* skip */ } }
  const rows = [...licences, ...extra].map((l) => ({ licence: l.licence, name: l.name, operator: l.operator, issued: l.issued, lat: l.lat, lon: l.lon, horizontal: l.horizontal, zone: l.zone, field: l.field, approx: l.approx === true }));
  return { days: s.licenceDays, licences: rows, status, spuds, wells: wells.map((w) => [w.id, w.name, Math.round(w.lat * 1e5) / 1e5, Math.round(w.lon * 1e5) / 1e5]) };
});

/** Read-only summary of one UniqEnergy well for the Well Planner map panel (wellsApp, read only; nothing is written).
 *  Products come from the well's own doc; prices only when this person has Show pricing on. */
const wellDoc = async (id) => {
  const root = db.collection("wellsApp").doc("main").collection("wells");
  const snap = await root.doc(id).get();
  if (!snap.exists) return null;
  const d = snap.data() || {};
  const parts = Array.isArray(d.xParts) ? await Promise.all(d.xParts.map((pid) => root.doc(String(pid)).get())) : [];
  return { d, parts: parts.map((p) => p.data() || {}) };
};
const joinedX = (d, parts, key) => {
  const all = {};
  for (const src of [d, ...parts]) for (const [k, v] of Object.entries(src?.x || {})) all[k] = v;
  if (all[key] != null) return all[key];
  const pieces = Object.keys(all).filter((k) => k.startsWith(key + "~")).sort((a, b) => Number(a.split("~")[1]) - Number(b.split("~")[1]));
  return pieces.length ? pieces.map((k) => all[k]).join("") : null;
};
const wellStatus = (v) => { const s = String(v || "").trim(); return s ? titleCase(s.replace(/[-_]+/g, " ")) : ""; };
/** Recent mud reports of a well (newest first), from its own doc. */
const wellReports = (doc, day) => {
  try {
    if (!doc) return [];
    const raw = joinedX(doc.d, doc.parts, "reports");
    if (!raw) return [];
    const rep = JSON.parse(raw);
    return (rep.r || []).map(([rid, r]) => ({ id: String(rid), n: Number(r.reportNumber) || null, date: day(r.reportDay) || day(r.date) || day(r.created_readable), section: titleCase(r.holeSectionType || ""), mud: titleCase(String(r.propertyType || "").replace(/([a-z])([A-Z])/g, "$1 $2")) }))
      .sort((a, b) => (b.n || 0) - (a.n || 0) || String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 8);
  } catch { return []; }
};
/** Document PDFs of a well, newest first. Money documents only when Show pricing is on. */
const wellDocuments = (doc, showPricing) => {
  try {
    if (!doc) return [];
    const raw = joinedX(doc.d, doc.parts, "g.documents");
    if (!raw) return [];
    const out = [];
    for (const [, page] of JSON.parse(raw)) for (const e of page?.entries || []) {
      if (!e?.pdfUrl || (e.money && !showPricing)) continue;
      const date = e.year && e.month && e.day ? e.year + "-" + String(e.month).padStart(2, "0") + "-" + String(e.day).padStart(2, "0") : null;
      out.push({ name: titleCase(String(e.name || "Document").replace(/_/g, " ")), kind: e.source === "tickets" ? "Ticket" : "PDF", date, url: String(e.pdfUrl) });
    }
    return out.sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 8);
  } catch { return []; }
};
export const wpWell = onCall({ ...callable, timeoutSeconds: 60, memory: "512MiB" }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const id = String(request.data?.id ?? "").trim();
  if (!id || id.length > 200 || id.includes("/")) throw new HttpsError("invalid-argument", "Choose a well.");
  const row = (await uniqWells()).find((w) => w.id === id) || null;
  const doc = await wellDoc(id).catch(() => null);
  if (!row && !doc) throw new HttpsError("not-found", "That well was not found.");
  const d = doc?.d || {}, derived = d.derived || {};
  const showPricing = access.showPricing === true;
  let products = [];
  try {
    const raw = doc ? joinedX(d, doc.parts, "g.products") : null;
    if (raw) products = JSON.parse(raw).map(([, p]) => p).filter((p) => p && Number(p.totalUsed) > 0).sort((a, b) => Number(b.totalUsed) - Number(a.totalUsed))
      .map((p) => ({ name: String(p.name || ""), unit: String(p.unit || ""), used: Math.round(Number(p.totalUsed) * 10) / 10, ...(showPricing && Number(p.price) > 0 ? { price: Math.round(Number(p.price) * 100) / 100 } : {}) }));
  } catch { products = []; }
  if (!products.length) {
    try { products = (await bq("SELECT TRIM(name) AS name, TRIM(unit) AS unit, total_used AS used FROM wells.products WHERE well_id = @id AND total_used > 0 ORDER BY total_used DESC", { id })).map((p) => ({ name: p.name, unit: p.unit, used: Math.round(p.used * 10) / 10 })); } catch { /* none */ }
  }
  const day = (v) => { const s = v == null ? "" : typeof v === "object" && typeof v.toDate === "function" ? v.toDate().toISOString() : String(v); const m = s.match(/\d{4}-\d{2}-\d{2}/); return m ? m[0] : null; };
  return {
    id, name: row?.name || String(d.name || ""), operator: row?.operator || String(d.operator_name || ""), licence: String(row?.licence || d.license || ""),
    spud: day(derived.spudDay) || day(row?.spud) || day(d.spud_date), released: day(derived.releasedDay) || day(row?.released) || day(d.released_date),
    td: Number(d.totalDepth) || row?.td || null, formation: row?.formation || String(d.formation || ""), field: row?.field || String(d.fieldName || ""),
    reports: Number(derived.reportCount) || row?.reports || 0, lastReport: day(derived.lastReportDate) || day(row?.last),
    contractor: String(d.contractor_name || row?.contractor || ""), rig: d.rig_name != null ? String(d.rig_name) : "",
    status: wellStatus(d.status), location: String(d.location || d.address || ""), province: String(d.province || ""),
    reportList: wellReports(doc, day), documents: wellDocuments(doc, showPricing),
    products: products.slice(0, 40), showPricing,
  };
});

/**
 * One page of the home list (10 at a time). Same sources as wpHome: the last N days of aer.aer_st1_licences plus licences that have a
 * program. With bounds, New licences outside the map area are left out; Draft and Ready programs are always listed. A search (q) is a
 * parameterized CONTAINS on the licence number, well name, field, UWI and LSD, and ignores the map area.
 */
const PAGE = 10;
export const wpList = onCall({ ...callable, timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  await requireMiniApp(request, APP);
  const s = await settings();
  const d = request.data || {};
  const q = String(d.q ?? "").trim().toLowerCase().slice(0, 80);
  const tab = ["all", "new", "draft", "ready"].includes(d.tab) ? d.tab : "all";
  const offset = Math.max(0, Math.min(5000, Math.floor(Number(d.offset) || 0)));
  const limit = Math.max(PAGE, Math.min(500, Math.floor(Number(d.limit) || PAGE)));
  const b = Array.isArray(d.bounds) && d.bounds.length === 4 && d.bounds.every((v) => Number.isFinite(Number(v))) ? d.bounds.map(Number) : null;
  const [licences, progSnap] = await Promise.all([recentLicences(s.licenceDays), programs().select("status", "updatedAt").get()]);
  const status = {};
  for (const p of progSnap.docs) status[p.id] = { status: p.get("status") || "draft", updatedAt: p.get("updatedAt") || null };
  const missing = Object.keys(status).filter((id) => !licences.some((l) => l.licence === id)).slice(0, 50);
  const extra = [];
  for (const id of missing) { try { const f = await licenceFacts(id); if (f) extra.push(f); } catch { /* skip */ } }
  let all = [...licences, ...extra];
  if (q) {
    // Text filter in BigQuery, parameterized (no string concatenation).
    const hits = new Set((await bq("SELECT DISTINCT s.licence_number AS licence FROM aer.aer_st1_licences s WHERE s.licence_number IN UNNEST(@ids) AND (STRPOS(LOWER(s.licence_number), @q) > 0 OR STRPOS(LOWER(IFNULL(s.well_name, '')), @q) > 0 OR STRPOS(LOWER(IFNULL(s.field, '')), @q) > 0 OR STRPOS(LOWER(IFNULL(s.uwi_raw, '')), @q) > 0 OR STRPOS(LOWER(IFNULL(s.licensee, '')), @q) > 0)", { ids: all.map((l) => l.licence), q })).map((r) => r.licence));
    all = all.filter((l) => hits.has(l.licence) || [l.licence, l.name, l.field, l.uwi, l.lsd, l.operator].some((v) => String(v || "").toLowerCase().includes(q)));
  }
  const st = (l) => status[l.licence]?.status || "new";
  const inArea = (l) => !b || (l.lat != null && l.lon != null && l.lon >= b[0] && l.lon <= b[2] && l.lat >= b[1] && l.lat <= b[3]);
  const scoped = all.filter((l) => q || st(l) !== "new" || inArea(l));
  const counts = { all: scoped.length, new: 0, draft: 0, ready: 0 };
  for (const l of scoped) counts[st(l)]++;
  const rows = scoped.filter((l) => tab === "all" || st(l) === tab).sort((a, c) => String(c.issued || "").localeCompare(String(a.issued || "")) || String(c.licence).localeCompare(String(a.licence)));
  const page = rows.slice(offset, offset + limit).map((l) => ({ licence: l.licence, name: l.name, operator: l.operator, issued: l.issued, lat: l.lat, lon: l.lon, horizontal: l.horizontal, zone: l.zone, field: l.field, approx: l.approx === true }));
  const out = { rows: page, total: rows.length, counts, next: offset + limit < rows.length ? offset + limit : null };
  if (q) out.matches = all.filter((l) => l.lat != null && l.lon != null).slice(0, 500).map((l) => l.licence);
  return out;
});

export const wpLicence = onCall({ ...callable, timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const facts = await licenceFacts(licence);
  if (!facts) throw new HttpsError("not-found", "That licence was not found in the AER data.");
  const [wells, prog, tpl] = await Promise.all([facts.lat != null ? nearbyWells(facts.lat, facts.lon) : [], programs().doc(licence).get(), templates().get()]);
  const p = prog.exists ? prog.data() : null;
  return {
    licence: facts, nearby: wells, nearbyCount: facts.lat != null ? nearby(await uniqWells(), facts.lat, facts.lon, NEARBY_KM, 1000).length : 0,
    program: p ? { status: p.status, rev: p.rev || 0, step: p.review?.step ?? 0, templateId: p.templateId } : null,
    templates: tpl.docs.map((d) => ({ id: d.id, name: d.get("name"), title: d.get("title") })),
  };
});

// ---------- mud system templates ----------
const omit = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));
const stripPrices = (ms, showPricing) => (showPricing ? ms : { ...ms, products: (ms.products || []).map((p) => omit(p, ["price"])) });
const mudView = (id, d, showPricing) => stripPrices({ id, ...omit(d, ["changeLog", "createdBy", "updatedBy"]) }, showPricing);
export const wpMudSystems = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, APP);
  const snap = await mudSystems().get();
  const list = snap.docs.map((d) => {
    const v = d.data(), t = mudTotals(v);
    return { id: d.id, name: v.name, type: v.type, example: v.example === true, products: t.products, intervals: (v.intervals || []).map((i) => i.name), ...(access.showPricing ? { cost: t.cost, priced: t.priced } : {}), order: v.order ?? 99 };
  }).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return { list, showPricing: access.showPricing === true };
});
export const wpMudSystem = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, APP);
  const id = String(request.data?.id || "");
  const snap = id ? await mudSystems().doc(id).get() : null;
  if (!snap?.exists) throw new HttpsError("not-found", "That mud system template was not found.");
  const open = await programs().where("mudSystem.id", "==", id).select("status").get();
  return { mudSystem: mudView(snap.id, snap.data(), access.showPricing), usedBy: open.size, showPricing: access.showPricing === true };
});
export const wpSaveMudSystem = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, APP);
  const id = request.data?.id ? String(request.data.id).slice(0, 60) : null;
  const clean = cleanMudSystem(request.data?.mudSystem, { keepPrices: access.showPricing === true });
  if (!clean.ok) throw new HttpsError("invalid-argument", clean.error);
  const by = who(access), at = nowIso();
  const ref = id ? mudSystems().doc(id) : mudSystems().doc();
  let changes = [];
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (id && !snap.exists) throw new HttpsError("not-found", "That mud system template was not found.");
    const before = snap.exists ? snap.data() : null;
    const next = { ...clean.value };
    if (!access.showPricing) {
      // No pricing: keep the stored prices for products that stay.
      const old = new Map((before?.products || []).map((p) => [productKey(p), p.price ?? null]));
      next.products = next.products.map((p) => ({ ...p, price: old.get(productKey(p)) ?? null }));
    }
    changes = before ? priceChanges(before, next) : [];
    const log = { at, by: by.uid, name: by.name, what: before ? "edit" : "create", prices: changes.slice(0, 40) };
    tx.set(ref, { ...next, version: (before?.version || 0) + 1, order: before?.order ?? 50, createdAt: before?.createdAt || at, createdBy: before?.createdBy || by, updatedAt: at, updatedBy: by, changeLog: [...(before?.changeLog || []), log].slice(-200) });
  });
  const drafts = changes.length ? (await programs().where("mudSystem.id", "==", ref.id).where("status", "==", "draft").select("licence").get()).size : 0;
  return { id: ref.id, priceChanges: access.showPricing ? changes : [], openDrafts: drafts };
});
export const wpDeleteMudSystem = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, APP);
  const id = String(request.data?.id || "");
  const ref = mudSystems().doc(id);
  const snap = id ? await ref.get() : null;
  if (!snap?.exists) throw new HttpsError("not-found", "That mud system template was not found.");
  const using = await programs().where("mudSystem.id", "==", id).where("status", "==", "draft").limit(1).get();
  if (!using.empty) throw new HttpsError("failed-precondition", "An open draft uses this mud system. Switch that draft first.");
  // Keep a copy of what was removed in Storage-free form: the settings doc's removed list (small).
  await main().set({ removedMudSystems: FieldValue.arrayUnion({ id, name: snap.get("name"), at: nowIso(), by: who(access).uid }) }, { merge: true });
  await ref.delete();
  return { ok: true };
});

/** Price change follow-up: "open" copies the new library prices into every open draft that uses this system
 *  (page 9 goes back to review, new change log entry); "future" changes nothing. Ready programs are never changed. */
export const wpApplyPriceChange = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, APP);
  if (!access.showPricing) throw new HttpsError("permission-denied", "Prices are hidden for this account.");
  const id = String(request.data?.id || "");
  const mode = request.data?.mode === "open" ? "open" : "future";
  const snap = await mudSystems().doc(id).get();
  if (!snap.exists) throw new HttpsError("not-found", "That mud system template was not found.");
  if (mode === "future") return { updated: 0 };
  const prices = Object.fromEntries((snap.get("products") || []).filter((p) => typeof p.price === "number").map((p) => [productKey(p), p.price]));
  const drafts = await programs().where("mudSystem.id", "==", id).where("status", "==", "draft").get();
  const by = who(access), at = nowIso();
  let updated = 0;
  for (const d of drafts.docs) {
    await db.runTransaction(async (tx) => {
      const p = (await tx.get(d.ref)).data();
      if (!p || p.status !== "draft") return;
      const before = p.prices || {};
      const next = { ...before };
      const changed = [];
      for (const [k, v] of Object.entries(prices)) if (k in before && before[k] !== v && !(p.priceOverrides || {})[k]) { changed.push({ key: k, before: before[k], after: v }); next[k] = v; }
      if (!changed.length) return;
      const pages = { ...(p.review?.pages || {}) };
      if (pages["9"]?.state === "approved") pages["9"] = { state: "open", reopened: "price" };
      tx.update(d.ref, { prices: next, "review.pages": pages, updatedAt: at, updatedBy: by, changeLog: FieldValue.arrayUnion({ at, by: by.uid, name: by.name, type: "price", note: "Library prices updated from " + snap.get("name"), changes: changed.slice(0, 40) }) });
      updated++;
    });
  }
  return { updated };
});

// ---------- templates and settings ----------
export const wpTemplates = onCall(callable, async (request) => {
  await requireMiniApp(request, APP);
  const snap = await templates().get();
  const used = await programs().select("templateId").get();
  return { list: snap.docs.map((d) => ({ id: d.id, name: d.get("name"), title: d.get("title"), version: d.get("version") || 1, pages: (d.get("pages") || []).map((p) => ({ n: p.n, title: p.title })), used: used.docs.filter((p) => p.get("templateId") === d.id).length })) };
});
export const wpSettings = onCall(callable, async (request) => {
  await requireMiniApp(request, APP);
  return { settings: await settings() };
});
export const wpSaveSettings = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, APP);
  const days = Number(request.data?.licenceDays);
  if (![30, 45, 60, 90].includes(days)) throw new HttpsError("invalid-argument", "Pick 30, 45, 60 or 90 days.");
  await main().set({ licenceDays: days, updatedAt: nowIso(), updatedBy: who(access) }, { merge: true });
  return { settings: await settings() };
});

