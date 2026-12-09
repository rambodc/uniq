import assert from "node:assert/strict";
import { test } from "node:test";
import { DATASETS, buildFiles, chartData, datasetsFor, dryRunProblem, hideLinks, mapPoints, systemPrompt, TOOLS } from "../aer-answer.js";
import { mapSvg, outlineText, svgToPng, textWidth } from "../aer-files.js";
import { indexRow } from "../aer-index.js";

const ref = (datasetId, tableId = "t") => ({ statistics: { totalBytesProcessed: "10", query: { statementType: "SELECT", referencedTables: [{ projectId: "uniqenergy-de71c", datasetId, tableId }] } } });

test("app data is readable only with the Wells mini app, and nothing but aer and wells ever is", () => {
  assert.deepEqual(datasetsFor(["aer"]), ["aer"]);
  assert.deepEqual(datasetsFor(["aer", "wells", "inventory"]), ["aer", "wells"]);
  assert.match(dryRunProblem(ref("wells", "well_index")), /Only tables/);
  assert.equal(dryRunProblem(ref("wells", "well_index"), undefined, DATASETS.withWells), null);
  for (const other of ["inventoryBot", "inventory", "mim", "xpress"]) assert.match(dryRunProblem(ref(other), undefined, DATASETS.withWells), /Only tables/);
});

test("the prompt brings app data into scope only for Wells users and keeps Inventory Bot out", () => {
  const withWells = systemPrompt("2026-12-08", { wells: true });
  assert.match(withWells, /wells\.well_index/);
  assert.match(withWells, /not loaded yet/);
  assert.match(withWells, /Never match an SK well to an Alberta record by licence/);
  assert.match(withWells, /Never read or mention Inventory Bot data/);
  const without = systemPrompt("2026-12-08");
  assert.doesNotMatch(without, /WELLS_TABLES|wells\.well_index/);
  assert.match(without, /does not have the Wells app/);
  const files = TOOLS.find((t) => t.function.name === "final_answer").function.parameters.properties.files.items.properties.kind.enum;
  assert.deepEqual(files, ["csv", "xlsx", "chart", "report_pdf"]);
});

test("report links and their tokens never reach the model", () => {
  const out = hideLinks({ columns: ["name", "pdf_url", "note"], rows: [["R1", "https://firebasestorage.googleapis.com/v0/b/x/o/a?alt=media&token=abc", "see https://x.y/z?token=1 here"]] });
  assert.deepEqual(out.rows[0], ["R1", "[hidden]", "see [link hidden] here"]);
});

test("chart and map rows turn into series and labelled points", () => {
  const wide = chartData({ columns: ["month", "oil_m3", "water_m3"], rows: [["2026-01", 1, 2], ["2026-02", 3, 4]] }, { x: "month", y: ["oil_m3"] });
  assert.deepEqual(wide, { x: ["2026-01", "2026-02"], series: [{ name: "oil_m3", values: [1, 3] }] });
  const long = chartData({ columns: ["m", "well", "oil"], rows: [["a", "W1", 1], ["a", "W2", 2], ["b", "W1", 3]] }, { x: "m", series_by: "well", value: "oil" });
  assert.deepEqual(long.series, [{ name: "W1", values: [1, 3] }, { name: "W2", values: [2, null] }]);
  const points = mapPoints({ columns: ["label", "lat", "lon", "role", "approx"], rows: [["T", 52.93, -108.44, "app", false], ["N1", 52.94, -108.45, "public", true], ["bad", null, 1, "public", false]] });
  assert.equal(points.length, 2);
  assert.equal(points[0].role, "target");
  assert.equal(points[1].approx, true);
  assert.throws(() => mapPoints({ columns: ["name"], rows: [] }), /no column "label"/);
});

