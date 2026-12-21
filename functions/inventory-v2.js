// Inventory Bot v2 callables (rebuilt Dec 14, 2026). Data lives in inventoryBot/v2 (tickets, stock, products, pulls, runs, views),
// written by the box collector (inventory-bot/v2/v2_sync.mjs). Wells are never copied: a ticket only keeps wellId, and names come
// from the published wells list wellsApp/main/index (read here, never written). No prices anywhere.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { db, callable, requireMiniApp, requireMiniAppOrExternalRead, text } from "./core.js";

const v2 = () => db.collection("inventoryBot").doc("v2");
const clip = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const isTest = (name) => /test/i.test(String(name || ""));

let wellCache = null; // { key, map }
/** The main wells list (8 small pages), cached per instance until wellsApp/main/meta/index changes. */
export async function wellIndex(database = db) {
  const meta = (await database.doc("wellsApp/main/meta/index").get()).data() || {};
  const key = String(meta.version || meta.builtAt || "");
  if (wellCache && wellCache.key === key && key) return wellCache.map;
  const pages = await database.collection("wellsApp").doc("main").collection("index").get();
  const map = new Map();
  for (const page of pages.docs.sort((a, b) => a.id.localeCompare(b.id))) for (const w of page.data().rows || []) {
    if (!w?.id || isTest(w.name) || String(w.status || "").startsWith("removed")) continue;
    map.set(w.id, { id: w.id, name: String(w.name || "").replace(/\s+/g, " ").trim(), uwi: w.lsd || "", operator: w.operator || "", status: w.status || "", lastReport: w.lastReport || "", rig: w.rig || "" });
  }
  wellCache = { key, map };
  return map;
}

/** Search the main wells by every word of the query (name, UWI, operator). Active and recently reported wells first. */
export function searchWells(map, query, limit = 12) {
  const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const w of map.values()) {
    const hay = (w.name + " " + w.uwi + " " + w.operator).toLowerCase();
    if (words.every((word) => hay.includes(word))) hits.push(w);
  }
  const rank = (w) => (String(w.status).startsWith("active") ? "1" : "0") + (w.lastReport || "");
  return hits.sort((a, b) => rank(b).localeCompare(rank(a))).slice(0, limit);
}

export const inventoryBotTickets = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  await requireMiniAppOrExternalRead(request, "inventoryBot", "inventory");
  const meta = (await v2().collection("views").doc("ticketsMeta").get()).data();
  if (!meta) return { rows: [], counts: { all: 0, linked: 0, unmatched: 0, nowell: 0 }, updatedAt: "", wells: {} };
  const parts = await Promise.all(Array.from({ length: meta.parts || 1 }, (_, i) => v2().collection("views").doc("tickets_" + i).get()));
  const rows = parts.flatMap((p) => p.data()?.rows || []);
  const map = await wellIndex();
  const wells = {};
  for (const r of rows) if (r.wellId && !wells[r.wellId]) { const w = map.get(r.wellId); wells[r.wellId] = w ? { name: w.name, uwi: w.uwi } : { name: "Well not in the list", uwi: "" }; }
  return { rows, counts: meta.counts, updatedAt: meta.updatedAt || "", wells };
});

export const inventoryBotTicket = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  await requireMiniAppOrExternalRead(request, "inventoryBot", "inventory");
  const id = text(request.data?.id, "ticket", 120);
  const snap = await v2().collection("tickets").doc(id).get();
  if (!snap.exists) throw new HttpsError("not-found", "That ticket was not found.");
  const t = snap.data();
  const map = await wellIndex();
  const view = (wid) => map.get(wid) || null;
  return {
    ticket: { id, ...t, matchedAt: t.matchedAt || null },
    well: t.wellId ? view(t.wellId) || { id: t.wellId, name: "Well not in the list", uwi: "", operator: "", status: "", lastReport: "" } : null,
    candidates: (t.candidates || []).map(view).filter(Boolean),
    cited: (t.citedWellIds || []).filter((w) => w !== t.wellId).map(view).filter(Boolean),
    previous: (t.excludedWellIds || []).map(view).filter(Boolean),
  };
});

export const inventoryBotSearchWells = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  await requireMiniAppOrExternalRead(request, "inventoryBot", "inventory");
  const query = clip(request.data?.query, 80);
  return { wells: searchWells(await wellIndex(), query) };
});

