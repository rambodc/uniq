import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  applyDocMutation,
  expandOneDocWell,
  formatDateWithYear,
  formatRigLabel,
  guardReadOnlySql,
  needsCompaction,
  extractXlsxText,
  normalizeDocState,
  convertLsdLocations,
  formatReferencedContext,
  sanitizeReferences,
  wellLatLng,
  summarizeWellDocuments,
  summarizeWellProducts,
  summarizeWellReports,
  summarizeWellTickets,
  buildHistoryLlmMessages,
  buildUserMultimodalContent,
  collectReferencedImageUrls,
  isSafeHttpsUrl,
  parseWebSearchResponse,
  sanitizeSourceImageUrls,
} from "../recap.js";

test("formatRigLabel formats <Short Drilling Co> <Rig #>", () => {
  assert.equal(formatRigLabel("Precision Drilling Corp.", "Rig 22"), "Precision 22");
  assert.equal(formatRigLabel("Stampede Drilling", "3"), "Stampede 3");
  assert.equal(formatRigLabel("Savanna Energy Services", "Savanna 418"), "Savanna 418");
  assert.equal(formatRigLabel("", "Rig #12"), "12");
});

test("formatDateWithYear always includes the year", () => {
  assert.equal(formatDateWithYear("2026-12-14"), "Dec 14, 2026");
  assert.equal(formatDateWithYear({ _seconds: 1765713600 }), "Dec 14, 2025");
});

test("guardReadOnlySql allows SELECT/WITH and blocks writes/DDL", () => {
  assert.match(guardReadOnlySql("SELECT licence_number FROM aer.aer_st1_licences"), /LIMIT 50$/);
  assert.equal(guardReadOnlySql("WITH a AS (SELECT 1) SELECT * FROM a LIMIT 10"), "WITH a AS (SELECT 1) SELECT * FROM a LIMIT 10");
  assert.throws(() => guardReadOnlySql("DELETE FROM aer.aer_st1_licences"), /Only read-only/);
  assert.throws(() => guardReadOnlySql("SELECT 1; DROP TABLE x"), /Multiple SQL/);
  assert.throws(() => guardReadOnlySql("SELECT * FROM x -- ok\nUPDATE y SET a=1"), /blocked/i);
});

test("expandOneDocWell unpacks reports and inventory", () => {
  const main = {
    wellName: "Test Well 10-12",
    layout: "onedoc-v1",
    x: {
      reports: JSON.stringify({ sec: [{ density: 1120 }], r: [["r1", { reportNumber: 1, date: "2026-11-05" }, { mudProperties: 0 }]] }),
      inv: JSON.stringify({ rows: [{ name: "UniPAC LVD", used: 14, price: 85 }], r: [["r1", [["p1", { part: "main", i: "0" }]]]] }),
    },
  };
  const exp = expandOneDocWell(main);
  assert.equal(exp.root.wellName, "Test Well 10-12");
  assert.equal(exp.root.x, undefined);
  assert.equal(exp.reports.r1.mudProperties.density, 1120);
  assert.equal(exp.inventory.r1.p1.lines[0].name, "UniPAC LVD");
});

test("applyDocMutation supports header, append, update, reorder, delete", () => {
  const doc = normalizeDocState({});
  applyDocMutation(doc, "set_document_header", { title: "10-12 Recap", wellName: "10-12-065-22W5" });
  assert.equal(doc.title, "10-12 Recap");
  const add = applyDocMutation(doc, "append_blocks", {
    blocks: [
      { id: "b1", type: "text", heading: "Summary", html: "<p>Hello</p>" },
      { id: "b2", type: "kpi_row", heading: "KPIs", items: [{ label: "Cost", value: "$42,000" }] },
    ],
  });
  assert.deepEqual(add.addedIds, ["b1", "b2"]);
  applyDocMutation(doc, "update_block", { blockId: "b1", patch: { heading: "Executive Summary" } });
  assert.equal(doc.blocks[0].heading, "Executive Summary");
  applyDocMutation(doc, "reorder_blocks", { blockIds: ["b2", "b1"] });
  assert.deepEqual(doc.blocks.map((b) => b.id), ["b2", "b1"]);
  applyDocMutation(doc, "delete_blocks", { blockIds: ["b2"] });
  assert.deepEqual(doc.blocks.map((b) => b.id), ["b1"]);
});

