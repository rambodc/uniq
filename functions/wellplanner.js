// Well Planner: shared pure helpers (Cloud Functions and the browser import this file).
// Template 1 (the Standard Mud Program, from the Lycos HZ Altario 11-12-34-1 build), mud system maths, licence and
// nearby-well helpers, and value validation. No Firestore, no network, no Node APIs here.

export const WP_STATUSES = /** @type {const} */ (["new", "draft", "ready"]);
export const STATUS_LABEL = { new: "New", draft: "Draft", ready: "Ready", spudded: "Spudded" };
export const NEARBY_KM = 5;
export const BASIS_WELLS = 6;

/** Field kinds: text (one line), textarea, list (strings), rows (array of objects with the given columns), object (given keys). */
export const TEMPLATE_1 = {
  id: "t1",
  name: "Template 1",
  title: "Standard Mud Program",
  version: 1,
  pages: [
    { n: 1, key: "cover", title: "Cover", fields: [
      { id: "prepared_for", label: "Prepared for", kind: "text" },
      { id: "cover_summary", label: "Cover summary", kind: "textarea" },
    ] },
    { n: 2, key: "overview", title: "Overview", fields: [
      { id: "overview", label: "Overview", kind: "textarea" },
      { id: "days", label: "Days on well", kind: "text" },
      { id: "glance", label: "At a glance", kind: "rows", columns: ["label", "value"] },
    ] },
    { n: 3, key: "location", title: "Location and offsets", fields: [
      { id: "location", label: "Location", kind: "textarea" },
    ] },
    { n: 4, key: "design", title: "Well design", fields: [
      { id: "plan", label: "Plan depths", kind: "object", keys: ["surface_shoe_md", "kop_md", "landing_md", "landing_tvd", "lateral_m", "td_md", "lateral_dir"] },
      { id: "intervals", label: "Intervals", kind: "rows", columns: ["name", "top_md", "bottom_md", "hole_mm", "casing"] },
      { id: "design", label: "Design", kind: "textarea" },
    ] },
    { n: 5, key: "formations", title: "Formations and hazards", fields: [
      { id: "formations", label: "Formations", kind: "rows", columns: ["name", "tvd", "lith", "hazard", "risk"] },
      { id: "events", label: "Offset events", kind: "rows", columns: ["well", "where", "what"] },
    ] },
    { n: 6, key: "fluids", title: "Fluid program by interval", fields: [
      { id: "fluids", label: "Fluids by interval", kind: "rows", columns: ["interval", "system", "practice_1", "practice_2", "practice_3"] },
      { id: "fluids_text", label: "Fluids", kind: "textarea" },
    ] },
    { n: 7, key: "properties", title: "Mud properties and weight", fields: [
      { id: "targets", label: "Targets by interval", kind: "rows", columns: ["interval", "density", "fv", "fl", "ph", "ca"] },
      { id: "properties_text", label: "Properties", kind: "textarea" },
    ] },
    { n: 8, key: "volumes", title: "Volumes", fields: [
      { id: "volumes", label: "Volumes", kind: "object", keys: ["hole_m3", "surface_m3", "system_m3", "dilution_m3", "contingency_m3"] },
      { id: "volumes_text", label: "Volumes", kind: "textarea" },
    ] },
    { n: 9, key: "products", title: "Products and quantities", fields: [
      { id: "products", label: "Product plan", kind: "rows", columns: ["name", "unit", "use", "qty_landing", "qty_lateral"] },
      { id: "products_text", label: "Products", kind: "textarea" },
    ] },
    { n: 10, key: "solids", title: "Solids control and equipment", fields: [
      { id: "equipment", label: "Equipment", kind: "rows", columns: ["item", "spec", "setting", "intervals"] },
      { id: "solids_targets", label: "Solids targets", kind: "rows", columns: ["property", "i1", "i2", "i3", "i4"] },
      { id: "solids_text", label: "Solids control", kind: "textarea" },
    ] },
    { n: 11, key: "contingency", title: "Contingency, HSE and disposal", fields: [
      { id: "contingency", label: "Contingency", kind: "rows", columns: ["problem", "signs", "response", "products"] },
      { id: "hse", label: "HSE and disposal", kind: "rows", columns: ["topic", "text"] },
    ] },
    { n: 12, key: "route", title: "Route to site", fields: [
      { id: "route", label: "Route", kind: "object", keys: ["warehouse", "carrier", "warehouse_lat", "warehouse_lon", "distance_km", "drive"] },
      { id: "roads", label: "Roads", kind: "rows", columns: ["road", "km"] },
      { id: "route_notes", label: "Route notes", kind: "list" },
      { id: "route_text", label: "Route", kind: "textarea" },
    ] },
  ],
};
export const PAGE_COUNT = TEMPLATE_1.pages.length;
export const FIELDS = Object.fromEntries(TEMPLATE_1.pages.flatMap((p) => p.fields.map((f) => [f.id, { ...f, page: p.n }])));
export const pageOfField = (id) => FIELDS[id]?.page ?? null;
export const COLUMN_LABELS = {
  label: "Item", value: "Value", name: "Name", top_md: "Top MD (m)", bottom_md: "Bottom MD (m)", hole_mm: "Hole (mm)", casing: "Casing",
  tvd: "TVD (m)", lith: "Lithology", hazard: "Hazard", risk: "Risk", well: "Well", where: "Where", what: "What happened",
  interval: "Interval", system: "System", practice_1: "Practice 1", practice_2: "Practice 2", practice_3: "Practice 3",
  density: "Density", fv: "Funnel viscosity", fl: "Fluid loss", ph: "pH", ca: "Calcium", unit: "Unit", use: "Use",
  qty_landing: "To landing", qty_lateral: "Lateral", item: "Item", spec: "Spec", setting: "Setting", intervals: "Intervals", property: "Property", i1: "Interval 1", i2: "Interval 2", i3: "Interval 3", i4: "Interval 4",
  problem: "Problem", signs: "Signs", products: "Products", topic: "Topic", text: "Text", road: "Road", km: "km", carrier: "Carrier", surface_shoe_md: "Surface shoe MD (m)", kop_md: "Kick-off MD (m)", landing_md: "Landing MD (m)",
  landing_tvd: "Landing TVD (m)", lateral_m: "Lateral (m)", td_md: "TD MD (m)", lateral_dir: "Lateral direction", hole_m3: "Hole volume at TD (m³)",
  surface_m3: "Surface volume (m³)", system_m3: "Circulating system (m³)", dilution_m3: "Dilution (m³)", contingency_m3: "Contingency (m³)",
  warehouse: "Warehouse", warehouse_lat: "Warehouse latitude", warehouse_lon: "Warehouse longitude", distance_km: "Distance (km)", drive: "Drive time",
};
export const columnLabel = (c) => COLUMN_LABELS[c] || c;