/** Change, link or remove a ticket's well. wellId null = "Not this well" (removes the link, marks it unmatched, keeps the note). */
export const inventoryBotSetTicketWell = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  const access = await requireMiniApp(request, "inventoryBot");
  const id = text(request.data?.id, "ticket", 120);
  const wellId = request.data?.wellId == null || request.data?.wellId === "" ? null : text(request.data.wellId, "well", 200);
  const note = clip(request.data?.note, 500);
  if (!wellId && !note) throw new HttpsError("invalid-argument", "Add a note so the next person knows why.");
  const map = await wellIndex();
  if (wellId && !map.has(wellId)) throw new HttpsError("invalid-argument", "That well is not in the main wells list.");
  const by = { uid: access.uid, name: [access.profile?.firstName, access.profile?.lastName].filter(Boolean).join(" ") || access.email };
  const at = new Date().toISOString();
  const ref = v2().collection("tickets").doc(id);
  const metaRef = v2().collection("views").doc("ticketsMeta");
  return db.runTransaction(async (tx) => {
    const [snap, metaSnap] = await Promise.all([tx.get(ref), tx.get(metaRef)]);
    if (!snap.exists) throw new HttpsError("not-found", "That ticket was not found.");
    const meta = metaSnap.data() || { parts: 1 };
    const partRefs = Array.from({ length: meta.parts || 1 }, (_, i) => v2().collection("views").doc("tickets_" + i));
    const partSnaps = await Promise.all(partRefs.map((p) => tx.get(p)));
    const t = snap.data();
    const from = t.wellId || null;
    if (from === wellId) return { ok: true, unchanged: true };
    const state = wellId ? "linked" : "unmatched";
    const excluded = new Set(t.excludedWellIds || []); if (!wellId && from) excluded.add(from); if (wellId) excluded.delete(wellId);
    const action = !wellId ? "remove" : from ? "change" : "link";
    const patch = { wellId, matchState: state, matchMethod: "manual", matchedBy: by, matchedAt: at, notes: note || t.notes || "",
      reason: wellId ? "" : "removed", excludedWellIds: [...excluded], history: FieldValue.arrayUnion({ at, by, action, from, to: wellId, note }) };
    tx.update(ref, patch);
    const counts = { ...(meta.counts || {}) };
    partSnaps.forEach((p, i) => {
      const rows = p.data()?.rows || [];
      const k = rows.findIndex((r) => r.id === id);
      if (k < 0) return;
      const old = rows[k];
      if (old.state !== state) { counts[old.state] = Math.max(0, (counts[old.state] || 0) - 1); counts[state] = (counts[state] || 0) + 1; }
      rows[k] = { ...old, state, wellId, method: "manual", by: by.name, reason: wellId ? "" : "removed" };
      tx.update(partRefs[i], { rows });
    });
    tx.set(metaRef, { counts, version: Date.now(), updatedAt: at }, { merge: true });
    return { ok: true, state, wellId, by: by.name, at };
  });
});

/** Product pictures (Dec 16, 2026): any user with Inventory can choose the picture (package and colour) a product shows.
 *  One doc per picture key in inventoryBot/v2/productPhotos/{key}: { key, picture, whole, updatedAt, updatedBy }.
 *  whole = true when the user picked a different package type on purpose: that picture is then used for every pack of the product. picture null resets to the automatic picture.
 *  Only adds this new collection; inventoryBot/main and the published views are never touched. */
export const PRODUCT_PICTURES = ["pail-white", "pail-blue", "pail-black", "pail-yellow", "pail-red", "drum-blue", "drum-black", "drum-green", "drum-red",
  "tote-white", "tote-blue", "tote-black", "sack-yellow", "sack-white", "sack-kraft", "sack-green", "sack-red", "polysack-white", "polysack-blue",
  "bulk-white", "bulk-tan", "jugcase-kraft", "jugcase-white",
  "pail-green", "pail-orange", "pail-lightbrown", "drum-white", "drum-yellow", "drum-orange", "drum-lightbrown",
  "tote-red", "tote-green", "tote-yellow", "tote-orange", "tote-lightbrown", "sack-blue", "sack-black", "sack-orange"];
export const inventoryBotSetProductPhoto = onCall({ ...callable, timeoutSeconds: 30 }, async (request) => {
  const access = await requireMiniApp(request, "inventoryBot");
  const key = typeof request.data?.key === "string" ? request.data.key.trim() : "";
  if (!/^[a-z0-9][a-z0-9_-]{0,199}$/i.test(key)) throw new HttpsError("invalid-argument", "That product could not be identified.");
  const picture = request.data?.picture == null || request.data.picture === "" ? null : String(request.data.picture);
  if (picture !== null && !PRODUCT_PICTURES.includes(picture)) throw new HttpsError("invalid-argument", "That picture is not one of the product pictures.");
  const by = { uid: access.uid, name: [access.profile?.firstName, access.profile?.lastName].filter(Boolean).join(" ") || access.email || "" };
  const at = new Date().toISOString();
  const ref = v2().collection("productPhotos").doc(key);
  if (picture === null) { await ref.delete(); return { ok: true, choice: null }; }
  const choice = { key, picture, whole: request.data?.whole === true, updatedAt: at, updatedBy: by };
  await ref.set(choice);
  return { ok: true, choice };
});
