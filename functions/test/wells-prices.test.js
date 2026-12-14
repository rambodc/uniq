import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { resolveAccess } from "../core.js";
import { requireShowPricing, wellPrices, wellPricing } from "../wells.js";

const products = [
  { name: "Barite", unit: "25 kg", price: 20.456 },
  { name: "Activator", unit: "1000 L", price: 1800, ticket: "T-1", cost: 5 },
  { name: "Activator", unit: "20 L", price: 40 },
  { name: "No price", unit: "1 kg", price: 0 },
  { name: "", unit: "1 kg", price: 9 },
  { name: "Text price", unit: "1 kg", price: "n/a" },
];
const fakeDb = (docs) => ({ collection: () => ({ doc: () => ({ collection: () => ({ get: async () => ({ docs: docs.map((d) => ({ data: () => d })) }) }) }) }) });
const userDb = (record) => ({ collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => record }) }) }) });
const request = { auth: { uid: "u1", token: { email: "ann@uniqenergy.com", email_verified: true } } };
const record = { email: "ann@uniqenergy.com", firstName: "Ann", lastName: "Nguyen", type: "staff", miniApps: ["wells"] };

test("wellPrices returns only name, unit and price, rounded to cents and sorted, for products with a price", async () => {
  assert.deepEqual(await wellPrices(fakeDb(products)), [
    { name: "Activator", unit: "1000 L", price: 1800 },
    { name: "Activator", unit: "20 L", price: 40 },
    { name: "Barite", unit: "25 kg", price: 20.46 },
  ]);
});

test("Show pricing gate: off by default, on only when users/{uid}.wellsPricing is true", async () => {
  const gate = (access) => requireShowPricing(access, (message) => Object.assign(new Error(message), { code: "permission-denied" }));
  assert.throws(() => gate(null), { code: "permission-denied" });
  assert.throws(() => gate({ showPricing: false }), { code: "permission-denied" });
  assert.equal((await resolveAccess(request, userDb(record))).showPricing, false);
  assert.equal((await resolveAccess(request, userDb({ ...record, wellsPricing: "yes" }))).showPricing, false);
  const on = await resolveAccess(request, userDb({ ...record, wellsPricing: true }));
  assert.equal(on.showPricing, true);
  assert.equal(gate(on), on);
});

test("getWellPrices checks the mini app and photo check first, then Show pricing, before reading any price", () => {
  const source = readFileSync(new URL("../wells-functions.js", import.meta.url), "utf8");
  const body = source.split("export const getWellPrices = onCall(callable, async (request) => {")[1];
  assert.ok(body);
  const order = [body.indexOf('requireCheckedMiniApp(request, "wells")'), body.indexOf("requireShowPricing(access"), body.indexOf("wellPrices(db)")];
  assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], "guard, then pricing gate, then the read");
  assert.doesNotMatch(source.split("getWellPrices")[1], /minInstances/);
});

test("wellPricing reads wellsApp/main/wells/{id}/pricing/data .json and returns null when there is none or it is broken", async () => {
  const db = (doc) => ({ collection: () => ({ doc: () => ({ collection: () => ({ doc: () => ({ collection: (name) => { assert.equal(name, "pricing"); return { doc: () => ({ get: async () => doc }) }; } }) }) }) }) });
  assert.equal(await wellPricing(db({ exists: false }), "w1"), null);
  assert.equal(await wellPricing(db({ exists: true, data: () => ({ json: "{bad" }) }), "w1"), null);
  const got = await wellPricing(db({ exists: true, data: () => ({ json: JSON.stringify({ pricelist: "Cenovus_Lloydminster", products: { "Barite|40 kg": { name: "Barite", unit: "40 kg", price: 21.5 } } }), builtAt: "2026-12-14T16:30:00.000Z" }) }), "w1");
  assert.equal(got.pricelist, "Cenovus_Lloydminster");
  assert.equal(got.products["Barite|40 kg"].price, 21.5);
  assert.equal(got.builtAt, "2026-12-14T16:30:00.000Z");
});

test("getWellPricing checks the mini app and photo check, then Show pricing, then the well id, before reading any price", () => {
  const source = readFileSync(new URL("../wells-functions.js", import.meta.url), "utf8");
  const body = source.split("export const getWellPricing = onCall(callable, async (request) => {")[1];
  assert.ok(body);
  const order = [body.indexOf('requireCheckedMiniApp(request, "wells")'), body.indexOf("requireShowPricing(access"), body.indexOf("validWellId("), body.indexOf("wellPricing(db, id)")];
  assert.ok(order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3]);
  assert.doesNotMatch(body.split("});")[0], /minInstances/);
});