const NUMERIC = new Set(["top_md", "bottom_md", "hole_mm", "tvd", "qty_landing", "qty_lateral", "count", "surface_shoe_md", "kop_md", "landing_md", "landing_tvd", "lateral_m", "td_md", "hole_m3", "surface_m3", "system_m3", "dilution_m3", "contingency_m3", "warehouse_lat", "warehouse_lon", "distance_km", "km"]);
export const isNumericKey = (k) => NUMERIC.has(k);
const cell = (key, v) => {
  if (NUMERIC.has(key)) { if (v === "" || v == null) return null; const n = Number(String(v).replace(/,/g, "")); return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null; }
  return v == null ? "" : String(v).slice(0, 600);
};
/** Coerces a value to the field's shape. Returns { ok, value } or { ok: false, error }. */
export function cleanValue(fieldId, raw) {
  const f = FIELDS[fieldId];
  if (!f) return { ok: false, error: "Unknown field." };
  if (f.kind === "text") return { ok: true, value: String(raw ?? "").slice(0, 300) };
  if (f.kind === "textarea") return { ok: true, value: String(raw ?? "").slice(0, 2500) };
  if (f.kind === "list") {
    const list = Array.isArray(raw) ? raw : String(raw ?? "").split("\n");
    return { ok: true, value: list.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 20).map((s) => s.slice(0, 600)) };
  }
  if (f.kind === "rows") {
    if (!Array.isArray(raw)) return { ok: false, error: "Expected a table." };
    const rows = raw.slice(0, 60).map((r) => Object.fromEntries(f.columns.map((c, i) => [c, cell(c, Array.isArray(r) ? r[i] : r?.[c])])));
    return { ok: true, value: rows.filter((r) => Object.values(r).some((v) => v !== "" && v != null)) };
  }
  if (f.kind === "object") {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Expected a set of values." };
    return { ok: true, value: Object.fromEntries(f.keys.map((k) => [k, cell(k, raw[k])])) };
  }
  return { ok: false, error: "Unknown field kind." };
}

