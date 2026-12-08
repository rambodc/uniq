import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AER_LIMITS, allowedSources, chatTitle, docId, edmontonDay, limitReason, questionText, sameSecret, sortableId, sweepAction, webhookRequest, wellId } from "../aer.js";
import { buildAerReadyEmail, EMAIL_FROM } from "../mailer.js";
import { findWellRow, needsRequest, pageFor } from "../wells.js";

test("AER limits are 20 a day each, 150 a day in all, 2 in flight, 2,000 characters, files kept 90 days", () => {
  assert.equal(AER_LIMITS.perUserPerDay, 20);
  assert.equal(AER_LIMITS.globalPerDay, 150);
  assert.equal(AER_LIMITS.inFlightPerUser, 2);
  assert.equal(AER_LIMITS.maxChars, 2000);
  assert.equal(AER_LIMITS.fileDays, 90);
  assert.equal(limitReason({ dayCount: 19, globalCount: 149, inFlight: 1 }), null);
  assert.match(limitReason({ dayCount: 20 }), /20 questions today/);
  assert.match(limitReason({ globalCount: 150 }), /everyone/);
  assert.match(limitReason({ inFlight: 2 }), /2 questions being answered/);
});

test("questions are trimmed, required, and capped at 2,000 characters", () => {
  assert.equal(questionText("  How many wells?  "), "How many wells?");
  assert.throws(() => questionText("   "), /Type a question/);
  assert.throws(() => questionText(42), /Type a question/);
  assert.equal(questionText("x".repeat(2000)).length, 2000);
  assert.throws(() => questionText("x".repeat(2001)), /2000 characters/);
});

test("ids are validated and never the reserved _system doc", () => {
  assert.equal(docId("abc123def", "chat"), "abc123def");
  assert.throws(() => docId("_system", "chat"));
  assert.throws(() => docId("a/b/c/d/e", "chat"));
  assert.throws(() => docId("short", "chat"));
  assert.equal(wellId("2026-10-14_17-27-44_cwatuniqenergydotcom"), "2026-10-14_17-27-44_cwatuniqenergydotcom");
  assert.throws(() => wellId("../../users/x"));
  const a = sortableId(1000, "aaaa"); const b = sortableId(2000, "0000");
  assert.ok(a < b);
});

test("the answering run's sources come from the person's own mini apps", () => {
  assert.deepEqual(allowedSources(["aer"]), ["aer", "petrinex"]);
  assert.deepEqual(allowedSources(["aer", "wells", "inventoryBot"]), ["aer", "petrinex", "wells", "inventory"]);
});

test("chat titles are the first line, shortened", () => {
  assert.equal(chatTitle("Top producers near 13-16\nmore"), "Top producers near 13-16");
  assert.ok(chatTitle("y".repeat(120)).length <= 70);
});

test("the day resets at midnight Mountain time", () => {
  assert.equal(edmontonDay(new Date("2026-12-09T03:00:00Z")), "2026-12-08");
  assert.equal(edmontonDay(new Date("2026-12-09T08:00:00Z")), "2026-12-09");
});

test("the webhook carries ids only, with a bearer key and an HMAC signature", () => {
  const { body, headers } = webhookRequest({ jobId: "j1", uid: "u1", chatId: "c1", messageId: "j1", nonce: "n1" }, "key-1", 1_700_000_000_000);
  assert.deepEqual(JSON.parse(body), { jobId: "j1", uid: "u1", chatId: "c1", messageId: "j1", nonce: "n1" });
  assert.equal(headers.Authorization, "Bearer key-1");
  assert.equal(headers["X-AER-Timestamp"], "1700000000");
  assert.equal(headers["X-AER-Signature"], `sha256=${crypto.createHmac("sha256", "key-1").update(`1700000000.${body}`).digest("hex")}`);
  assert.doesNotMatch(body, /text|question/);
});

test("nonces compare in constant time and never match empty", () => {
  assert.equal(sameSecret("abc", "abc"), true);
  assert.equal(sameSecret("abc", "abd"), false);
  assert.equal(sameSecret("", ""), false);
  assert.equal(sameSecret(undefined, "abc"), false);
});

