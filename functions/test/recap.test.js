import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyDocMutation,
  expandOneDocWell,
  formatDateWithYear,
  formatRigLabel,
  guardReadOnlySql,
  needsCompaction,
  normalizeDocState,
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
