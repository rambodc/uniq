// AER mini app callables. Each staff member with the "aer" mini app has their own chats under aer/{uid}. The browser only
// reads its own aer/{uid}/** (firestore.rules); every write goes through these callables or the AER answering bot.
// Answering: aerAsk writes a private job (aer/_system/jobs/{jobId}) and POSTs ids only to the AER Grok Bot routine webhook
// (secrets AER_WEBHOOK_URL / AER_WEBHOOK_KEY, read at run time). Without those secrets, or with the kill switch off, questions
// stay queued and the page says answers are paused. The bot writes progress and the answer with its wrapper on the box, then
// calls aerJobEvent so the optional "answer ready" email (a link only, never the answer) goes out from the website sender.
import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { FieldValue } from "firebase-admin/firestore";
import { db, callable, requireMiniApp, resendApiKey } from "./core.js";
import { AER_LIMITS, FINAL_STATUSES, SYSTEM_ID, allowedSources, chatTitle, docId, edmontonDay, limitReason, newNonce, preview, questionText, sameSecret, sortableId, sweepAction, webhookRequest, wellId as validWellId } from "./aer.js";
import { sendAerReadyEmail } from "./mailer.js";
import { findWellRow } from "./wells.js";

const aer = () => db.collection("aer");
const system = () => aer().doc(SYSTEM_ID);
const jobs = () => system().collection("jobs");
const profileRef = (uid) => aer().doc(uid);
const chatRef = (uid, chatId) => profileRef(uid).collection("chats").doc(chatId);
const messageRef = (uid, chatId, msgId) => chatRef(uid, chatId).collection("messages").doc(msgId);
const now = () => new Date().toISOString();

