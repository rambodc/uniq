// Well Planner program review (wellPlanner/main/programs/{licence}). The program holds only Well Planner's own data: status, the
// chosen mud system and its approval, page values, proposals with their state, program prices and overrides, chat and the change log.
// Licence facts, UniqEnergy wells, AGS formation tops and mud system templates are read live by ID on every call.
// Grok is called here (xAI, server-side). Its text goes into a customer document, so the prompt keeps it free of sources and of Grok.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { callable, db, requireMiniApp } from "./core.js";
import { FIELDS, TEMPLATE_1, changedCustomPages, cleanLayout, cleanValue, pageTitleOf, productKey, visiblePages } from "./wellplanner.js";
import { programImages } from "./wellplanner-report.js";
import { bq, cached, licenceFacts, licenceId, mudSystems, nearbyWells, programs, templates, who } from "./wellplanner-functions.js";

const APP = "wellPlanner";
const XAI_API_KEY = defineSecret("XAI_API_KEY");
const CHAT_URL = "https://api.x.ai/v1/chat/completions";
const MODEL = "grok-4.3";
const PAGES = TEMPLATE_1.pages.map((p) => p.n);
const nowIso = () => new Date().toISOString();
const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const LOG_CAP = 400, CHAT_CAP = 40, PROPOSAL_CAP = 400;
const clip = (s, n) => String(s ?? "").slice(0, n);
const json = (v) => JSON.parse(JSON.stringify(v ?? null));

// ---------- reads ----------
/** AGS formation tops within 5 km (average TVD per formation), read live. */
export const formationTops = (lat, lon) => cached("tops" + lat.toFixed(3) + lon.toFixed(3), 30 * 60_000, async () => {
  try {
    const rows = await bq("SELECT formation_zone AS name, AVG(tvd_m) AS tvd, COUNT(*) AS n FROM ags.gfa_v4_picks WHERE tvd_m IS NOT NULL AND ST_DWITHIN(location, ST_GEOGPOINT(@lon, @lat), 5000) GROUP BY name ORDER BY tvd LIMIT 40", { lat: Number(lat), lon: Number(lon) });
    return rows.map((r) => ({ name: r.name, tvd: Math.round(r.tvd), n: r.n }));
  } catch (e) { console.warn("wellplanner tops", String(e?.message || e).slice(0, 200)); return []; }
});
async function allMudSystems() {
  const snap = await mudSystems().get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
const stripMud = (m, showPricing) => ({ id: m.id, name: m.name, type: m.type, description: m.description || "", example: m.example === true, intervals: m.intervals || [], products: (m.products || []).map((p) => (showPricing ? { name: p.name, unit: p.unit, use: p.use, qty: p.qty || {}, price: p.price ?? null } : { name: p.name, unit: p.unit, use: p.use, qty: p.qty || {} })) });
/** The program as the browser sees it: prices only with Show pricing on. */
export function programView(p, showPricing) {
  const out = { licence: p.licence, templateId: p.templateId, status: p.status, rev: p.rev || 0, createdAt: p.createdAt, createdBy: p.createdBy || null, updatedAt: p.updatedAt, updatedBy: p.updatedBy || null,
    mudSystem: p.mudSystem || null, mudProposal: p.mudProposal || null, declined: p.declined || [], values: p.values || {}, review: p.review || { step: 0, pages: {} },
    proposals: p.proposals || [], chat: p.chat || [], changeLog: (p.changeLog || []).slice(-150), readyAt: p.readyAt || null, readyBy: p.readyBy || null, revisions: p.revisions || [], layout: p.layout ? cleanLayout(p.layout) : null };
  if (showPricing) { out.prices = p.prices || {}; out.priceOverrides = p.priceOverrides || {}; }
  return out;
}
async function loadProgram(licence) {
  const snap = await programs().doc(licence).get();
  if (!snap.exists) throw new HttpsError("not-found", "There is no draft for this licence yet.");
  return snap.data();
}
async function context(licence) {
  const facts = await licenceFacts(licence);
  if (!facts) throw new HttpsError("not-found", "That licence was not found in the AER data.");
  const [nearby, tops, muds] = await Promise.all([facts.lat != null ? nearbyWells(facts.lat, facts.lon) : [], facts.lat != null ? formationTops(facts.lat, facts.lon) : [], allMudSystems()]);
  return { facts, nearby, tops, muds };
}

export const wpProgram = onCall({ ...callable, timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const [p, ctx] = await Promise.all([loadProgram(licence), context(licence)]);
  return { program: programView(p, access.showPricing), licence: ctx.facts, nearby: ctx.nearby, tops: ctx.tops, mudSystems: ctx.muds.map((m) => stripMud(m, access.showPricing)), images: programImages(ctx.facts, p.values), showPricing: !!access.showPricing };
});

// ---------- writes ----------
function logEntry(by, type, note, extra = {}) { return { at: nowIso(), by: by.uid, name: by.name, type, note: clip(note, 300), ...extra }; }
const pushCap = (arr, items, cap) => [...(arr || []), ...items].slice(-cap);
/** Any edit to a Ready program puts it back to Draft as the next revision. */
function reopenIfReady(p, by, out) {
  if (p.status !== "ready") return;
  out.status = "draft"; out.rev = (p.rev || 0) + 1;
  out.changeLog = pushCap(out.changeLog ?? p.changeLog, [logEntry(by, "status", "Back to Draft as Rev " + out.rev)], LOG_CAP);
}
function reopenPages(review, pages, why) {
  const next = { step: review?.step ?? 0, pages: { ...(review?.pages || {}) } };
  for (const n of pages) if (next.pages[n]?.state === "approved") next.pages[n] = { ...next.pages[n], state: "open", reopened: why };
  return next;
}
async function mutate(licence, access, fn) {
  const by = who(access);
  const ref = programs().doc(licence);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "There is no draft for this licence yet.");
    const p = snap.data();
    const patch = await fn(p, by, tx);
    if (!patch) return programView(p, access.showPricing);
    const next = { ...p, ...patch, updatedAt: nowIso(), updatedBy: by };
    tx.set(ref, json(next));
    return programView(next, access.showPricing);
  });
}
function pricesFrom(mud, before = {}, overrides = {}) {
  const out = { ...before };
  for (const pr of mud?.products || []) { const k = productKey(pr); if (typeof pr.price === "number" && !overrides[k]) out[k] = pr.price; }
  return out;
}
const pendingOn = (p, n) => (p.proposals || []).filter((x) => x.page === n && x.state === "pending").length;

