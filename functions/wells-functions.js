// Wells mini app callables. The browser reads wellsApp directly (firestore.rules); the only thing it asks for is a
// well's full detail (and, with Show pricing on, the price list), which the box copies from the mud man app's read-only mirror within about a minute.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { db, callable } from "./core.js";
import { requireCheckedMiniApp } from "./photo-check-gate.js";
import { wellId as validWellId } from "./aer.js";
import { findWellRow, needsRequest, requireShowPricing, wellPrices, wellPricing } from "./wells.js";

const wellsRoot = () => db.collection("wellsApp").doc("main");

/** Queues wellsApp/main/requests/{wellId} for the box (status "pending"). Returns the current request status. */
export const requestWellDetail = onCall(callable, async (request) => {
  const access = await requireCheckedMiniApp(request, "wells");
  const id = validWellId(request.data?.wellId);
  if (!(await findWellRow(id, db))) throw new HttpsError("not-found", "That well is not in the list.");
  const ref = wellsRoot().collection("requests").doc(id);
  return db.runTransaction(async (tx) => {
    const existing = (await tx.get(ref)).data() || null;
    if (!needsRequest(existing)) return { status: existing.status };
    tx.set(ref, { wellId: id, status: "pending", requestedAt: new Date().toISOString(), requestedBy: access.uid, error: null });
    return { status: "pending" };
  });
});

/** The Inventory Bot price list for Wells users whose Show pricing switch is on (User Access): { prices: [{ name, unit, price }] }.
 *  Browsers cannot read inventoryBot, so this is the only way prices reach the Wells Inventory tab. */
export const getWellPrices = onCall(callable, async (request) => {
  const access = await requireCheckedMiniApp(request, "wells");
  requireShowPricing(access, (message) => new HttpsError("permission-denied", message));
  return { prices: await wellPrices(db) };
});

/** One well's own prices (its mud man price list, per-report costs, service charges and Cost Summary PDFs) for Wells users whose
 *  Show pricing switch is on: { pricing: {...} | null }. null = no prices copied for that well yet (the page then shows none). */
export const getWellPricing = onCall(callable, async (request) => {
  const access = await requireCheckedMiniApp(request, "wells");
  requireShowPricing(access, (message) => new HttpsError("permission-denied", message));
  const id = validWellId(request.data?.wellId);
  return { pricing: await wellPricing(db, id) };
});
