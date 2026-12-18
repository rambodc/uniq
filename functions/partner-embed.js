import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Central allowlist of mini apps enabled for external partner embeds.
 * To enable another mini app later: add its partner ID here and in PARTNER_EMBED_APP_MAP,
 * plus add its read-only rule branch in firestore.rules.
 */
export const PARTNER_EMBED_APPS = /** @type {const} */ (["uniq-wells", "inventory"]);

/** Maps each partner embed app ID to its internal mini-app ID, route, and display name. */
export const PARTNER_EMBED_APP_MAP = Object.freeze({
  "uniq-wells": Object.freeze({ miniAppId: "wells", route: "/wells", label: "Uniq Wells" }),
  inventory: Object.freeze({ miniAppId: "inventoryBot", route: "/inventory-bot/usage", label: "Inventory" }),
});

export const PARTNER_EMBED_PARTNERS = Object.freeze(["vahid"]);
/** Maximum allowed token lifetime in the future (10 minutes; partners should issue 5-minute tokens). */
export const MAX_TOKEN_FUTURE_SEC = 600;

export const ALLOWED_PARTNER_ORIGINS = Object.freeze([
  "https://uniqapp.web.app",
  "https://uniqapp.firebaseapp.com",
  "https://uniqenergy.com",
]);

const LOCALHOST_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export function isAllowedPartnerOrigin(origin) {
  if (typeof origin !== "string" || !origin) return false;
  return ALLOWED_PARTNER_ORIGINS.includes(origin) || LOCALHOST_ORIGIN_RE.test(origin);
}

export function isPartnerEmbedApp(app) {
  return typeof app === "string" && PARTNER_EMBED_APPS.includes(app);
}

export function sanitizePartnerUid(uid) {
  if (typeof uid !== "string") return "";
  const trimmed = uid.trim();
  if (!trimmed) return "";
  const safe = trimmed.replace(/[^A-Za-z0-9_.:@-]/g, "_").slice(0, 96);
  return safe && /[A-Za-z0-9]/.test(safe) ? safe : "";
}

function toBase64Url(buf) {
  return Buffer.from(buf).toString("base64url");
}

/** Signs a partner handoff payload as `<base64url(payloadJson)>.<base64url(hmacSha256)>`. */
export function signPartnerEmbedToken(payload, secret) {
  if (typeof secret !== "string" || !secret) throw new Error("Missing partner embed secret.");
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const sigB64 = createHmac("sha256", secret).update(payloadB64, "utf8").digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

/**
 * Verifies a signed partner handoff token.
 * Returns { ok: true, partner, uid, safeUid, firebaseUid, app, exp, email?, name? }
 * or { ok: false, status, error }.
 */
export function verifyPartnerEmbedToken(token, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof secret !== "string" || !secret) {
    return { ok: false, status: 500, error: "Partner embed authentication is not configured." };
  }
  if (typeof token !== "string" || !token.trim()) {
    return { ok: false, status: 400, error: "Missing handoff token." };
  }
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1] || !BASE64URL_RE.test(parts[0]) || !BASE64URL_RE.test(parts[1])) {
    return { ok: false, status: 400, error: "Malformed handoff token format." };
  }
  const [payloadB64, sigB64] = parts;

  const expectedSig = createHmac("sha256", secret).update(payloadB64, "utf8").digest();
  let actualSig;
  try {
    actualSig = Buffer.from(sigB64, "base64url");
  } catch {
    return { ok: false, status: 401, error: "Invalid token signature." };
  }
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    return { ok: false, status: 401, error: "Invalid token signature." };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { ok: false, status: 400, error: "Malformed token payload." };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, status: 400, error: "Malformed token payload." };
  }

  if (payload.partner !== "vahid") {
    return { ok: false, status: 403, error: "Partner is not authorized." };
  }

  const safeUid = sanitizePartnerUid(payload.uid);
  if (!safeUid) {
    return { ok: false, status: 400, error: "Missing or invalid uid." };
  }

  if (typeof payload.app !== "string" || !payload.app.trim()) {
    return { ok: false, status: 400, error: "Missing mini app id." };
  }
  const app = payload.app.trim();
  if (!isPartnerEmbedApp(app)) {
    return { ok: false, status: 403, error: `Mini app "${app}" is not enabled for partner embed.` };
  }

  if (!Number.isInteger(payload.exp)) {
    return { ok: false, status: 400, error: "Missing or invalid token expiration (exp)." };
  }
  if (payload.exp <= nowSec) {
    return { ok: false, status: 401, error: "Handoff token has expired." };
  }
  if (payload.exp > nowSec + MAX_TOKEN_FUTURE_SEC) {
    return { ok: false, status: 400, error: "Token expiration is too far in the future (max 10 minutes)." };
  }

  const email = typeof payload.email === "string" && payload.email.trim() ? payload.email.trim().slice(0, 200) : undefined;
  const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim().slice(0, 120) : undefined;

  return {
    ok: true,
    partner: payload.partner,
    uid: payload.uid.trim(),
    safeUid,
    firebaseUid: `ext_${payload.partner}_${safeUid}`,
    app,
    exp: payload.exp,
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
  };
}