test("needsCompaction triggers after 14 messages", () => {
  const small = Array.from({ length: 6 }, (_, i) => ({ role: "user", content: `msg ${i}` }));
  const large = Array.from({ length: 15 }, (_, i) => ({ role: "user", content: `msg ${i}` }));
  assert.equal(needsCompaction(small), false);
  assert.equal(needsCompaction(large), true);
});

test("summarizeWellReports/Products read real Uniq Wells onedoc field names", () => {
  const fixture = JSON.parse(readFileSync(new URL("../../src/wells/onedoc.fixture.json", import.meta.url), "utf8"));
  const fx = expandOneDocWell(fixture.main);
  const fxReports = summarizeWellReports(fx.reports);
  assert.equal(fxReports.length, 2);
  assert.equal(fxReports[0].date, "Jan 1, 2026");
  const fxProducts = summarizeWellProducts(fx);
  assert.equal(fxProducts.products.find((p) => p.name === "Gel")?.used, 6);

  // Same packed onedoc-v1 layout as real wells, with the real report / inventory / document field names.
  const mud = { density: 1120, funnelViscosity: 45, plasticVis: 14, yieldPoint: 8, fluidLoss: 6, phStripMeter: 9.5, temprature: 30, depthTVD: 1800, time: "08:00" };
  const main = {
    name: "Summerland HZ Gift 14-26-79-12",
    layout: "onedoc-v1",
    pricingVersion: "indoc-1.0.0",
    x: {
      reports: JSON.stringify({
        sec: [{ waterbasedunweighted: { density: 0 }, oilbased: mud }, { summary: "Drilled ahead.", recommendation: "Keep density." }],
        r: [
          ["r1", { reportNumber: 1, reportDay: "2026-11-05", propertyType: "OilBased", holeSectionType: "Main", drilling: { drillinginfo: { depthMD: 2100, inclination: 88, activity: "Drilling" } }, volumes: { totalLosses: 12.5, totalTankVol: 60, downhole: 4 }, costs: { dailyProductCost: 1000, dailyServiceCost: 750, dailyTotalCost: 1750, totalProductCost: 1000, totalServiceCost: 750, totalDailyCosts: 1750 }, services: { price: 750, priceConsultant: 500 } }, { mudProperties: 0, notes: 1 }],
        ],
      }),
      inv: JSON.stringify({ rows: [], r: [["r1", [["used", { raw: { part: "used", value: { 0: { productname: "Barite", unit: "40 kg", used: 10 }, 1: { productname: "Lime", unit: "22 kg", used: 0 } } } }], ["initials", { raw: { part: "initials", lines: [{ productname: "Barite", unit: "40 kg", price: 32.5 }] } }]]]] }),
      "g.documents": JSON.stringify([["page-000", { entries: [{ source: "pdfs", key: "a", name: "Report #1", date: "2026-11-05_10-00-00" }, { source: "tickets", key: "b", name: "Delivery ticket", date: "2026-11-05_11-00-00" }] }]]),
      "g.inventory": JSON.stringify([["received", { entries: [{ ticket: "NK-1", kind: "received", date: "2026-11-04", reportNumber: 1, products: [{ name: "Barite", qty: 100, unit: "40 kg" }] }] }]]),
    },
  };
  const exp = expandOneDocWell(main);
  const reports = summarizeWellReports(exp.reports);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].depthMd, 2100);
  assert.equal(reports[0].density, 1120);
  assert.equal(reports[0].losses, 12.5);
  assert.equal(reports[0].activeVolume, 60);
  assert.equal(reports[0].dailyTotalCost, 1750);
  assert.equal(reports[0].cumTotalCost, 1750);
  assert.equal(reports[0].dailyService.price, 750);
  const products = summarizeWellProducts(exp);
  assert.deepEqual(products.products, [{ name: "Barite", unit: "40 kg", used: 10, unitPrice: 32.5, totalCost: 325 }]);
  assert.equal(products.chemicalCost, 1000);
  assert.equal(products.servicesCost, 750);
  assert.equal(products.totalWellCost, 1750);
  assert.equal(products.byReport[0].productsUsed.length, 1);
  assert.deepEqual(summarizeWellTickets(exp).map((t) => t.name), ["Delivery ticket", "NK-1"]);
  assert.deepEqual(summarizeWellDocuments(exp).map((d) => d.name), ["Report #1"]);
});

