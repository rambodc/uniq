import assert from "node:assert/strict";
import { test } from "node:test";
import { PHOTO_CHECK_APP_IDS } from "../miniApps.js";
import { CONSENT_VERSION, FACE_MATCH_MAX, FACE_UNSURE_MAX, clientIp, deviceOf, faceDistance, faceVerdict, validDescriptor, edmontonMidnightAfter, ipAreaFrom, logId, passFields, passOpen, passUntil, qrProblem, statusOf, touchedUntil, validGeo, validPhotos } from "../photo-check.js";

const at = (iso) => new Date(iso);
const ts = (iso) => ({ toMillis: () => Date.parse(iso) });

test("only Wells uses photo check for now", () => assert.deepEqual(PHOTO_CHECK_APP_IDS, ["wells"]));

test("once a day lasts until the next midnight in Edmonton, across DST", () => {
  const local = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
  for (const [from, day] of [["2026-12-10T22:30:00Z", "2026-12-11"], ["2026-12-11T05:00:00Z", "2026-12-11"], ["2026-03-08T12:00:00Z", "2026-03-09"], ["2026-11-01T12:00:00Z", "2026-11-02"]]) {
    const until = edmontonMidnightAfter(at(from));
    assert.equal(local(until), `${day}, 00:00`, from);
    assert.ok(until > at(from));
  }
  assert.equal(passUntil("15m", at("2026-12-10T10:00:00Z")).toISOString(), "2026-12-10T10:15:00.000Z");
  assert.equal(passUntil("always", at("2026-12-10T10:00:00Z")).toISOString(), "2026-12-10T10:30:00.000Z");
  assert.equal(passUntil("never", at("2026-12-10T10:00:00Z")), null);
});

test("a check is due until passed; never is never due; every time is due on each open", () => {
  const now = at("2026-12-10T18:00:00Z");
  assert.deepEqual(statusOf(null, now), { due: true, consented: false, frequency: "daily", validUntil: null });
  assert.equal(statusOf({ frequency: "never" }, now).due, false);
  const valid = { consentAt: ts("2026-12-01T00:00:00Z"), validUntil: ts("2026-12-10T18:10:00Z"), frequency: "daily" };
  assert.equal(statusOf(valid, now).due, false);
  assert.equal(statusOf({ ...valid, validUntil: ts("2026-12-10T17:59:59Z") }, now).due, true);
  assert.equal(statusOf({ ...valid, frequency: "always" }, now).due, false);
  assert.equal(statusOf({ ...valid, frequency: "always" }, now, { opening: true }).due, true);
});

test("changing the frequency re-times the pass from the last check", () => {
  assert.deepEqual(passFields("never", null), { frequency: "never", never: true, validUntil: null });
  assert.deepEqual(passFields("daily", null), { frequency: "daily", never: false, validUntil: null });
  assert.equal(passFields("15m", ts("2026-12-10T10:00:00Z")).validUntil.toISOString(), "2026-12-10T10:15:00.000Z");
});

test("every 15 min is extended only while still valid", () => {
  const now = at("2026-12-10T10:10:00Z");
  assert.equal(touchedUntil({ frequency: "15m", validUntil: ts("2026-12-10T10:12:00Z") }, now).toISOString(), "2026-12-10T10:25:00.000Z");
  assert.equal(touchedUntil({ frequency: "15m", validUntil: ts("2026-12-10T10:09:00Z") }, now), null);
  assert.equal(touchedUntil({ frequency: "daily", validUntil: ts("2026-12-10T23:00:00Z") }, now), null);
});

test("photos must be real JPEGs within limits; geo is optional and sane", () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000)]);
  const small = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
  assert.match(validPhotos({ photo: jpeg.toString("base64"), thumb: small.toString("base64") }).thumbDataUrl, /^data:image\/jpeg;base64,/);
  assert.throws(() => validPhotos({ photo: small.toString("base64"), thumb: small.toString("base64") }), /empty/);
  assert.throws(() => validPhotos({ photo: "nope", thumb: "nope" }));
  assert.deepEqual(validGeo({ lat: 51.0447331, lon: -114.0718831, accuracy: 12.4 }), { lat: 51.044733, lon: -114.071883, accuracyM: 12 });
  assert.equal(validGeo({ lat: 200, lon: 0, accuracy: 1 }), null);
  assert.equal(validGeo(null), null);
});

