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
