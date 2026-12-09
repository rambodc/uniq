import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { answerBlocks, readsTable, runAnswer, systemPrompt } from "../aer-answer.js";
import { buildXlsx, svgToPng } from "../aer-files.js";
import { ASSETS, assetDataUri, inlineAssets } from "../aer-assets.js";
import { OSM_ATTRIBUTION, OSM_USER_AGENT, makeTileSource, mapSpec, osmMapSvg, planMap, safeColor } from "../aer-maps.js";
import { renderDocument } from "../aer-render-client.js";

const grokReply = (message) => Response.json({ choices: [{ message }] });
const call = (id, name, args) => ({ tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const TILE = svgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cde3c8"/></svg>', 256);
const wells = { columns: ["label", "lat", "lon"], rows: [["TARGET 405", 53.3655, -110.0412], ["A 1-2", 53.3701, -110.0301], ["B 4-35", 53.3602, -110.052]], totalRows: 3, truncated: false, bytes: 5 };

test("every logo asset exists and is swapped for a data URI; unknown names are reported", () => {
  for (const name of Object.keys(ASSETS)) assert.match(assetDataUri(name), /^data:image\/png;base64,iVBOR/);
  const made = new Map([["map.png", { buffer: TILE, contentType: "image/png" }]]);
  const out = inlineAssets('<img src="asset://uniqenergy-logo"><div style="background:url(aer-file://map.png)"></div><img src="asset://nope"><img src="aer-file://other.png">', made);
  assert.doesNotMatch(out.html, /asset:\/\/uniqenergy-logo|aer-file:\/\/map\.png/);
  assert.deepEqual(out.missing, ["asset://nope", "aer-file://other.png"]);
});

test("map styles from Grok are checked: colours can't break out of the SVG; the OSM attribution and scale bar are always drawn", () => {
  assert.equal(safeColor("#0B6E2E", "x"), "#0B6E2E");
  assert.equal(safeColor("rgba(0, 10, 20, 0.5)", "x"), "rgba(0, 10, 20, 0.5)");
  assert.equal(safeColor('red" onload="alert(1)', "x"), "x");
  assert.equal(safeColor("url(http://evil)", "x"), "x");
  const spec = mapSpec({ title: "Wells", basemap: "dark", rings: { km: [1] }, legend: false, layers: [] }, [{ layer: { role: "target", color: "blue" }, points: [{ lat: 53.36, lon: -110.04, label: "T" }] }, { layer: { name: "Others" }, points: [{ lat: 53.37, lon: -110.03, label: "<b>x</b>" }] }]);
  const plan = planMap({ points: spec.layers.flatMap((l) => l.points.map((p) => ({ ...p, target: l.style.target }))), width: spec.width, height: spec.height, top: spec.titleBar.height, padding: spec.padding });
  const svg = osmMapSvg(spec, plan, plan.tiles.map((t) => ({ ...t, png: TILE })));
  assert.ok(svg.includes(OSM_ATTRIBUTION));
  assert.ok(svg.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert.match(svg, /1 km/);
  assert.throws(() => planMap({ points: [{ lat: 53, lon: -110 }, { lat: 60, lon: -100 }], width: 2400, height: 2400, zoom: 17 }), /tiles; the limit/);
});

test("OSM tiles: identifying User-Agent, cached in Storage, conditional request once expired", async () => {
  const store = new Map();
  const bucket = { file: (path) => ({
    exists: async () => [store.has(path)], getMetadata: async () => [{ metadata: store.get(path).meta }], download: async () => [store.get(path).buf],
    save: async (buf, o) => { store.set(path, { buf, meta: o.metadata.metadata }); }, setMetadata: async (m) => { store.get(path).meta = m.metadata; },
  }) };
  let clock = 1_000_000;
  const requests = [];
  const fetchImpl = async (url, init) => { requests.push({ url, headers: init.headers }); return requests.length === 1 ? new Response(TILE, { headers: { "cache-control": "max-age=60", etag: '"abc"' } }) : new Response(null, { status: 304, headers: { "cache-control": "max-age=60" } }); };
  const tiles = makeTileSource({ bucket, fetchImpl, now: () => clock });
  assert.deepEqual(await tiles(14, 3, 5), TILE);
  assert.equal(requests[0].url, "https://tile.openstreetmap.org/14/3/5.png");
  assert.equal(requests[0].headers["User-Agent"], OSM_USER_AGENT);
  assert.ok(store.has("aer-cache/osm/14/3/5.png"));
  const fresh = makeTileSource({ bucket, fetchImpl, now: () => clock });
  await fresh(14, 3, 5);
  assert.equal(requests.length, 1, "served from the Storage cache");
  clock += 120_000;
  const later = makeTileSource({ bucket, fetchImpl, now: () => clock });
  assert.deepEqual(await later(14, 3, 5), TILE);
  assert.equal(requests[1].headers["If-None-Match"], '"abc"');
});

test("render_map then create_document: the map is embedded in Grok's own HTML with the logo, data rows are injected, and both files are attached", async () => {
  const replies = [
    call("m", "render_map", { name: "closest_wells_map", title: "Closest wells", layers: [{ role: "target", sql: "SELECT 'T' label, lat, lon FROM v_well_locations_approx WHERE uwi_key = 'T'" }, { name: "Nearby", sql: "SELECT label, lat, lon FROM v_well_locations_approx", color: "#0B6E2E", shape: "diamond" }], basemap: "muted" }),
    call("d", "create_document", { name: "green_report", title: "Report", formats: ["pdf", "png"], html: '<!doctype html><html><head><style>body{background:#0B6E2E}</style></head><body><img src="asset://uniqenergy-logo-white"><img src="aer-file://closest_wells_map.png"><script>document.body.append(AER_DATA.rows.rows.length)</script></body></html>', data: [{ name: "rows", sql: "SELECT label FROM x" }] }),
    call("f", "final_answer", { text: "Here is the green report with the map." }),
  ];
  let n = 0;
  const rendered = [];
  const saved = [];
  const sent = [];
  const result = await runAnswer({
    apiKey: "k", fetchImpl: async (u, init) => { sent.push(JSON.parse(init.body).messages.at(-1)); return grokReply(replies[n++]); }, today: "d", question: "Make a nice PDF with a green theme, our logo and a map",
    bigQuery: { query: async (sql) => (/'T'/.test(sql) ? { ...wells, rows: [wells.rows[0]] } : { ...wells, rows: wells.rows.slice(1) }) },
    saveFile: async (name, body, type) => { saved.push({ name, type }); return { path: `p/${name}`, size: body.length }; },
    getTile: async () => TILE,
    render: async (req) => { rendered.push(req); return { pdf: Buffer.from("%PDF-1.7 x"), png: TILE, text: "Green report", pages: 3, blocked: [] }; },
  });
  assert.equal(result.kind, "done");
  assert.match(sent[1].content, /"embed":"aer-file:\/\/closest_wells_map.png"/);
  const html = rendered[0].html;
  assert.match(html, /<head><script>window\.AER_DATA = \{"rows":\{"columns":\["label","lat","lon"\]/);
  assert.equal((html.match(/data:image\/png;base64,/g) || []).length, 2);
  assert.doesNotMatch(html, /asset:\/\/|aer-file:\/\//);
  assert.deepEqual(rendered[0].formats, ["pdf", "png"]);
  assert.deepEqual(saved.map((s) => [s.name, s.type]), [["closest_wells_map.png", "image/png"], ["green_report.pdf", "application/pdf"], ["green_report.png", "image/png"]]);
  assert.deepEqual(result.blocks.map((b) => b.type), ["text", "image", "image", "file"]);
  assert.match(result.blocks.find((b) => b.type === "file").note, /3 pages/);
});

test("documents with dollar figures, unknown images or a missing map are sent back to Grok to fix", async () => {
  const replies = [
    call("a", "create_document", { name: "r", html: "<p>Cost $40 a barrel</p>" }),
    call("b", "create_document", { name: "r", html: '<img src="aer-file://map.png">' }),
    call("c", "create_document", { name: "r", html: "<p>Licences</p>" }),
    call("f", "final_answer", { text: "Here is the PDF." }),
    call("g", "final_answer", { text: "Here is the PDF." }),
  ];
  let n = 0;
  const sent = [];
  const result = await runAnswer({
    apiKey: "k", fetchImpl: async (u, init) => { sent.push(JSON.parse(init.body).messages.at(-1)); return grokReply(replies[Math.min(n++, replies.length - 1)]); }, today: "d", question: "PDF and a map of the licences",
    bigQuery: { query: async () => wells }, saveFile: async (name, body) => ({ path: name, size: body.length }), getTile: async () => TILE,
    render: async () => ({ pdf: Buffer.from("%PDF"), text: "Licences", pages: 1, blocked: [] }),
  });
  assert.match(sent[1].content, /dollar figure/);
  assert.match(sent[2].content, /Unknown image reference aer-file:\/\/map\.png/);
  assert.match(sent[4].content, /map: call render_map/);
  assert.equal(result.kind, "done");
});

test("a rendered page that shows a dollar figure from a script is rejected", async () => {
  const replies = [call("a", "create_document", { name: "r", html: "<script>document.write('$'+5)</script>" }), call("f", "final_answer", { text: "Done." })];
  let n = 0;
  const sent = [];
  await runAnswer({ apiKey: "k", fetchImpl: async (u, init) => { sent.push(JSON.parse(init.body).messages.at(-1)); return grokReply(replies[n++]); }, today: "d", question: "Summarize", bigQuery: { query: async () => wells }, saveFile: async (name, body) => ({ path: name, size: body.length }), render: async () => ({ pdf: Buffer.from("%PDF"), text: "$5", pages: 1, blocked: [] }) });
  assert.match(sent[1].content, /rendered document shows a dollar figure/);
});

test("Excel styling chosen by Grok is applied: title row, header colours, widths, zebra rows, number formats", async () => {
  const buf = await buildXlsx([{ name: "Licences", columns: ["Licence", "Depth (m)"], rows: [["0523664", 1500.5], ["0523665", 2000]], style: { title: "Recent licences", title_fill: "#0B6E2E", title_font_color: "#FFFFFF", header_fill: "#00BA00", header_font_color: "#FFFFFF", column_widths: [14, 12], zebra_fill: "#EEF7EE", number_formats: { "Depth (m)": "#,##0.0" }, tab_color: "#0B6E2E" } }]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buf);
  const sheet = book.getWorksheet("Licences");
  assert.equal(sheet.getCell("A1").value, "Recent licences");
  assert.equal(sheet.getCell("A2").fill.fgColor.argb, "FF00BA00");
  assert.equal(sheet.getCell("A2").font.color.argb, "FFFFFFFF");
  assert.equal(sheet.getColumn(1).width, 14);
  assert.equal(sheet.getCell("A4").fill.fgColor.argb, "FFEEF7EE");
  assert.equal(sheet.getCell("B3").numFmt, "#,##0.0");
});

test("the prompt gives Grok design control, the logos and the map tool, and keeps the no-prices rule", () => {
  const p = systemPrompt("2026-12-08");
  assert.match(p, /full design control/);
  assert.match(p, /asset:\/\/uniqenergy-logo /);
  assert.match(p, /render_map/);
  assert.match(p, /Follow the person's requested style exactly/);
  assert.match(p, /never contain prices or dollar figures/);
});

test("the render client sends an ID token and decodes the files; renderer errors go back to Grok", async () => {
  const seen = [];
  const ok = await renderDocument({ html: "<p>x</p>", formats: ["pdf"] }, { target: async () => "https://r", token: async (aud) => `tok-${aud}`, fetchImpl: async (url, init) => { seen.push(init.headers.Authorization); return Response.json({ pdf: Buffer.from("%PDF").toString("base64"), text: "x", pages: 1, blocked: [] }); } });
  assert.equal(seen[0], "Bearer tok-https://r");
  assert.equal(ok.pdf.toString(), "%PDF");
  await assert.rejects(() => renderDocument({ html: "x" }, { target: async () => "https://r", token: async () => "t", fetchImpl: async () => Response.json({ error: "Rendering took over 75 s", code: "timeout" }, { status: 422 }) }), (e) => e.code === "rejected" && /75 s/.test(e.message));
});

test("design review: Grok sees the rendered pages (blank pages flagged) and a corrected document with the same name replaces the first", async () => {
  const replies = [
    call("d1", "create_document", { name: "report", html: "<p>Licences v1</p>" }),
    { content: "The table is cramped and page 2 is blank." },
    call("d2", "create_document", { name: "report", html: "<p>Licences v2</p>" }),
    call("f", "final_answer", { text: "Here is the report." }),
  ];
  let n = 0;
  const sent = [];
  const saved = [];
  const jpeg = "data:image/jpeg;base64,/9j/AAAA";
  const result = await runAnswer({
    apiKey: "k", fetchImpl: async (u, init) => { sent.push(JSON.parse(init.body).messages.at(-1)); return grokReply(replies[n++]); }, today: "d", question: "Nice PDF report",
    bigQuery: { query: async () => wells }, saveFile: async (name, body) => { saved.push(name); return { path: name, size: body.length }; },
    render: async (req) => ({ pdf: Buffer.from(`%PDF ${req.html.includes("v2") ? 2 : 1}`), text: "Licences", pages: 2, blocked: [], previews: req.previews ? [jpeg, jpeg] : [], previewInk: [0.4, 0.001] }),
  });
  const review = sent[1];
  assert.equal(review.role, "user");
  assert.deepEqual(review.content.map((c) => c.type), ["text", "image_url", "image_url"]);
  assert.match(review.content[0].text, /page 2 is blank or nearly blank/);
  assert.match(sent[2].content, /Act on that review/);
  assert.equal(result.kind, "done");
  const files = result.blocks.filter((b) => b.type === "file");
  assert.deepEqual(files.map((f) => f.name), ["report.pdf"]);
  assert.deepEqual(saved, ["report.pdf", "report.pdf"]);
});

test("map layers must read a table, not typed-in coordinates; aer-file links are dropped from the chat text", () => {
  assert.equal(readsTable("SELECT 52.9 AS lat, -108.4 AS lon, 'x' AS label UNION ALL SELECT 1, 2, 'y'"), false);
  assert.equal(readsTable("SELECT lat_approx AS lat FROM aer.v_well_locations_approx WHERE uwi_key = 'a'"), true);
  assert.equal(readsTable("select lat from `uniqenergy-de71c.wells.v_well_links`"), true);
  assert.equal(answerBlocks({ text: "See the map. aer-file://m.png The wells are close." })[0].text, "See the map. The wells are close.");
});
