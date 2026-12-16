// Well Planner home, search and licence area: wpHome, wpList, wpAround. Read-only.
// Sources, read live and never copied: AER ST1 licences and ST49 spuds, ST37 surface holes (BigQuery aer.*), UniqEnergy wells
// (wellsApp/main/index), AGS formation picks (BigQuery ags.gfa_v4_picks) and the planner's own program statuses
// (wellPlanner/main/programs, status only).
// Status rule: Draft / Ready come from the program and never drop off. Otherwise a licence is Spudded once ST49 shows a spud on or
// after its issue date (date, contractor and rig), else New. New licences with no spud drop off 90 days after issue.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { callable, requireMiniApp } from "./core.js";
import { km, titleCase } from "./wellplanner.js";
import { LICENCE_SQL, SYSTEMS, bq, cached, classify, cleanLicence, licenceFacts, licenceId, programs, recentLicences, settings, uniqWells } from "./wellplanner-functions.js";
import { formationTops } from "./wellplanner-program.js";

const APP = "wellPlanner";
export const WINDOW_DAYS = 100;
export const NEW_DAYS = 90;
export const AREA_KM = 25;
const r4 = (v) => Math.round(Number(v) * 1e4) / 1e4;
const r1 = (v) => Math.round(Number(v) * 10) / 10;
const todayAB = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

// ---------- status ----------
const SPUD_SQL = "SELECT sp.licence_number AS licence, MIN(sp.activity_date) AS spud, " +
  "ARRAY_AGG(sp.contractor IGNORE NULLS ORDER BY sp.activity_datetime LIMIT 1)[SAFE_OFFSET(0)] AS contractor, " +
  "ARRAY_AGG(sp.rig IGNORE NULLS ORDER BY sp.activity_datetime LIMIT 1)[SAFE_OFFSET(0)] AS rig " +
  "FROM aer.aer_st49_spuds sp JOIN aer.aer_st1_licences s ON s.licence_number = sp.licence_number AND sp.activity_date >= s.lic_date " +
  "WHERE s.licence_number IN UNNEST(@ids) GROUP BY licence";
/** First ST49 spud on or after the issue date, per licence. */
async function spudsFor(ids) {
  if (!ids.length) return new Map();
  const out = new Map();
  for (let i = 0; i < ids.length; i += 2000) {
    const rows = await bq(SPUD_SQL, { ids: ids.slice(i, i + 2000) });
    for (const r of rows) out.set(r.licence, { spud: r.spud, contractor: titleCase(r.contractor), rig: r.rig ? String(r.rig) : "" });
  }
  return out;
}
const spudsCached = (key, ids) => cached("spuds-" + key, 10 * 60_000, () => spudsFor(ids));
async function programStatus() {
  const snap = await programs().select("status", "updatedAt").get();
  const out = {};
  for (const d of snap.docs) out[d.id] = { status: d.get("status") === "ready" ? "ready" : "draft", updatedAt: d.get("updatedAt") || null };
  return out;
}
/** The compact row the home list and map use. */
function homeRow(l, prog, spud) {
  const status = prog ? prog.status : spud ? "spudded" : "new";
  return {
    licence: l.licence, name: l.name, operator: l.operator, issued: l.issued, lat: l.lat == null ? null : r4(l.lat), lon: l.lon == null ? null : r4(l.lon), approx: l.approx === true,
    zone: l.zone, field: l.field, horizontal: l.horizontal, status, ...(spud ? { spud: spud.spud, contractor: spud.contractor, rig: spud.rig } : {}),
  };
}