export const wpProgramAct = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const action = String(request.data?.action || "");
  const d = request.data || {};

  if (action === "start") {
    const facts = await licenceFacts(licence);
    if (!facts) throw new HttpsError("not-found", "That licence was not found in the AER data.");
    const tplId = String(d.templateId || "t1");
    if (!(await templates().doc(tplId).get()).exists) throw new HttpsError("not-found", "That template was not found.");
    const by = who(access), ref = programs().doc(licence);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) return programView(snap.data(), access.showPricing);
      const at = nowIso();
      const p = { licence, templateId: tplId, status: "draft", rev: 0, createdAt: at, createdBy: by, updatedAt: at, updatedBy: by, mudSystem: null, mudProposal: null, declined: [], prices: {}, priceOverrides: {}, values: {}, review: { step: 0, pages: {} }, proposals: [], chat: [], changeLog: [logEntry(by, "start", "Draft started")] };
      tx.set(ref, json(p));
      return programView(p, access.showPricing);
    });
  }

  if (action === "pickMud") {
    const id = String(d.id || "");
    const mud = await mudSystems().doc(id).get();
    if (!mud.exists) throw new HttpsError("not-found", "That mud system template was not found.");
    return mutate(licence, access, (p, by) => {
      const reason = clip(d.reason || (p.mudProposal?.id === id ? p.mudProposal.reason : ""), 800);
      const out = { mudSystem: { id, name: mud.get("name"), reason, by: p.mudProposal?.id === id ? "proposal" : "staff", state: "pending", pickedAt: nowIso(), pickedBy: by }, changeLog: pushCap(p.changeLog, [logEntry(by, "mud", "Picked " + mud.get("name"))], LOG_CAP) };
      reopenIfReady(p, by, out);
      return out;
    });
  }

  if (action === "answerMud") {
    const yes = d.answer === "yes";
    return mutate(licence, access, async (p, by, tx) => {
      if (!p.mudSystem || p.mudSystem.state !== "pending") throw new HttpsError("failed-precondition", "There is no mud system waiting for an answer.");
      const name = p.mudSystem.name;
      if (!yes) {
        // No goes back to the pick step; on a switch the approved system stays.
        return { mudSystem: p.mudSystemApproved || null, declined: [...new Set([...(p.declined || []), p.mudSystem.id])], mudProposal: null, changeLog: pushCap(p.changeLog, [logEntry(by, "mud", "Said No to " + name)], LOG_CAP) };
      }
      const mud = await tx.get(mudSystems().doc(p.mudSystem.id));
      if (!mud.exists) throw new HttpsError("not-found", "That mud system template was removed.");
      const approved = { ...p.mudSystem, name: mud.get("name"), state: "approved", approvedAt: nowIso(), approvedBy: by, version: mud.get("version") || 1 };
      const switched = !!p.mudSystemApproved && p.mudSystemApproved.id !== approved.id;
      const out = { mudSystem: approved, mudSystemApproved: approved, mudProposal: null, prices: pricesFrom(mud.data(), switched ? {} : p.prices, p.priceOverrides || {}),
        review: switched ? reopenPages(p.review, [1, 6, 7, 8, 9, 10, 11], "mud") : { ...(p.review || { pages: {} }), step: Math.max(1, p.review?.step || 0) },
        changeLog: pushCap(p.changeLog, [logEntry(by, "mud", (switched ? "Switched to " : "Approved ") + approved.name)], LOG_CAP) };
      if (switched) { out.review.pages = Object.fromEntries(Object.entries(out.review.pages).map(([k, v]) => [k, [6, 9].includes(Number(k)) ? { ...v, prepared: false } : v])); }
      reopenIfReady(p, by, out);
      return out;
    });
  }

  if (action === "cancelSwitch") {
    return mutate(licence, access, (p, by) => (p.mudSystem?.state === "pending" && p.mudSystemApproved ? { mudSystem: p.mudSystemApproved, changeLog: pushCap(p.changeLog, [logEntry(by, "mud", "Kept " + p.mudSystemApproved.name)], LOG_CAP) } : null));
  }

  if (action === "resolve") {
    const decision = ["accept", "edit", "reject"].includes(d.decision) ? d.decision : null;
    if (!decision) throw new HttpsError("invalid-argument", "Choose accept, edit or reject.");
    return mutate(licence, access, (p, by) => {
      const proposals = [...(p.proposals || [])];
      const i = proposals.findIndex((x) => x.id === d.id);
      if (i < 0) throw new HttpsError("not-found", "That proposal was not found.");
      const pr = proposals[i];
      if (pr.state !== "pending") return null;
      let value = null;
      if (decision === "edit") { const c = cleanValue(pr.field, d.value); if (!c.ok) throw new HttpsError("invalid-argument", c.error); value = c.value; }
      if (decision === "accept") value = pr.proposed;
      proposals[i] = { ...pr, state: decision === "accept" ? "accepted" : decision === "edit" ? "edited" : "rejected", final: value, at: nowIso(), by: by.name };
      const out = { proposals, changeLog: pushCap(p.changeLog, [logEntry(by, "proposal", (decision === "accept" ? "Accepted" : decision === "edit" ? "Edited" : "Rejected") + " " + (FIELDS[pr.field]?.label || pr.field) + " (page " + pr.page + ")", { field: pr.field, page: pr.page })], LOG_CAP) };
      if (value !== null) out.values = { ...(p.values || {}), [pr.field]: value };
      reopenIfReady(p, by, out);
      return out;
    });
  }

  if (action === "approvePage") {
    const key = String(d.page ?? "");
    return mutate(licence, access, (p, by) => {
      const vis = visiblePages(p.layout);
      if (!vis.includes(key)) throw new HttpsError("invalid-argument", "That page does not exist.");
      if (p.mudSystem?.state !== "approved") throw new HttpsError("failed-precondition", "Approve the mud system first.");
      if (/^\d+$/.test(key) && pendingOn(p, Number(key))) throw new HttpsError("failed-precondition", "Accept, edit or reject every proposal on this page first.");
      const pages = { ...(p.review?.pages || {}), [key]: { ...(p.review?.pages?.[key] || {}), state: "approved", at: nowIso(), by: by.name } };
      const at = vis.indexOf(key);
      const nextKey = vis.find((x, i) => i > at && pages[x]?.state !== "approved") ?? vis.find((x) => pages[x]?.state !== "approved") ?? key;
      const step = /^\d+$/.test(nextKey) ? Number(nextKey) : nextKey;
      return { review: { step, pages }, changeLog: pushCap(p.changeLog, [logEntry(by, "approve", "Approved page " + (at + 1) + " · " + pageTitleOf(p.layout, key), { page: /^\d+$/.test(key) ? Number(key) : key })], LOG_CAP) };
    });
  }

  if (action === "acceptPage") {
    const n = Number(d.page);
    if (!PAGES.includes(n)) throw new HttpsError("invalid-argument", "That page does not exist.");
    return mutate(licence, access, (p, by) => {
      const pend = (p.proposals || []).filter((x) => x.page === n && x.state === "pending");
      if (!pend.length) return null;
      const at = nowIso(), values = { ...(p.values || {}) };
      const proposals = (p.proposals || []).map((x) => { if (x.page !== n || x.state !== "pending") return x; values[x.field] = x.proposed; return { ...x, state: "accepted", final: x.proposed, at, by: by.name }; });
      const out = { values, proposals, changeLog: pushCap(p.changeLog, [logEntry(by, "proposal", "Accepted all " + pend.length + " on page " + n + " · " + TEMPLATE_1.pages[n - 1].title, { page: n })], LOG_CAP) };
      reopenIfReady(p, by, out);
      return out;
    });
  }

  if (action === "setLayout") {
    const next = cleanLayout(d.layout);
    const note = clip(d.note, 120) || "Changed the pages";
    return mutate(licence, access, (p, by) => {
      if (JSON.stringify(cleanLayout(p.layout)) === JSON.stringify(next)) return null;
      const changed = changedCustomPages(p.layout, next);
      const out = { layout: next, review: reopenPages(p.review, changed, "edit"), changeLog: pushCap(p.changeLog, [logEntry(by, "layout", note)], LOG_CAP) };
      reopenIfReady(p, by, out);
      return out;
    });
  }

  if (action === "editValue") {
    const field = String(d.field || "");
    if (!FIELDS[field]) throw new HttpsError("invalid-argument", "Unknown field.");
    const c = cleanValue(field, d.value);
    if (!c.ok) throw new HttpsError("invalid-argument", c.error);
    return mutate(licence, access, (p, by) => {
      const n = FIELDS[field].page;
      // A direct edit settles any pending proposal for the same field.
      const proposals = (p.proposals || []).map((x) => (x.field === field && x.state === "pending" ? { ...x, state: "replaced", at: nowIso(), by: by.name } : x));
      const out = { values: { ...(p.values || {}), [field]: c.value }, proposals, review: reopenPages(p.review, [n], "edit"), changeLog: pushCap(p.changeLog, [logEntry(by, "edit", "Edited " + FIELDS[field].label + " (page " + n + ")", { field, page: n })], LOG_CAP) };
      reopenIfReady(p, by, out);
      return out;
    });
  }

  if (action === "setPrice") {
    if (!access.showPricing) throw new HttpsError("permission-denied", "Prices are hidden for this account.");
    const key = clip(d.key, 120), price = d.price === null || d.price === "" ? null : Number(d.price);
    if (price !== null && !(price >= 0)) throw new HttpsError("invalid-argument", "Enter a price of zero or more.");
    return mutate(licence, access, (p, by) => {
      const prices = { ...(p.prices || {}) }, overrides = { ...(p.priceOverrides || {}) };
      if (price === null) { delete overrides[key]; } else { prices[key] = Math.round(price * 100) / 100; overrides[key] = true; }
      const out = { prices, priceOverrides: overrides, review: reopenPages(p.review, [9], "price"), changeLog: pushCap(p.changeLog, [logEntry(by, "price", (price === null ? "Cleared program price for " : "Program price for ") + key.split("|")[0] + (price === null ? "" : " set to $" + price))], LOG_CAP) };
      reopenIfReady(p, by, out);
      return out;
    });
  }
  throw new HttpsError("invalid-argument", "Unknown action.");
});

