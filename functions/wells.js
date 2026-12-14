// Wells mini app: pure helpers for wells-functions.js. The index, detail copies and AER summaries are written by the box
// (inventory-bot/sync/wells/*); the browser only reads wellsApp and asks for a well's detail through requestWellDetail.
export const DETAIL_FRESH_MINUTES = 10;

/** Finds the index page that would hold `id` from meta/index.bounds [{ first, last }] (pages sorted by id). */
export function pageFor(bounds, id) {
  if (!Array.isArray(bounds)) return -1;
  return bounds.findIndex((b) => b && id >= b.first && id <= b.last);
}
/** Whether a new detail request is needed, from the existing request doc (or null). */
export function needsRequest(existing, now = Date.now()) {
  if (!existing) return true;
  if (existing.status === "pending" || existing.status === "working") return false;
  if (existing.status === "done" && existing.doneAt && now - Date.parse(existing.doneAt) < DETAIL_FRESH_MINUTES * 60_000) return false;
  return true;
}

/** Returns the index row for a well, or null. One read for meta/index and one for the page. */
export async function findWellRow(id, database) {
  const root = database.collection("wellsApp").doc("main");
  const meta = (await root.collection("meta").doc("index").get()).data();
  const page = pageFor(meta?.bounds, id);
  if (page < 0) return null;
  const rows = (await root.collection("index").doc(String(page).padStart(3, "0")).get()).data()?.rows || [];
  return rows.find((row) => row.id === id) || null;
}

/** The Wells Inventory price list for a person who may see it: only those with "Show pricing" on (User Access → Wells).
 *  Reads the Inventory Bot price list (inventoryBot/main/products, which browsers cannot read) and returns names, pack units
 *  and list prices only, rounded to cents and sorted: no tickets, costs or per-well data. */
export async function wellPrices(database) {
  const snap = await database.collection("inventoryBot").doc("main").collection("products").get();
  return snap.docs.map((d) => d.data())
    .filter((p) => p.name && Number(p.price) > 0)
    .map((p) => ({ name: String(p.name), unit: String(p.unit || ""), price: Math.round(Number(p.price) * 100) / 100 }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit));
}
/** One well's own prices (wellsApp/main/wells/{wellId}/pricing/data, written by the box backfill from the mud man app's read-only mirror):
 *  the price list name, the best known price per product, per-report prices and costs, service charges and the money documents
 *  (Cost Summary / invoice ticket PDFs). Browsers can never read that doc (firestore.rules); null when the well has none yet. */
export async function wellPricing(database, id) {
  const snap = await database.collection("wellsApp").doc("main").collection("wells").doc(id).collection("pricing").doc("data").get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  let parsed = null;
  try { parsed = JSON.parse(String(data.json || "null")); } catch { parsed = null; }
  if (!parsed || typeof parsed !== "object") return null;
  return { ...parsed, builtAt: data.builtAt || null };
}
/** Throws permission-denied unless the person's Show pricing switch is on (resolveAccess sets showPricing from users/{uid}.wellsPricing). */
export function requireShowPricing(access, makeError) {
  if (access?.showPricing !== true) throw makeError("Pricing is not turned on for this account.");
  return access;
}
