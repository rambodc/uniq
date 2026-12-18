import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PARTNER_EMBED_APPS,
  isAllowedPartnerOrigin,
  sanitizePartnerUid,
  signPartnerEmbedToken,
  verifyPartnerEmbedToken,
} from "../partner-embed.js";
import { handlePartnerEmbedAuth } from "../partner-embed-functions.js";

const SECRET = "test-shared-secret-32-bytes-minimum-value";
const NOW = 1_800_000_000;

describe("partner-embed token signing & verification", () => {
  it("enables only uniq-wells and inventory by default", () => {
    assert.deepEqual([...PARTNER_EMBED_APPS], ["uniq-wells", "inventory"]);
  });

  it("accepts a valid token for uniq-wells and inventory", () => {
    for (const app of ["uniq-wells", "inventory"]) {
      const token = signPartnerEmbedToken(
        { partner: "vahid", uid: "user_42", app, exp: NOW + 300, email: "field@uniq.ca", name: "Field Eng" },
        SECRET,
      );
      const res = verifyPartnerEmbedToken(token, SECRET, NOW);
      assert.equal(res.ok, true);
      assert.equal(res.partner, "vahid");
      assert.equal(res.app, app);
      assert.equal(res.firebaseUid, "ext_vahid_user_42");
      assert.equal(res.email, "field@uniq.ca");
      assert.equal(res.name, "Field Eng");
    }
  });

  it("rejects tampered payload or wrong signature with 401", () => {
    const token = signPartnerEmbedToken(
      { partner: "vahid", uid: "u1", app: "uniq-wells", exp: NOW + 300 },
      SECRET,
    );
    const [payloadB64, sigB64] = token.split(".");
    const wrongSig = signPartnerEmbedToken(
      { partner: "vahid", uid: "u1", app: "uniq-wells", exp: NOW + 300 },
      "different-secret",
    );
    assert.equal(verifyPartnerEmbedToken(wrongSig, SECRET, NOW).status, 401);

    const tamperedPayload = Buffer.from(JSON.stringify({ partner: "vahid", uid: "admin", app: "uniq-wells", exp: NOW + 300 })).toString("base64url");
    assert.equal(verifyPartnerEmbedToken(`${tamperedPayload}.${sigB64}`, SECRET, NOW).status, 401);
    assert.equal(verifyPartnerEmbedToken(`${payloadB64}.AAAA`, SECRET, NOW).status, 401);
  });

  it("rejects expired tokens with 401 and overly-long expirations with 400", () => {
    const expired = signPartnerEmbedToken(
      { partner: "vahid", uid: "u1", app: "uniq-wells", exp: NOW - 1 },
      SECRET,
    );
    assert.equal(verifyPartnerEmbedToken(expired, SECRET, NOW).status, 401);

    const tooFar = signPartnerEmbedToken(
      { partner: "vahid", uid: "u1", app: "uniq-wells", exp: NOW + 601 },
      SECRET,
    );
    assert.equal(verifyPartnerEmbedToken(tooFar, SECRET, NOW).status, 400);
  });

  it("rejects disallowed mini apps with 403", () => {
    for (const app of ["well-planner", "users", "builder", "contact", "3d", "dashboard", "recap"]) {
      const token = signPartnerEmbedToken(
        { partner: "vahid", uid: "u1", app, exp: NOW + 300 },
        SECRET,
      );
      const res = verifyPartnerEmbedToken(token, SECRET, NOW);
      assert.equal(res.ok, false);
      assert.equal(res.status, 403);
    }
  });

  it("rejects unknown partner and invalid uid", () => {
    const badPartner = signPartnerEmbedToken(
      { partner: "unknown", uid: "u1", app: "uniq-wells", exp: NOW + 300 },
      SECRET,
    );
    assert.equal(verifyPartnerEmbedToken(badPartner, SECRET, NOW).status, 403);

    const emptyUid = signPartnerEmbedToken(
      { partner: "vahid", uid: "   ", app: "uniq-wells", exp: NOW + 300 },
      SECRET,
    );
    assert.equal(verifyPartnerEmbedToken(emptyUid, SECRET, NOW).status, 400);
    assert.equal(sanitizePartnerUid("abc/def?123"), "abc_def_123");
  });

  it("validates allowed CORS origins strictly", () => {
    assert.equal(isAllowedPartnerOrigin("https://uniqapp.web.app"), true);
    assert.equal(isAllowedPartnerOrigin("https://uniqapp.firebaseapp.com"), true);
    assert.equal(isAllowedPartnerOrigin("https://uniqenergy.com"), true);
    assert.equal(isAllowedPartnerOrigin("http://localhost:5173"), true);
    assert.equal(isAllowedPartnerOrigin("http://127.0.0.1:3000"), true);
    assert.equal(isAllowedPartnerOrigin("https://evil.example.com"), false);
    assert.equal(isAllowedPartnerOrigin("https://uniqapp.web.app.evil.com"), false);
    assert.equal(isAllowedPartnerOrigin("http://uniqapp.web.app"), false);
  });
});

function mockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    set(k, v) { headers[k] = v; return this; },
    status(c) { statusCode = c; return this; },
    json(b) { body = b; return this; },
    end() { return this; },
  };
}

describe("handlePartnerEmbedAuth HTTP handler", () => {
  it("handles CORS preflight and rejects disallowed origins", async () => {
    const okRes = mockRes();
    await handlePartnerEmbedAuth({ method: "OPTIONS", headers: { origin: "https://uniqapp.web.app" } }, okRes);
    assert.equal(okRes.statusCode, 204);
    assert.equal(okRes.headers["Access-Control-Allow-Origin"], "https://uniqapp.web.app");

    const badRes = mockRes();
    await handlePartnerEmbedAuth({ method: "OPTIONS", headers: { origin: "https://evil.com" } }, badRes);
    assert.equal(badRes.statusCode, 403);
  });

  it("mints a custom token with external claims on valid POST", async () => {
    const token = signPartnerEmbedToken(
      { partner: "vahid", uid: "v_99", app: "inventory", exp: NOW + 300, email: "ops@uniq.ca", name: "Ops User" },
      SECRET,
    );
    let capturedUid = "";
    let capturedClaims = null;
    const res = mockRes();
    await handlePartnerEmbedAuth(
      { method: "POST", headers: { origin: "https://uniqapp.web.app" }, body: { token } },
      res,
      {
        getSecret: () => SECRET,
        nowSec: NOW,
        createCustomToken: async (uid, claims) => {
          capturedUid = uid;
          capturedClaims = claims;
          return "mock-custom-token";
        },
      },
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.customToken, "mock-custom-token");
    assert.equal(res.body.app, "inventory");
    assert.equal(res.body.expiresAt, new Date((NOW + 300) * 1000).toISOString());
    assert.equal(capturedUid, "ext_vahid_v_99");
    assert.deepEqual(capturedClaims, {
      external: true,
      partner: "vahid",
      allowedApps: ["inventory"],
      email: "ops@uniq.ca",
      name: "Ops User",
    });
  });

  it("returns 405 on GET", async () => {
    const res = mockRes();
    await handlePartnerEmbedAuth({ method: "GET", headers: { origin: "https://uniqapp.web.app" } }, res);
    assert.equal(res.statusCode, 405);
  });
});
