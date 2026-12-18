import { getAuth } from "firebase-admin/auth";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import "./core.js";
import { isAllowedPartnerOrigin, verifyPartnerEmbedToken } from "./partner-embed.js";

/** Shared HMAC-SHA256 secret for Vahid's app (uniqapp.web.app) silent SSO handoff. Never logged. */
export const partnerEmbedSecretVahid = defineSecret("PARTNER_EMBED_SECRET_VAHID");

function applyCors(req, res) {
  const origin = typeof req.headers?.origin === "string" ? req.headers.origin : "";
  res.set("Cache-Control", "no-store");
  res.set("Vary", "Origin");
  if (!origin) return true;
  if (!isAllowedPartnerOrigin(origin)) return false;
  res.set("Access-Control-Allow-Origin", origin);
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.set("Access-Control-Max-Age", "3600");
  return true;
}

export async function handlePartnerEmbedAuth(req, res, deps = {}) {
  const corsOk = applyCors(req, res);
  if (req.method === "OPTIONS") {
    res.status(corsOk ? 204 : 403).end();
    return;
  }
  if (!corsOk) {
    res.status(403).json({ error: "Origin is not allowed." });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed. Use POST." });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const token = body && typeof body === "object" ? body.token : undefined;

  const getSecret = deps.getSecret ?? (() => partnerEmbedSecretVahid.value() || globalThis.process?.env?.PARTNER_EMBED_SECRET_VAHID || "");
  const verified = verifyPartnerEmbedToken(token, getSecret(), deps.nowSec);
  if (!verified.ok) {
    res.status(verified.status).json({ error: verified.error });
    return;
  }

  const claims = {
    external: true,
    partner: verified.partner,
    allowedApps: [verified.app],
    ...(verified.email ? { email: verified.email } : {}),
    ...(verified.name ? { name: verified.name } : {}),
  };

  try {
    const mint = deps.createCustomToken ?? ((uid, c) => getAuth().createCustomToken(uid, c));
    const customToken = await mint(verified.firebaseUid, claims);
    res.status(200).json({
      customToken,
      app: verified.app,
      expiresAt: new Date(verified.exp * 1000).toISOString(),
    });
  } catch (error) {
    globalThis.console.error("partnerEmbedAuth mint failed", error instanceof Error ? error.message : error);
    res.status(500).json({ error: "Could not create session token." });
  }
}

export const partnerEmbedAuth = onRequest(
  { region: "us-central1", maxInstances: 4, secrets: [partnerEmbedSecretVahid] },
  (req, res) => handlePartnerEmbedAuth(req, res),
);
