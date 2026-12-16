// Well Planner: Ready, PDF export and version history. Revision copies (JSON) and PDFs live in Cloud Storage under
// wellPlanner/{licence}/; the program doc keeps only the list of revisions and the change log. Licence facts for the PDF are read
// live at render time and end up only inside the PDF file.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { applicationDefault } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { callable, db, requireMiniApp } from "./core.js";
import { visiblePages } from "./wellplanner.js";
import { programImages, renderProgram } from "./wellplanner-report.js";
import { renderDocument } from "./aer-render-client.js";
import { licenceFacts, licenceId, mudSystems, nearbyWells, programs, who } from "./wellplanner-functions.js";
import { programView } from "./wellplanner-program.js";

const APP = "wellPlanner";
const BUCKET = "uniqenergy-de71c.firebasestorage.app";
const PROJECT = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "uniqenergy-de71c";
const REGION = "us-central1";
const nowIso = () => new Date().toISOString();
const json = (v) => JSON.parse(JSON.stringify(v ?? null));
const LOG_CAP = 400;
const logEntry = (by, type, note, extra = {}) => ({ at: nowIso(), by: by.uid, name: by.name, type, note: String(note).slice(0, 300), ...extra });
const pushCap = (arr, items, cap) => [...(arr || []), ...items].slice(-cap);
const bucket = () => getStorage().bucket(BUCKET);
const pathFor = (licence, rev, kind) => "wellPlanner/" + licence + "/rev-" + rev + (kind === "json" ? ".json" : kind === "pdf" ? ".pdf" : "-noprices.pdf");
async function share(path) {
  const file = bucket().file(path);
  const [meta] = await file.getMetadata();
  let token = meta?.metadata?.firebaseStorageDownloadTokens;
  if (!token) { token = randomUUID(); await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } }); }
  return "https://firebasestorage.googleapis.com/v0/b/" + BUCKET + "/o/" + encodeURIComponent(path) + "?alt=media&token=" + String(token).split(",")[0];
}
const snapshotOf = (p) => ({ licence: p.licence, templateId: p.templateId, rev: p.rev || 0, status: p.status, mudSystem: p.mudSystem || null, values: p.values || {}, review: p.review || {}, prices: p.prices || {}, priceOverrides: p.priceOverrides || {}, proposals: (p.proposals || []).filter((x) => x.state !== "replaced"), savedAt: nowIso() });

export const wpMarkReady = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const by = who(access), ref = programs().doc(licence);
  const p = (await ref.get()).data();
  if (!p) throw new HttpsError("not-found", "There is no draft for this licence yet.");
  if (p.status === "ready") return programView(p, access.showPricing);
  if (p.mudSystem?.state !== "approved") throw new HttpsError("failed-precondition", "Approve the mud system first.");
  const open = visiblePages(p.layout).filter((k) => p.review?.pages?.[k]?.state !== "approved");
  if (open.length) throw new HttpsError("failed-precondition", "Approve every page first (" + open.join(", ") + " still open).");
  if ((p.proposals || []).some((x) => x.state === "pending")) throw new HttpsError("failed-precondition", "Some proposals are still waiting.");
  const rev = p.rev || 0;
  await bucket().file(pathFor(licence, rev, "json")).save(JSON.stringify(snapshotOf({ ...p, status: "ready" })), { contentType: "application/json", resumable: false });
  return db.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data();
    if (!cur || (cur.rev || 0) !== rev || cur.updatedAt !== p.updatedAt) throw new HttpsError("aborted", "The program changed while saving. Try again.");
    const at = nowIso();
    const revisions = [...(cur.revisions || []).filter((r) => r.rev !== rev), { rev, at, by: by.name, json: pathFor(licence, rev, "json"), pdf: null, pdfPlain: null }];
    const next = { ...cur, status: "ready", readyAt: at, readyBy: by, updatedAt: at, updatedBy: by, revisions, changeLog: pushCap(cur.changeLog, [logEntry(by, "status", "Marked Ready · Rev " + rev)], LOG_CAP) };
    tx.set(ref, json(next));
    return programView(next, access.showPricing);
  });
});

export const wpMakeChanges = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const by = who(access), ref = programs().doc(licence);
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data();
    if (!p) throw new HttpsError("not-found", "There is no draft for this licence yet.");
    if (p.status !== "ready") return programView(p, access.showPricing);
    const at = nowIso(), rev = (p.rev || 0) + 1;
    const next = { ...p, status: "draft", rev, updatedAt: at, updatedBy: by, changeLog: pushCap(p.changeLog, [logEntry(by, "status", "Back to Draft as Rev " + rev)], LOG_CAP) };
    tx.set(ref, json(next));
    return programView(next, access.showPricing);
  });
});

