// Photo check callables (generic per mini app; only Wells uses it now: miniApps.js MINI_APP_FEATURES).
// Data, all under the mini app's own collection, written only here with the Admin SDK:
//   {collection}/main/photoCheck/{uid}    frequency, never, validUntil (read by firestore.rules), consentAt, passedAt, lastLogId
//   {collection}/main/accessLog/{logId}   one row per check: who, when, photo path, thumbnail, GPS or network area, device, expiresAt
//   {collection}/main/photoQr/{sha256}    phone handoff tokens: single use, 5 minutes, bound to the signed-in uid
// Photos: Storage photoCheck/{appId}/{uid}/{logId}.jpg. No browser reads or writes them; super admins get them through getAccessEntry.
// photoCheckCleanup deletes photos and log rows after 90 days, plus old QR tokens.
import { createHash, randomBytes } from "node:crypto";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { db, callable, requireMiniApp, requireSuperAdmin, text } from "./core.js";
import { PHOTO_CHECK_APP_IDS } from "./miniApps.js";
import { CONSENT_VERSION, PHOTO_DAYS, QR_MINUTES, clientIp, collectionOf, deviceOf, frequencyOf, ipAreaFrom, logId, passFields, photoCheckApp, qrProblem, qrToken, statusOf, touchedUntil, validFrequency, validGeo, validPhotos } from "./photo-check.js";

const root = (appId) => db.collection(collectionOf(appId)).doc("main");
const stateRef = (appId, uid) => root(appId).collection("photoCheck").doc(uid);
const logRef = (appId, id) => root(appId).collection("accessLog").doc(id);
const qrRef = (appId, token) => root(appId).collection("photoQr").doc(createHash("sha256").update(token).digest("hex"));
const bucket = () => getStorage().bucket();
const iso = (value) => (value?.toDate ? value.toDate().toISOString() : null);
const withPhoto = { ...callable, memory: "512MiB", timeoutSeconds: 60 };