/** Every licence the home can show: issued in the last 100 days (New ones only up to 90 days) plus every program, with its status. */
async function homeRows() {
  const [licences, prog] = await Promise.all([recentLicences(WINDOW_DAYS), programStatus()]);
  const have = new Set(licences.map((l) => l.licence));
  const extra = [];
  for (const id of Object.keys(prog).filter((id) => !have.has(id)).slice(0, 200)) { try { const f = await licenceFacts(id); if (f) extra.push(f); } catch { /* skip */ } }
  const all = [...licences, ...extra];
  const spuds = await spudsCached("home" + all.length, all.map((l) => l.licence));
  const today = todayAB();
  return all.map((l) => homeRow(l, prog[l.licence], spuds.get(l.licence)))
    .filter((r) => r.status !== "new" || !r.issued || daysBetween(r.issued, today) <= NEW_DAYS)
    .sort((a, b) => String(b.issued || "").localeCompare(String(a.issued || "")) || String(b.licence).localeCompare(String(a.licence)));
}

/** About 100 AER wells spudded in the last 120 days (surface locations), for the home map's AER layer. */
const recentSpuds = () => cached("spuds120v3", 30 * 60_000, async () => {
  try {
    const rows = await bq("SELECT s.licence_number AS licence, ANY_VALUE(sp.well_name) AS name, ANY_VALUE(s.licensee) AS operator, MAX(sp.activity_date) AS spud, ANY_VALUE(s.sh_actual_latitude) AS lat, ANY_VALUE(s.sh_actual_longitude) AS lon FROM aer.aer_st49_spuds sp JOIN aer.aer_st37_surface_hole s USING (licence_number) WHERE s.sh_actual_latitude IS NOT NULL AND sp.activity_date >= DATE_SUB(CURRENT_DATE('America/Edmonton'), INTERVAL 120 DAY) GROUP BY s.licence_number ORDER BY spud DESC LIMIT 100", {});
    return rows.map((r) => [r.licence, titleCase(r.name), titleCase(r.operator), r.spud, r4(r.lat), r4(r.lon)]);
  } catch (e) { console.warn("wellplanner spuds", String(e?.message || e).slice(0, 200)); return []; }
});

export const wpHome = onCall({ ...callable, timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  await requireMiniApp(request, APP);
  const [rows, wells, spuds, s] = await Promise.all([homeRows(), uniqWells(), recentSpuds(), settings()]);
  return { today: todayAB(), windowDays: WINDOW_DAYS, newDays: NEW_DAYS, defaultDays: s.licenceDays, rows, aer: spuds, wells: wells.map((w) => [w.id, w.name, r4(w.lat), r4(w.lon)]) };
});

/** Search every AER licence (any date) by licence number, name, UWI, surface location, field or licensee. Parameterized. */
export const wpList = onCall({ ...callable, timeoutSeconds: 60, memory: "512MiB" }, async (request) => {
  await requireMiniApp(request, APP);
  const q = String(request.data?.q ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80);
  if (q.length < 3) return { rows: [] };
  const found = await cached("q" + q, 10 * 60_000, async () => (await bq(LICENCE_SQL + " WHERE STRPOS(LOWER(s.licence_number), @q) > 0 OR STRPOS(LOWER(IFNULL(s.well_name, '')), @q) > 0 OR STRPOS(LOWER(IFNULL(s.uwi_raw, '')), @q) > 0 OR STRPOS(LOWER(IFNULL(s.surface_location, '')), @q) > 0 OR STRPOS(LOWER(IFNULL(s.field, '')), @q) > 0 OR STRPOS(LOWER(IFNULL(s.licensee, '')), @q) > 0 GROUP BY s.licence_number ORDER BY issued DESC LIMIT 40", { q })).map(cleanLicence));
  const [prog, spuds] = await Promise.all([programStatus(), spudsFor(found.map((l) => l.licence))]);
  return { rows: found.map((l) => homeRow(l, prog[l.licence], spuds.get(l.licence))) };
});

