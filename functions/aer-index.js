// Copies the Wells index (all mud man app wells, wellsApp/main/index/{page}.rows) into BigQuery wells.well_index so AER's
// Grok can count and find every well, and keeps the view wells.v_well_links that turns each well's LSD/UWI into the
// Petrinex uwi_key. Detail tables (wells.wells, reports, ...) hold only the wells loaded so far; well_index has all of them.
// Runs daily (aerWellIndexSync) and replaces the table each time. Reads Firestore, writes only these two BigQuery objects.

export const INDEX_TABLE = { project: "uniqenergy-de71c", dataset: "wells", table: "well_index", location: "northamerica-northeast2" };
export const INDEX_SCHEMA = [
  ["well_id", "STRING"], ["name", "STRING"], ["lsd", "STRING"], ["licence", "STRING"], ["operator", "STRING"], ["contractor", "STRING"], ["rig", "STRING"],
  ["status", "STRING"], ["province", "STRING"], ["field", "STRING"], ["formation", "STRING"], ["spud_date", "DATE"], ["released_date", "DATE"],
  ["total_depth_m", "FLOAT"], ["lat", "FLOAT"], ["lon", "FLOAT"], ["report_count", "INTEGER"], ["first_report_date", "DATE"], ["last_report_date", "DATE"],
  ["source", "STRING"], ["indexed_at", "TIMESTAMP"],
].map(([name, type]) => ({ name, type }));

const day = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v) => (v == null || v === "" ? null : String(v).slice(0, 500));

/** One index row (Firestore) -> one BigQuery row. Never copies anything that is not in the index. */
export function indexRow(row, stamp) {
  const reports = num(row.reports);
  return {
    well_id: String(row.id), name: str(row.name), lsd: str(row.lsd), licence: str(row.licence), operator: str(row.operator), contractor: str(row.contractor), rig: str(row.rig),
    status: str(row.status), province: str(row.province), field: str(row.field), formation: str(row.formation), spud_date: day(row.spud), released_date: day(row.released),
    total_depth_m: num(row.td), lat: num(row.lat), lon: num(row.lon), report_count: reports == null ? null : Math.round(reports), first_report_date: day(row.firstReport), last_report_date: day(row.lastReport),
    source: str(row.source), indexed_at: stamp,
  };
}

export async function readIndexRows(db) {
  const pages = await db.collection("wellsApp").doc("main").collection("index").get();
  const stamp = new Date().toISOString();
  const rows = [];
  for (const page of pages.docs.sort((a, b) => a.id.localeCompare(b.id))) for (const row of page.data().rows || []) if (row?.id) rows.push(indexRow(row, stamp));
  return rows;
}

export const LINKS_VIEW = `CREATE OR REPLACE VIEW \`uniqenergy-de71c.wells.v_well_links\` AS
SELECT i.well_id, i.name, i.status, i.province, i.operator, i.lsd, i.licence, i.lat, i.lon, i.last_report_date,
  IF(REGEXP_CONTAINS(i.lsd, r'^\\d[0-9A-Z]{2}/\\d{2}-\\d{2}-\\d{3}-\\d{2}W\\d/\\d+$'),
     CONCAT(SUBSTR(i.lsd, 2, 2), '/', REGEXP_EXTRACT(i.lsd, r'/(\\d{2}-\\d{2}-\\d{3}-\\d{2}W\\d)/'), '/', CAST(CAST(REGEXP_EXTRACT(i.lsd, r'/(\\d+)$') AS INT64) AS STRING)), NULL) AS uwi_key,
  NULLIF(LTRIM(REGEXP_REPLACE(IFNULL(i.licence, ''), r'\\D', ''), '0'), '') AS licence_digits,
  w.well_id IS NOT NULL AS details_loaded
FROM \`uniqenergy-de71c.wells.well_index\` i
LEFT JOIN \`uniqenergy-de71c.wells.wells\` w USING (well_id)`;

/** Replaces wells.well_index with the rows (multipart load job), waits for it, then refreshes the link view. */
export async function writeIndex(rows, { fetchImpl, getToken }) {
  const { project, dataset, table, location } = INDEX_TABLE;
  const token = await getToken();
  const config = { configuration: { load: { destinationTable: { projectId: project, datasetId: dataset, tableId: table }, sourceFormat: "NEWLINE_DELIMITED_JSON", writeDisposition: "WRITE_TRUNCATE", createDisposition: "CREATE_IF_NEEDED", schema: { fields: INDEX_SCHEMA }, destinationTableProperties: { description: "Every mud man app well from the Wells index (wellsApp/main/index), refreshed daily by aerWellIndexSync. Detail tables hold only loaded wells; see v_well_links.details_loaded." } } }, jobReference: { projectId: project, location } };
  const boundary = `aer${Date.now()}`;
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(config)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${rows.map((r) => JSON.stringify(r)).join("\n")}\n\r\n--${boundary}--\r\n`;
  const headers = { Authorization: `Bearer ${token}` };
  let res = await fetchImpl(`https://bigquery.googleapis.com/upload/bigquery/v2/projects/${project}/jobs?uploadType=multipart`, { method: "POST", headers: { ...headers, "Content-Type": `multipart/related; boundary=${boundary}` }, body });
  let job = await res.json();
  if (!res.ok) throw new Error(`index load failed: ${job?.error?.message || res.status}`);
  for (let i = 0; i < 60 && job.status?.state !== "DONE"; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    res = await fetchImpl(`https://bigquery.googleapis.com/bigquery/v2/projects/${project}/jobs/${job.jobReference.jobId}?location=${location}`, { headers });
    job = await res.json();
  }
  if (job.status?.errorResult) throw new Error(`index load failed: ${job.status.errorResult.message}`);
  res = await fetchImpl(`https://bigquery.googleapis.com/bigquery/v2/projects/${project}/queries`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ query: LINKS_VIEW, useLegacySql: false, location, timeoutMs: 30000 }) });
  if (!res.ok) throw new Error(`link view failed: ${(await res.json())?.error?.message || res.status}`);
  return { rows: rows.length };
}
