// Photo check: pure rules (no Firebase calls), so the timing, validation and device parsing are unit-tested.
// A check = camera photo + location (GPS, or the network area when location is blocked) + a log entry.
// Passing writes `${collection}/main/photoCheck/{uid}` with `validUntil` (or `never: true`); firestore.rules let the
// mini app's data be read only while that pass is valid, so skipping the page does not open the data.
import { HttpsError } from "firebase-functions/v2/https";
import { MINI_APP_FEATURES, PHOTO_CHECK_APP_IDS } from "./miniApps.js";
import { decodeImage } from "./images.js";

export const FREQUENCIES = /** @type {const} */ (["always", "15m", "daily", "never"]);
export const DEFAULT_FREQUENCY = "daily";
export const PHOTO_DAYS = 90;
export const QR_MINUTES = 5;
/** "Every time": the page asks again on every open; one check keeps the data readable at most this long. */
export const ALWAYS_MINUTES = 30;
/** "Every 15 min": the pass lasts 15 minutes and is extended while the app stays open (so it means 15 minutes away). */
export const IDLE_MINUTES = 15;
/** 2 = face match added (reference face from the first check); people who agreed to version 1 are asked again. */
export const CONSENT_VERSION = 2;
export const PHOTO_LIMITS = { photo: 450 * 1024, thumb: 24 * 1024 };
const TZ = "America/Edmonton";
const MIN = 60_000;

const invalid = (message) => new HttpsError("invalid-argument", message);

export function photoCheckApp(value) {
  if (typeof value !== "string" || !PHOTO_CHECK_APP_IDS.includes(value)) throw invalid("That mini app does not use photo check.");
  return value;
}
export const collectionOf = (appId) => MINI_APP_FEATURES[appId].photoCheck.collection;
export const frequencyOf = (state) => (FREQUENCIES.includes(state?.frequency) ? state.frequency : DEFAULT_FREQUENCY);
export function validFrequency(value) {
  if (!FREQUENCIES.includes(value)) throw invalid("Pick how often to check.");
  return value;
}

function wallClock(at) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at).map((p) => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
}
/** The next midnight in Edmonton after `at` (DST-safe). */
export function edmontonMidnightAfter(at) {
  const now = Math.floor(at.getTime() / 1000) * 1000;
  const wall = new Date(wallClock(new Date(now)));
  const target = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + 1);
  let guess = target - (wall.getTime() - now);
  guess = target - (wallClock(new Date(guess)) - guess);
  return new Date(guess);
}
/** How long a check passed at `at` keeps the data open. null = no check needed. */
export function passUntil(frequency, at) {
  if (frequency === "never") return null;
  if (frequency === "always") return new Date(at.getTime() + ALWAYS_MINUTES * MIN);
  if (frequency === "15m") return new Date(at.getTime() + IDLE_MINUTES * MIN);
  return edmontonMidnightAfter(at);
}
const millis = (value) => (value?.toMillis ? value.toMillis() : value instanceof Date ? value.getTime() : typeof value === "string" ? Date.parse(value) : NaN);

/** Whether a check is due. `opening` = the person just opened the mini app (an "Every time" pass is not reused then). */
export function statusOf(state, now, { opening = false } = {}) {
  const frequency = frequencyOf(state);
  const consented = Number.isFinite(millis(state?.consentAt)) && Number(state?.consentVersion ?? 1) >= CONSENT_VERSION;
  if (frequency === "never") return { due: false, consented, frequency, validUntil: null };
  const until = millis(state?.validUntil);
  const valid = Number.isFinite(until) && until > now.getTime();
  return { due: !valid || (opening && frequency === "always"), consented, frequency, validUntil: valid ? new Date(until).toISOString() : null };
}
/** Super admins don't have to set up Face ID: until they have a reference face, photo check doesn't stop them (firestore.rules match). */
export const faceExempt = (access, enrolled) => access?.type === "super_admin" && !enrolled;
/** Same test as firestore.rules photoCheckPassed(): the pass doc exists and is Never or still valid. */
export function passOpen(state, now) {
  if (!state) return false;
  if (state.never === true) return true;
  const until = millis(state.validUntil);
  return Number.isFinite(until) && until > now.getTime();
}
/** The fields of the pass doc that firestore.rules read, after a check or a frequency change. */
export function passFields(frequency, passedAt) {
  if (frequency === "never") return { frequency, never: true, validUntil: null };
  const until = Number.isFinite(millis(passedAt)) ? passUntil(frequency, new Date(millis(passedAt))) : null;
  return { frequency, never: false, validUntil: until };
}
/** "Every 15 min" while the app stays open: push the end out again, never past now + 15 minutes. */
export function touchedUntil(state, now) {
  if (frequencyOf(state) !== "15m" || state?.never === true) return null;
  const until = millis(state?.validUntil);
  if (!Number.isFinite(until) || until <= now.getTime()) return null;
  return new Date(now.getTime() + IDLE_MINUTES * MIN);
}

