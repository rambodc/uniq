// Well Planner: what is around a licence, loaded only when a licence is selected (home panel or licence page).
// Read live and never stored: the nearest AER wells (BigQuery aer.aer_st37_*), and AGS formation picks (BigQuery ags.gfa_v4_picks):
// the nearest well's own picks and the average within 5 km.
import { onCall } from "firebase-functions/v2/https";
import { callable, requireMiniApp } from "./core.js";
import { titleCase } from "./wellplanner.js";
import { bq, cached, licenceFacts, licenceId } from "./wellplanner-functions.js";
import { formationTops } from "./wellplanner-program.js";
import { HttpsError } from "firebase-functions/v2/https";

const AER_SQL = "SELECT s.licence_number AS licence, ANY_VALUE(v.well_name) AS name, ANY_VALUE(s.licensee) AS operator, ANY_VALUE(s.spud_date) AS spud, ANY_VALUE(g.final_total_depth) AS td, ANY_VALUE(l1.terminating_zone) AS zone, " +
  "ANY_VALUE(s.sh_actual_latitude) AS lat, ANY_VALUE(s.sh_actual_longitude) AS lon, " +
  "ST_DISTANCE(ST_GEOGPOINT(ANY_VALUE(s.sh_actual_longitude), ANY_VALUE(s.sh_actual_latitude)), ST_GEOGPOINT(@lon, @lat)) / 1000 AS km " +
  "FROM aer.aer_st37_surface_hole s LEFT JOIN aer.aer_st37_well_geometry g USING (licence_number) LEFT JOIN aer.v_well_locations_approx v USING (licence_number) LEFT JOIN aer.aer_st1_licences l1 USING (licence_number) " +
  "WHERE s.sh_actual_latitude IS NOT NULL AND s.licence_number != @licence AND s.spud_date IS NOT NULL AND ST_DWITHIN(ST_GEOGPOINT(s.sh_actual_longitude, s.sh_actual_latitude), ST_GEOGPOINT(@lon, @lat), 100000) " +
  "GROUP BY s.licence_number ORDER BY km LIMIT 80";
const NEAREST_SQL = "SELECT uwi, ANY_VALUE(uwi_formatted) AS label, ST_DISTANCE(ANY_VALUE(location), ST_GEOGPOINT(@lon, @lat)) / 1000 AS km, COUNT(*) AS n FROM ags.gfa_v4_picks " +
  "WHERE tvd_m IS NOT NULL AND ST_DWITHIN(location, ST_GEOGPOINT(@lon, @lat), 10000) GROUP BY uwi HAVING n >= 8 ORDER BY km LIMIT 1";
const PICKS_SQL = "SELECT formation_zone AS name, AVG(tvd_m) AS tvd FROM ags.gfa_v4_picks WHERE uwi = @uwi AND tvd_m > 0 GROUP BY name ORDER BY tvd";

const nearestPicks = (lat, lon) => cached("near-picks" + lat.toFixed(3) + lon.toFixed(3), 30 * 60_000, async () => {
  try {
    const [w] = await bq(NEAREST_SQL, { lat, lon });
    if (!w) return null;
    const picks = await bq(PICKS_SQL, { uwi: w.uwi });
    return { uwi: w.label || w.uwi, km: Math.round(w.km * 10) / 10, picks: picks.map((p) => ({ name: p.name, tvd: Math.round(p.tvd) })) };
  } catch (e) { console.warn("wellplanner nearest picks", String(e?.message || e).slice(0, 200)); return null; }
});
const aerAround = (licence, lat, lon) => cached("aer-around" + licence, 10 * 60_000, async () => {
  try {
    return (await bq(AER_SQL, { licence, lat, lon })).map((r) => ({ licence: r.licence, name: titleCase(r.name), operator: titleCase(r.operator), spud: r.spud, td: r.td ? Math.round(r.td) : null, formation: titleCase(r.zone), lat: r.lat, lon: r.lon, km: Math.round(r.km * 10) / 10 }));
  } catch (e) { console.warn("wellplanner aer around", String(e?.message || e).slice(0, 200)); return []; }
});

export const wpAround = onCall({ ...callable, timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  await requireMiniApp(request, "wellPlanner");
  const licence = licenceId(request.data?.licence);
  const facts = await licenceFacts(licence);
  if (!facts) throw new HttpsError("not-found", "That licence was not found in the AER data.");
  if (facts.lat == null) return { aer: [], formations: { well: null, avg: [] } };
  const [aer, well, avg] = await Promise.all([aerAround(licence, facts.lat, facts.lon), nearestPicks(facts.lat, facts.lon), formationTops(facts.lat, facts.lon)]);
  return { aer, formations: { well, avg: avg.filter((t) => t.n >= 5) } };
});