// ---------- PDF ----------
let renderUri = "";
let tokenCache = { at: 0, token: "" };
async function accessToken() {
  if (Date.now() - tokenCache.at < 30 * 60_000 && tokenCache.token) return tokenCache.token;
  const { access_token: token } = await applicationDefault().getAccessToken();
  tokenCache = { at: Date.now(), token };
  return token;
}
async function renderTarget() {
  if (renderUri) return renderUri;
  try {
    const response = await fetch("https://cloudfunctions.googleapis.com/v2/projects/" + PROJECT + "/locations/" + REGION + "/functions/aerRender", { headers: { Authorization: "Bearer " + (await accessToken()) }, signal: AbortSignal.timeout(5000) });
    if (response.ok) renderUri = (await response.json())?.serviceConfig?.uri || "";
  } catch { /* fallback below */ }
  return renderUri || "https://aerrender-357883281274." + REGION + ".run.app";
}
async function idToken(audience) {
  const response = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=" + encodeURIComponent(audience) + "&format=full", { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("identity token " + response.status);
  return response.text();
}
let logoUri = "";
async function logo() {
  if (!logoUri) logoUri = "data:image/png;base64," + (await readFile(new URL("./assets/brand/uniqenergy-logo.png", import.meta.url))).toString("base64");
  return logoUri;
}
async function dataUri(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return "";
    return "data:" + (r.headers.get("content-type") || "image/jpeg").split(";")[0] + ";base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
  } catch { return ""; }
}
/** The full report HTML for a program snapshot, with live licence facts and inlined images. */
export async function reportHtml(p, { withPrices }) {
  const facts = await licenceFacts(p.licence);
  const [nearby, mudSnap] = await Promise.all([facts?.lat != null ? nearbyWells(facts.lat, facts.lon) : [], p.mudSystem?.id ? mudSystems().doc(p.mudSystem.id).get() : null]);
  const urls = programImages(facts, p.values);
  const images = Object.fromEntries(await Promise.all(Object.entries(urls).map(async ([k, u]) => [k, await dataUri(u)])));
  const out = renderProgram({ values: p.values || {}, licence: facts || { licence: p.licence }, nearby, mudName: p.mudSystem?.name, prices: withPrices ? p.prices || {} : null, example: mudSnap?.exists ? mudSnap.get("example") === true : false, rev: "Rev " + (p.rev || 0), date: p.readyAt || p.updatedAt, logo: await logo(), images, layout: p.layout });
  const title = "Drilling Fluid Program · " + (facts?.name || p.licence);
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + title.replace(/[<&]/g, "") + '</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@300;400;500;600;700&display=swap"><style>html,body{margin:0}' + out.css + '</style></head><body class="wpr">' + out.pages.map((x) => x.html).join("") + "</body></html>";
}

export const wpExportPdf = onCall({ ...callable, timeoutSeconds: 180, memory: "1GiB" }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const ref = programs().doc(licence);
  const p = (await ref.get()).data();
  if (!p) throw new HttpsError("not-found", "There is no draft for this licence yet.");
  if (p.status !== "ready") throw new HttpsError("failed-precondition", "Mark the program Ready before exporting.");
  const withPrices = !!access.showPricing;
  const rev = p.rev || 0;
  const path = pathFor(licence, rev, withPrices ? "pdf" : "plain");
  const file = bucket().file(path);
  if (!(await file.exists())[0] || request.data?.fresh) {
    const html = await reportHtml(p, { withPrices });
    let out;
    try { out = await renderDocument({ html, formats: ["pdf"], pdf: { format: "Letter" } }, { target: renderTarget, token: idToken }); }
    catch (e) { console.warn("wellplanner pdf", String(e?.message || e).slice(0, 300)); throw new HttpsError("unavailable", "The PDF could not be made. Try again in a minute."); }
    if (!out.pdf) throw new HttpsError("unavailable", "The PDF could not be made. Try again in a minute.");
    await file.save(out.pdf, { contentType: "application/pdf", resumable: false, metadata: { contentDisposition: 'inline; filename="' + licence + "-rev-" + rev + '.pdf"' } });
  }
  const url = await share(path);
  const by = who(access);
  await db.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data();
    if (!cur) return;
    const revisions = (cur.revisions || []).map((r) => (r.rev === rev ? { ...r, [withPrices ? "pdf" : "pdfPlain"]: path } : r));
    tx.update(ref, { revisions, changeLog: pushCap(cur.changeLog, [logEntry(by, "export", "Exported PDF · Rev " + rev)], LOG_CAP) });
  });
  return { url, rev };
});

// ---------- history ----------
export const wpHistory = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const p = (await programs().doc(licence).get()).data();
  if (!p) throw new HttpsError("not-found", "There is no draft for this licence yet.");
  const revisions = await Promise.all((p.revisions || []).map(async (r) => {
    const pdfPath = access.showPricing ? r.pdf : r.pdfPlain;
    let pdf = null;
    if (pdfPath) { try { pdf = await share(pdfPath); } catch { pdf = null; } }
    return { rev: r.rev, at: r.at, by: r.by, pdf };
  }));
  return { status: p.status, rev: p.rev || 0, revisions: revisions.sort((a, b) => b.rev - a.rev), changeLog: [...(p.changeLog || [])].reverse() };
});

export const wpRestore = onCall({ ...callable, timeoutSeconds: 60 }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const rev = Number(request.data?.rev);
  const ref = programs().doc(licence);
  const p = (await ref.get()).data();
  const r = (p?.revisions || []).find((x) => x.rev === rev);
  if (!r) throw new HttpsError("not-found", "That revision was not found.");
  const [buf] = await bucket().file(r.json).download();
  const snap = JSON.parse(buf.toString("utf8"));
  const by = who(access);
  return db.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data();
    const at = nowIso(), nextRev = (cur.rev || 0) + (cur.status === "ready" ? 1 : 0);
    const prices = access.showPricing ? snap.prices || {} : cur.prices || {};
    const priceOverrides = access.showPricing ? snap.priceOverrides || {} : cur.priceOverrides || {};
    const next = { ...cur, status: "draft", rev: nextRev, mudSystem: snap.mudSystem, mudSystemApproved: snap.mudSystem, values: snap.values || {}, review: snap.review || { step: 1, pages: {} }, prices, priceOverrides,
      proposals: [...(cur.proposals || []).map((x) => (x.state === "pending" ? { ...x, state: "replaced" } : x))].slice(-400), updatedAt: at, updatedBy: by,
      changeLog: pushCap(cur.changeLog, [logEntry(by, "restore", "Restored Rev " + rev + " as Rev " + nextRev + " (Draft)")], LOG_CAP) };
    tx.set(ref, json(next));
    return programView(next, access.showPricing);
  });
});
