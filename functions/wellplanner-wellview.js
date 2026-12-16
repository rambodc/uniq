// Well Planner read-only view of a UniqEnergy well, for people who have Well Planner but not the Wells mini app.
// wpPlannerWell checks Well Planner access only (no Wells photo check) and reads the well from wellsApp/main/wells with the admin SDK:
// the well doc (plus its rare __part2/3 pieces), the Wells list rows, the geo pages (wellbore legs for the Nearby map) and the well's
// AER/Petrinex doc under that well. Nothing is written and nothing is copied. Prices are removed unless the person has Show pricing on.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { callable, db, requireMiniApp } from "./core.js";
import { cached } from "./wellplanner-functions.js";

const APP = "wellPlanner";
const wellsRoot = () => db.collection("wellsApp").doc("main");

/** Same money keys the Wells page treats as prices (src/wells/pricingFromDoc.ts), plus the pricing markers. */
const MONEY = /price|cost|invoice|^gst$|^pst$|^hst$|sale|amount|pricelist|pricingversion|accounting|discount/i;
function stripMoney(value) {
  if (Array.isArray(value)) return value.map(stripMoney);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) if (!MONEY.test(k)) out[k] = stripMoney(v);
  return out;
}
/** Remove prices from one packed x.* JSON string. Cost Summary PDFs (document entries marked money) are dropped. */
function stripPacked(key, text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { return text; }
  const base = key.replace(/~\d+$/, "");
  if (base === "g.documents" && Array.isArray(parsed)) {
    parsed = parsed.map(([pid, page]) => [pid, page && Array.isArray(page.entries) ? { ...page, entries: page.entries.filter((e) => !(e && e.money)) } : page]);
  }
  return JSON.stringify(stripMoney(parsed));
}
/** Prices can be split across "key~0", "key~1" pieces, so join, strip and store the result in piece 0. */
export function stripWellPrices(main, parts) {
  const docs = [main, ...parts].map((d) => ({ ...d, x: { ...((d && d.x) || {}) } }));
  const pieces = {};
  for (const d of docs) for (const [key, value] of Object.entries(d.x)) {
    const cut = key.indexOf("~");
    if (cut < 0) pieces[key] = [value];
    else (pieces[key.slice(0, cut)] ||= [])[Number(key.slice(cut + 1))] = value;
  }
  const stripped = {};
  for (const [base, list] of Object.entries(pieces)) stripped[base] = stripPacked(base, list.join(""));
  // expandWell joins the pieces of one key in order, so the stripped text goes in piece 0 and the other pieces become empty.
  for (const d of docs) for (const key of Object.keys(d.x)) {
    const cut = key.indexOf("~");
    if (cut < 0) d.x[key] = stripped[key];
    else d.x[key] = Number(key.slice(cut + 1)) === 0 ? stripped[key.slice(0, cut)] : "";
  }
  const [first, ...rest] = docs.map((d) => stripMoney(d));
  return { main: first, parts: rest };
}

const indexRows = () => cached("plannerWellIndex", 10 * 60_000, async () => {
  const pages = await wellsRoot().collection("index").get();
  return pages.docs.sort((a, b) => a.id.localeCompare(b.id)).flatMap((p) => p.data().rows || []);
});
const geoPages = () => cached("plannerWellGeo", 10 * 60_000, async () => {
  const pages = await wellsRoot().collection("geo").get();
  return pages.docs.sort((a, b) => a.id.localeCompare(b.id)).map((p) => p.data());
});

export const wpPlannerWell = onCall({ ...callable, timeoutSeconds: 60, memory: "1GiB" }, async (request) => {
  const access = await requireMiniApp(request, APP);
  const id = String(request.data?.id ?? "");
  if (!id || id.length > 200 || id.includes("/") || id.includes("__part")) throw new HttpsError("invalid-argument", "Pick a well.");
  const ref = wellsRoot().collection("wells").doc(id);
  const snap = await ref.get();
  if (!snap.exists) return { found: false, id };
  let main = snap.data() || {};
  const partIds = Array.isArray(main.xParts) ? main.xParts.filter((p) => typeof p === "string" && p.startsWith(id + "__part")) : [];
  let parts = partIds.length ? (await db.getAll(...partIds.map((p) => wellsRoot().collection("wells").doc(p)))).filter((s) => s.exists).map((s) => s.data()) : [];
  const showPricing = access.showPricing === true;
  if (!showPricing) ({ main, parts } = stripWellPrices(main, parts));
  const [aerSnap, rows, geo] = await Promise.all([ref.collection("aer").doc("data").get(), indexRows(), geoPages()]);
  return { found: true, id, main, parts, aer: aerSnap.exists ? aerSnap.data() : null, rows, geo, showPricing };
});