// ---------- the area around one licence (25 km) ----------
const AER_SQL = "SELECT s.licence_number AS licence, ANY_VALUE(s.licensee) AS operator, ANY_VALUE(s.spud_date) AS spud, " +
  "ANY_VALUE(s.sh_actual_latitude) AS lat, ANY_VALUE(s.sh_actual_longitude) AS lon, " +
  "ST_DISTANCE(ST_GEOGPOINT(ANY_VALUE(s.sh_actual_longitude), ANY_VALUE(s.sh_actual_latitude)), ST_GEOGPOINT(@lon, @lat)) / 1000 AS km " +
  "FROM aer.aer_st37_surface_hole s WHERE s.sh_actual_latitude IS NOT NULL AND s.licence_number != @licence AND s.spud_date IS NOT NULL " +
  "AND ST_DWITHIN(ST_GEOGPOINT(s.sh_actual_longitude, s.sh_actual_latitude), ST_GEOGPOINT(@lon, @lat), @m) GROUP BY s.licence_number ORDER BY km LIMIT 12000";
const AER_DETAIL_SQL = "SELECT g.licence_number AS licence, MAX(g.final_total_depth) AS td, ANY_VALUE(v.well_name) AS name, ANY_VALUE(l1.terminating_zone) AS zone " +
  "FROM UNNEST(@ids) AS id JOIN aer.aer_st37_well_geometry g ON g.licence_number = id LEFT JOIN aer.v_well_locations_approx v ON v.licence_number = id LEFT JOIN aer.aer_st1_licences l1 ON l1.licence_number = id GROUP BY licence";
const DETAIL = 300;
const aerAround = (licence, lat, lon) => cached("aer25-" + licence, 10 * 60_000, async () => {
  try {
    const all = await bq(AER_SQL, { licence, lat, lon, m: AREA_KM * 1000 }, { maxRows: 12000 });
    const near = all.slice(0, DETAIL);
    const det = new Map((await bq(AER_DETAIL_SQL, { ids: near.map((r) => r.licence) }).catch(() => [])).map((r) => [r.licence, r]));
    return {
      list: near.map((r) => { const d = det.get(r.licence) || {}; return { licence: r.licence, name: titleCase(d.name) || "Licence " + r.licence, operator: titleCase(r.operator), spud: r.spud, td: d.td ? Math.round(d.td) : null, formation: titleCase(d.zone), lat: r4(r.lat), lon: r4(r.lon), km: r1(r.km) }; }),
      points: all.map((r) => [r4(r.lat), r4(r.lon), r1(r.km)]),
    };
  } catch (e) { console.warn("wellplanner aer around", String(e?.message || e).slice(0, 200)); return { list: [], points: [] }; }
});
const NEAREST_SQL = "SELECT uwi, ANY_VALUE(uwi_formatted) AS label, ST_DISTANCE(ANY_VALUE(location), ST_GEOGPOINT(@lon, @lat)) / 1000 AS km, COUNT(*) AS n FROM ags.gfa_v4_picks " +
  "WHERE tvd_m IS NOT NULL AND ST_DWITHIN(location, ST_GEOGPOINT(@lon, @lat), 10000) GROUP BY uwi HAVING n >= 8 ORDER BY km LIMIT 1";
const PICKS_SQL = "SELECT formation_zone AS name, AVG(tvd_m) AS tvd FROM ags.gfa_v4_picks WHERE uwi = @uwi AND tvd_m > 0 GROUP BY name ORDER BY tvd";
const nearestPicks = (lat, lon) => cached("near-picks" + lat.toFixed(3) + lon.toFixed(3), 30 * 60_000, async () => {
  try {
    const [w] = await bq(NEAREST_SQL, { lat, lon });
    if (!w) return null;
    const picks = await bq(PICKS_SQL, { uwi: w.uwi });
    return { uwi: w.label || w.uwi, km: r1(w.km), picks: picks.map((p) => ({ name: p.name, tvd: Math.round(p.tvd) })) };
  } catch (e) { console.warn("wellplanner nearest picks", String(e?.message || e).slice(0, 200)); return null; }
});
const PAD_SQL = "SELECT s.licence_number AS licence, ANY_VALUE(s.well_name) AS name, ANY_VALUE(s.licensee) AS operator, ANY_VALUE(s.lic_date) AS issued, ANY_VALUE(s.uwi_raw) AS uwi, " +
  "ANY_VALUE(s.terminating_zone) AS zone, ANY_VALUE(s.surface_location) AS surface FROM aer.aer_st1_licences s " +
  "WHERE s.licence_number != @licence AND ((@surface != '' AND s.surface_location = @surface) OR SUBSTR(s.uwi_raw, 5, 14) = @core) GROUP BY s.licence_number ORDER BY issued DESC LIMIT 40";
