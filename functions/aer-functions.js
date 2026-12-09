// AER mini app callables. Each staff member with the "aer" mini app has their own chats under aer/{uid}. The browser only
// reads its own aer/{uid}/** (firestore.rules); every write goes through these functions.
// Answering: aerAsk writes a private job (aer/_system/jobs/{jobId}) and enqueues the aerAnswerJob task (Cloud Tasks). That task
// asks the xAI Grok API directly (secret XAI_API_KEY, the same key the dashboard voice chat and Inventory Bot use); Grok runs
// read-only BigQuery queries on the public AER / Petrinex copy (dataset aer) through aer-answer.js, and the task writes the
// steps, the answer or the failure into the same message and job docs, then sends the optional "answer ready" email.
// With the kill switch off (aer/_system/config/settings.enabled = false) questions stay queued and the page says answers are paused.
import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { onTaskDispatched } from "firebase-functions/v2/tasks";
import { defineSecret } from "firebase-functions/params";
import { FieldValue } from "firebase-admin/firestore";
import { applicationDefault } from "firebase-admin/app";
import { getFunctions } from "firebase-admin/functions";
import { getStorage } from "firebase-admin/storage";
import { db, callable, requireMiniApp, resendApiKey } from "./core.js";
import { AER_LIMITS, FINAL_STATUSES, SYSTEM_ID, allowedSources, chatTitle, docId, edmontonDay, limitReason, newNonce, preview, questionText, sameSecret, sortableId, sweepAction, wellId as validWellId } from "./aer.js";
import { AER_MODEL, AnswerError, makeBigQuery, runAnswer } from "./aer-answer.js";
import { sendAerReadyEmail } from "./mailer.js";
import { findWellRow } from "./wells.js";

const aer = () => db.collection("aer");
const system = () => aer().doc(SYSTEM_ID);
const jobs = () => system().collection("jobs");
const profileRef = (uid) => aer().doc(uid);
const chatRef = (uid, chatId) => profileRef(uid).collection("chats").doc(chatId);
const messageRef = (uid, chatId, msgId) => chatRef(uid, chatId).collection("messages").doc(msgId);
const now = () => new Date().toISOString();

/** Same Secret Manager secret as voice chat and Inventory Bot. Never logged or sent to the browser. */
const xaiApiKey = defineSecret("XAI_API_KEY");
const PROJECT = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "uniqenergy-de71c";
const REGION = "us-central1";
const TASK = "aerAnswerJob";
const BUCKET = "uniqenergy-de71c.firebasestorage.app";
const ERROR_TEXT = {
  timeout: "This took too long and was stopped.", not_started: "The answer never started. Try again.", start_failed: "The answer could not be started. Try again.",
  grok_error: "Grok could not answer right now. Try again in a minute.", query_error: "A data query failed.", query_timeout: "A data query took too long.",
  too_many_steps: "The question needed too many steps. Try asking for less at once.", rejected: "The answer could not be checked.", error: "Something went wrong while answering.",
};

async function settings() {
  const data = (await system().collection("config").doc("settings").get()).data() || {};
  return { enabled: data.enabled !== false, model: typeof data.model === "string" && data.model ? data.model : AER_MODEL, perUserPerDay: Number(data.dailyLimitPerUser) || AER_LIMITS.perUserPerDay, globalPerDay: Number(data.globalDailyLimit) || AER_LIMITS.globalPerDay, inFlightPerUser: Number(data.maxInFlightPerUser) || AER_LIMITS.inFlightPerUser };
}
async function pausedState() {
  const config = await settings();
  return { config, paused: !config.enabled };
}

// ---- starting the answer task
let tokenCache = { at: 0, token: "" };
async function accessToken() {
  if (Date.now() - tokenCache.at < 30 * 60_000 && tokenCache.token) return tokenCache.token;
  const { access_token: token } = await applicationDefault().getAccessToken();
  tokenCache = { at: Date.now(), token };
  return token;
}
let taskUri = "";
/** The Cloud Run URL of aerAnswerJob (the task's target and OIDC audience), from the Cloud Functions API. */
async function answerTaskUri() {
  if (taskUri) return taskUri;
  try {
    const response = await fetch(`https://cloudfunctions.googleapis.com/v2/projects/${PROJECT}/locations/${REGION}/functions/${TASK}`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(5000) });
    if (response.ok) taskUri = (await response.json())?.serviceConfig?.uri || "";
  } catch { /* fall back to the default URL */ }
  return taskUri;
}
/** Enqueues the answer. Returns true when Cloud Tasks accepted it. Never throws. */
async function startJob(jobId, nonce) {
  try {
    const uri = await answerTaskUri();
    await getFunctions().taskQueue(`locations/${REGION}/functions/${TASK}`).enqueue({ jobId, nonce }, { dispatchDeadlineSeconds: 600, ...(uri ? { uri } : {}) });
    await jobs().doc(jobId).update({ attempts: FieldValue.increment(1), lastTriedAt: now(), lastSendOk: true });
    return true;
  } catch (error) {
    console.error("AER task enqueue failed", error instanceof Error ? error.message : "error");
    return false;
  }
}

