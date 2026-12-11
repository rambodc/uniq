// Photo check callables (generic per mini app; only Wells uses it now: miniApps.js MINI_APP_FEATURES).
// Data, all under the mini app's own collection, written only here with the Admin SDK:
//   {collection}/main/photoCheck/{uid}    frequency, never, validUntil (read by firestore.rules), consentAt, passedAt, lastLogId
//   {collection}/main/accessLog/{logId}   one row per check: who, when, photo path, thumbnail, GPS or network area, device, expiresAt
//   {collection}/main/photoQr/{sha256}    phone handoff tokens: single use, 5 minutes, bound to the signed-in uid
//   {collection}/main/faceRef/{uid}       the reference face descriptor (first passed check), never sent to browsers
// Photos: Storage photoCheck/{appId}/{uid}/{logId}.jpg. No browser reads or writes them; super admins get them through getAccessEntry.
//         faceReference/{appId}/{uid}.jpg is the photo the reference came from; kept until a super admin resets it.
// photoCheckCleanup deletes photos and log rows after 90 days, plus old QR tokens.
import { createHash, randomBytes } from "node:crypto";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { db, callable, requireMiniApp, requireSuperAdmin, text } from "./core.js";
import { PHOTO_CHECK_APP_IDS } from "./miniApps.js";
import { FACE_REQUESTS } from "./activity.js";
import { faceExempt, CONSENT_VERSION, FACE_MISMATCH_MESSAGE, faceVerdict, validDescriptor, PHOTO_DAYS, QR_MINUTES, clientIp, collectionOf, deviceOf, frequencyOf, ipAreaFrom, logId, passFields, photoCheckApp, qrProblem, qrToken, statusOf, touchedUntil, validFrequency, validGeo, validPhotos } from "./photo-check.js";

export const root = (appId) => db.collection(collectionOf(appId)).doc("main");
const stateRef = (appId, uid) => root(appId).collection("photoCheck").doc(uid);
const logRef = (appId, id) => root(appId).collection("accessLog").doc(id);
const faceRef = (appId, uid) => root(appId).collection("faceRef").doc(uid);
const facePhotoPath = (appId, uid) => `faceReference/${appId}/${uid}.jpg`;
const requestRef = (appId, uid) => root(appId).collection(FACE_REQUESTS).doc(uid);
const qrRef = (appId, token) => root(appId).collection("photoQr").doc(createHash("sha256").update(token).digest("hex"));
const bucket = () => getStorage().bucket();
const iso = (value) => (value?.toDate ? value.toDate().toISOString() : null);
const withPhoto = { ...callable, memory: "512MiB", timeoutSeconds: 60 };

