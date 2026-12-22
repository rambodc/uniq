import { onCall, HttpsError } from "firebase-functions/v2/https";
import { contactNotifyEmail, db, callable, requireMiniApp, resendApiKey, resolveAccess, text } from "./core.js";
import { publicInquiry, validateInquiry } from "./contact.js";
import { decodeContactCursor, encodeContactCursor, matchesNeedle, PAGE, SEARCH_CHUNK } from "./contact-list.js";
import { sendInquiryNotification } from "./mailer.js";
import { resolveContactRecipients } from "./notify.js";

export const submitContactInquiry = onCall({ ...callable, secrets: [resendApiKey] }, async (request) => {
  const inquiry = validateInquiry(request.data);
  const ref = db.collection("contactInquiries").doc();
  await ref.set(inquiry);
  let notificationSent = false;
  try {
    const opted = await db.collection("users").where("notifications.contactEmail", "==", true).get();
    const to = resolveContactRecipients(opted.docs.map((doc) => doc.data()), contactNotifyEmail.value());
    await sendInquiryNotification({ ...inquiry, notificationTimestamp: new Date().toISOString() }, resendApiKey.value(), { inquiryId: ref.id, to });
    notificationSent = true;
  } catch (error) {
    globalThis.console.error("Inquiry email notification failed", error instanceof Error ? error.message : error);
  }
  return { success: true, inquiryId: ref.id, notificationSent };
});

export const listContactInquiries = onCall(callable, async (request) => {
  await requireMiniApp(request, "contact");
  const archived = request.data?.archived === true;
  const cursor = decodeContactCursor(request.data?.cursor);
  let q = db.collection("contactInquiries").where("archived", "==", archived).orderBy("createdAt", "desc").limit(PAGE + 1);
  if (cursor) {
    const snap = await db.collection("contactInquiries").doc(cursor.id).get();
    if (snap.exists) q = q.startAfter(snap);
  }
  const snapshot = await q.get();
  const docs = snapshot.docs.slice(0, PAGE);
  const inquiries = docs.map((doc) => publicInquiry(doc.id, doc.data()));
  const next = snapshot.docs.length > PAGE ? encodeContactCursor(inquiries[inquiries.length - 1].createdAt || "", inquiries[inquiries.length - 1].id) : null;
  return { inquiries, total: inquiries.length, nextCursor: next };
});

/** Substring search over Active or Archived, newest first. Scans in chunks of SEARCH_CHUNK and returns up to PAGE matches. */
export const searchContactInquiries = onCall(callable, async (request) => {
  await requireMiniApp(request, "contact");
  const archived = request.data?.archived === true;
  const needle = typeof request.data?.query === "string" ? request.data.query.trim().toLowerCase() : "";
  if (!needle) throw new HttpsError("invalid-argument", "Enter something to search for.");
  const cursor = decodeContactCursor(request.data?.cursor);
  let start = null;
  if (cursor) {
    const snap = await db.collection("contactInquiries").doc(cursor.id).get();
    if (snap.exists) start = snap;
  }
  const matches = [];
  let lastDoc = null;
  let scanned = 0;
  while (matches.length < PAGE && scanned < 2000) {
    let q = db.collection("contactInquiries").where("archived", "==", archived).orderBy("createdAt", "desc").limit(SEARCH_CHUNK);
    if (start) q = q.startAfter(start);
    const snapshot = await q.get();
    if (snapshot.empty) { lastDoc = null; break; }
    for (const doc of snapshot.docs) {
      lastDoc = doc;
      const item = publicInquiry(doc.id, doc.data());
      if (matchesNeedle(item, needle)) {
        matches.push(item);
        if (matches.length >= PAGE) break;
      }
    }
    scanned += snapshot.docs.length;
    if (snapshot.docs.length < SEARCH_CHUNK) { lastDoc = null; break; }
    start = snapshot.docs[snapshot.docs.length - 1];
  }
  const next = lastDoc && matches.length >= PAGE ? encodeContactCursor(matches[matches.length - 1].createdAt || "", matches[matches.length - 1].id) : null;
  return { inquiries: matches, total: matches.length, nextCursor: next };
});

export const getContactInquiry = onCall(callable, async (request) => {
  await requireMiniApp(request, "contact");
  const id = text(request.data?.inquiryId, "inquiry", 100);
  const snap = await db.collection("contactInquiries").doc(id).get();
  if (!snap.exists) throw new HttpsError("not-found", "That message was not found.");
  return { inquiry: publicInquiry(snap.id, snap.data()) };
});

export const archiveContactInquiry = onCall(callable, async (request) => {
  await requireMiniApp(request, "contact");
  const id = text(request.data?.inquiryId, "inquiry", 100);
  await db.collection("contactInquiries").doc(id).update({ archived: true });
  return { success: true };
});

export const restoreContactInquiry = onCall(callable, async (request) => {
  await requireMiniApp(request, "contact");
  const id = text(request.data?.inquiryId, "inquiry", 100);
  await db.collection("contactInquiries").doc(id).update({ archived: false });
  return { success: true };
});

/** What the signed-in account may open (its type and the mini app ids from miniApps.js) and who it is.
 * type is null and profile is null without access. */
export const getAccess = onCall(callable, async (request) => {
  const access = await resolveAccess(request);
  return { type: access?.type ?? null, miniApps: access?.miniApps ?? [], profile: access?.profile ?? null, showPricing: access?.showPricing === true, showReportButton: access?.showReportButton === true };
});

export * from "./profile-functions.js";
export * from "./users-functions.js";
export * from "./inventory-v2.js";
export * from "./builder-functions.js";
export * from "./wells-functions.js";
export * from "./wellplanner-functions.js";
export * from "./wellplanner-program.js";
export * from "./wellplanner-ready.js";
export * from "./wellplanner-home.js";
export * from "./wellplanner-aerwell.js";
export * from "./photo-check-functions.js";
export * from "./account-functions.js";
export * from "./wellplanner-wellview.js";
export * from "./partner-embed-functions.js";
export { recapAgent, recapExtractTemplatePdf } from "./recap-functions.js";