// ---- webhook secrets, read from Secret Manager at run time so a missing secret never breaks a deploy
let secretCache = { at: 0, value: null };
async function metadataToken() {
  const response = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-account/token", { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`metadata ${response.status}`);
  return (await response.json()).access_token;
}
async function readSecret(name, token, project) {
  const response = await fetch(`https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${name}/versions/latest:access`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
  if (!response.ok) return null;
  const data = (await response.json())?.payload?.data;
  return data ? Buffer.from(data, "base64").toString("utf8").trim() : null;
}
// Bound with defineSecret: the platform injects both values as env vars, so no Secret Manager call happens at run time.
// AER_WEBHOOK_URL and AER_WEBHOOK_KEY exist in Secret Manager (uniqenergy-de71c) and the runtime service account can read them.
// If they are ever removed, drop them from aerCallable so deploys still succeed; answers then stay paused.
const aerWebhookUrl = defineSecret("AER_WEBHOOK_URL");
const aerWebhookKey = defineSecret("AER_WEBHOOK_KEY");
const aerCallable = { ...callable, secrets: [...(callable.secrets || []), aerWebhookUrl, aerWebhookKey] };
const injected = (secret) => { try { return (secret.value() || "").trim(); } catch { return ""; } };

/** { url, key } or null when either secret is missing or unreadable (answers paused). Cached for 5 minutes. Never logged. */
async function webhookConfig() {
  if (Date.now() - secretCache.at < 300_000) return secretCache.value;
  let value = null;
  const envUrl = injected(aerWebhookUrl), envKey = injected(aerWebhookKey);
  if (envUrl && envKey && /^https:\/\//.test(envUrl)) value = { url: envUrl, key: envKey };
  if (!value) {
    // Fallback: read Secret Manager directly with the metadata-server token.
    try {
      const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "uniqenergy-de71c";
      const token = await metadataToken();
      const [url, key] = await Promise.all([readSecret("AER_WEBHOOK_URL", token, project), readSecret("AER_WEBHOOK_KEY", token, project)]);
      value = url && key && /^https:\/\//.test(url) ? { url, key } : null;
    } catch { value = null; }
  }
  secretCache = { at: Date.now(), value };
  return value;
}
async function settings() {
  const data = (await system().collection("config").doc("settings").get()).data() || {};
  return { enabled: data.enabled !== false, perUserPerDay: Number(data.dailyLimitPerUser) || AER_LIMITS.perUserPerDay, globalPerDay: Number(data.globalDailyLimit) || AER_LIMITS.globalPerDay, inFlightPerUser: Number(data.maxInFlightPerUser) || AER_LIMITS.inFlightPerUser };
}
async function pausedState() {
  const config = await settings();
  const hook = config.enabled ? await webhookConfig() : null;
  return { config, hook, paused: !hook };
}
/** POSTs the ids to the routine. Returns true when the routine accepted it. Never throws. */
async function sendJob(job, hook) {
  if (!hook) return false;
  try {
    const { body, headers } = webhookRequest(job, hook.key);
    const response = await fetch(hook.url, { method: "POST", headers, body, signal: AbortSignal.timeout(8000) });
    return response.ok;
  } catch { return false; }
}
async function tryJob(jobId, job, hook) {
  const ok = await sendJob({ jobId, uid: job.uid, chatId: job.chatId, messageId: job.messageId, nonce: job.nonce }, hook);
  await jobs().doc(jobId).update({ attempts: FieldValue.increment(1), lastTriedAt: now(), lastSendOk: ok });
  return ok;
}

async function openJobs(uid) {
  const snap = await jobs().where("uid", "==", uid).where("open", "==", true).get();
  return snap.docs;
}

/** Status for the AER pages: paused or not, today's usage, limits, the remembered email choice. Also re-sends this person's
 *  queued jobs whose webhook call failed, and fails work stuck for over 30 minutes (there is no scheduled function). */
export const aerStatus = onCall(aerCallable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const { config, hook, paused } = await pausedState();
  const open = await openJobs(access.uid);
  let inFlight = 0;
  for (const doc of open) {
    const job = doc.data();
    const action = sweepAction(job);
    if (action === "timeout") { await finishJob(doc.id, job, "failed", { errorCode: "timeout" }); continue; }
    inFlight++;
    if (action === "resend" && hook) await tryJob(doc.id, job, hook);
  }
  const profile = (await profileRef(access.uid).get()).data() || {};
  const today = edmontonDay();
  return {
    paused, enabled: config.enabled,
    limits: { perUserPerDay: config.perUserPerDay, inFlightPerUser: config.inFlightPerUser, maxChars: AER_LIMITS.maxChars },
    usage: { today: profile.day === today ? profile.dayCount || 0 : 0, inFlight },
    emailPref: profile.emailPref === true, unreadCount: profile.unreadCount || 0,
    canUseWells: access.miniApps.includes("wells"),
  };
});

async function wellContext(access, raw) {
  if (!raw || raw.type !== "well") return null;
  if (!access.miniApps.includes("wells")) throw new HttpsError("permission-denied", "This account cannot open Wells.");
  const id = validWellId(raw.wellId);
  const row = await findWellRow(id, db);
  if (!row) throw new HttpsError("not-found", "That well is not in the list.");
  return { type: "well", wellId: id, name: row.name || id, lsd: row.lsd || "", licence: row.licence || "" };
}

/** Asks a question: { chatId?, text, context?: { type: "well", wellId }, emailOnDone?: boolean }. */
export const aerAsk = onCall(aerCallable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const text = questionText(request.data?.text);
  const emailOnDone = request.data?.emailOnDone === true;
  const existingChat = request.data?.chatId ? docId(request.data.chatId, "chat") : null;
  const context = existingChat ? null : await wellContext(access, request.data?.context);
  const { config, hook, paused } = await pausedState();
  const uid = access.uid;
  const today = edmontonDay();
  const chatId = existingChat || sortableId();
  const userMsgId = sortableId();
  const assistantId = sortableId(Date.now() + 1);
  const nonce = newNonce();
  const job = { uid, chatId, messageId: assistantId, replyTo: userMsgId, nonce, allowedSources: allowedSources(access.miniApps), context: null, status: "queued", open: true, attempts: 0, emailOnDone, email: access.email, firstName: access.profile?.firstName || "", createdAt: now(), startedAt: null, lastTriedAt: null };
  await db.runTransaction(async (tx) => {
    const profileSnap = await tx.get(profileRef(uid));
    const usageRef = system().collection("usage").doc(today);
    const usageSnap = await tx.get(usageRef);
    const openSnap = await tx.get(jobs().where("uid", "==", uid).where("open", "==", true));
    const chatSnap = existingChat ? await tx.get(chatRef(uid, chatId)) : null;
    if (existingChat && (!chatSnap.exists)) throw new HttpsError("not-found", "That chat was not found.");
    const profile = profileSnap.data() || {};
    const dayCount = profile.day === today ? profile.dayCount || 0 : 0;
    const reason = limitReason({ dayCount, globalCount: usageSnap.data()?.count || 0, inFlight: openSnap.size }, config);
    if (reason) throw new HttpsError("resource-exhausted", reason);
    const chatContext = chatSnap?.data()?.context || context || null;
    job.context = chatContext;
    const stamp = now();
    tx.set(profileRef(uid), { day: today, dayCount: dayCount + 1, lastChatId: chatId, lastOpenedAt: stamp, emailPref: emailOnDone, ...(profileSnap.exists ? {} : { createdAt: stamp, unreadCount: 0 }) }, { merge: true });
    tx.set(usageRef, { count: FieldValue.increment(1), day: today }, { merge: true });
    if (existingChat) tx.update(chatRef(uid, chatId), { updatedAt: stamp, lastPreview: preview(text), lastStatus: "working", messageCount: FieldValue.increment(2), archived: false });
    else tx.set(chatRef(uid, chatId), { title: context ? `${context.name}: ${chatTitle(text)}`.slice(0, 90) : chatTitle(text), createdAt: stamp, updatedAt: stamp, lastPreview: preview(text), lastStatus: "working", unread: false, messageCount: 2, archived: false, context: context || null });
    tx.set(messageRef(uid, chatId, userMsgId), { role: "user", text, createdAt: stamp, emailOnDone });
    tx.set(messageRef(uid, chatId, assistantId), { role: "assistant", replyTo: userMsgId, status: "queued", steps: [], blocks: [], refusal: null, createdAt: stamp, startedAt: null, doneAt: null, errorCode: null });
    tx.set(jobs().doc(assistantId), job);
  });
  const sent = paused ? false : await tryJob(assistantId, job, hook);
  return { chatId, messageId: assistantId, jobId: assistantId, paused, sent };
});

