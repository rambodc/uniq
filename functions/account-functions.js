// Sign-in log, a person's own settings (Profile → Security / Notifications), and the company access log (User Access).
// Data, written only here with the Admin SDK (firestore.rules keep it closed to browsers):
//   users/{uid}.loginCount, users/{uid}.lastLoginAt         counters on the person's record
//   users/{uid}/logins/{logId}                              one row per fresh sign-in: when, device, network area
//   users/{uid}.notifications.contactEmail                  "New Contact Form message" email (functions/notify.js)
import { randomBytes } from "node:crypto";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db, callable, requireMiniApp, requireSignedIn, requireSuperAdmin, text } from "./core.js";
import { PHOTO_CHECK_APP_IDS } from "./miniApps.js";
import { clientIp, logId } from "./photo-check.js";
import { ipArea, photoCheckSettingsFor, photoRow, root } from "./photo-check-functions.js";
import { PHOTOCHECK, SIGNIN, activityCursorOf, decodeCursor, deviceOfHeaders, mergeByAt } from "./activity.js";
import { canGetContactEmail } from "./notify.js";
import { userView } from "./users.js";

const users = () => db.collection("users");
const iso = (value) => (value?.toDate ? value.toDate().toISOString() : null);
const ACTIVITY_PAGE = 25;
const DEDUPE_MS = 60_000;

const loginRow = (doc) => {
  const d = doc.data();
  return { id: doc.id, kind: SIGNIN, uid: d.uid, name: d.name || "", email: d.email || "", at: iso(d.at), device: d.device || null, area: d.ipArea?.label || "Unknown area", locSource: "ip", app: null, face: null, thumb: null };
};
const photoActivity = (doc) => {
  const r = photoRow(doc);
  const area = r.locSource === "gps" && r.geo ? `${r.geo.lat.toFixed(4)}, ${r.geo.lon.toFixed(4)}` : r.ipArea?.label || "Unknown area";
  return { id: r.id, kind: PHOTOCHECK, uid: r.uid, name: r.name || "", email: r.email || "", at: r.at, device: r.device, area, locSource: r.locSource === "gps" ? "gps" : "ip", app: r.app, face: r.face, thumb: r.thumb };
};

/** Called once by the browser right after a fresh sign-in (not on page reloads). Repeats within a minute count once. */
export const recordSignIn = onCall(callable, async (request) => {
  const access = await requireSignedIn(request);
  const ref = users().doc(access.uid);
  const now = new Date();
  const last = (await ref.get()).data()?.lastLoginAt;
  if (last?.toMillis && now.getTime() - last.toMillis() < DEDUPE_MS) return { ok: true, counted: false };
  const ip = clientIp(request.rawRequest);
  const area = await ipArea(ip);
  const id = logId(now, randomBytes(4).toString("hex"));
  const batch = db.batch();
  batch.set(ref.collection("logins").doc(id), { uid: access.uid, email: access.email, name: `${access.profile.firstName} ${access.profile.lastName}`, at: Timestamp.fromDate(now), device: deviceOfHeaders(request.rawRequest?.headers), ip, ipArea: area });
  batch.update(ref, { loginCount: FieldValue.increment(1), lastLoginAt: Timestamp.fromDate(now) });
  await batch.commit();
  return { ok: true, counted: true };
});

/** The signed-in person's own settings: notification choices and their recent sign-ins. */
export const getMySettings = onCall(callable, async (request) => {
  const access = await requireSignedIn(request);
  const ref = users().doc(access.uid);
  const [doc, logins] = await Promise.all([ref.get(), ref.collection("logins").orderBy("at", "desc").limit(10).get()]);
  const data = doc.data() || {};
  return {
    notifications: { contactEmail: canGetContactEmail(data) && data.notifications?.contactEmail === true, contactAvailable: canGetContactEmail(data) },
    loginCount: Number(data.loginCount) || 0,
    lastLoginAt: iso(data.lastLoginAt),
    signIns: logins.docs.map(loginRow),
  };
});

/** Turns the person's own "New Contact Form message" email on or off. Only people who can open Contact Form have it. */
export const setMyNotifications = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "contact");
  if (typeof request.data?.contactEmail !== "boolean") throw new HttpsError("invalid-argument", "Choose on or off.");
  await users().doc(access.uid).update({ "notifications.contactEmail": request.data.contactEmail, "notifications.updatedAt": FieldValue.serverTimestamp() });
  return { ok: true, contactEmail: request.data.contactEmail };
});

// ── Super admins ──

/** One person for their own page in User Access. */
export const getUser = onCall(callable, async (request) => {
  const actor = await requireSuperAdmin(request);
  const uid = text(request.data?.uid, "user", 128);
  const doc = await users().doc(uid).get();
  if (!doc.exists) throw new HttpsError("not-found", "That user no longer exists.");
  let lastSignInAt = null;
  try { const account = await getAuth().getUser(uid); lastSignInAt = account.metadata.lastSignInTime ? new Date(account.metadata.lastSignInTime).toISOString() : null; } catch { /* no auth account */ }
  const data = doc.data();
  return { user: { ...userView(uid, data, lastSignInAt), photoCheck: await photoCheckSettingsFor(uid), loginCount: Number(data.loginCount) || 0, lastLoginAt: iso(data.lastLoginAt), you: uid === actor.uid } };
});

/** Company access log: every sign-in and photo check, newest first, 25 at a time. With `uid`, one person's log. */
export const listActivityLog = onCall(callable, async (request) => {
  await requireSuperAdmin(request);
  const uid = request.data?.uid == null ? null : text(request.data.uid, "user", 128);
  const cursor = decodeCursor(request.data?.cursor);
  const before = cursor?.at ? Timestamp.fromDate(new Date(cursor.at)) : null;
  const take = ACTIVITY_PAGE + 1;
  let logins = uid ? users().doc(uid).collection("logins") : db.collectionGroup("logins");
  logins = logins.orderBy("at", "desc");
  if (before) logins = logins.where("at", "<", before);
  const lists = [(await logins.limit(take).get()).docs.map(loginRow)];
  for (const appId of PHOTO_CHECK_APP_IDS) {
    let q = root(appId).collection("accessLog");
    if (uid) q = q.where("uid", "==", uid);
    q = q.orderBy("at", "desc");
    if (before) q = q.where("at", "<", before);
    lists.push((await q.limit(take).get()).docs.map(photoActivity));
  }
  const merged = mergeByAt(lists, take);
  const rows = merged.slice(0, ACTIVITY_PAGE);
  return { rows, nextCursor: merged.length > ACTIVITY_PAGE ? activityCursorOf(rows[rows.length - 1]) : null };
});