/** Licences on the same surface pad, and twins (same bottom-hole location, another event). */
async function padWells(facts, prog) {
  const core = String(facts.uwi || "").slice(4, 18);
  try {
    const rows = await bq(PAD_SQL, { licence: facts.licence, surface: facts.surface || "", core });
    const spuds = await spudsFor(rows.map((r) => r.licence));
    return rows.map((r) => {
      const sp = spuds.get(r.licence);
      return { licence: r.licence, name: titleCase(r.name), operator: titleCase(r.operator), issued: r.issued, zone: titleCase(r.zone), twin: String(r.uwi || "").slice(4, 18) === core, samePad: !!facts.surface && r.surface === facts.surface,
        status: prog[r.licence]?.status || (sp ? "spudded" : "new"), ...(sp ? { spud: sp.spud, rig: sp.rig, contractor: sp.contractor } : {}) };
    });
  } catch (e) { console.warn("wellplanner pad", String(e?.message || e).slice(0, 200)); return []; }
}
/** UniqEnergy wells within 25 km, closest first; the closest 12 also say what mud system they ran (from product quantities). */
async function uniqAround(lat, lon) {
  const close = (await uniqWells()).map((w) => ({ ...w, km: r1(km(lat, lon, w.lat, w.lon)) })).filter((w) => w.km <= AREA_KM).sort((a, b) => a.km - b.km);
  const top = close.slice(0, 12);
  let prod = [];
  if (top.length) { try { prod = await bq("SELECT well_id, TRIM(name) AS name, total_used AS used FROM wells.products WHERE well_id IN UNNEST(@ids) AND total_used > 0", { ids: top.map((w) => w.id) }); } catch (e) { console.warn("wellplanner products", String(e?.message || e).slice(0, 200)); } }
  return close.slice(0, 400).map((w, i) => {
    const system = i < 12 ? classify(prod.filter((p) => p.well_id === w.id)) : null;
    return { id: w.id, name: w.name, operator: w.operator, spud: w.spud, td: w.td, formation: w.formation, lat: r4(w.lat), lon: r4(w.lon), km: w.km, systemName: system ? SYSTEMS[system] : null };
  });
}

export const wpAround = onCall({ ...callable, timeoutSeconds: 120, memory: "1GiB" }, async (request) => {
  await requireMiniApp(request, APP);
  const licence = licenceId(request.data?.licence);
  const facts = await licenceFacts(licence);
  if (!facts) throw new HttpsError("not-found", "That licence was not found in the AER data.");
  const prog = await programStatus();
  if (facts.lat == null) return { km: AREA_KM, aer: [], aerPoints: [], uniq: [], licences: [], pad: await padWells(facts, prog), formations: { well: null, avg: [] } };
  const [aer, uniq, rows, pad, well, avg] = await Promise.all([aerAround(licence, facts.lat, facts.lon), uniqAround(facts.lat, facts.lon), homeRows(), padWells(facts, prog),
    nearestPicks(facts.lat, facts.lon), formationTops(facts.lat, facts.lon)]);
  const licences = rows.filter((r) => r.licence !== licence && r.lat != null && r.lon != null).map((r) => ({ ...r, km: r1(km(facts.lat, facts.lon, r.lat, r.lon)) }))
    .filter((r) => r.km <= AREA_KM).sort((a, b) => a.km - b.km);
  return { km: AREA_KM, aer: aer.list, aerPoints: aer.points, uniq, licences, pad, formations: { well, avg: avg.filter((t) => t.n >= 5) } };
});