/** Ends a job and its assistant message with a final status (used by cancel and the 30-minute timeout). */
async function finishJob(jobId, job, status, extra = {}) {
  const stamp = now();
  await jobs().doc(jobId).update({ status, open: false, doneAt: stamp, ...extra });
  await messageRef(job.uid, job.chatId, job.messageId).set({ status, doneAt: stamp, ...extra }, { merge: true });
  await chatRef(job.uid, job.chatId).set({ lastStatus: status === "cancelled" ? "idle" : status, updatedAt: stamp }, { merge: true });
}
async function ownJob(uid, raw) {
  const id = docId(raw, "answer");
  const snap = await jobs().doc(id).get();
  if (!snap.exists || snap.data().uid !== uid) throw new HttpsError("not-found", "That answer was not found.");
  return { id, job: snap.data() };
}

export const aerCancel = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const { id, job } = await ownJob(access.uid, request.data?.messageId);
  if (!job.open) return { status: job.status };
  await finishJob(id, job, "cancelled");
  return { status: "cancelled" };
});

/** Asks again for a failed or cancelled answer (same message, a new nonce). Counts toward the in-flight limit, not the daily one. */
export const aerRetry = onCall(aerCallable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const { id, job } = await ownJob(access.uid, request.data?.messageId);
  if (!["failed", "cancelled"].includes(job.status)) throw new HttpsError("failed-precondition", "Only a failed or stopped answer can be retried.");
  const { config, hook, paused } = await pausedState();
  if ((await openJobs(access.uid)).length >= config.inFlightPerUser) throw new HttpsError("resource-exhausted", `You already have ${config.inFlightPerUser} questions being answered.`);
  const stamp = now();
  const nonce = newNonce();
  await jobs().doc(id).update({ status: "queued", open: true, nonce, attempts: 0, createdAt: stamp, startedAt: null, lastTriedAt: null, doneAt: null, emailedAt: null, errorCode: null });
  await messageRef(job.uid, job.chatId, id).set({ status: "queued", steps: [], blocks: [], refusal: null, startedAt: null, doneAt: null, errorCode: null }, { merge: true });
  await chatRef(job.uid, job.chatId).set({ lastStatus: "working", updatedAt: stamp }, { merge: true });
  const sent = paused ? false : await tryJob(id, { ...job, nonce }, hook);
  return { status: "queued", paused, sent };
});