// ---------- mud system templates ----------
export const MUD_TYPES = ["Water-based", "Oil-based"];
export const productKey = (p) => String(p?.name || "").trim().toLowerCase() + "|" + String(p?.unit || "").trim().toLowerCase();
const num = (v) => { if (v === "" || v == null) return null; const n = Number(String(v).replace(/[$,]/g, "")); return Number.isFinite(n) ? n : null; };
const id36 = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
/** Validates a mud system template from the editor. Prices are kept only when keepPrices is true. */
export function cleanMudSystem(raw, { keepPrices = true } = {}) {
  const name = String(raw?.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, error: "Give the mud system a name." };
  const type = MUD_TYPES.includes(raw?.type) ? raw.type : "Water-based";
  const intervals = (Array.isArray(raw?.intervals) ? raw.intervals : []).slice(0, 6).map((iv, i) => ({ id: id36(iv?.id || iv?.name) || "i" + (i + 1), name: String(iv?.name ?? "").trim().slice(0, 40) || "Interval " + (i + 1) }));
  if (!intervals.length) return { ok: false, error: "Add at least one interval." };
  const ids = new Set();
  for (const iv of intervals) { while (ids.has(iv.id)) iv.id += "x"; ids.add(iv.id); }
  const products = (Array.isArray(raw?.products) ? raw.products : []).slice(0, 80).map((p) => {
    const qty = {};
    for (const iv of intervals) { const q = num(p?.qty?.[iv.id]); if (q != null && q >= 0) qty[iv.id] = Math.round(q * 100) / 100; }
    const out = { name: String(p?.name ?? "").trim().slice(0, 80), unit: String(p?.unit ?? "").trim().slice(0, 30), use: String(p?.use ?? "").trim().slice(0, 60), qty };
    if (keepPrices) { const pr = num(p?.price); out.price = pr != null && pr >= 0 ? Math.round(pr * 100) / 100 : null; }
    return out;
  }).filter((p) => p.name);
  return { ok: true, value: { name, type, description: String(raw?.description ?? "").trim().slice(0, 400), example: raw?.example === true, intervals, products } };
}
/** Quantities per well (sum of intervals) and, when prices are known, the cost per well. */
export function mudTotals(ms) {
  let cost = 0, priced = 0;
  for (const p of ms?.products || []) {
    const q = Object.values(p.qty || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    if (typeof p.price === "number") { cost += q * p.price; priced++; }
  }
  return { products: (ms?.products || []).length, priced, cost: Math.round(cost) };
}
export const productQty = (p) => Object.values(p?.qty || {}).reduce((a, b) => a + (Number(b) || 0), 0);
/** Which products' prices changed between two versions (by name + unit). */
export function priceChanges(before, after) {
  const old = new Map((before?.products || []).map((p) => [productKey(p), p.price ?? null]));
  return (after?.products || []).filter((p) => old.has(productKey(p)) && (old.get(productKey(p)) ?? null) !== (p.price ?? null)).map((p) => ({ name: p.name, unit: p.unit, before: old.get(productKey(p)) ?? null, after: p.price ?? null }));
}

// ---------- geography ----------
export function km(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180, dLat = (bLat - aLat) * r, dLon = (bLon - aLon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
/** Wells within maxKm of a point, closest first: [{ ...well, km }]. */
export function nearby(wells, lat, lon, maxKm = NEARBY_KM, limit = 30) {
  if (typeof lat !== "number" || typeof lon !== "number") return [];
  return wells.filter((w) => typeof w.lat === "number" && typeof w.lon === "number").map((w) => ({ ...w, km: Math.round(km(lat, lon, w.lat, w.lon) * 100) / 100 })).filter((w) => w.km <= maxKm).sort((a, b) => a.km - b.km).slice(0, limit);
}

const MERIDIAN = { 1: 97.4579, 2: 102, 3: 106, 4: 110.005, 5: 114, 6: 118 };
/** Rough centre of a DLS legal subdivision (survey maths, a few hundred metres) for the few new licences without coordinates. */
export function dlsApprox(text) {
  const m = /(\d{1,2})-(\d{1,2})-(\d{1,3})-(\d{1,2})W(\d)/i.exec(String(text || ""));
  if (!m) return null;
  const [lsd, sec, twp, rge, mer] = m.slice(1).map(Number);
  if (!MERIDIAN[mer] || lsd < 1 || lsd > 16 || sec < 1 || sec > 36 || twp < 1 || rge < 1) return null;
  const r = Math.floor((sec - 1) / 6), p = (sec - 1) % 6, col = r % 2 ? 5 - p : p;
  const lr = Math.floor((lsd - 1) / 4), lp = (lsd - 1) % 4, lcol = lr % 2 ? 3 - lp : lp;
  const unit = 9.70 / 6;
  const lat = 49 + ((twp - 1) * 6 + r + (lr + 0.5) / 4) * unit / 111.2;
  const west = ((rge - 1) * 6 + col + (lcol + 0.5) / 4) * unit;
  const lon = -(MERIDIAN[mer] + west / (111.32 * Math.cos(lat * Math.PI / 180)));
  return { lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
}

// ---------- names ----------
const SMALL = new Set(["of", "and", "the", "de", "du"]);
const KEEP = /^(HZ|ST|II|III|IV|CNRL|CVE|ARC|PCEC|CPEC|NAL|TAQA|ULC|LP|BP|AB|SK|BC|W\d|\d.*)$/;
/** AER names arrive in capitals: "LYCOS HZ ALTARIO 11-12-34-1" -> "Lycos HZ Altario 11-12-34-1". */
export function titleCase(s) {
  return String(s || "").trim().replace(/\s+/g, " ").split(" ").map((w, i) => (KEEP.test(w) ? w : SMALL.has(w.toLowerCase()) && i ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase().replace(/([-/.])([a-z])/g, (m, a, b) => a + b.toUpperCase()))).join(" ").replace(/\bInc\b\.?/g, "Inc.").replace(/\bLtd\b\.?/g, "Ltd.").replace(/\bCorp\b\.?/g, "Corp.").replace(/\.\./g, ".");
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-07" -> "Dec 7, 2026" (always with the year). */
export function fmtDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  if (!m) return "";
  return MON[Number(m[2]) - 1] + " " + Number(m[3]) + ", " + m[1];
}


// ---------- page layout (program.layout) ----------
// Staff can reorder the template pages, hide (remove) template pages, and add their own pages made of simple blocks.
// Stored on the program doc as { order: ["1".."12" and custom ids], hidden: [template page keys], custom: { id: { title, blocks } } }.
// Firestore can't hold arrays inside arrays, so table rows are { cells: [...] } and key-value items are { k, v }.
export const MAX_CUSTOM_PAGES = 12;
export const MAX_BLOCKS = 10;
export const BLOCK_KINDS = ["text", "table", "kv"];
const TPL_KEYS = TEMPLATE_1.pages.map((p) => String(p.n));
const CUSTOM_ID = /^c[a-z0-9]{6,14}$/, BLOCK_ID = /^b[a-z0-9]{4,14}$/;
const clipS = (s, n) => String(s ?? "").slice(0, n);
export const isCustomKey = (k) => CUSTOM_ID.test(String(k));
export const isTemplateKey = (k) => TPL_KEYS.includes(String(k));
function cleanBlock(b) {
  if (!b || !BLOCK_ID.test(String(b.id || ""))) return null;
  const id = String(b.id), title = clipS(b.title, 80);
  if (b.kind === "text") return { id, kind: "text", title, text: clipS(b.text, 2500) };
  if (b.kind === "table") {
    const cols = (Array.isArray(b.cols) ? b.cols : []).slice(0, 6).map((c) => clipS(c, 40));
    const width = cols.length || 2;
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 30).map((r) => ({ cells: Array.from({ length: width }, (_, i) => clipS(Array.isArray(r?.cells) ? r.cells[i] : "", 300)) }));
    return { id, kind: "table", title, cols: cols.length ? cols : ["Item", "Value"], rows };
  }
  if (b.kind === "kv") return { id, kind: "kv", title, items: (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((r) => ({ k: clipS(r?.k, 80), v: clipS(r?.v, 300) })) };
  return null;
}
/** A clean layout from anything (missing or bad parts fall back to the template order). */
export function cleanLayout(raw) {
  const custom = {};
  const rc = raw?.custom && typeof raw.custom === "object" && !Array.isArray(raw.custom) ? raw.custom : {};
  for (const [id, pg] of Object.entries(rc)) {
    if (Object.keys(custom).length >= MAX_CUSTOM_PAGES) break;
    if (!CUSTOM_ID.test(id)) continue;
    custom[id] = { title: clipS(pg?.title, 80).trim() || "New page", blocks: (Array.isArray(pg?.blocks) ? pg.blocks : []).slice(0, MAX_BLOCKS).map(cleanBlock).filter(Boolean) };
  }
  const seen = new Set(), order = [];
  for (const k of Array.isArray(raw?.order) ? raw.order : []) { const s = String(k); if (!seen.has(s) && (TPL_KEYS.includes(s) || custom[s])) { seen.add(s); order.push(s); } }
  for (const s of TPL_KEYS) if (!seen.has(s)) order.push(s);
  for (const id of Object.keys(custom)) if (!seen.has(id)) order.push(id);
  const hidden = [...new Set((Array.isArray(raw?.hidden) ? raw.hidden : []).map(String).filter((s) => TPL_KEYS.includes(s)))];
  return { order, hidden, custom };
}
/** Page keys that print, in order ("1".."12" and custom ids). */
export function visiblePages(layout) {
  const l = cleanLayout(layout);
  return l.order.filter((k) => !l.hidden.includes(k));
}
export function pageTitleOf(layout, key) {
  const k = String(key);
  if (TPL_KEYS.includes(k)) return TEMPLATE_1.pages[Number(k) - 1].title;
  return layout?.custom?.[k]?.title || "Page";
}
/** Custom pages whose content changed between two layouts (to send them back to review). */
export function changedCustomPages(before, after) {
  const a = cleanLayout(before).custom, b = cleanLayout(after).custom;
  return Object.keys(b).filter((id) => JSON.stringify(a[id] || null) !== JSON.stringify(b[id]));
}