async function openJobs(uid) {
  const snap = await jobs().where("uid", "==", uid).where("open", "==", true).get();
  return snap.docs;
}

/** Status for the AER pages: paused or not, today's usage, limits, the remembered email choice. Also the lazy sweep: fails this
 *  person's jobs that never started (queued over 5 minutes while answers are on) or are stuck working over 15 minutes. */
export const aerStatus = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const { config, paused } = await pausedState();
  const open = await openJobs(access.uid);
  let inFlight = 0;
  for (const doc of open) {
    const job = doc.data();
    const action = sweepAction(job);
    if (action === "timeout" || (action === "stale" && !paused)) { await finishJob(doc.id, job, "failed", failFields(action === "timeout" ? "timeout" : "not_started")); continue; }
    inFlight++;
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
export const aerAsk = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const text = questionText(request.data?.text);
  const emailOnDone = request.data?.emailOnDone === true;
  const existingChat = request.data?.chatId ? docId(request.data.chatId, "chat") : null;
  const context = existingChat ? null : await wellContext(access, request.data?.context);
  const { config, paused } = await pausedState();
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
  const sent = paused ? false : await startJob(assistantId, nonce);
  if (!paused && !sent) await finishJob(assistantId, job, "failed", failFields("start_failed"));
  return { chatId, messageId: assistantId, jobId: assistantId, paused, sent };
});

function failFields(code, detail) {
  return { errorCode: code, error: String(detail || ERROR_TEXT[code] || ERROR_TEXT.error).slice(0, 300) };
}
/** Ends a job and its assistant message with a final status (used by cancel, start failures and the lazy sweep). */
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
export const aerRetry = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const { id, job } = await ownJob(access.uid, request.data?.messageId);
  if (!["failed", "cancelled"].includes(job.status)) throw new HttpsError("failed-precondition", "Only a failed or stopped answer can be retried.");
  const { config, paused } = await pausedState();
  if ((await openJobs(access.uid)).length >= config.inFlightPerUser) throw new HttpsError("resource-exhausted", `You already have ${config.inFlightPerUser} questions being answered.`);
  const stamp = now();
  const nonce = newNonce();
  await jobs().doc(id).update({ status: "queued", open: true, nonce, attempts: 0, createdAt: stamp, startedAt: null, lastTriedAt: null, doneAt: null, emailedAt: null, errorCode: null, error: null });
  await messageRef(job.uid, job.chatId, id).set({ status: "queued", steps: [], blocks: [], refusal: null, startedAt: null, doneAt: null, errorCode: null, error: null }, { merge: true });
  await chatRef(job.uid, job.chatId).set({ lastStatus: "working", updatedAt: stamp }, { merge: true });
  const sent = paused ? false : await startJob(id, nonce);
  if (!paused && !sent) { await finishJob(id, { ...job, nonce }, "failed", failFields("start_failed")); return { status: "failed", paused, sent }; }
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

/** Kept for the old AER bot wrapper until that path is retired (the aerAnswerJob task sends its own email): POST { jobId, nonce }. Checks the nonce, closes the job,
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

// ---- the answer task

/** Sends the one "answer ready" email when the person ticked "Receive email" (a link only, never the answer). Never throws. */
async function readyEmail(jobId, job, status) {
  if (!job.emailOnDone || job.emailedAt || !job.email) return;
  try {
    await sendAerReadyEmail({ to: job.email, firstName: job.firstName, chatId: job.chatId, status }, resendApiKey.value(), { idempotencyKey: `aer-ready/${jobId}/${job.nonce.slice(0, 8)}` });
    await jobs().doc(jobId).update({ emailedAt: now() });
  } catch (error) {
    console.error("AER ready email failed", error instanceof Error ? error.message : "error");
  }
}

/** Writes a final status if the job is still this run's (same nonce, still open). Returns false when it was stopped or retried. */
async function finishRun(jobId, nonce, status, messageFields, chatStatus, previewText) {
  return db.runTransaction(async (tx) => {
    const fresh = (await tx.get(jobs().doc(jobId))).data();
    if (!fresh || fresh.nonce !== nonce || !fresh.open || !["queued", "working"].includes(fresh.status)) return false;
    const chat = (await tx.get(chatRef(fresh.uid, fresh.chatId))).data() || {};
    const stamp = now();
    tx.update(jobs().doc(jobId), { status, open: false, doneAt: stamp, errorCode: messageFields.errorCode ?? null, error: messageFields.error ?? null });
    tx.set(messageRef(fresh.uid, fresh.chatId, fresh.messageId), { status, doneAt: stamp, ...messageFields }, { merge: true });
    tx.set(chatRef(fresh.uid, fresh.chatId), { lastStatus: chatStatus, unread: true, updatedAt: stamp, lastPreview: previewText }, { merge: true });
    if (!chat.unread) tx.set(profileRef(fresh.uid), { unreadCount: FieldValue.increment(1) }, { merge: true });
    return true;
  });
}