test("the lazy sweep re-sends stale queued jobs up to 3 times and fails work stuck for 30 minutes", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  assert.equal(sweepAction({ status: "queued", attempts: 1, createdAt: "2026-12-08T11:50:00Z", lastTriedAt: "2026-12-08T11:55:00Z" }, now), "resend");
  assert.equal(sweepAction({ status: "queued", attempts: 1, lastTriedAt: "2026-12-08T11:59:00Z" }, now), null);
  assert.equal(sweepAction({ status: "queued", attempts: 3, lastTriedAt: "2026-12-08T11:00:00Z" }, now), null);
  assert.equal(sweepAction({ status: "working", startedAt: "2026-12-08T11:20:00Z" }, now), "timeout");
  assert.equal(sweepAction({ status: "working", startedAt: "2026-12-08T11:45:00Z" }, now), null);
});

test("the answer-ready email is a link from the website sender and never the answer", () => {
  const message = buildAerReadyEmail({ to: "Ann@UniqEnergy.com", firstName: "Ann", chatId: "c1abc", status: "done" });
  assert.equal(message.from, EMAIL_FROM);
  assert.equal(message.from, "UniqEnergy Website <website@uniquem.ca>");
  assert.deepEqual(message.to, ["ann@uniqenergy.com"]);
  assert.equal(message.subject, "Your AER answer is ready");
  assert.match(message.text, /https:\/\/uniqenergy\.com\/aer\/c1abc/);
  assert.match(message.text, /does not include the question or the answer/);
  assert.throws(() => buildAerReadyEmail({ to: "nope", chatId: "c1" }));
});

test("every AER and Wells callable checks the mini app first", () => {
  for (const [file, app] of [["../aer-functions.js", "aer"], ["../wells-functions.js", "wells"]]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const calls = source.split("onCall(callable, async (request) => {").slice(1);
    assert.ok(calls.length > 0);
    for (const body of calls) assert.match(body.slice(0, 120), new RegExp(`requireMiniApp\\(request, "${app}"\\)`));
  }
});

test("AER and Wells copy no prices: the box strips money keys and the UI has no money helper", () => {
  const wellsUi = ["../../src/wells/data.ts", "../../src/wells/WellView.tsx", "../../src/wells/ReportPage.tsx", "../../src/wells/WellsList.tsx"].map((p) => readFileSync(new URL(p, import.meta.url), "utf8")).join("\n");
  assert.doesNotMatch(wellsUi, /money\(|currency|\$\{?\s*cost|usedCost|dailyTotalCost|priceEach/);
});

test("a detail request is queued once and not again for 10 minutes after it finished", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  assert.equal(needsRequest(null, now), true);
  assert.equal(needsRequest({ status: "pending" }, now), false);
  assert.equal(needsRequest({ status: "working" }, now), false);
  assert.equal(needsRequest({ status: "done", doneAt: "2026-12-08T11:55:00Z" }, now), false);
  assert.equal(needsRequest({ status: "done", doneAt: "2026-12-08T11:40:00Z" }, now), true);
  assert.equal(needsRequest({ status: "error", doneAt: "2026-12-08T11:59:00Z" }, now), true);
});

test("a well is found through the page bounds in meta/index", async () => {
  const bounds = [{ first: "2014-a", last: "2018-z" }, { first: "2019-a", last: "2026-z" }];
  assert.equal(pageFor(bounds, "2020-x"), 1);
  assert.equal(pageFor(bounds, "2013-x"), -1);
  const docs = { "wellsApp/main/meta/index": { bounds }, "wellsApp/main/index/001": { rows: [{ id: "2020-x", name: "North" }] } };
  const fake = { collection: (a) => ({ doc: (b) => ({ collection: (c) => ({ doc: (d) => ({ get: async () => ({ data: () => docs[`${a}/${b}/${c}/${d}`] }) }) }) }) }) };
  assert.deepEqual(await findWellRow("2020-x", fake), { id: "2020-x", name: "North" });
  assert.equal(await findWellRow("2020-y", fake), null);
  assert.equal(await findWellRow("2013-x", fake), null);
});