test("normalizeDocState supports location_map, wellbore_3d, wellbore_2d, and expanded chart types", () => {
  const doc = normalizeDocState({
    title: "Recap v2 Test",
    blocks: [
      { id: "m1", type: "location_map", heading: "Map", centerLat: 55.82, centerLng: -115.63, zoom: 11, mapStyle: "satellite", targetWell: { name: "14-26", lat: 55.82, lng: -115.63 }, offsetWells: [{ name: "12-23", lat: 55.84, lng: -115.68, distanceKm: 3.1 }] },
      { id: "w3", type: "wellbore_3d", heading: "3D", wellName: "14-26", mdTotal: 3480, tvdTotal: 1920, kopMd: 1300, casingStrings: [{ name: "Surface", depthMd: 420 }] },
      { id: "w2", type: "wellbore_2d", heading: "2D", wellName: "14-26", mdTotal: 3480, tvdTotal: 1920, kopMd: 1300, horizontalDeparture: 1850, formations: [{ name: "Dunvegan", tvd: 1200 }] },
      { id: "c1", type: "chart", heading: "Stacked", chartType: "stacked_bar", labels: ["Surface", "Main"], series: [{ name: "Barite", values: [1000, 5000] }] },
      { id: "c2", type: "chart", heading: "Combo", chartType: "combo", y2Label: "Cumulative ($)", labels: ["D1", "D2"], series: [{ name: "Daily", values: [100, 200] }, { name: "Cum", values: [100, 300], asLine: true }] },
      { id: "c3", type: "chart", heading: "Top", chartType: "horizontal_bar", labels: ["Barite"], series: [{ name: "Spend", values: [32800] }] },
    ],
  });
  assert.equal(doc.blocks.length, 6);
  assert.equal(doc.blocks[0].type, "location_map");
  assert.equal(doc.blocks[0].mapStyle, "satellite");
  assert.equal(doc.blocks[0].offsetWells.length, 1);
  assert.equal(doc.blocks[1].type, "wellbore_3d");
  assert.equal(doc.blocks[2].type, "wellbore_2d");
  assert.equal(doc.blocks[3].chartType, "stacked_bar");
  assert.equal(doc.blocks[4].chartType, "combo");
  assert.equal(doc.blocks[4].y2Label, "Cumulative ($)");
  assert.equal(doc.blocks[5].chartType, "horizontal_bar");
});

test("extractXlsxText parses CSV and XLSX buffers cleanly via SheetJS", async () => {
  const csv = Buffer.from("Product,Used,Cost\nBarite,10,325\nLime,5,90\n", "utf8");
  const out = extractXlsxText(csv);
  assert.match(out, /Barite | 10 | 325/);
  assert.match(out, /Lime | 5 | 90/);
});

test("convert_lsd_to_latlng converts 10-25-067-11W5 to valid Alberta lat/lng", () => {
  const [hit, uwi, bad] = convertLsdLocations(["10-25-067-11W5", "100/10-25-067-11W5/00", "not a location"]);
  assert.equal(hit.ok, true);
  assert.equal(hit.location, "10-25-067-11W5");
  assert.ok(hit.lat > 49 && hit.lat < 60, `lat ${hit.lat} should be in Alberta`);
  assert.ok(hit.lng < -110 && hit.lng > -120, `lng ${hit.lng} should be west of W5`);
  assert.equal(uwi.ok, true);
  assert.equal(uwi.lat, hit.lat);
  assert.equal(bad.ok, false);
  assert.ok(bad.error);
  const many = convertLsdLocations(Array.from({ length: 60 }, () => "10-25-067-11W5"));
  assert.equal(many.length, 50);
});