/** Earlier turns of the chat (before this question), oldest first, as plain text for Grok. */
async function chatHistory(job) {
  const snap = await chatRef(job.uid, job.chatId).collection("messages").get();
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id));
  const question = docs.find((m) => m.id === job.replyTo)?.text || "";
  const history = docs.filter((m) => m.id < job.replyTo).map((m) => ({
    role: m.role,
    content: m.role === "user" ? m.text || "" : m.status === "done" ? (m.blocks || []).filter((b) => b.type === "text").map((b) => b.text).join("\n") : "",
  })).filter((m) => m.content);
  return { question, history };
}

export async function answerJob(jobId, nonce, apiKey) {
  const ref = jobs().doc(jobId);
  const config = await settings();
  if (!config.enabled) return "paused";
  const claimed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const job = snap.data();
    if (!job || job.nonce !== nonce || !job.open || job.status !== "queued") return null;
    const stamp = now();
    tx.update(ref, { status: "working", startedAt: stamp, model: config.model });
    tx.set(messageRef(job.uid, job.chatId, job.messageId), { status: "working", startedAt: stamp, steps: [{ at: stamp, label: "Reading the question", state: "now" }] }, { merge: true });
    return job;
  });
  if (!claimed) return "skipped";
  const job = claimed;
  const msg = messageRef(job.uid, job.chatId, job.messageId);
  const started = Date.now();
  try {
    const { question, history } = await chatHistory(job);
    if (!question) throw new AnswerError("error", "The question was not found.");
    const bigQuery = makeBigQuery({ fetchImpl: globalThis.fetch, getToken: accessToken });
    const bucket = getStorage().bucket(BUCKET);
    const result = await runAnswer({
      apiKey, fetchImpl: globalThis.fetch, bigQuery, question, history, context: job.context, today: edmontonDay(), model: config.model,
      onStep: (steps) => msg.set({ steps: steps.map((s) => ({ at: now(), ...s })) }, { merge: true }),
      isOpen: async () => { const fresh = (await ref.get()).data(); return !!fresh && fresh.open && fresh.nonce === nonce; },
      saveCsv: async (name, csv) => {
        const path = `aer/${job.uid}/${job.chatId}/${job.messageId}/${name}`;
        const body = Buffer.from(csv, "utf8");
        await bucket.file(path).save(body, { contentType: "text/csv; charset=utf-8", resumable: false });
        return { path, size: body.length };
      },
    });
    const stats = { seconds: Math.round((Date.now() - started) / 1000), queries: result.queries, gbScanned: +(result.bytes / 1e9).toFixed(3) };
    const doneSteps = ((await msg.get()).data()?.steps || []).map((s) => ({ ...s, state: "done" }));
    const ok = result.kind === "refused"
      ? await finishRun(jobId, nonce, "refused", { refusal: result.reason || null, blocks: [], steps: doneSteps, errorCode: null, error: null }, "refused", "Out of scope")
      : await finishRun(jobId, nonce, "done", { blocks: result.blocks, steps: doneSteps, refusal: null, errorCode: null, error: null }, "ready", result.preview);
    await ref.update({ stats });
    if (ok) await readyEmail(jobId, job, result.kind === "refused" ? "refused" : "done");
    return result.kind;
  } catch (error) {
    const code = error instanceof AnswerError ? error.code : "error";
    if (code === "cancelled") return "cancelled";
    console.error("AER answer failed", code, error instanceof Error ? error.message.slice(0, 300) : "error");
    const detail = error instanceof AnswerError && ["query_error", "rejected"].includes(code) ? `${ERROR_TEXT[code]} ${error.message}` : ERROR_TEXT[code];
    const ok = await finishRun(jobId, nonce, "failed", { ...failFields(ERROR_TEXT[code] ? code : "error", detail), blocks: [] }, "failed", "Something went wrong");
    if (ok) await readyEmail(jobId, job, "failed");
    return "failed";
  }
}

/** Cloud Tasks target: { jobId, nonce } from aerAsk / aerRetry. One attempt; a crash is failed later by the lazy sweep. */
export const aerAnswerJob = onTaskDispatched({ region: REGION, secrets: [xaiApiKey, resendApiKey], timeoutSeconds: 600, memory: "512MiB", maxInstances: 5, retryConfig: { maxAttempts: 1 }, rateLimits: { maxConcurrentDispatches: 5 } }, async (request) => {
  const jobId = typeof request.data?.jobId === "string" ? request.data.jobId : "";
  const nonce = typeof request.data?.nonce === "string" ? request.data.nonce : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(jobId) || !nonce) return;
  await answerJob(jobId, nonce, xaiApiKey.value());
});
