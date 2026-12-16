// Wells mini app callables. The browser reads wellsApp directly (firestore.rules); the only thing it asks for is a
// well's full detail, which the box copies from the mud man app's read-only mirror within about a minute.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { db, callable } from "./core.js";
import { requireCheckedMiniApp } from "./photo-check-gate.js";
import { findWellRow, needsRequest } from "./wells.js";

/** Wells ids in the mud man app look like 2026-10-14_17-27-44_nameatdomaindotcom. */
function validWellId(value) {
  if (typeof value !== "string" || !/^[\w.@-]{6,200}$/.test(value) || value.includes("/")) throw new HttpsError("invalid-argument", "Unknown well.");
  return value;
}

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
