// AER mini app: pure helpers for the callables in aer-functions.js (limits, ids, validation, webhook signing).
// Data lives in the one collection `aer`: aer/{uid} (profile), aer/{uid}/chats/{chatId}, aer/{uid}/chats/{chatId}/messages/{msgId},
// and the private aer/_system/{config/settings, jobs/{jobId}, usage/{YYYY-MM-DD}} that browsers can never read.
import crypto from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";

export const AER_LIMITS = Object.freeze({ perUserPerDay: 20, globalPerDay: 150, inFlightPerUser: 2, maxChars: 2000, fileDays: 90, queuedResendMinutes: 3, maxAttempts: 3, workingTimeoutMinutes: 30 });
export const SYSTEM_ID = "_system";
export const OPEN_STATUSES = ["queued", "working"];
export const FINAL_STATUSES = ["done", "refused", "failed", "cancelled"];
export const BASE_SOURCES = ["aer", "petrinex"];

/** The day in America/Edmonton, YYYY-MM-DD; limits reset at local midnight. */
export function edmontonDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
/** Ids that sort by creation time: base36 millis + random. */
export function sortableId(now = Date.now(), random = crypto.randomBytes(5).toString("hex")) {
  return `${now.toString(36).padStart(9, "0")}${random}`;
}
export function newNonce() { return crypto.randomBytes(24).toString("base64url"); }

export function questionText(value) {
  if (typeof value !== "string") throw new HttpsError("invalid-argument", "Type a question.");
  const text = value.replace(/\r\n/g, "\n").trim();
  if (!text) throw new HttpsError("invalid-argument", "Type a question.");
  if (text.length > AER_LIMITS.maxChars) throw new HttpsError("invalid-argument", `Keep questions under ${AER_LIMITS.maxChars} characters.`);
  return text;
}
export function docId(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(value) || value === SYSTEM_ID) throw new HttpsError("invalid-argument", `Unknown ${field}.`);
  return value;
}
/** Wells ids in the mud man app look like 2026-10-14_17-27-44_nameatdomaindotcom. */
export function wellId(value) {
  if (typeof value !== "string" || !/^[\w.@-]{6,200}$/.test(value) || value.includes("/")) throw new HttpsError("invalid-argument", "Unknown well.");
  return value;
}
/** Which data the answering run may use, from the person's own mini apps. Never from the request. */
export function allowedSources(miniApps) {
  const sources = [...BASE_SOURCES];
  if (miniApps.includes("wells")) sources.push("wells");
  if (miniApps.includes("inventoryBot")) sources.push("inventory");
  return sources;
}
export function chatTitle(text) {
  const line = text.split("\n")[0].trim();
  return line.length > 70 ? `${line.slice(0, 67).trimEnd()}…` : line;
}
export function preview(text) { return text.replace(/\s+/g, " ").trim().slice(0, 140); }

/** Checks the limits from the counts read inside the transaction. Returns null or a friendly reason. */
export function limitReason({ dayCount = 0, globalCount = 0, inFlight = 0 }, limits = AER_LIMITS) {
  if (inFlight >= limits.inFlightPerUser) return `You already have ${limits.inFlightPerUser} questions being answered. Wait for one to finish.`;
  if (dayCount >= limits.perUserPerDay) return `You have asked ${limits.perUserPerDay} questions today. The limit resets at midnight (Mountain time).`;
  if (globalCount >= limits.globalPerDay) return "AER has reached today's question limit for everyone. Try again tomorrow.";
  return null;
}

/** The webhook body is ids only (never the question). The signature is HMAC-SHA256 of `${timestamp}.${body}` with the key. */
export function webhookRequest({ jobId, uid, chatId, messageId, nonce }, key, now = Date.now()) {
  const body = JSON.stringify({ jobId, uid, chatId, messageId, nonce });
  const timestamp = String(Math.floor(now / 1000));
  const signature = crypto.createHmac("sha256", key).update(`${timestamp}.${body}`).digest("hex");
  return { body, headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "X-AER-Timestamp": timestamp, "X-AER-Signature": `sha256=${signature}` } };
}
export function sameSecret(a, b) {
  const x = Buffer.from(String(a ?? "")); const y = Buffer.from(String(b ?? ""));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** What the lazy sweep should do with one open job: "resend", "timeout" or null. */
export function sweepAction(job, now = Date.now(), limits = AER_LIMITS) {
  const at = (value) => (value ? Date.parse(value) : 0);
  if (job.status === "queued") {
    const last = at(job.lastTriedAt) || at(job.createdAt);
    if ((job.attempts || 0) < limits.maxAttempts && now - last > limits.queuedResendMinutes * 60_000) return "resend";
    return null;
  }
  if (job.status === "working" && now - (at(job.startedAt) || at(job.createdAt)) > limits.workingTimeoutMinutes * 60_000) return "timeout";
  return null;
}
