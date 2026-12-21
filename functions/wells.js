// Wells mini app: helpers for wells-functions.js. The index bundles, detail copies and geo bundle are written by the box
// (inventory-bot/sync/wells/*); the browser only reads wellsApp and asks for a well's detail through requestWellDetail.
import { readIndexBundle } from "./wells-bundles.js";

export const DETAIL_FRESH_MINUTES = 10;

/** Whether a new detail request is needed, from the existing request doc (or null). */
export function needsRequest(existing, now = Date.now()) {
  if (!existing) return true;
  if (existing.status === "pending" || existing.status === "working") return false;
  if (existing.status === "done" && existing.doneAt && now - Date.parse(existing.doneAt) < DETAIL_FRESH_MINUTES * 60_000) return false;
  return true;
}

/** Returns the index row for a well, or null. Reads the version-cached Storage bundle. */
export async function findWellRow(id, database) {
  const rows = await readIndexBundle(database);
  return rows.find((row) => row.id === id) || null;
}