test("get_uniq_well_detail reads longitude stored as root.lon / derived.lon", () => {
  assert.deepEqual(wellLatLng({ lat: 54.8, lon: -115.5 }), { lat: 54.8, lng: -115.5 });
  assert.deepEqual(wellLatLng({ derived: { lat: 53.1, lon: -114.2 } }), { lat: 53.1, lng: -114.2 });
  assert.deepEqual(wellLatLng({ lng: -113, lon: -115 }), { lat: null, lng: -113 });
  assert.deepEqual(wellLatLng({}), { lat: null, lng: null });
});

test("sanitizeReferences cleans, caps and dedupes references", () => {
  assert.deepEqual(sanitizeReferences(undefined), []);
  assert.deepEqual(sanitizeReferences("nope"), []);
  const refs = sanitizeReferences([
    { blockId: " t1 ", blockType: "table", blockLabel: "Mud Materials & Cost" },
    { blockId: "t1", blockType: "table", blockLabel: "Mud Materials & Cost" },
    { blockId: "w1", blockType: "well_info", blockLabel: "Well Info", quotedText: "  4,215 m\n MD " },
    { blockId: "" },
    null,
  ]);
  assert.equal(refs.length, 2);
  assert.equal(refs[0].blockId, "t1");
  assert.equal(refs[1].quotedText, "4,215 m MD");
});

test("formatReferencedContext lists block ids, positions and highlighted text", () => {
  const blocks = [{ id: "a", type: "text" }, { id: "t1", type: "table", heading: "Mud Materials & Cost" }, { id: "w1", type: "well_info" }];
  const out = formatReferencedContext(sanitizeReferences([
    { blockId: "t1", blockType: "table", blockLabel: "Mud Materials & Cost" },
    { blockId: "w1", blockType: "well_info", blockLabel: "Well Info", quotedText: "4,215 m MD" },
    { blockId: "header", blockType: "header", blockLabel: "Document Header", quotedText: "Post-Well Recap" },
    { blockId: "gone", blockType: "chart", blockLabel: "Old Chart" },
  ]), blocks);
  assert.ok(out.startsWith("[REFERENCED IN DOCUMENT]"));
  assert.ok(out.includes('blockId "t1" — type: table, label: "Mud Materials & Cost", position 2 of 3 (index 1)'));
  assert.ok(out.includes('highlighted text: "4,215 m MD"'));
  assert.ok(out.includes("the document header"));
  assert.ok(out.includes("no longer in the document"));
  assert.equal(formatReferencedContext([], blocks), "");
});

test("isSafeHttpsUrl & sanitizeSourceImageUrls allow safe https URLs and reject unsafe ones", () => {
  assert.equal(isSafeHttpsUrl("https://firebasestorage.googleapis.com/v0/b/x/o/img.png?alt=media&token=abc"), true);
  assert.equal(isSafeHttpsUrl("http://example.com/a.png"), false);
  assert.equal(isSafeHttpsUrl("https://localhost/a.png"), false);
  assert.equal(isSafeHttpsUrl("https://127.0.0.1/a.png"), false);
  assert.equal(isSafeHttpsUrl("https://192.168.1.5/a.png"), false);
  assert.equal(isSafeHttpsUrl("https://10.0.0.1/a.png"), false);
  assert.equal(isSafeHttpsUrl("data:image/png;base64,abc"), false);

  const cleaned = sanitizeSourceImageUrls([
    "https://firebasestorage.googleapis.com/a.png",
    "https://firebasestorage.googleapis.com/a.png",
    "http://insecure.example.com/b.png",
    "https://firebasestorage.googleapis.com/b.png",
    "https://firebasestorage.googleapis.com/c.png",
    "https://firebasestorage.googleapis.com/d.png",
    "https://firebasestorage.googleapis.com/e.png",
  ]);
  assert.equal(cleaned.length, 4);
  assert.equal(cleaned[0], "https://firebasestorage.googleapis.com/a.png");
  assert.equal(cleaned[3], "https://firebasestorage.googleapis.com/d.png");
});