test("device, IP and network area are read from the request", () => {
  assert.deepEqual(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1"), { kind: "iPhone", browser: "Safari", os: "iOS 18.6", mobile: true });
  assert.equal(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36").browser, "Chrome");
  assert.equal(clientIp({ headers: { "x-forwarded-for": "142.165.88.20, 10.0.0.1" } }), "142.165.88.20");
  assert.equal(clientIp({ headers: {}, ip: "bad value" }), "");
  assert.equal(ipAreaFrom({ location: { city: "Calgary", state: "Alberta", country_code: "CA", latitude: 51.05, longitude: -114.07 } }).label, "Calgary, AB");
  assert.equal(ipAreaFrom({}), null);
});

test("a QR code works once, for the same person, for 5 minutes", () => {
  const now = at("2026-12-10T10:00:00Z");
  const token = { uid: "ann", status: "waiting", expiresAt: ts("2026-12-10T10:04:00Z") };
  assert.equal(qrProblem(token, "ann", now), "");
  assert.match(qrProblem(token, "bob", now), /same person/);
  assert.match(qrProblem({ ...token, status: "done" }, "ann", now), /already used/);
  assert.match(qrProblem({ ...token, expiresAt: ts("2026-12-10T09:59:00Z") }, "ann", now), /expired/);
  assert.match(qrProblem(undefined, "ann", now), /not valid/);
  assert.ok(logId(at("2026-12-10T10:00:00Z"), "a") < logId(at("2026-12-10T09:00:00Z"), "a"));
});

test("passOpen matches the rules: Never, or validUntil in the future; no doc is closed", () => {
  const now = at("2026-12-10T20:00:00Z");
  assert.equal(passOpen(null, now), false);
  assert.equal(passOpen({ never: true, validUntil: null }, now), true);
  assert.equal(passOpen({ never: false, validUntil: ts("2026-12-10T20:05:00Z") }, now), true);
  assert.equal(passOpen({ never: false, validUntil: ts("2026-12-10T19:59:00Z") }, now), false);
  assert.equal(passOpen({ consentAt: ts("2026-12-01T00:00:00Z") }, now), false);
});

test("face match: first check enrolls, close descriptors match, far ones are refused", () => {
  const base = Array.from({ length: 128 }, (_, i) => Math.sin(i) * 0.09);
  const near = base.map((v, i) => v + (i % 2 ? 0.02 : -0.02));
  const far = base.map((v, i) => v + (i % 2 ? 0.06 : -0.06));
  assert.deepEqual(faceVerdict(undefined, base), { result: "enrolled", distance: null, threshold: FACE_MATCH_MAX });
  assert.equal(faceVerdict(base, base).result, "match");
  assert.ok(faceDistance(base, near) < FACE_MATCH_MAX);
  assert.equal(faceVerdict(base, near).result, "match");
  assert.ok(faceDistance(base, far) > FACE_MATCH_MAX);
  const refused = faceVerdict(base, far);
  assert.equal(refused.result, "mismatch");
  assert.equal(typeof refused.distance, "number");
  assert.equal(faceVerdict([1, 2], base).result, "enrolled");
});

test("face descriptors must be 128 finite numbers", () => {
  const ok = Array.from({ length: 128 }, (_, i) => (i % 7) / 50 - 0.06);
  assert.equal(validDescriptor(ok).length, 128);
  assert.throws(() => validDescriptor(ok.slice(1)), /could not be read/);
  assert.throws(() => validDescriptor([...ok.slice(1), Number.NaN]), /could not be read/);
  assert.throws(() => validDescriptor([...ok.slice(1), "1"]), /could not be read/);
  assert.throws(() => validDescriptor(new Array(128).fill(0)), /could not be read/);
  assert.throws(() => validDescriptor(null), /could not be read/);
});

test("consent to an older version (before face match) is asked again", () => {
  const now = at("2026-12-10T18:00:00Z");
  assert.equal(statusOf({ consentAt: ts("2026-12-01T00:00:00Z") }, now).consented, false);
  assert.equal(statusOf({ consentAt: ts("2026-12-01T00:00:00Z"), consentVersion: 1 }, now).consented, false);
  assert.equal(statusOf({ consentAt: ts("2026-12-01T00:00:00Z"), consentVersion: CONSENT_VERSION }, now).consented, true);
});

test("face match zones: <= 0.45 match, up to 0.55 unsure (let in), above 0.55 mismatch", () => {
  assert.equal(FACE_MATCH_MAX, 0.45);
  assert.equal(FACE_UNSURE_MAX, 0.55);
  const base = new Array(128).fill(0.05);
  const at = (d) => { const v = [...base]; v[0] += d; return v; };
  assert.equal(faceVerdict(base, at(0.45)).result, "match");
  const unsure = faceVerdict(base, at(0.5));
  assert.equal(unsure.result, "unsure");
  assert.equal(unsure.distance, 0.5);
  assert.equal(unsure.unsureMax, FACE_UNSURE_MAX);
  assert.equal(faceVerdict(base, at(0.55)).result, "unsure");
  assert.equal(faceVerdict(base, at(0.5501)).result, "mismatch");
});

test("super admins without a reference face are exempt; staff and enrolled super admins are not", async () => {
  const { faceExempt } = await import("../photo-check.js");
  assert.equal(faceExempt({ type: "super_admin" }, false), true);
  assert.equal(faceExempt({ type: "super_admin" }, true), false);
  assert.equal(faceExempt({ type: "staff" }, false), false);
  const activity = await import("../activity.js");
  const merged = activity.mergeByAt([[{ at: "2026-12-03" }, { at: "2026-12-01" }], [{ at: "2026-12-02" }]], 2);
  assert.deepEqual(merged.map((r) => r.at), ["2026-12-03", "2026-12-02"]);
  const c = activity.activityCursorOf({ at: "2026-12-02T00:00:00.000Z", kind: "signin", id: "x", uid: "u" });
  assert.equal(activity.decodeCursor(c).at, "2026-12-02T00:00:00.000Z");
  assert.equal(activity.deviceOfHeaders({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1" }).kind, "iPhone");
});