export async function ipArea(ip) {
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
  const [stateDoc, refDoc] = await Promise.all([ref.get(), faceRef(appId, access.uid).get()]);
  const state = stateDoc.data() || null;
  const now = new Date();
  // Super admins do not have to set up Face ID. Once they have a reference face, they are checked like everyone else.
  if (faceExempt(access, refDoc.exists)) return { ...statusOf(state, now), due: false, exempt: true, enrolled: false };
  if (request.data?.touch === true) {
    const until = touchedUntil(state, now);
    if (until) { await ref.update({ validUntil: Timestamp.fromDate(until) }); state.validUntil = Timestamp.fromDate(until); }
  }
  return { ...statusOf(state, now, { opening: request.data?.opening === true }), exempt: false, enrolled: refDoc.exists };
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
  const descriptor = validDescriptor(request.data?.descriptor);
  const token = request.data?.qrToken == null ? null : qrToken(request.data.qrToken);
  const ref = stateRef(appId, access.uid);
  const [stateDoc, refDoc] = await Promise.all([ref.get(), faceRef(appId, access.uid).get()]);
  const state = stateDoc.data() || null;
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
  // Face match (unsure passes let the person in and are flagged; the reference is only ever written on enrollment): no reference yet = this check becomes it (create() fails if another check enrolled first; then compare to that one).
  let face = faceVerdict(refDoc.data()?.descriptor, descriptor);
  if (face.result === "enrolled") {
    try {
      await faceRef(appId, access.uid).create({ uid: access.uid, app: appId, descriptor, photoPath: facePhotoPath(appId, access.uid), thumb: thumbDataUrl, enrolledAt: Timestamp.fromDate(now), logId: id, viaQr: !!token });
      await bucket().file(facePhotoPath(appId, access.uid)).save(photo, { resumable: false, contentType: "image/jpeg", metadata: { cacheControl: "private, max-age=0" } });
    } catch (error) {
      if (error?.code !== 6 && error?.code !== "already-exists") throw error;
      face = faceVerdict((await faceRef(appId, access.uid).get()).data()?.descriptor, descriptor);
    }
  }
  const pass = passFields(frequencyOf(state), now);
  const batch = db.batch();
  batch.set(logRef(appId, id), {
    app: appId, uid: access.uid, email: access.email, name: `${access.profile.firstName} ${access.profile.lastName}`,
    at: Timestamp.fromDate(now), expiresAt, photoPath, thumb: thumbDataUrl,
    locSource: geo ? "gps" : "ip", geo, ipArea: area, ip, device, viaQr: !!token, frequency: pass.frequency, face,
  });
  if (face.result === "mismatch") {
    batch.set(ref, { lastMismatchAt: Timestamp.fromDate(now), lastMismatchLogId: id }, { merge: true });
    await batch.commit();
    throw new HttpsError("permission-denied", FACE_MISMATCH_MESSAGE, { reason: "face-mismatch" });
  }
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
  return { ok: true, validUntil: pass.validUntil ? pass.validUntil.toISOString() : null, place: geo ? null : area?.label || null, face: face.result };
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

/** User Access: forget a person's reference face; their next check enrolls a new one (and is due now, unless Never). */
export const resetPhotoCheckFace = onCall(callable, async (request) => {
  const actor = await requireSuperAdmin(request);
  const appId = photoCheckApp(request.data?.app);
  const uid = text(request.data?.uid, "user", 128);
  await resetFace(appId, uid, actor.email);
  return { ok: true };
});

/** Forgets the reference face (photo + descriptor). The next check is due now (unless Never) and enrolls a new one. */
async function resetFace(appId, uid, by) {
  if (!(await db.collection("users").doc(uid).get()).exists) throw new HttpsError("not-found", "That user no longer exists.");
  await bucket().file(facePhotoPath(appId, uid)).delete({ ignoreNotFound: true });
  await faceRef(appId, uid).delete();
  const state = stateRef(appId, uid);
  const current = (await state.get()).data();
  await state.set({ uid, faceResetAt: FieldValue.serverTimestamp(), faceResetBy: by, ...(current?.never === true ? {} : { validUntil: null }) }, { merge: true });
}

// ── Face ID for the signed-in person (Profile → Face ID) ──

const requestView = (d) => (d ? { status: d.status === "approved" ? "approved" : "pending", at: iso(d.at), reason: d.reason || "", decidedAt: iso(d.decidedAt), decidedBy: d.decidedBy || null } : null);

/** The person's own Face ID for one mini app: whether it is set up, when, its thumbnail, how often they are checked, and any reset request. */
export const getMyFaceId = onCall(callable, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  const [stateDoc, refDoc, reqDoc] = await Promise.all([stateRef(appId, access.uid).get(), faceRef(appId, access.uid).get(), requestRef(appId, access.uid).get()]);
  const state = stateDoc.data() || null;
  const ref = refDoc.data();
  const status = statusOf(state, new Date());
  return {
    enrolled: !!ref, enrolledAt: iso(ref?.enrolledAt), thumb: ref?.thumb || null,
    frequency: status.frequency, consented: status.consented, validUntil: status.validUntil,
    required: !faceExempt(access, false), request: requestView(reqDoc.data()),
  };
});

/** People can't reset their own Face ID; they ask a super admin. One open request per mini app. */
export const requestFaceReset = onCall(callable, async (request) => {
  const appId = photoCheckApp(request.data?.app);
  const access = await requireMiniApp(request, appId);
  const reason = typeof request.data?.reason === "string" ? request.data.reason.trim().slice(0, 300) : "";
  if (!(await faceRef(appId, access.uid).get()).exists) throw new HttpsError("failed-precondition", "You don't have a Face ID to reset yet. Set it up first.");
  const ref = requestRef(appId, access.uid);
  await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (current?.status === "pending") throw new HttpsError("already-exists", "You already asked. A super admin will reset it.");
    tx.set(ref, { uid: access.uid, app: appId, name: `${access.profile.firstName} ${access.profile.lastName}`, email: access.email, reason, status: "pending", at: FieldValue.serverTimestamp(), decidedAt: null, decidedBy: null });
  });
  return { ok: true };
});

// ── Super admins: Face ID reset requests ──

export const listFaceRequests = onCall(callable, async (request) => {
  await requireSuperAdmin(request);
  const rows = [];
  for (const appId of PHOTO_CHECK_APP_IDS) {
    const snap = await root(appId).collection(FACE_REQUESTS).orderBy("at", "desc").limit(100).get();
    rows.push(...snap.docs.map((doc) => ({ id: `${appId}/${doc.id}`, app: appId, uid: doc.id, name: doc.data().name || "", email: doc.data().email || "", ...requestView(doc.data()) })));
  }
  const people = rows.length ? await db.getAll(...[...new Set(rows.map((r) => r.uid))].map((uid) => db.collection("users").doc(uid))) : [];
  const photos = new Map(people.map((doc) => [doc.id, doc.data()?.photo?.thumb || null]));
  rows.sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  return { requests: rows.map((r) => ({ ...r, photo: photos.get(r.uid) ?? null })) };
});

