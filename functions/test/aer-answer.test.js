import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWER_LIMITS, AnswerError, answerBlocks, csvName, decodeRows, dryRunProblem, makeBigQuery, queryParameters, runAnswer, sqlProblem, systemPrompt, toCsv, TOOLS } from "../aer-answer.js";

test("only one read-only SELECT passes the text check", () => {
  assert.equal(sqlProblem("SELECT 1"), null);
  assert.equal(sqlProblem("WITH a AS (SELECT 1 x) SELECT * FROM a;"), null);
  assert.equal(sqlProblem("select well_name from petrinex_well_infrastructure where well_name = 'DROP TABLE x; --'"), null);
  assert.match(sqlProblem("DELETE FROM aer.x WHERE true"), /SELECT/);
  assert.match(sqlProblem("SELECT 1; DROP TABLE aer.x"), /one statement/);
  assert.match(sqlProblem("SELECT * FROM `region-us`.INFORMATION_SCHEMA.JOBS"), /information_schema/i);
  assert.match(sqlProblem("SELECT * FROM EXTERNAL_QUERY('c', 'select 1')"), /external_query/i);
  assert.match(sqlProblem(""), /Empty/);
});

test("the dry run must read only the aer dataset, as a SELECT, under the bytes cap", () => {
  const ok = { statistics: { totalBytesProcessed: "1000", query: { statementType: "SELECT", referencedTables: [{ projectId: "uniqenergy-de71c", datasetId: "aer", tableId: "petrinex_volumetrics" }] } } };
  assert.equal(dryRunProblem(ok), null);
  assert.match(dryRunProblem({ statistics: { query: { statementType: "SELECT", referencedTables: [{ projectId: "bigquery-public-data", datasetId: "x", tableId: "y" }] } } }), /Only tables/);
  assert.match(dryRunProblem({ statistics: { query: { statementType: "INSERT" } } }), /SELECT/);
  assert.match(dryRunProblem({ statistics: { totalBytesProcessed: String(ANSWER_LIMITS.maxQueryBytes + 1), query: { statementType: "SELECT" } } }), /limit is 3 GB/);
});

test("named parameters are typed and validated", () => {
  assert.deepEqual(queryParameters([{ name: "lic", value: "0523664" }]), [{ name: "lic", parameterType: { type: "STRING" }, parameterValue: { value: "0523664" } }]);
  assert.deepEqual(queryParameters([{ name: "n", type: "int64", value: 5 }])[0].parameterType, { type: "INT64" });
  assert.equal(queryParameters([{ name: "ids", value: ["a", "b"] }])[0].parameterType.type, "ARRAY");
  assert.throws(() => queryParameters([{ name: "bad name", value: 1 }]), AnswerError);
  assert.throws(() => queryParameters([{ name: "x", type: "GEOGRAPHY", value: 1 }]), AnswerError);
});

test("BigQuery rows decode by type", () => {
  const schema = { fields: [{ name: "n", type: "INTEGER" }, { name: "f", type: "FLOAT" }, { name: "s", type: "STRING" }, { name: "t", type: "TIMESTAMP" }, { name: "x", type: "STRING" }] };
  const out = decodeRows(schema, [{ f: [{ v: "3" }, { v: "1.5" }, { v: "a" }, { v: "0" }, { v: null }] }]);
  assert.deepEqual(out, { columns: ["n", "f", "s", "t", "x"], rows: [[3, 1.5, "a", "1970-01-01T00:00:00.000Z", null]] });
});

test("the BigQuery runner dry-runs first and caps bytes billed", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null;
    seen.push({ url, body });
    if (url.endsWith("/jobs")) return Response.json({ statistics: { totalBytesProcessed: "5000", query: { statementType: "SELECT", referencedTables: [{ projectId: "uniqenergy-de71c", datasetId: "aer", tableId: "t" }] } } });
    return Response.json({ jobComplete: true, totalRows: "1", totalBytesProcessed: "5000", schema: { fields: [{ name: "a", type: "INTEGER" }] }, rows: [{ f: [{ v: "7" }] }] });
  };
  const bq = makeBigQuery({ fetchImpl, getToken: async () => "token" });
  const result = await bq.query("SELECT 7 a", [{ name: "x", value: "1" }]);
  assert.deepEqual(result.rows, [[7]]);
  assert.equal(seen[0].body.configuration.dryRun, true);
  assert.equal(seen[1].body.maximumBytesBilled, String(ANSWER_LIMITS.maxQueryBytes));
  assert.equal(seen[1].body.location, "northamerica-northeast2");
  assert.equal(seen[1].body.parameterMode, "NAMED");
  await assert.rejects(() => bq.query("DROP TABLE aer.t"), /SELECT/);
  assert.equal(seen.length, 2);
});

test("answer blocks are checked: no dollar figures or money columns, rows match columns", () => {
  const blocks = answerBlocks({ text: "Oil was 366.8 m³.", tables: [{ title: "Oil", columns: ["Month", "Oil (m³)"], rows: [["Oct 2026", 366.8]] }] });
  assert.deepEqual(blocks.map((b) => b.type), ["text", "table"]);
  assert.throws(() => answerBlocks({ text: "It cost $40 a barrel." }), /dollar/);
  assert.throws(() => answerBlocks({ text: "ok", tables: [{ columns: ["Well", "Price"], rows: [] }] }), /Money/);
  assert.throws(() => answerBlocks({ text: "ok", tables: [{ columns: ["A", "B"], rows: [["x"]] }] }), /same number/);
  assert.throws(() => answerBlocks({ text: "" }), /required/);
  assert.equal(csvName("nearby wells.csv"), "nearby_wells.csv");
  assert.throws(() => csvName("price_list"), /pricing/);
  assert.equal(toCsv(["a", "b"], [["x,y", null], [1, 'q"']]), 'a,b\r\n"x,y",\r\n1,"q"""\r\n');
});

