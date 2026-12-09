import assert from "node:assert/strict";
import { test } from "node:test";
import { claimsFile, requestedFileKinds, runAnswer, splitInlineTables, stripFileClaims } from "../aer-answer.js";

const grokReply = (message) => Response.json({ choices: [{ message }] });
const saver = () => { const saved = []; return { saved, saveFile: async (name, body, type) => { saved.push({ name, type, size: body.length, head: body.subarray(0, 4).toString("latin1") }); return { path: `aer/u/c/m/${name}`, size: body.length }; } }; };

const RAMBOD_TEXT = `There are 285 Alberta wells that show a spud date but no finished drill date in the public data. The 20 most recent ones ordered by spud date are shown in the table below with their well names licence numbers UWI identifiers legal locations and spud dates.

well name,licence number,uwi key,legal location,spud date
SPL 13-22 102 MARTENH 16-20-73-25,0525185,02/16-20-073-25W4/0,02-16-20-073-25W4,2026-11-22
SPL 13-22 103 MARTENH 1-29-73-25,0525183,03/01-29-073-25W4/0,03-01-29-073-25W4,2026-11-22
SPL 13-22 103 MARTENH 9-20-73-25,0525184,03/09-20-073-25W4/0,03-09-20-073-25W4,2026-11-21

The PDF file below contains the full details and table. Sources: petrinex_well_infrastructure table as of December 2026.`;

test("comma and markdown tables inside the text become real table blocks", () => {
  const parts = splitInlineTables(RAMBOD_TEXT);
  assert.deepEqual(parts.map((p) => p.type), ["text", "table", "text"]);
  assert.deepEqual(parts[1].columns, ["well name", "licence number", "uwi key", "legal location", "spud date"]);
  assert.equal(parts[1].rows.length, 3);
  assert.equal(parts[1].rows[0][1], "0525185");
  const md = splitInlineTables("Intro.\n| Well | Oil (m³) |\n|---|---|\n| A | 1,200 |\n| B | 3.5 |\nOutro.");
  assert.deepEqual(md.map((p) => p.type), ["text", "table", "text"]);
  assert.deepEqual(md[1].rows, [["A", 1200], ["B", 3.5]]);
  // Ordinary prose with commas is left alone.
  assert.deepEqual(splitInlineTables("There are 36 active, 13 paused, and 49 in all.\nAnother sentence, with a comma.").map((p) => p.type), ["text"]);
});

test("file requests are detected and false file claims are removed", () => {
  assert.deepEqual(requestedFileKinds("Can you put that into a PDF and send it to me, please?"), ["pdf"]);
  assert.deepEqual(requestedFileKinds("Give me an Excel file"), ["xlsx"]);
  assert.deepEqual(requestedFileKinds("How many active wells?"), []);
  assert.equal(claimsFile("Done — the PDF is ready and attached to the chat."), true);
  assert.equal(claimsFile("The PDF file below contains the full details and table."), true);
  assert.equal(claimsFile("The PDF file contains the full list of these 285 wells with columns."), false);
  assert.equal(stripFileClaims("There are 285 wells. The PDF file below contains the full details and table. Sources: x."), "There are 285 wells. Sources: x.");
});

test("a PDF asked for by voice that Grok answers as text with a CSV table: table block plus a real PDF built from it", async () => {
  const replies = [{ content: RAMBOD_TEXT }, { content: RAMBOD_TEXT }];
  let n = 0;
  const { saved, saveFile } = saver();
  const result = await runAnswer({ apiKey: "k", fetchImpl: async () => grokReply(replies[Math.min(n++, 1)]), bigQuery: {}, question: "Please create a PDF file containing the list of Alberta wells.", today: "d", saveFile });
  assert.equal(result.kind, "done");
  assert.deepEqual(result.blocks.map((b) => b.type), ["text", "table", "text", "file"]);
  assert.equal(result.blocks[3].contentType, "application/pdf");
  assert.equal(saved.find((s) => s.name.endsWith(".pdf")).head, "%PDF");
  assert.ok(result.blocks.some((b) => b.type === "text" && /below contains/.test(b.text)), "a file exists, so the mention stays");
});