// ---------- Grok ----------
async function askGrok(apiKey, system, user, timeoutMs = 150_000) {
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetch(CHAT_URL, { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ model: MODEL, temperature: 0.3, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }), signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) { last = String(e?.name || e); continue; }
    if (response.ok) {
      const body = await response.json();
      const text = body?.choices?.[0]?.message?.content || "";
      try { return JSON.parse(text.replace(/^[^{]*/, "").replace(/[^}]*$/, "")); } catch { last = "bad json"; continue; }
    }
    last = String(response.status);
    if (response.status !== 429 && response.status < 500) break;
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
  console.warn("wellplanner grok failed", last);
  throw new HttpsError("unavailable", "The assistant did not answer. Try again in a minute.");
}
const WRITING_RULES = [
  "You help UniqEnergy drilling fluid staff write a customer-facing drilling fluid (mud) program, page by page, for a newly licensed Alberta well.",
  "Everything you put in a value is printed in the customer document. In values: write as UniqEnergy, in plain professional English, metric units (m, mm, kg/m³, m³).",
  "In values never mention AI, Grok, an assistant, databases, BigQuery, AGS, 'AER data', 'records' or where any information came from. Do not add source lines. Citing a regulation (for example AER Directive 050) is fine.",
  "Call UniqEnergy's own offset wells 'UniqEnergy wells' (never 'Uniq Wells'). Do not name other operators' wells unless they are in the nearby list.",
  "Planned depths and volumes are estimates: prefix estimated numbers with ≈ in text. Keep paragraphs short (2–4 sentences). Do not invent prices.",
  "Do not invent a warehouse or supply point that you were not given; leave unknown route values empty.",
  "The 'reason' you give with each proposal is internal, for staff only: one short sentence on why (you may mention sources there).",
].join("\n");
function fieldSpec(f) {
  if (f.kind === "rows") return { id: f.id, label: f.label, kind: "rows", value_shape: "array of objects with keys " + f.columns.join(", ") };
  if (f.kind === "object") return { id: f.id, label: f.label, kind: "object", value_shape: "object with keys " + f.keys.join(", ") + " (numbers in metres/m³ where numeric)" };
  if (f.kind === "list") return { id: f.id, label: f.label, kind: "list", value_shape: "array of short strings" };
  return { id: f.id, label: f.label, kind: f.kind, value_shape: "string" };
}
function briefContext(ctx, p, { pageN } = {}) {
  const mud = p.mudSystem?.state === "approved" ? ctx.muds.find((m) => m.id === p.mudSystem.id) : null;
  const F = ctx.facts;
  return {
    licence: { licence: F.licence, name: F.name, operator: F.operator, issued: F.issued, field: F.field, target_zone: F.zone, well_type: F.wellType, horizontal: F.horizontal, substance: F.substance, purpose: F.purpose, projected_md_m: F.md, uwi: F.uwi, surface_location: F.lsd, lat: F.lat, lon: F.lon },
    nearby_uniqenergy_wells: ctx.nearby.slice(0, 8).map((w) => ({ name: w.name, km: w.km, operator: w.operator, spud: w.spud, td_m: w.td, formation: w.formation, mud_system: w.systemName, top_products: w.products.slice(0, 12) })),
    formation_tops_nearby_tvd_m: ctx.tops,
    mud_system: mud ? { name: mud.name, type: mud.type, description: mud.description, intervals: mud.intervals, products_per_well: (mud.products || []).map((x) => ({ name: x.name, unit: x.unit, use: x.use, qty: x.qty })) } : null,
    program_so_far: p.values || {},
    ...(pageN ? { page: TEMPLATE_1.pages[pageN - 1].title } : {}),
  };
}
/** Validated proposals: known fields (optionally only on one page), clean values, and only real changes. */
function toProposals(raw, p, { page = null, source }) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const field = String(x?.field || x?.id || "");
    const f = FIELDS[field];
    if (!f || (page && f.page !== page)) continue;
    const c = cleanValue(field, x?.value);
    if (!c.ok) continue;
    if (JSON.stringify(c.value) === JSON.stringify(p.values?.[field] ?? null)) continue;
    out.push({ id: rid(), page: f.page, field, proposed: c.value, reason: clip(x?.reason, 400), state: "pending", source, at: nowIso() });
  }
  const seen = new Set();
  return out.filter((x) => (seen.has(x.field) ? false : seen.add(x.field)));
}
/** Page 9 baseline: the approved mud template's quantities mapped onto landing / lateral. */
function productsBaseline(mud) {
  const iv = mud?.intervals || [];
  const lat = iv.find((i) => /lateral/i.test(i.name));
  return (mud?.products || []).map((pr) => {
    const total = Object.values(pr.qty || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const ql = lat ? Number(pr.qty?.[lat.id]) || 0 : 0;
    return { name: pr.name, unit: pr.unit, use: pr.use, qty_landing: Math.round((total - ql) * 10) / 10, qty_lateral: Math.round(ql * 10) / 10 };
  });
}

export const wpGrok = onCall({ ...callable, timeoutSeconds: 300, memory: "512MiB", secrets: [XAI_API_KEY] }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const action = String(request.data?.action || "");
  const [p, ctx] = await Promise.all([loadProgram(licence), context(licence)]);
  const key = XAI_API_KEY.value();

  if (action === "proposeMud") {
    const options = ctx.muds.filter((m) => !(p.declined || []).includes(m.id));
    const list = (options.length ? options : ctx.muds).map((m) => ({ id: m.id, name: m.name, type: m.type, description: m.description }));
    if (!list.length) throw new HttpsError("failed-precondition", "Add a mud system template in Settings first.");
    const res = await askGrok(key, WRITING_RULES + "\nPick the best mud system template for this well from the list. Reply as JSON {\"id\": one of the ids, \"reason\": two short sentences for staff, citing the nearby UniqEnergy wells and the target}.",
      JSON.stringify({ ...briefContext(ctx, p), mud_system: undefined, program_so_far: undefined, templates: list, already_declined: p.declined || [] }));
    const pick = list.find((m) => m.id === res?.id) || list[0];
    return { program: await mutate(licence, access, (q, by) => ({ mudProposal: { id: pick.id, name: pick.name, reason: clip(res?.reason, 800), at: nowIso() }, mudSystem: q.mudSystem?.state === "approved" ? q.mudSystem : { id: pick.id, name: pick.name, reason: clip(res?.reason, 800), by: "proposal", state: "pending", pickedAt: nowIso(), pickedBy: by }, changeLog: pushCap(q.changeLog, [logEntry(by, "mud", "Proposed " + pick.name)], LOG_CAP) })) };
  }

  if (action === "preparePage") {
    const n = Number(request.data?.page);
    const page = TEMPLATE_1.pages[n - 1];
    if (!page) throw new HttpsError("invalid-argument", "That page does not exist.");
    if (p.mudSystem?.state !== "approved") throw new HttpsError("failed-precondition", "Approve the mud system first.");
    if (pendingOn(p, n) && !request.data?.again) return { program: programView(p, access.showPricing) };
    const mud = ctx.muds.find((m) => m.id === p.mudSystem.id);
    const extra = {};
    if (n === 9) extra.products_baseline = { note: "Template quantities per well split into To landing (everything but lateral) and Lateral. Scale lateral quantities to this well's planned lateral length vs a typical 1,500 m lateral, and keep product names and units exactly as given.", rows: productsBaseline(mud) };
    if (n === 1) extra.prepared_for_default = ctx.facts.operator ? ctx.facts.operator.replace(/\b\w+/g, (w) => (w.length > 3 ? w[0] + w.slice(1).toLowerCase() : w)) : "";
    if (n === 6 || n === 7 || n === 10) extra.interval_names = (p.values?.intervals || []).map((i) => i.name);
    const res = await askGrok(key, WRITING_RULES + "\nDraft every field on page " + n + " (" + page.title + "). Reply as JSON {\"proposals\": [{\"field\": field id, \"value\": value in the given shape, \"reason\": staff note}]}. Fill each field once. Keep it consistent with the program so far.",
      JSON.stringify({ ...briefContext(ctx, p, { pageN: n }), fields: page.fields.map(fieldSpec), ...extra }));
    let props = toProposals(res?.proposals, p, { page: n, source: "page" });
    if (n === 9 && !props.some((x) => x.field === "products")) { const c = cleanValue("products", productsBaseline(mud)); if (c.ok && c.value.length) props.push({ id: rid(), page: 9, field: "products", proposed: c.value, reason: "Template quantities for " + mud.name + ".", state: "pending", source: "page", at: nowIso() }); }
    return { program: await mutate(licence, access, (q, by) => {
      const proposals = (q.proposals || []).map((x) => (x.page === n && x.state === "pending" ? { ...x, state: "replaced" } : x));
      const pages = { ...(q.review?.pages || {}), [n]: { ...(q.review?.pages?.[n] || {}), state: q.review?.pages?.[n]?.state === "approved" && !props.length ? "approved" : "open", prepared: true } };
      return { proposals: pushCap(proposals, props, PROPOSAL_CAP), review: { step: n, pages }, changeLog: pushCap(q.changeLog, [logEntry(by, "proposal", props.length + " proposals for page " + n)], LOG_CAP) };
    }) };
  }

  if (action === "chat") {
    const text = clip(request.data?.text, 2000).trim();
    if (!text) throw new HttpsError("invalid-argument", "Type a question or a change.");
    const n = Number(request.data?.page) || null;
    const history = (p.chat || []).slice(-12).map((c) => ({ role: c.role, text: c.text }));
    const fields = n ? TEMPLATE_1.pages[n - 1].fields.map(fieldSpec) : [];
    const res = await askGrok(key, WRITING_RULES + "\nStaff are chatting with you while reviewing" + (n ? " page " + n + " (" + TEMPLATE_1.pages[n - 1].title + ")" : " the program") + ". Answer briefly in 'reply' (to staff; plain text, under 120 words). If they ask for a change, also return proposals for the affected fields (any page; field ids from all_fields). Reply as JSON {\"reply\": string, \"proposals\": [{\"field\", \"value\", \"reason\"}]}.",
      JSON.stringify({ ...briefContext(ctx, p, { pageN: n }), current_page_fields: fields, all_fields: Object.values(FIELDS).map(fieldSpec), chat_history: history, message: text }));
    const props = toProposals(res?.proposals, p, { source: "chat" });
    return { program: await mutate(licence, access, (q, by) => {
      const at = nowIso();
      const touched = [...new Set(props.map((x) => x.page))];
      const proposals = (q.proposals || []).map((x) => (x.state === "pending" && props.some((y) => y.field === x.field) ? { ...x, state: "replaced" } : x));
      return { chat: pushCap(q.chat, [{ role: "user", text, at, by: by.name, page: n }, { role: "assistant", text: clip(res?.reply || (props.length ? "I proposed the changes below." : "I could not find anything to change."), 2000), at, page: n, proposals: props.map((x) => x.id) }], CHAT_CAP), proposals: pushCap(proposals, props, PROPOSAL_CAP), review: reopenPages(q.review, touched, "chat") };
    }) };
  }
  throw new HttpsError("invalid-argument", "Unknown action.");
});

/** For the unit checks only. */
export const _internal = { askGrok, briefContext, toProposals, productsBaseline, fieldSpec, WRITING_RULES, context };