test("files are built from SELECTs and saved under the chat: csv, xlsx, map, chart, pdf and an existing report", async () => {
  const saved = [];
  const bigQuery = { query: async (sql) => (sql.includes("MAP")
    ? { columns: ["label", "lat", "lon", "role", "approx"], rows: [["Target", 52.931, -108.444, "target", false], ["N1", 52.94, -108.43, "public", true]], totalRows: 2, truncated: false, bytes: 5 }
    : { columns: ["month", "oil_m3"], rows: [["2026-01", 10], ["2026-02", 12]], totalRows: 2, truncated: false, bytes: 5 }) };
  const saveFile = async (name, body, type) => { saved.push({ name, type, size: body.length, head: body.subarray(0, 4).toString("latin1") }); return { path: `aer/u/c/m/${name}`, size: body.length }; };
  const fetchDocument = async (well, key) => (key === "r1" ? { name: "Report 12", buffer: Buffer.from("%PDF-1.4 x"), contentType: "application/pdf", note: "Daily report" } : null);
  const specs = [
    { kind: "pdf", name: "summary", title: "Summary" },
    { kind: "csv", name: "prod", sql: "SELECT 1" },
    { kind: "xlsx", name: "prod", sheets: [{ name: "Production", sql: "SELECT 1" }, { name: "Wells", sql: "SELECT 2" }] },
    { kind: "map", name: "around", title: "Around target", sql: "SELECT MAP FROM aer.v_well_locations_approx" },
    { kind: "chart", name: "trend", sql: "SELECT 1 FROM aer.v_sk_well_production_monthly", chart: { type: "line", x: "month", y: ["oil_m3"] } },
    { kind: "report_pdf", well_id: "w1", doc_key: "r1" },
  ];
  const { blocks, bytes } = await buildFiles(specs, { bigQuery, saveFile, fetchDocument, answer: { text: "Answer", tables: [{ columns: ["a"], rows: [[1]] }], sources: [{ name: "Petrinex" }] } });
  assert.deepEqual(blocks.map((b) => `${b.type}:${b.name}`), ["file:prod.csv", "file:prod.xlsx", "image:around.png", "image:trend.png", "file:Report_12.pdf", "file:summary.pdf"]);
  assert.equal(saved.find((s) => s.name === "around.png").head, "\x89PNG");
  assert.equal(saved.find((s) => s.name === "summary.pdf").head, "%PDF");
  assert.equal(saved.find((s) => s.name === "prod.xlsx").head.slice(0, 2), "PK");
  assert.ok(bytes >= 25);
  await assert.rejects(() => buildFiles([{ kind: "report_pdf", well_id: "w1", doc_key: "nope" }], { bigQuery, saveFile, fetchDocument }), /No document/);
  await assert.rejects(() => buildFiles([{ kind: "report_pdf", well_id: "w1", doc_key: "r1" }], { bigQuery, saveFile }), /not available/);
  await assert.rejects(() => buildFiles(Array.from({ length: 9 }, () => ({ kind: "csv", sql: "SELECT 1" })), { bigQuery, saveFile }), /At most 8/);
  const money = { query: async () => ({ columns: ["well", "unit_price"], rows: [], totalRows: 0, truncated: false, bytes: 0 }) };
  await assert.rejects(() => buildFiles([{ kind: "csv", sql: "SELECT 1" }], { bigQuery: money, saveFile }), /money column/);
});

test("the map is drawn from coordinates with a scale bar and labels", () => {
  const svg = mapSvg({ title: "T", points: [{ label: "Target", lat: 52.93, lon: -108.44, role: "target" }, { label: "N1", lat: 52.95, lon: -108.41, role: "public", approx: true }] });
  assert.match(svg, /km/);
  assert.match(svg, /≈ N1/);
  assert.ok(svgToPng(svg).length > 1000);
  // Letters are drawn as outlines from the bundled font, so any server renders the same text.
  const outlined = outlineText(svg);
  assert.equal(outlined.includes("<text"), false);
  assert.match(outlined, /<path transform="translate\(/);
  assert.ok(textWidth("SRLMEOTA", 13, true) > textWidth("SRLMEOTA", 13));
});

test("well index rows copy only index fields", () => {
  const row = indexRow({ id: "w1", name: "A", status: "active", lat: "52.1", reports: 3.2, spud: "2026-01-02", secret: "x" }, "2026-12-08T00:00:00Z");
  assert.equal(row.lat, 52.1);
  assert.equal(row.report_count, 3);
  assert.equal(row.spud_date, "2026-01-02");
  assert.equal("secret" in row, false);
});