test("collectReferencedImageUrls & formatReferencedContext include imageSrc for referenced image blocks", () => {
  const imgUrl = "https://firebasestorage.googleapis.com/v0/b/uniq/o/cover.jpg?alt=media&token=123";
  const blocks = [
    { id: "img1", type: "image", heading: "Rig Photo", src: imgUrl },
    { id: "t1", type: "table", heading: "Costs" },
  ];
  const refs = sanitizeReferences([
    { blockId: "img1", blockType: "image", blockLabel: "Rig Photo" },
    { blockId: "t1", blockType: "table", blockLabel: "Costs" },
  ]);
  const imgs = collectReferencedImageUrls(refs, blocks);
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].url, imgUrl);
  const ctx = formatReferencedContext(refs, blocks);
  assert.ok(ctx.includes(`imageSrc: "${imgUrl}"`));
});

test("buildUserMultimodalContent attaches detail:high image_url parts and deduplicates", () => {
  assert.equal(buildUserMultimodalContent("Hello", []), "Hello");
  const out = buildUserMultimodalContent("Fix this", [
    { url: "https://firebasestorage.googleapis.com/a.png" },
    { url: "https://firebasestorage.googleapis.com/a.png" },
    { url: "data:image/png;base64,AAA" },
  ]);
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 3);
  assert.deepEqual(out[0], { type: "text", text: "Fix this" });
  assert.deepEqual(out[1], { type: "image_url", image_url: { url: "https://firebasestorage.googleapis.com/a.png", detail: "high" } });
  assert.deepEqual(out[2], { type: "image_url", image_url: { url: "data:image/png;base64,AAA", detail: "high" } });
});

test("buildHistoryLlmMessages preserves image URLs in text and attaches recent vision parts", () => {
  const mk = (n) => ({
    role: "user",
    content: `Turn ${n}`,
    attachments: [{ name: `p${n}.png`, mimeType: "image/png", storageUrl: `https://firebasestorage.googleapis.com/p${n}.png` }],
  });
  const history = [mk(1), { role: "assistant", content: "ok" }, mk(2), mk(3)];
  const msgs = buildHistoryLlmMessages(history, 2);
  assert.equal(typeof msgs[0].content, "string");
  assert.ok(msgs[0].content.includes("https://firebasestorage.googleapis.com/p1.png"));
  assert.ok(Array.isArray(msgs[2].content));
  assert.equal(msgs[2].content[1].image_url.url, "https://firebasestorage.googleapis.com/p2.png");
  assert.equal(msgs[2].content[1].image_url.detail, "high");
  assert.ok(Array.isArray(msgs[3].content));
  assert.equal(msgs[3].content[1].image_url.url, "https://firebasestorage.googleapis.com/p3.png");
});

test("parseWebSearchResponse extracts clean summary and deduplicated sources", () => {
  const payload = {
    output: [
      { type: "web_search_call", id: "ws_1" },
      {
        type: "message",
        content: [
          {
            type: "output_text",
            text: "WTI crude is trading at $80.90/bbl today.[[1]](https://www.oilpriceapi.com/live/wti) Analysts note steady demand.[[2]](https://example.org/oil)",
            annotations: [
              { type: "url_citation", url: "https://www.oilpriceapi.com/live/wti", title: "1" },
              { type: "url_citation", url: "https://example.org/oil", title: "Energy Market Brief" },
              { type: "url_citation", url: "https://example.org/oil", title: "Duplicate" },
            ],
          },
        ],
      },
    ],
  };
  const { summary, sources } = parseWebSearchResponse(payload);
  assert.equal(summary, "WTI crude is trading at $80.90/bbl today. Analysts note steady demand.");
  assert.equal(sources.length, 2);
  assert.deepEqual(sources[0], { title: "oilpriceapi.com", url: "https://www.oilpriceapi.com/live/wti" });
  assert.deepEqual(sources[1], { title: "Energy Market Brief", url: "https://example.org/oil" });
});
