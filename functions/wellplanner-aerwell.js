// Well Planner: details for one AER well, loaded only when it is clicked on the map. Read-only BigQuery, parameterized, no AI.
// Petrinex well infrastructure and licence (status, fluid, type), Petrinex monthly production, AER frac disclosure,
// AGS GFA v4 formation picks (the well's own, else the average within 2 km), AER pressure tests, ST37 total depth.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { callable, requireMiniApp } from "./core.js";
import { titleCase } from "./wellplanner.js";
import { bq, cached, licenceId } from "./wellplanner-functions.js";

const KEYS = "SELECT DISTINCT uwi_key FROM aer.petrinex_well_infrastructure WHERE licence_number = @l AND uwi_key IS NOT NULL UNION DISTINCT SELECT DISTINCT uwi_key FROM aer.aer_st37_well_geometry WHERE licence_number = @l AND uwi_key IS NOT NULL";
const INFRA_SQL = "SELECT well_name, licensee_name, well_status_fluid, well_status_mode, well_status_type, well_status_date, licence_status, spud_date, final_total_depth, max_true_vertical_depth, horizontal_drill, uwi_key " +
  "FROM aer.petrinex_well_infrastructure WHERE licence_number = @l ORDER BY well_status_date DESC LIMIT 1";
const LIC_SQL = "SELECT drilling_operation_type, well_substance, terminating_formation, projected_formation FROM aer.petrinex_well_licence WHERE licence_number = @l LIMIT 1";
const PROD_SQL = "SELECT FORMAT_DATE('%Y-%m', production_month) AS m, SUM(IFNULL(oil_m3, 0)) AS oil, SUM(IFNULL(gas_e3m3, 0)) AS gas, SUM(IFNULL(water_m3, 0)) AS water " +
  "FROM aer.v_well_production_monthly WHERE uwi_key IN (" + KEYS + ") GROUP BY m ORDER BY m DESC LIMIT 24";
const FRAC_SQL = "SELECT start_date, MAX(end_date) AS end_date, MAX(number_of_stages) AS stages, MAX(total_water_volume) AS water FROM aer.aer_frac_chemical_water WHERE licence_number = @l GROUP BY start_date ORDER BY start_date";
const FRAC_PURPOSE_SQL = "SELECT additive_purpose AS purpose, COUNT(*) AS n FROM aer.aer_frac_chemical_water WHERE licence_number = @l AND additive_purpose IS NOT NULL AND additive_purpose != '' GROUP BY purpose ORDER BY n DESC LIMIT 4";
const GFA_OWN_SQL = "SELECT formation_zone AS name, MIN(tvd_m) AS tvd FROM ags.gfa_v4_picks WHERE LPAD(licence_number, 7, '0') = @l AND tvd_m IS NOT NULL GROUP BY name ORDER BY tvd";
const GFA_NEAR_SQL = "SELECT formation_zone AS name, AVG(tvd_m) AS tvd, COUNT(*) AS n FROM ags.gfa_v4_picks WHERE tvd_m IS NOT NULL AND ST_DWITHIN(location, ST_GEOGPOINT(@lon, @lat), 2000) GROUP BY name HAVING n >= 3 ORDER BY tvd";
const LOC_SQL = "SELECT ANY_VALUE(sh_actual_latitude) AS lat, ANY_VALUE(sh_actual_longitude) AS lon FROM aer.aer_st37_surface_hole WHERE licence_number = @l";
const PT_SQL = "SELECT test_date, ANY_VALUE(test_type_desc) AS kind, MAX(mpp_pressure_kpa) AS kpa, MAX(mid_point_perf_depth_m) AS depth FROM aer.aer_oil_pressure_tests WHERE uwi_key IN (" + KEYS + ") GROUP BY test_date ORDER BY test_date DESC LIMIT 3";
const TD_SQL = "SELECT MAX(final_total_depth) AS td, MAX(max_true_vertical_depth) AS tvd FROM aer.aer_st37_well_geometry WHERE licence_number = @l";
const BH_SQL = "SELECT MAX(final_total_depth) AS td FROM aer.aer_st37_bottom_hole WHERE licence_number = @l";