/** Approve = the existing reset, then the request is marked approved with who and when. */
export const approveFaceRequest = onCall(callable, async (request) => {
  const actor = await requireSuperAdmin(request);
  const appId = photoCheckApp(request.data?.app);
  const uid = text(request.data?.uid, "user", 128);
  const ref = requestRef(appId, uid);
  const current = (await ref.get()).data();
  if (current?.status !== "pending") throw new HttpsError("failed-precondition", "That request was already handled.");
  await resetFace(appId, uid, actor.email);
  await ref.update({ status: "approved", decidedAt: FieldValue.serverTimestamp(), decidedBy: `${actor.profile.firstName} ${actor.profile.lastName}`.trim() || actor.email });
  return { ok: true };
});

/** User Access: the photo a person's reference face came from (inline, no download link). Never the descriptor. */
export const getPhotoCheckFace = onCall(withPhoto, async (request) => {
  await requireSuperAdmin(request);
  const appId = photoCheckApp(request.data?.app);
  const uid = text(request.data?.uid, "user", 128);
  const doc = (await faceRef(appId, uid).get()).data();
  if (!doc) return { enrolledAt: null, photo: null, logId: null };
  const file = bucket().file(doc.photoPath);
  const [exists] = await file.exists();
  return { enrolledAt: iso(doc.enrolledAt), photo: exists ? `data:image/jpeg;base64,${(await file.download())[0].toString("base64")}` : null, logId: doc.logId || null };
});

/** Photo check settings for one user (User Access → the user's page). */
export async function photoCheckSettingsFor(uid) {
  const result = {};
  for (const appId of PHOTO_CHECK_APP_IDS) {
    const [state, face] = await Promise.all([stateRef(appId, uid).get(), faceRef(appId, uid).get()]);
    if (!state.exists && !face.exists) continue;
    const d = state.data() || {};
    const f = face.data();
    result[appId] = { frequency: frequencyOf(d), consentAt: iso(d.consentAt), lastCheckAt: iso(d.passedAt), face: f ? { enrolledAt: iso(f.enrolledAt), thumb: f.thumb || null } : null, lastMismatchAt: iso(d.lastMismatchAt) };
  }
  return result;
}

/** Photo check settings for every user, for the User Access list and form. */
export async function photoCheckSettings() {
  const result = {};
  for (const appId of PHOTO_CHECK_APP_IDS) {
    const [snap, faces] = await Promise.all([root(appId).collection("photoCheck").get(), root(appId).collection("faceRef").get()]);
    const byUid = new Map(faces.docs.map((doc) => [doc.id, doc.data()]));
    const ids = new Set([...snap.docs.map((doc) => doc.id), ...byUid.keys()]);
    const states = new Map(snap.docs.map((doc) => [doc.id, doc.data()]));
    for (const id of ids) {
      const doc = { id };
      const d = states.get(id) || {};
      const f = byUid.get(doc.id);
      (result[doc.id] ||= {})[appId] = { frequency: frequencyOf(d), consentAt: iso(d.consentAt), lastCheckAt: iso(d.passedAt), face: f ? { enrolledAt: iso(f.enrolledAt), thumb: f.thumb || null } : null, lastMismatchAt: iso(d.lastMismatchAt) };
    }
  }
  return result;
}

export const photoRow = (doc) => {
  const d = doc.data();
  return { id: doc.id, app: d.app, uid: d.uid, name: d.name, email: d.email, at: iso(d.at), expiresAt: iso(d.expiresAt), thumb: d.thumb || null, locSource: d.locSource, geo: d.geo || null, ipArea: d.ipArea || null, ip: d.ip || "", device: d.device || null, viaQr: d.viaQr === true, frequency: d.frequency || null, face: d.face ? { result: d.face.result, distance: d.face.distance ?? null, threshold: d.face.threshold ?? null, ...(d.face.unsureMax ? { unsureMax: d.face.unsureMax } : {}) } : null };
};

/** One log row with its full photo (inline, so no download link exists), and when the person agreed. */
export const getAccessEntry = onCall(withPhoto, async (request) => {
  await requireSuperAdmin(request);
  const appId = photoCheckApp(request.data?.app);
  const id = text(request.data?.id, "entry", 80);
  const doc = await logRef(appId, id).get();
  if (!doc.exists) throw new HttpsError("not-found", "That entry was deleted. Photos are kept 90 days.");
  const entry = photoRow(doc);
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