async function ipArea(ip) {
  if (!ip || /^(10\.|127\.|192\.168\.|::1$|fc|fd)/.test(ip)) return null;
  try {
    const response = await fetch(`https://api.ipapi.is/?q=${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    return ipAreaFrom(await response.json());
  } catch {
    return null;
  }
}

/** Is a check due? Also extends an "Every 15 min" pass while the app stays open (`touch`). */
export const photoCheckStatus = onCall(callable, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  const ref = stateRef(appId, access.uid);
  const state = (await ref.get()).data() || null;
  const now = new Date();
  if (request.data?.touch === true) {
    const until = touchedUntil(state, now);
    if (until) { await ref.update({ validUntil: Timestamp.fromDate(until) }); state.validUntil = Timestamp.fromDate(until); }
  }
  return statusOf(state, now, { opening: request.data?.opening === true });
});

/** Records the person's agreement (first time only). */
export const photoCheckConsent = onCall(callable, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  await stateRef(appId, access.uid).set({ uid: access.uid, consentAt: FieldValue.serverTimestamp(), consentVersion: CONSENT_VERSION }, { merge: true });
  return { ok: true };
});

/** One check: photo + location → Storage, the log row, and the pass. With `qrToken`, also unlocks the computer that showed the code. */
export const photoCheckSubmit = onCall(withPhoto, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  const { photo, thumbDataUrl } = validPhotos(request.data);
  const token = request.data?.qrToken == null ? null : qrToken(request.data.qrToken);
  const ref = stateRef(appId, access.uid);
  const state = (await ref.get()).data() || null;
  if (!statusOf(state, new Date()).consented) throw new HttpsError("failed-precondition", "Agree to photo check first.");
  const now = new Date();
  if (token) { const problem = qrProblem((await qrRef(appId, token).get()).data(), access.uid, now); if (problem) throw new HttpsError("failed-precondition", problem); }
  const geo = validGeo(request.data?.geo);
  const ip = clientIp(request.rawRequest);
  const area = geo ? null : await ipArea(ip);
  const device = deviceOf(request.rawRequest?.headers?.["user-agent"]);
  const id = logId(now, randomBytes(4).toString("hex"));
  const photoPath = `photoCheck/${appId}/${access.uid}/${id}.jpg`;
  await bucket().file(photoPath).save(photo, { resumable: false, contentType: "image/jpeg", metadata: { cacheControl: "private, max-age=0" } });
  const expiresAt = Timestamp.fromMillis(now.getTime() + PHOTO_DAYS * 86_400_000);
  const pass = passFields(frequencyOf(state), now);
  const batch = db.batch();
  batch.set(logRef(appId, id), {
    app: appId, uid: access.uid, email: access.email, name: `${access.profile.firstName} ${access.profile.lastName}`,
    at: Timestamp.fromDate(now), expiresAt, photoPath, thumb: thumbDataUrl,
    locSource: geo ? "gps" : "ip", geo, ipArea: area, ip, device, viaQr: !!token, frequency: pass.frequency,
  });
  batch.set(ref, { uid: access.uid, ...pass, validUntil: pass.validUntil ? Timestamp.fromDate(pass.validUntil) : null, passedAt: Timestamp.fromDate(now), lastLogId: id }, { merge: true });
  await batch.commit();
  if (token) {
    const problem = await db.runTransaction(async (tx) => {
      const qr = qrRef(appId, token);
      const found = qrProblem((await tx.get(qr)).data(), access.uid, new Date());
      if (!found) tx.update(qr, { status: "done", doneAt: FieldValue.serverTimestamp(), logId: id, phone: device });
      return found;
    });
    if (problem) throw new HttpsError("failed-precondition", problem);
  }
  return { ok: true, validUntil: pass.validUntil ? pass.validUntil.toISOString() : null, place: geo ? null : area?.label || null };
});

/** Computer without a camera: a single-use code for the same person's phone. */
export const photoCheckQrStart = onCall(callable, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + QR_MINUTES * 60_000);
  await qrRef(appId, token).set({ uid: access.uid, app: appId, status: "waiting", createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromDate(expiresAt), computer: deviceOf(request.rawRequest?.headers?.["user-agent"]) });
  return { token, expiresAt: expiresAt.toISOString() };
});

/** The phone opened the code. Only the same signed-in person can claim it. */
export const photoCheckQrClaim = onCall(callable, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  const token = qrToken(request.data?.token);
  // Problems are returned from the transaction and thrown outside it, so the caller gets the plain message.
  const result = await db.runTransaction(async (tx) => {
    const ref = qrRef(appId, token);
    const doc = (await tx.get(ref)).data();
    const problem = qrProblem(doc, access.uid, new Date());
    if (problem) return { problem };
    if (doc.status === "waiting") tx.update(ref, { status: "linked", linkedAt: FieldValue.serverTimestamp() });
    const c = doc.computer || {};
    return { computer: [c.kind, c.browser].filter(Boolean).join(" · ") || "your computer", expiresAt: iso(doc.expiresAt) };
  });
  if (result.problem) throw new HttpsError("failed-precondition", result.problem);
  return result;
});

/** The computer polls its code: waiting → linked → done (then photoCheckStatus says not due). */
export const getPhotoCheckQr = onCall(callable, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  const doc = (await qrRef(appId, qrToken(request.data?.token)).get()).data();
  if (!doc || doc.uid !== access.uid) throw new HttpsError("not-found", "That code is not valid.");
  const expired = doc.status !== "done" && doc.expiresAt.toMillis() <= Date.now();
  return { status: expired ? "expired" : doc.status };
});

// ── Super admins ──

/** User Access: how often one person is checked in one mini app. */
export const setPhotoCheckFrequency = onCall(callable, async (request) => {
  const actor = await requireSuperAdmin(request);
  const appId = photoCheckApp(request.data?.app);
  const uid = text(request.data?.uid, "user", 128);
  const frequency = validFrequency(request.data?.frequency);
  if (!(await db.collection("users").doc(uid).get()).exists) throw new HttpsError("not-found", "That user no longer exists.");
  const ref = stateRef(appId, uid);
  await db.runTransaction(async (tx) => {
    const state = (await tx.get(ref)).data() || {};
    const pass = passFields(frequency, state.passedAt);
    tx.set(ref, { uid, ...pass, validUntil: pass.validUntil ? Timestamp.fromDate(pass.validUntil) : null, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.email }, { merge: true });
  });
  return { ok: true };
});

/** Photo check settings for every user, for the User Access list and form. */
export async function photoCheckSettings() {
  const result = {};
  for (const appId of PHOTO_CHECK_APP_IDS) {
    const snap = await root(appId).collection("photoCheck").get();
    for (const doc of snap.docs) {
      const d = doc.data();
      (result[doc.id] ||= {})[appId] = { frequency: frequencyOf(d), consentAt: iso(d.consentAt), lastCheckAt: iso(d.passedAt) };
    }
  }
  return result;
}

const row = (doc) => {
  const d = doc.data();
  return { id: doc.id, app: d.app, uid: d.uid, name: d.name, email: d.email, at: iso(d.at), expiresAt: iso(d.expiresAt), thumb: d.thumb || null, locSource: d.locSource, geo: d.geo || null, ipArea: d.ipArea || null, ip: d.ip || "", device: d.device || null, viaQr: d.viaQr === true, frequency: d.frequency || null };
};

/** Access log, newest first (up to 300 rows per mini app). */
export const listAccessLog = onCall(callable, async (request) => {
  await requireSuperAdmin(request);
  const rows = [];
  for (const appId of PHOTO_CHECK_APP_IDS) {
    const snap = await root(appId).collection("accessLog").orderBy("at", "desc").limit(300).get();
    rows.push(...snap.docs.map(row));
  }
  rows.sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  return { rows };
});

/** One log row with its full photo (inline, so no download link exists), and when the person agreed. */
export const getAccessEntry = onCall(withPhoto, async (request) => {
  await requireSuperAdmin(request);
  const appId = photoCheckApp(request.data?.app);
  const id = text(request.data?.id, "entry", 80);
  const doc = await logRef(appId, id).get();
  if (!doc.exists) throw new HttpsError("not-found", "That entry was deleted. Photos are kept 90 days.");
  const entry = row(doc);
  const file = bucket().file(doc.data().photoPath);
  const [exists] = await file.exists();
  const photo = exists ? `data:image/jpeg;base64,${(await file.download())[0].toString("base64")}` : null;
  const state = (await stateRef(appId, entry.uid).get()).data() || null;
  return { entry, photo, consentAt: iso(state?.consentAt) };
});

/** Daily: photos and log rows past 90 days, and QR codes older than a day. */
export const photoCheckCleanup = onSchedule({ schedule: "every day 03:40", timeZone: "America/Edmonton", region: "us-central1", timeoutSeconds: 540, memory: "512MiB" }, async () => {
  const now = Timestamp.now();
  let rows = 0, files = 0;
  for (const appId of PHOTO_CHECK_APP_IDS) {
    for (;;) {
      const snap = await root(appId).collection("accessLog").where("expiresAt", "<=", now).limit(200).get();
      if (snap.empty) break;
      for (const doc of snap.docs) {
        await bucket().file(doc.data().photoPath).delete({ ignoreNotFound: true });
        await doc.ref.delete();
        rows++;
      }
    }
    const [stale] = await bucket().getFiles({ prefix: `photoCheck/${appId}/` });
    const cutoff = Date.now() - (PHOTO_DAYS + 1) * 86_400_000;
    for (const file of stale) {
      if (Date.parse(file.metadata?.timeCreated || "") < cutoff) { await file.delete({ ignoreNotFound: true }); files++; }
    }
    const old = await root(appId).collection("photoQr").where("expiresAt", "<=", Timestamp.fromMillis(Date.now() - 86_400_000)).limit(500).get();
    await Promise.all(old.docs.map((doc) => doc.ref.delete()));
  }
  console.log(`photoCheckCleanup removed ${rows} log rows and ${files} stray photos`);
});