test("final_answer without the requested file is sent back; if still missing, the file is built from the last query", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    if (calls.length === 1) return grokReply({ tool_calls: [{ id: "q", type: "function", function: { name: "run_sql", arguments: JSON.stringify({ purpose: "List", sql: "SELECT well_name, spud_date FROM aer.petrinex_well_infrastructure" }) } }] });
    return grokReply({ tool_calls: [{ id: `f${calls.length}`, type: "function", function: { name: "final_answer", arguments: JSON.stringify({ text: "Here are the wells. The Excel file is ready." }) } }] });
  };
  const bigQuery = { query: async () => ({ columns: ["well_name", "spud_date"], rows: [["A", "2026-11-22"], ["B", "2026-11-21"]], totalRows: 2, truncated: false, bytes: 10 }) };
  const { saved, saveFile } = saver();
  const result = await runAnswer({ apiKey: "k", fetchImpl, bigQuery, question: "Give me an Excel file of the wells", today: "d", saveFile });
  assert.ok(calls.some((c) => c.messages.some((m) => m.role === "tool" && /asked for xlsx/.test(m.content))));
  assert.ok(saved.some((s) => s.name.endsWith(".xlsx")));
  assert.ok(result.blocks.some((b) => b.type === "file" && b.name.endsWith(".xlsx")));
});

test("when no file can be made, the answer says so and never claims one", async () => {
  const result = await runAnswer({ apiKey: "k", fetchImpl: async () => grokReply({ content: "The PDF is ready and attached to the chat." }), bigQuery: {}, question: "Make a PDF", today: "d", saveFile: saver().saveFile });
  const text = result.blocks.filter((b) => b.type === "text").map((b) => b.text).join(" ");
  assert.doesNotMatch(text, /attached/);
  assert.match(text, /could not make the file/);
  assert.ok(!result.blocks.some((b) => b.type === "file"));
});

test("pdf in final_answer.files is sent back (PDFs come from create_document); if Grok never makes one, the fallback PDF has the last query's rows", async () => {
  let n = 0;
  const replies = [
    { tool_calls: [{ id: "q", type: "function", function: { name: "run_sql", arguments: JSON.stringify({ purpose: "List", sql: "SELECT well_name FROM aer.petrinex_well_infrastructure" }) } }] },
    { tool_calls: [{ id: "f", type: "function", function: { name: "final_answer", arguments: JSON.stringify({ text: "Here is a PDF with the wells.", files: [{ kind: "pdf", name: "wells", title: "Wells" }] }) } }] },
    { tool_calls: [{ id: "g", type: "function", function: { name: "final_answer", arguments: JSON.stringify({ text: "Here are the wells." }) } }] },
  ];
  const sent = [];
  const bigQuery = { query: async () => ({ columns: ["well_name", "spud_date"], rows: [["A", "2026-11-22"], ["B", "2026-11-21"]], totalRows: 2, truncated: false, bytes: 10 }) };
  const saved = [];
  const result = await runAnswer({ apiKey: "k", fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body).messages.at(-1)); return grokReply(replies[Math.min(n++, replies.length - 1)]); }, bigQuery, question: "Make a PDF of the wells", today: "d", saveFile: async (name, body) => { saved.push({ name, body }); return { path: name, size: body.length }; } });
  assert.match(sent[2].content, /cannot contain pdf or map/);
  assert.match(sent[3].content, /pdf: call create_document/);
  assert.deepEqual(result.blocks.map((b) => b.type), ["text", "table", "file"]);
  assert.equal(saved[0].body.subarray(0, 4).toString("latin1"), "%PDF");
});

test("a tool call written as XML in the message text is read as a tool call, so its file is built", async () => {
  const xml = `<final_answer>
<text> The data comes from the most recent rows.</text>
<files>
<kind>xlsx</kind>
<name>recent_wells</name>
<sheets>
<name>Wells</name>
<sql>SELECT well_name FROM petrinex_well_infrastructure LIMIT 20</sql>
</sheets>
</files>
</final_answer>`;
  const bigQuery = { query: async () => ({ columns: ["well_name"], rows: [["A"], ["B"]], totalRows: 2, truncated: false, bytes: 1 }) };
  const saved = [];
  const result = await runAnswer({ apiKey: "k", fetchImpl: async () => grokReply({ content: xml }), bigQuery, question: "Give me an Excel file of the wells", today: "d", saveFile: async (name, body) => { saved.push(name); return { path: name, size: body.length }; } });
  assert.deepEqual(saved, ["recent_wells.xlsx"]);
  assert.equal(result.blocks[0].text, "The data comes from the most recent rows.");
  assert.ok(result.blocks.some((b) => b.type === "file"));
});