test("the prompt names the dataset, the read-only rule and no prices; the tools are run_sql, render_map, create_document and final_answer", () => {
  const prompt = systemPrompt("2026-12-08");
  assert.match(prompt, /uniqenergy-de71c\.aer/);
  assert.match(prompt, /petrinex_volumetrics/);
  assert.match(prompt, /Never give prices/);
  assert.deepEqual(TOOLS.map((t) => t.function.name), ["run_sql", "render_map", "create_document", "final_answer"]);
});

function grokReply(message) { return Response.json({ choices: [{ message }] }); }

test("one answer: Grok queries, then answers with a table, a csv file and sources", async () => {
  const grokCalls = [];
  const replies = [
    { content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "run_sql", arguments: JSON.stringify({ purpose: "Finding nearby wells", sql: "SELECT 1 a" }) } }] },
    { content: "", tool_calls: [{ id: "c2", type: "function", function: { name: "final_answer", arguments: JSON.stringify({ text: "Five wells are nearby.", tables: [{ columns: ["Well", "km"], rows: [["A", 0.1]] }], csv: { name: "nearby", sql: "SELECT 1 a" }, sources: [{ name: "AER ST37", asOf: "Dec 2026" }] }) } }] },
  ];
  const fetchImpl = async (url, init) => {
    if (url.startsWith("https://api.x.ai")) { grokCalls.push(JSON.parse(init.body)); return grokReply(replies[grokCalls.length - 1]); }
    throw new Error("no network");
  };
  const bigQuery = { query: async () => ({ columns: ["a"], rows: [[1]], totalRows: 1, truncated: false, bytes: 1e6 }) };
  const steps = [];
  const saved = [];
  const result = await runAnswer({ apiKey: "k", fetchImpl, bigQuery, question: "5 closest wells?", today: "2026-12-08", onStep: async (s) => steps.push(s), saveFile: async (name, body, type) => { saved.push({ name, csv: body.toString(), type }); return { path: `aer/u/c/m/${name}`, size: body.length }; } });
  assert.equal(result.kind, "done");
  assert.deepEqual(result.blocks.map((b) => b.type), ["text", "table", "file", "sources"]);
  assert.equal(result.blocks[2].path, "aer/u/c/m/nearby.csv");
  assert.equal(saved[0].csv, "a\r\n1\r\n");
  assert.equal(grokCalls[0].model, "grok-4.3");
  assert.equal(grokCalls[1].messages.at(-1).role, "tool");
  assert.ok(steps.some((s) => s.some((x) => x.label === "Finding nearby wells")));
  assert.equal(result.queries, 1);
});

test("a rejected final answer goes back to Grok to fix; a refusal is returned as refused", async () => {
  const replies = [
    { tool_calls: [{ id: "c1", type: "function", function: { name: "final_answer", arguments: JSON.stringify({ text: "That is $5." }) } }] },
    { tool_calls: [{ id: "c2", type: "function", function: { name: "final_answer", arguments: JSON.stringify({ text: "Quantities only: 5 m³." }) } }] },
  ];
  let n = 0;
  const result = await runAnswer({ apiKey: "k", fetchImpl: async () => grokReply(replies[n++]), bigQuery: {}, question: "q", today: "2026-12-08" });
  assert.equal(result.kind, "done");
  assert.equal(result.blocks[0].text, "Quantities only: 5 m³.");
  const refused = await runAnswer({ apiKey: "k", fetchImpl: async () => grokReply({ tool_calls: [{ id: "r", type: "function", function: { name: "final_answer", arguments: JSON.stringify({ refuse: "I only answer AER questions." }) } }] }), bigQuery: {}, question: "q", today: "2026-12-08" });
  assert.deepEqual(refused, { kind: "refused", reason: "I only answer AER questions.", queries: 0, bytes: 0 });
});

test("tool rounds are capped, the last round forces final_answer, and Grok errors fail cleanly", async () => {
  const forced = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    forced.push(body.tool_choice);
    if (typeof body.tool_choice === "object") return grokReply({ tool_calls: [{ id: "f", type: "function", function: { name: "final_answer", arguments: JSON.stringify({ text: "Best effort." }) } }] });
    return grokReply({ tool_calls: [{ id: "q", type: "function", function: { name: "run_sql", arguments: JSON.stringify({ purpose: "p", sql: "SELECT 1" }) } }] });
  };
  const bigQuery = { query: async () => ({ columns: ["a"], rows: [], totalRows: 0, truncated: false, bytes: 0 }) };
  const result = await runAnswer({ apiKey: "k", fetchImpl, bigQuery, question: "q", today: "d" }, { ...ANSWER_LIMITS, maxRounds: 3 });
  assert.equal(result.kind, "done");
  assert.equal(forced.length, 3);
  assert.equal(typeof forced[2], "object");
  await assert.rejects(() => runAnswer({ apiKey: "k", fetchImpl: async () => new Response("no", { status: 401 }), bigQuery, question: "q", today: "d" }), (e) => e instanceof AnswerError && e.code === "grok_error");
  await assert.rejects(() => runAnswer({ apiKey: "k", fetchImpl, bigQuery, question: "q", today: "d", isOpen: async () => false }), (e) => e.code === "cancelled");
});