const safe = async (label, p) => { try { return await p; } catch (e) { console.warn("wellplanner aer well " + label, String(e?.message || e).slice(0, 200)); return []; } };
const r1 = (v) => (v == null ? null : Math.round(Number(v) * 10) / 10);
const nice = (v) => { const s = String(v || "").trim(); return !s || /^n\/?a$/i.test(s) ? "" : titleCase(s); };
const MODES = { ABAN: "Abandoned", "ABNZONE": "Abandoned zone", SUSP: "Suspended", FLOW: "Flowing", PUMP: "Pumping", "GAS LIFT": "Gas lift", INJ: "Injecting", "DRL & C": "Drilled and cased", "POT": "Potential", STDG: "Standing", "TEST": "Testing", "COMP": "Completed", ABZONE: "Abandoned zone", CLOSED: "Closed" };
const FLUIDS = { "CR-BIT": "Crude bitumen", "CR-OIL": "Crude oil", GAS: "Gas", "CBMOTH": "Coalbed methane", WATER: "Water", STEAM: "Steam", "BRINE": "Brine" };
const code = (map, v) => { const s = String(v || "").trim().toUpperCase(); return map[s] || nice(s); };
const shortFormation = (s) => titleCase(String(s || "").replace(/^(cretaceous|paleogene|neogene|devonian|jurassic|triassic|mississippian|permian)\s+/i, "").replace(/\s*\(.*$/, "").split(" / ")[0].trim());

export async function detail(l) {
  const [infra, lic, prod, frac, fracPurp, own, pt, td, bh] = await Promise.all([
    safe("infra", bq(INFRA_SQL, { l })), safe("lic", bq(LIC_SQL, { l })), safe("prod", bq(PROD_SQL, { l })), safe("frac", bq(FRAC_SQL, { l })),
    safe("frac purposes", bq(FRAC_PURPOSE_SQL, { l })), safe("gfa", bq(GFA_OWN_SQL, { l })), safe("pt", bq(PT_SQL, { l })), safe("td", bq(TD_SQL, { l })), safe("bh", bq(BH_SQL, { l })),
  ]);
  const i = infra[0] || {}, c = lic[0] || {};
  const totalDepth = r1(td[0]?.td) || r1(bh[0]?.td) || r1(i.final_total_depth);
  // Formation: the well's own AGS picks (deepest), else the licence's terminating formation, else the deepest common pick within 2 km.
  let formation = "", formationTvd = null;
  if (own.length) { const d = own[own.length - 1]; formation = shortFormation(d.name); formationTvd = r1(d.tvd); }
  if (!formation && c.terminating_formation) formation = titleCase(c.terminating_formation);
  if (!formation && c.projected_formation) formation = titleCase(c.projected_formation);
  if (!formation) {
    const [loc] = await safe("loc", bq(LOC_SQL, { l }));
    if (loc && loc.lat != null) {
      const near = await safe("gfa near", bq(GFA_NEAR_SQL, { lat: loc.lat, lon: loc.lon }));
      const below = totalDepth ? near.filter((p) => p.tvd <= totalDepth) : near;
      const d = below.length ? below[below.length - 1] : null;
      if (d) { formation = shortFormation(d.name); formationTvd = r1(d.tvd); }
    }
  }
  const months = prod.map((p) => ({ m: p.m, oil: r1(p.oil) || 0, gas: r1(p.gas) || 0, water: r1(p.water) || 0 })).reverse();
  const hasProd = months.some((p) => p.oil > 0 || p.gas > 0 || p.water > 0);
  return {
    licence: l,
    name: titleCase(i.well_name), operator: titleCase(i.licensee_name),
    status: code(MODES, i.well_status_mode) || nice(i.licence_status), statusDate: i.well_status_date || null, licenceStatus: nice(i.licence_status),
    fluid: code(FLUIDS, i.well_status_fluid) || nice(c.well_substance),
    wellType: nice(c.drilling_operation_type) || nice(i.horizontal_drill),
    spud: i.spud_date || null,
    td: totalDepth, tvd: r1(td[0]?.tvd) || r1(i.max_true_vertical_depth),
    formation, formationTvd,
    production: hasProd ? months : [],
    frac: frac.length ? { jobs: frac.map((f) => ({ start: f.start_date, end: f.end_date, stages: f.stages || null, water: r1(f.water) })), purposes: fracPurp.map((p) => titleCase(p.purpose)) } : null,
    pressureTests: pt.map((t) => ({ date: t.test_date, kind: titleCase(t.kind), kpa: t.kpa ? Math.round(t.kpa) : null, depth: r1(t.depth) })),
  };
}

export const wpAerWell = onCall({ ...callable, timeoutSeconds: 60, memory: "512MiB" }, async (request) => {
  await requireMiniApp(request, "wellPlanner");
  const l = licenceId(request.data?.licence);
  if (!l) throw new HttpsError("invalid-argument", "Choose a well.");
  return cached("aerwell" + l, 30 * 60_000, () => detail(l));
});
