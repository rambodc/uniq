// AER mini app callables. Each staff member with the "aer" mini app has their own chats under aer/{uid}. The browser only
// reads its own aer/{uid}/** (firestore.rules); every write goes through these functions.
// Answering: aerAsk writes a private job (aer/_system/jobs/{jobId}) and enqueues the aerAnswerJob task (Cloud Tasks). That task
// asks the xAI Grok API directly (secret XAI_API_KEY, the same key AER voice and Inventory Bot use); Grok runs read-only
// BigQuery queries on the public AER / Petrinex copy (dataset aer) and, for people with the Wells mini app, our app data
// (dataset wells) through aer-answer.js. Grok designs documents in HTML/CSS (create_document), printed by the private
// aerRender function (render/, its own service account with no roles), and draws maps on OpenStreetMap tiles (render_map;
// tiles cached in Storage under aer-cache/osm/). The task saves every file (PDF, PNG, JPG, HTML, CSV, Excel, copies of
// existing well report PDFs) under aer/{uid}/{chatId}/{msgId}/, writes the steps, the answer or the failure into the same
// message and job docs, then sends the optional "answer ready" email.
// Voice: aerVoiceToken mints a short-lived xAI realtime client secret; the browser talks to xAI directly, calls aerAsk for
// data questions (same tools and data) and logs the spoken turns with aerVoiceNote, all in the same chat.
// Daily: aerWellIndexSync copies the Wells index into BigQuery; aerFilesCleanup deletes answer files after 90 days.
// With the kill switch off (aer/_system/config/settings.enabled = false) questions stay queued and the page says answers are paused.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onTaskDispatched } from "firebase-functions/v2/tasks";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret } from "firebase-functions/params";
import { FieldValue } from "firebase-admin/firestore";
import { applicationDefault } from "firebase-admin/app";
import { getFunctions } from "firebase-admin/functions";
import { getStorage } from "firebase-admin/storage";
import { db, callable, requireMiniApp, resendApiKey } from "./core.js";
import { AER_LIMITS, SYSTEM_ID, allowedSources, chatTitle, docId, edmontonDay, limitReason, newNonce, preview, questionText, sortableId, sweepAction, wellId as validWellId } from "./aer.js";
import { AER_MODEL, AnswerError, datasetsFor, hasMoney, makeBigQuery, runAnswer } from "./aer-answer.js";
import { readIndexRows, writeIndex } from "./aer-index.js";
import { makeTileSource } from "./aer-maps.js";
import { renderDocument } from "./aer-render-client.js";
import { mintVoiceToken } from "./voice-functions.js";
import { sendAerReadyEmail } from "./mailer.js";
import { findWellRow } from "./wells.js";

const aer = () => db.collection("aer");
const system = () => aer().doc(SYSTEM_ID);
const jobs = () => system().collection("jobs");
const profileRef = (uid) => aer().doc(uid);
const chatRef = (uid, chatId) => profileRef(uid).collection("chats").doc(chatId);
const messageRef = (uid, chatId, msgId) => chatRef(uid, chatId).collection("messages").doc(msgId);
const now = () => new Date().toISOString();

/** Same Secret Manager secret as AER voice and Inventory Bot. Never logged or sent to the browser. */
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