/** Marks one chat read and recounts the person's unread chats (dashboard badge). */
export const aerMarkRead = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const chatId = docId(request.data?.chatId, "chat");
  const ref = chatRef(access.uid, chatId);
  if (!(await ref.get()).exists) throw new HttpsError("not-found", "That chat was not found.");
  await ref.update({ unread: false });
  const unread = (await profileRef(access.uid).collection("chats").where("unread", "==", true).count().get()).data().count;
  await profileRef(access.uid).set({ unreadCount: unread, lastChatId: chatId, lastOpenedAt: now() }, { merge: true });
  return { unreadCount: unread };
});

export const aerArchiveChat = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const chatId = docId(request.data?.chatId, "chat");
  const ref = chatRef(access.uid, chatId);
  if (!(await ref.get()).exists) throw new HttpsError("not-found", "That chat was not found.");
  await ref.update({ archived: request.data?.archived !== false, unread: false });
  const unread = (await profileRef(access.uid).collection("chats").where("unread", "==", true).count().get()).data().count;
  await profileRef(access.uid).set({ unreadCount: unread }, { merge: true });
  return { success: true };
});

/** Called by the AER bot's wrapper after it writes a final answer: POST { jobId, nonce }. Checks the nonce, closes the job,
 *  and sends the one "your answer is ready" email if the person ticked "Receive email" (a link only, never the answer). */
export const aerJobEvent = onRequest({ region: "us-central1", maxInstances: 2, secrets: [resendApiKey] }, async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  const jobId = typeof req.body?.jobId === "string" ? req.body.jobId : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(jobId)) { res.status(400).json({ error: "bad job" }); return; }
  const ref = jobs().doc(jobId);
  const snap = await ref.get();
  if (!snap.exists || !sameSecret(req.body?.nonce, snap.data().nonce)) { res.status(403).json({ error: "forbidden" }); return; }
  const job = snap.data();
  if (!FINAL_STATUSES.includes(job.status)) { res.json({ ok: true, emailed: false, status: job.status }); return; }
  if (job.open) await ref.update({ open: false });
  if (!job.emailOnDone || job.emailedAt || job.status === "cancelled") { res.json({ ok: true, emailed: false }); return; }
  try {
    await sendAerReadyEmail({ to: job.email, firstName: job.firstName, chatId: job.chatId, status: job.status }, resendApiKey.value(), { idempotencyKey: `aer-ready/${jobId}/${job.nonce.slice(0, 8)}` });
    await ref.update({ emailedAt: now() });
    res.json({ ok: true, emailed: true });
  } catch (error) {
    console.error("AER ready email failed", error instanceof Error ? error.message : "error");
    res.status(502).json({ ok: false, emailed: false });
  }
});