/** The photo (≤ 450 KB JPEG) and its thumbnail (≤ 24 KB JPEG), made by the page. */
export function validPhotos(value) {
  const photo = decodeImage(value?.photo, "photo", PHOTO_LIMITS.photo);
  const thumb = decodeImage(value?.thumb, "thumbnail", PHOTO_LIMITS.thumb);
  if (photo.type !== "image/jpeg" || thumb.type !== "image/jpeg") throw invalid("The photo must be a JPEG made by the app.");
  if (photo.buffer.length < 4 * 1024) throw invalid("That photo is empty. Try again.");
  return { photo: photo.buffer, thumbDataUrl: `data:image/jpeg;base64,${thumb.buffer.toString("base64")}` };
}
/** Browser location, or null when it was blocked or is not a real fix. */
export function validGeo(value) {
  if (!value || typeof value !== "object") return null;
  const { lat, lon, accuracy } = value;
  if (![lat, lon, accuracy].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || accuracy < 0 || accuracy > 100_000) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, accuracyM: Math.round(accuracy) };
}

/** The caller's IP (first X-Forwarded-For hop, else the socket). */
export function clientIp(raw) {
  const forwarded = String(raw?.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = forwarded || String(raw?.ip || "");
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : "";
}
/** Rough device line from the user agent: "iPhone · Safari · iOS 18.6". */
export function deviceOf(userAgent) {
  const ua = String(userAgent || "").slice(0, 400);
  const kind = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet") : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "Unknown";
  const browser = /EdgA?\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const ios = ua.match(/OS (\d+)[_.](\d+)/);
  const android = ua.match(/Android (\d+(?:\.\d+)?)/);
  const os = /iPhone|iPad/.test(ua) && ios ? `iOS ${ios[1]}.${ios[2]}` : android ? `Android ${android[1]}` : /Windows NT 10/.test(ua) ? "Windows 10/11" : /Mac OS X/.test(ua) ? "macOS" : "";
  return { kind, browser, os, mobile: /iPhone|Android.*Mobile/.test(ua) };
}
/** "Calgary, AB" style label from the free ipapi.is answer (no key, commercial use allowed on its anonymous tier). */
export function ipAreaFrom(answer) {
  const loc = answer?.location;
  if (!loc || typeof loc !== "object") return null;
  const region = typeof loc.state === "string" ? loc.state : "";
  const city = typeof loc.city === "string" ? loc.city : "";
  const country = typeof loc.country_code === "string" ? loc.country_code : typeof loc.country === "string" ? loc.country : "";
  const lat = Number(loc.latitude), lon = Number(loc.longitude);
  if (!city && !region && !country) return null;
  const short = { Alberta: "AB", "British Columbia": "BC", Saskatchewan: "SK", Manitoba: "MB", Ontario: "ON", Quebec: "QC" }[region] || region;
  return { label: [city, short || country].filter(Boolean).join(", "), city, region, country, lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null };
}
/** Single-use QR token: 24 random bytes, base64url. Only its SHA-256 is stored. */
export const QR_TOKEN = /^[A-Za-z0-9_-]{32}$/;
export function qrToken(value) {
  if (typeof value !== "string" || !QR_TOKEN.test(value)) throw invalid("That code is not valid. Scan the code on your computer again.");
  return value;
}
/** What is wrong with a token doc for this person, or "" when it can be used. */
export function qrProblem(token, uid, now) {
  if (!token) return "That code is not valid. Scan the code on your computer again.";
  if (token.uid !== uid) return "Sign in on your phone as the same person as on the computer.";
  if (token.status === "done") return "That code was already used.";
  if (millis(token.expiresAt) <= now.getTime()) return "That code expired. Make a new one on your computer.";
  return "";
}
/** Sortable log id: newest first when sorted ascending. */
export const logId = (at, suffix) => `${String(9_999_999_999_999 - at.getTime()).padStart(13, "0")}_${suffix}`;

// ── Face match ──
// The page turns the captured photo into a 128-number face descriptor (face-api.js FaceRecognitionNet, on the device).
// The first check stores it as the person's reference (server only, never sent back to browsers); later checks must be
// within FACE_MATCH_MAX (Euclidean distance) of it. A mismatch is logged with its photo and distance and opens nothing.
export const FACE_DIMS = 128;
/** face-api.js suggests 0.6. We use 0.45: in our test set the same person was 0.23–0.39 apart and different people 0.47 or more. */
export const FACE_MATCH_MAX = 0.45;
/** "Close but not sure": above FACE_MATCH_MAX and up to this distance lets the person in, flagged as "unsure" in the access log. Above it is a blocked mismatch. */
export const FACE_UNSURE_MAX = 0.55;
export const FACE_MISMATCH_MESSAGE = "Face doesn't match the one on file. This attempt was logged.";

export function validDescriptor(value) {
  if (!Array.isArray(value) || value.length !== FACE_DIMS || !value.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 2)) {
    throw invalid("Your face could not be read. Look straight at the camera and try again.");
  }
  if (Math.hypot(...value) < 0.1) throw invalid("Your face could not be read. Look straight at the camera and try again.");
  return value.map((n) => Math.round(n * 1e6) / 1e6);
}
export function faceDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < FACE_DIMS; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}
/** enrolled = no reference yet, this check becomes it; match / unsure / mismatch against the stored reference. */
export function faceVerdict(reference, descriptor) {
  if (!Array.isArray(reference) || reference.length !== FACE_DIMS) return { result: "enrolled", distance: null, threshold: FACE_MATCH_MAX };
  const distance = Math.round(faceDistance(reference, descriptor) * 1e4) / 1e4;
  const result = distance <= FACE_MATCH_MAX ? "match" : distance <= FACE_UNSURE_MAX ? "unsure" : "mismatch";
  return { result, distance, threshold: FACE_MATCH_MAX, ...(result === "unsure" ? { unsureMax: FACE_UNSURE_MAX } : {}) };
}