// ---- the document renderer (aerRender, codebase "render")
const RENDER_FN = "aerRender";
let renderUri = "";
async function renderTarget() {
  if (renderUri) return renderUri;
  try {
    const response = await fetch(`https://cloudfunctions.googleapis.com/v2/projects/${PROJECT}/locations/${REGION}/functions/${RENDER_FN}`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(5000) });
    if (response.ok) renderUri = (await response.json())?.serviceConfig?.uri || "";
  } catch { /* use the fallback */ }
  return renderUri || `https://${RENDER_FN.toLowerCase()}-357883281274.${REGION}.run.app`;
}
/** An ID token for the renderer from the metadata server (this function's own service account). */
async function idToken(audience) {
  const response = await fetch(`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(audience)}&format=full`, { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`identity token ${response.status}`);
  return response.text();
}
let tiles = null;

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
  const via = request.data?.via === "voice" ? "voice" : "text";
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
    tx.set(messageRef(uid, chatId, userMsgId), { role: "user", text, createdAt: stamp, emailOnDone, ...(via === "voice" ? { via } : {}) });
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
    const datasets = datasetsFor(job.allowedSources || []);
    const wells = datasets.includes("wells");
    const bigQuery = makeBigQuery({ fetchImpl: globalThis.fetch, getToken: accessToken, datasets });
    const bucket = getStorage().bucket(BUCKET);
    const result = await runAnswer({
      apiKey, fetchImpl: globalThis.fetch, bigQuery, question, history, context: job.context, today: edmontonDay(), model: config.model,
      onStep: (steps) => msg.set({ steps: steps.map((s) => ({ at: now(), ...s })) }, { merge: true }),
      isOpen: async () => { const fresh = (await ref.get()).data(); return !!fresh && fresh.open && fresh.nonce === nonce; },
      wells,
      saveFile: async (name, body, contentType) => {
        const path = `aer/${job.uid}/${job.chatId}/${job.messageId}/${name}`;
        // HTML downloads as a file instead of opening on the storage domain.
        await bucket.file(path).save(body, { contentType, resumable: false, ...(contentType.startsWith("text/html") ? { metadata: { contentDisposition: `attachment; filename="${name}"` } } : {}) });
        return { path, size: body.length };
      },
      render: (request) => renderDocument(request, { target: renderTarget, token: idToken }),
      getTile: (tiles ||= makeTileSource({ bucket })),
      fetchDocument: wells ? (wellId, docKey) => fetchDocument(bigQuery, wellId, docKey) : null,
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
export const aerAnswerJob = onTaskDispatched({ region: REGION, secrets: [xaiApiKey, resendApiKey], timeoutSeconds: 600, memory: "1GiB", maxInstances: 5, retryConfig: { maxAttempts: 1 }, rateLimits: { maxConcurrentDispatches: 5 } }, async (request) => {
  const jobId = typeof request.data?.jobId === "string" ? request.data.jobId : "";
  const nonce = typeof request.data?.nonce === "string" ? request.data.nonce : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(jobId) || !nonce) return;
  await answerJob(jobId, nonce, xaiApiKey.value());
});

// ---- existing well documents (report PDFs, photos) copied into the answer
/** Only links into the Wells app's own storage bucket are fetched; the link itself (with its token) never leaves this process. */
export const DOC_URL_PREFIX = "https://firebasestorage.googleapis.com/v0/b/evolution-7325e.appspot.com/o/";
const DOC_TYPES = { "application/pdf": "application/pdf", "image/png": "image/png", "image/jpeg": "image/jpeg" };
export function documentType(header, bytes) {
  const type = String(header || "").split(";")[0].trim().toLowerCase();
  if (DOC_TYPES[type]) return DOC_TYPES[type];
  if (bytes.subarray(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  return null;
}
export async function fetchDocument(bigQuery, wellId, docKey, fetchImpl = globalThis.fetch, maxBytes = 20 * 1024 * 1024) {
  const data = await bigQuery.query("SELECT name, source, date, pdf_url FROM wells.documents WHERE well_id = @well AND doc_key = @doc LIMIT 1",
    [{ name: "well", value: wellId }, { name: "doc", value: docKey }], { maxRows: 1, showLinks: true });
  const row = data.rows[0];
  if (!row) return null;
  const [name, source, date, url] = row;
  if (typeof url !== "string" || !url.startsWith(DOC_URL_PREFIX)) throw new AnswerError("rejected", "That document has no stored file.");
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new AnswerError("rejected", "That document file could not be read.");
  if (Number(response.headers.get("content-length") || 0) > maxBytes) throw new AnswerError("rejected", "That document is over 20 MB.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new AnswerError("rejected", "That document is over 20 MB.");
  const contentType = documentType(response.headers.get("content-type"), buffer);
  if (!contentType) throw new AnswerError("rejected", "That document is not a PDF or photo.");
  const label = { pdfs: "Daily report", pdfsAutoReportSubmitted: "Auto report", tickets: "Ticket", wellphotos: "Photo" }[source] || "Document";
  return { name: String(name || docKey), buffer, contentType, note: `${label}${date ? ` · ${date}` : ""} · from the well's app documents` };
}

// ---- voice (xAI realtime, browser to xAI with a short-lived client secret)
/** A 5-minute xAI realtime client secret for the AER voice talk bar. The API key never leaves this process. */
export const aerVoiceToken = onCall({ ...callable, secrets: [xaiApiKey], timeoutSeconds: 20 }, async (request) => {
  await requireMiniApp(request, "aer");
  try {
    return await mintVoiceToken(xaiApiKey.value());
  } catch (error) {
    console.error("AER voice token failed", error instanceof Error ? error.message : "error");
    throw new HttpsError("unavailable", "Voice is unavailable right now.");
  }
});

export const VOICE_NOTE_LIMITS = { items: 20, chars: 2000 };
/** Cleans voice transcript items: [{ role: "user"|"assistant", text }]. Pricing is never stored. */
export function voiceItems(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > VOICE_NOTE_LIMITS.items) throw new HttpsError("invalid-argument", "Send 1 to 20 voice items.");
  return raw.map((i) => {
    const role = i?.role === "assistant" ? "assistant" : i?.role === "user" ? "user" : null;
    const text = String(i?.text || "").replace(/\s+/g, " ").trim().slice(0, VOICE_NOTE_LIMITS.chars);
    if (!role || !text) return null;
    return { role, text: hasMoney(text) ? "[Pricing removed: AER never shows prices.]" : text };
  }).filter(Boolean);
}
/** Logs what was said in a voice session into the chat: { chatId?, items }. Creates the chat when there is none. Returns { chatId }. */
export const aerVoiceNote = onCall(callable, async (request) => {
  const access = await requireMiniApp(request, "aer");
  const items = voiceItems(request.data?.items);
  const uid = access.uid;
  const existingChat = request.data?.chatId ? docId(request.data.chatId, "chat") : null;
  const chatId = existingChat || sortableId();
  if (!items.length) return { chatId: existingChat };
  const stamp = now();
  const base = Date.now();
  await db.runTransaction(async (tx) => {
    const chatSnap = existingChat ? await tx.get(chatRef(uid, chatId)) : null;
    if (existingChat && !chatSnap.exists) throw new HttpsError("not-found", "That chat was not found.");
    const last = items[items.length - 1];
    if (existingChat) tx.update(chatRef(uid, chatId), { updatedAt: stamp, lastPreview: preview(last.text), messageCount: FieldValue.increment(items.length), archived: false });
    else {
      const first = items.find((i) => i.role === "user") || items[0];
      tx.set(chatRef(uid, chatId), { title: `Voice: ${chatTitle(first.text)}`.slice(0, 90), createdAt: stamp, updatedAt: stamp, lastPreview: preview(last.text), lastStatus: "idle", unread: false, messageCount: items.length, archived: false, context: null });
    }
    items.forEach((item, i) => {
      const id = sortableId(base + i);
      if (item.role === "user") tx.set(messageRef(uid, chatId, id), { role: "user", kind: "voice", via: "voice", text: item.text, createdAt: stamp });
      else tx.set(messageRef(uid, chatId, id), { role: "assistant", kind: "voice", via: "voice", status: "done", steps: [], blocks: [{ type: "text", text: item.text }], refusal: null, createdAt: stamp, doneAt: stamp, errorCode: null });
    });
    tx.set(profileRef(uid), { lastChatId: chatId, lastOpenedAt: stamp }, { merge: true });
  });
  return { chatId };
});

// ---- daily jobs
/** Copies the Wells index (every app well and its status) into BigQuery wells.well_index for AER. */
export const aerWellIndexSync = onSchedule({ schedule: "every day 04:30", timeZone: "America/Edmonton", region: REGION, timeoutSeconds: 300, memory: "512MiB", retryCount: 1 }, async () => {
  const rows = await readIndexRows(db);
  if (!rows.length) { console.error("AER well index: no rows"); return; }
  const result = await writeIndex(rows, { fetchImpl: globalThis.fetch, getToken: accessToken });
  console.log("AER well index", result.rows, "rows");
});

export const FILE_DAYS = 90;
/** Deletes AER answer files older than 90 days and marks their blocks expired so the page says so. */
export const aerFilesCleanup = onSchedule({ schedule: "every day 03:15", timeZone: "America/Edmonton", region: REGION, timeoutSeconds: 540, memory: "512MiB" }, async () => {
  const cutoff = Date.now() - FILE_DAYS * 86_400_000;
  const [files] = await getStorage().bucket(BUCKET).getFiles({ prefix: "aer/" });
  let deleted = 0;
  for (const file of files) {
    const created = Date.parse(file.metadata?.timeCreated || "");
    if (!Number.isFinite(created) || created > cutoff) continue;
    const [, uid, chatId, msgId] = file.name.split("/");
    await file.delete({ ignoreNotFound: true });
    deleted++;
    if (!uid || !chatId || !msgId) continue;
    try {
      const ref = messageRef(uid, chatId, msgId);
      const msg = (await ref.get()).data();
      if (msg?.blocks?.some((b) => b.path === file.name)) await ref.update({ blocks: msg.blocks.map((b) => (b.path === file.name ? { ...b, expired: true } : b)) });
    } catch (error) {
      console.error("AER cleanup mark failed", error instanceof Error ? error.message.slice(0, 200) : "error");
    }
  }
  console.log("AER files cleanup", deleted, "deleted");
});
