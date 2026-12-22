// Recap mini app Cloud Function (recapAgent): smart on-demand Grok tool-calling agent
// that queries existing Firestore (wellsApp, wellPlanner, inventoryBot) and BigQuery (aer.*, ags.*, wells.*)
// directly without creating new well data structures, and edits the user's PDF document live.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { applicationDefault } from "firebase-admin/app";
import { callable, db, requireMiniApp } from "./core.js";
import { readIndexBundle } from "./wells-bundles.js";
import {
  applyDocMutation,
  CHAT_URL,
  expandOneDocWell,
  extractPdfText,
  extractXlsxText,
  formatDateWithYear,
  formatRigLabel,
  guardReadOnlySql,
  KEEP_RECENT_MESSAGES,
  MAX_TOOL_ROUNDS,
  MODEL,
  needsCompaction,
  normalizeDocState,
} from "./recap.js";

const XAI_API_KEY = defineSecret("XAI_API_KEY");
const APP = "recap";
const BQ_PROJECT = "uniqenergy-de71c";
const BQ_LOCATION = "northamerica-northeast2";

// ---------- Read-only BigQuery helper ----------
let tokenCache = { at: 0, token: "" };
async function getAccessToken() {
  if (Date.now() - tokenCache.at < 30 * 60_000 && tokenCache.token) return tokenCache.token;
  const { access_token: token } = await applicationDefault().getAccessToken();
  tokenCache = { at: Date.now(), token };
  return token;
}

function bqCell(v, f) {
  if (v == null) return null;
  if (f?.mode === "REPEATED") return (v || []).map((x) => bqCell(x.v, { ...f, mode: "NULLABLE" }));
  if (["INTEGER", "INT64", "FLOAT", "FLOAT64", "NUMERIC"].includes(f?.type)) return Number(v);
  if (f?.type === "BOOLEAN") return v === "true";
  return v;
}

async function runReadOnlyBigQuery(rawSql) {
  const sql = guardReadOnlySql(rawSql);
  const base = `https://bigquery.googleapis.com/bigquery/v2/projects/${BQ_PROJECT}`;
  const headers = { Authorization: `Bearer ${await getAccessToken()}`, "Content-Type": "application/json" };
  let res = await fetch(`${base}/queries`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: sql,
      useLegacySql: false,
      location: BQ_LOCATION,
      timeoutMs: 30_000,
      maxResults: 100,
      maximumBytesBilled: String(20e9),
      labels: { app: "recap" },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  let data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`BigQuery error: ${String(data?.error?.message || res.status).slice(0, 300)}`);
  for (let i = 0; !data.jobComplete && i < 8; i++) {
    res = await fetch(`${base}/queries/${encodeURIComponent(data.jobReference.jobId)}?location=${BQ_LOCATION}&timeoutMs=15000&maxResults=100`, {
      headers,
      signal: AbortSignal.timeout(25_000),
    });
    data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`BigQuery error: ${String(data?.error?.message || res.status).slice(0, 300)}`);
  }
  if (!data.jobComplete) throw new Error("BigQuery query timed out.");
  const fields = data.schema?.fields || [];
  const rows = (data.rows || []).map((r) => Object.fromEntries(fields.map((f, i) => [f.name, bqCell(r.f[i]?.v, f)])));
  return { rowCount: rows.length, sql, rows: rows.slice(0, 50) };
}

// ---------- Uniq Wells helpers (existing wellsApp/main/wells + Storage index bundle) ----------
async function loadWellExpanded(wellId) {
  const id = String(wellId || "").trim();
  if (!id) throw new Error("wellId is required.");
  const ref = db.collection("wellsApp").doc("main").collection("wells").doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const main = snap.data() || {};
  const partNames = Array.isArray(main.xParts) ? main.xParts.filter((p) => typeof p === "string") : [];
  const parts = partNames.length
    ? (await Promise.all(partNames.map((p) => db.collection("wellsApp").doc("main").collection("wells").doc(p).get())))
        .filter((s) => s.exists)
        .map((s) => s.data() || {})
    : [];
  const expanded = expandOneDocWell(main, parts);
  return { id, expanded, ref };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function summarizeWellReports(reportsMap) {
  const entries = Object.entries(reportsMap || {}).map(([rid, r]) => ({ rid, ...(r || {}) }));
  entries.sort((a, b) => {
    const na = Number(a.reportNumber ?? a.report_number ?? a.number ?? 0);
    const nb = Number(b.reportNumber ?? b.report_number ?? b.number ?? 0);
    if (na && nb && na !== nb) return na - nb;
    return String(a.date || a.reportDate || "").localeCompare(String(b.date || b.reportDate || ""));
  });
  return entries.map((r) => {
    const mud = r.mudProperties || r.properties || r.mud || {};
    const vol = r.volumes || r.volume || {};
    const cost = r.costs || r.cost || {};
    return {
      reportNumber: r.reportNumber ?? r.report_number ?? r.number ?? null,
      date: formatDateWithYear(r.date || r.reportDate || r.createdAt),
      depthMd: num(r.depth ?? r.md ?? r.depthMd ?? r.measuredDepth ?? mud.depth),
      depthTvd: num(r.tvd ?? r.depthTvd ?? mud.tvd),
      mudType: r.mudType || r.fluidType || mud.mudType || mud.type || "",
      density: num(r.density ?? r.mudWeight ?? mud.density ?? mud.mudWeight),
      viscosity: num(r.viscosity ?? r.funnelViscosity ?? mud.viscosity ?? mud.funnelViscosity),
      pv: num(r.pv ?? mud.pv ?? mud.plasticViscosity),
      yp: num(r.yp ?? mud.yp ?? mud.yieldPoint),
      apiFluidLoss: num(r.fluidLoss ?? r.apiFluidLoss ?? mud.fluidLoss ?? mud.apiFluidLoss),
      ph: num(r.ph ?? mud.ph),
      solids: num(r.solids ?? mud.solids ?? mud.totalSolids),
      activeVolume: num(vol.active ?? vol.activeVolume ?? r.activeVolume),
      losses: num(vol.losses ?? vol.lost ?? vol.downholeLosses ?? r.losses),
      dailyCost: num(r.dailyCost ?? r.totalDailyCost ?? cost.daily ?? cost.total),
      cumCost: num(r.cumulativeCost ?? r.cumCost ?? cost.cumulative),
      remarks: String(r.remarks || r.comments || r.summary || r.notes || "").trim().slice(0, 400),
    };
  });
}

function summarizeWellProducts(expanded) {
  const byName = new Map();
  const addItem = (name, unit, qty, unitPrice, totalCost) => {
    const key = String(name || "").trim();
    if (!key) return;
    const prev = byName.get(key) || { name: key, unit: unit || "", used: 0, cost: 0, unitPrice: null };
    if (Number.isFinite(qty)) prev.used += qty;
    if (Number.isFinite(totalCost)) prev.cost += totalCost;
    else if (Number.isFinite(qty) && Number.isFinite(unitPrice)) prev.cost += qty * unitPrice;
    if (!prev.unit && unit) prev.unit = unit;
    if (prev.unitPrice == null && Number.isFinite(unitPrice)) prev.unitPrice = unitPrice;
    byName.set(key, prev);
  };

  for (const repInv of Object.values(expanded.inventory || {})) {
    for (const partDoc of Object.values(repInv || {})) {
      const lines = Array.isArray(partDoc?.lines) ? partDoc.lines : [];
      for (const line of lines) {
        if (!line || typeof line !== "object") continue;
        const name = line.name || line.productName || line.product || line.description || "";
        const qty = num(line.used ?? line.dailyUsed ?? line.quantityUsed ?? line.qty ?? line.usedQty);
        const price = num(line.price ?? line.unitPrice ?? line.cost ?? line.rate);
        const total = num(line.totalCost ?? line.dailyCost ?? line.total);
        if ((qty && qty > 0) || (total && total > 0)) {
          addItem(name, line.unit || line.uom || line.size || "", qty || 0, price, total);
        }
      }
    }
  }

  const products = [...byName.values()]
    .map((p) => ({
      name: p.name,
      unit: p.unit,
      used: Math.round(p.used * 100) / 100,
      unitPrice: p.unitPrice != null ? Math.round(p.unitPrice * 100) / 100 : null,
      totalCost: Math.round(p.cost * 100) / 100,
    }))
    .sort((a, b) => (b.totalCost || 0) - (a.totalCost || 0) || (b.used || 0) - (a.used || 0));

  const totalCost = Math.round(products.reduce((s, p) => s + (p.totalCost || 0), 0) * 100) / 100;
  return { totalCost, productCount: products.length, products: products.slice(0, 45) };
}

async function toolSearchUniqWells(args = {}) {
  const rows = await readIndexBundle(db);
  const q = String(args.query || "").trim().toLowerCase();
  const op = String(args.operator || "").trim().toLowerCase();
  const rigQ = String(args.rig || "").trim().toLowerCase();
  const statusQ = String(args.status || "").trim().toLowerCase();
  const limit = Math.min(Math.max(Number(args.limit) || 12, 1), 15);

  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const scored = [];
  for (const r of rows) {
    const status = String(r.status || "").toLowerCase();
    if (status.startsWith("removed")) continue;
    if (statusQ) {
      if (statusQ === "active" && !status.startsWith("active")) continue;
      if ((statusQ === "finished" || statusQ === "completed") && !status.startsWith("completed")) continue;
    }
    if (op && !String(r.operator || "").toLowerCase().includes(op)) continue;
    const rigLabel = formatRigLabel(r.contractor, r.rig);
    if (rigQ && !rigLabel.toLowerCase().includes(rigQ) && !String(r.rig || "").toLowerCase().includes(rigQ)) continue;

    const hay = [r.name, r.lsd, r.licence, r.operator, r.contractor, r.rig, rigLabel, r.field, r.formation, r.province, r.id]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    let score = 1;
    if (tokens.length) {
      let matched = 0;
      for (const t of tokens) {
        if (hay.includes(t)) matched++;
      }
      if (matched === 0) continue;
      score = matched * 10 + (String(r.name || "").toLowerCase().includes(q) ? 15 : 0);
    }
    scored.push({ score, r, rigLabel });
  }

  scored.sort((a, b) => b.score - a.score || String(b.r.lastReport || b.r.spud || "").localeCompare(String(a.r.lastReport || a.r.spud || "")));
  return {
    totalMatched: scored.length,
    wells: scored.slice(0, limit).map(({ r, rigLabel }) => ({
      wellId: r.id,
      name: r.name || "",
      uwi: r.lsd || "",
      licence: r.licence || "",
      operator: r.operator || "",
      rig: rigLabel,
      status: r.status || "",
      field: r.field || "",
      formation: r.formation || "",
      td: r.td ?? null,
      spudDate: formatDateWithYear(r.spud),
      releaseDate: formatDateWithYear(r.released),
      reports: r.reports || 0,
      firstReport: formatDateWithYear(r.firstReport),
      lastReport: formatDateWithYear(r.lastReport),
    })),
  };
}

async function toolGetUniqWellDetail(args = {}) {
  const loaded = await loadWellExpanded(args.wellId);
  if (!loaded) return { error: `Well '${args.wellId}' not found in Uniq Wells.` };
  const { id, expanded, ref } = loaded;
  const root = expanded.root || {};
  const want = new Set(
    Array.isArray(args.sections) && args.sections.length
      ? args.sections.map((s) => String(s).toLowerCase())
      : ["info", "summary", "reports", "pricing"]
  );

  const result = { wellId: id };
  const rigLabel = formatRigLabel(root.contractor || root.drillingContractor, root.rig || root.rigNumber);
  const reports = summarizeWellReports(expanded.reports);
  const prodSummary = summarizeWellProducts(expanded);

  if (want.has("info") || want.has("summary")) {
    result.info = {
      name: root.wellName || root.name || "",
      uwi: root.lsd || root.uwi || root.surfaceLocation || "",
      licence: root.licence || root.licenseNumber || root.licenceNumber || "",
      operator: root.operator || root.company || root.client || "",
      rig: rigLabel,
      status: root.status || "",
      field: root.field || root.area || "",
      formation: root.formation || root.targetFormation || "",
      province: root.province || "",
      spudDate: formatDateWithYear(root.spudDate || root.spud),
      releaseDate: formatDateWithYear(root.releaseDate || root.released || root.rigReleaseDate),
      td: num(root.td ?? root.totalDepth ?? root.finalDepth) ?? (reports.length ? Math.max(...reports.map((r) => r.depthMd || 0)) || null : null),
      reportCount: reports.length,
      firstReportDate: reports[0]?.date || "",
      lastReportDate: reports[reports.length - 1]?.date || "",
    };
  }

  if (want.has("summary")) {
    const td = result.info?.td || 0;
    const days = reports.length || 0;
    const reportCumCost = reports.reduce((max, r) => Math.max(max, r.cumCost || 0), 0);
    const totalCost = reportCumCost || prodSummary.totalCost || 0;
    result.summary = {
      days,
      totalDepthMd: td || null,
      totalCost: Math.round(totalCost * 100) / 100,
      costPerDay: days && totalCost ? Math.round((totalCost / days) * 100) / 100 : null,
      costPerMeter: td && totalCost ? Math.round((totalCost / td) * 100) / 100 : null,
      mudTypes: [...new Set(reports.map((r) => r.mudType).filter(Boolean))],
      topProducts: prodSummary.products.slice(0, 12),
    };
  }

  if (want.has("reports")) {
    result.reports = reports.slice(0, 45);
    if (reports.length > 45) result.reportsNote = `Showing first 45 of ${reports.length} daily reports.`;
  }

  if (want.has("pricing")) {
    const pricingGroup = expanded.groups?.pricing || expanded.groups?.prices || root.pricing || null;
    result.pricing = {
      totalChemicalCost: prodSummary.totalCost,
      products: prodSummary.products,
      ...(pricingGroup && typeof pricingGroup === "object" ? { pricingDocsCount: Object.keys(pricingGroup).length } : {}),
    };
  }

  if (want.has("tickets")) {
    const tickets = expanded.groups?.tickets || expanded.groups?.xpressTickets || {};
    result.tickets = Object.entries(tickets).slice(0, 30).map(([tid, t]) => ({
      id: tid,
      date: formatDateWithYear(t?.date || t?.ticketDate),
      number: t?.ticketNumber || t?.number || tid,
      type: t?.type || "",
      total: num(t?.total ?? t?.amount),
      notes: String(t?.notes || t?.description || "").slice(0, 200),
    }));
  }

  if (want.has("documents")) {
    const docs = expanded.groups?.documents || expanded.groups?.files || {};
    result.documents = Object.entries(docs).slice(0, 25).map(([did, d]) => ({
      id: did,
      name: d?.name || d?.title || did,
      category: d?.category || d?.type || "",
      date: formatDateWithYear(d?.date || d?.createdAt),
    }));
  }

  if (want.has("aer")) {
    const aerSnap = await ref.collection("aer").doc("data").get().catch(() => null);
    if (aerSnap?.exists) result.aer = aerSnap.data();
  }

  return result;
}

async function toolCompareUniqWells(args = {}) {
  const ids = Array.isArray(args.wellIds) ? args.wellIds.map(String).filter(Boolean).slice(0, 6) : [];
  if (ids.length < 2) return { error: "Provide 2 to 6 wellIds to compare." };
  const details = await Promise.all(ids.map((id) => toolGetUniqWellDetail({ wellId: id, sections: ["info", "summary", "pricing"] })));
  return {
    comparedCount: details.length,
    wells: details.map((d) => ({
      wellId: d.wellId,
      error: d.error,
      info: d.info,
      summary: d.summary,
      topChemicals: d.pricing?.products?.slice(0, 10) || [],
    })),
  };
}

async function toolSearchWellPlanner(args = {}) {
  const q = String(args.query || "").trim().toLowerCase();
  const lic = String(args.licence || "").trim().toUpperCase();
  const col = db.collection("wellPlanner").doc("main").collection("programs");
  if (lic) {
    const snap = await col.doc(lic).get();
    if (!snap.exists) return { matches: [], note: `No Well Planner program found for licence ${lic}.` };
    const d = snap.data() || {};
    return {
      matches: [{
        licence: snap.id,
        status: d.status || "",
        wellName: d.wellName || d.licenceInfo?.name || "",
        operator: d.operator || d.licenceInfo?.operator || "",
        mudSystem: d.mudSystem?.name || d.mudSystemId || "",
        updatedAt: formatDateWithYear(d.updatedAt),
        values: d.values || {},
      }],
    };
  }
  const snap = await col.limit(40).get();
  const out = [];
  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const hay = [doc.id, d.wellName, d.operator, d.licenceInfo?.name, d.licenceInfo?.operator, d.mudSystem?.name, d.status].filter(Boolean).join(" ").toLowerCase();
    if (q && !hay.includes(q)) continue;
    out.push({
      licence: doc.id,
      status: d.status || "",
      wellName: d.wellName || d.licenceInfo?.name || "",
      operator: d.operator || d.licenceInfo?.operator || "",
      mudSystem: d.mudSystem?.name || d.mudSystemId || "",
      updatedAt: formatDateWithYear(d.updatedAt),
    });
  }
  return { matches: out.slice(0, 15) };
}

async function toolSearchInventory(args = {}) {
  const q = String(args.query || "").trim().toLowerCase();
  const view = ["xpressInventory", "mimInventory", "lowStock", "onRigs", "usage", "productCatalog"].includes(args.view)
    ? args.view
    : "xpressInventory";
  const snap = await db.collection("inventoryBot").doc("v2").collection("views").doc(view).get();
  if (!snap.exists) return { view, items: [], note: "Inventory view not available." };
  const data = snap.data() || {};
  let parsed = [];
  try {
    if (typeof data.json === "string") parsed = JSON.parse(data.json);
    else if (Array.isArray(data.rows)) parsed = data.rows;
    else if (Array.isArray(data.items)) parsed = data.items;
    else if (Array.isArray(data.products)) parsed = data.products;
  } catch { parsed = []; }
  const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.rows) ? parsed.rows : Array.isArray(parsed?.items) ? parsed.items : []);
  const filtered = q
    ? list.filter((row) => JSON.stringify(row).toLowerCase().includes(q))
    : list;
  return {
    view,
    updatedAt: formatDateWithYear(data.updatedAt || data.builtAt),
    totalMatched: filtered.length,
    items: filtered.slice(0, 30),
  };
}

// ---------- Tool definitions for Grok ----------
const TOOLS = [
  {
    type: "function",
    function: {
      name: "search_uniq_wells",
      description: "Search UniqEnergy's wells database by well name, UWI/LSD, licence, operator, rig, area, or status (active/completed). Always use this first to find wellIds before calling get_uniq_well_detail.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Free-text search (well name, UWI, licence, area, formation)" },
          operator: { type: "string", description: "Filter by operator name" },
          rig: { type: "string", description: "Filter by rig number or drilling contractor" },
          status: { type: "string", enum: ["active", "completed", "all"], description: "Filter by well status" },
          limit: { type: "number", description: "Max results (1-15, default 12)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_uniq_well_detail",
      description: "Fetch detailed data for one UniqEnergy well from Firestore (info, summary, daily mud reports, chemical pricing/usage, tickets, documents, AER). Request only the sections you need.",
      parameters: {
        type: "object",
        required: ["wellId"],
        properties: {
          wellId: { type: "string" },
          sections: {
            type: "array",
            items: { type: "string", enum: ["info", "summary", "reports", "pricing", "tickets", "documents", "aer"] },
            description: "Which sections to return",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "compare_uniq_wells",
      description: "Fetch 2 to 6 UniqEnergy wells side-by-side (days, TD, mud systems, total cost, cost/day, cost/meter, top chemicals).",
      parameters: {
        type: "object",
        required: ["wellIds"],
        properties: {
          wellIds: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 6 },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_aer_bigquery",
      description: "Run a read-only Standard SQL SELECT query against BigQuery datasets: aer.* (aer_st1_licences, aer_st49_spuds, aer_st37_surface_hole, aer_st37_well_geometry, aer_st37_bottom_hole, aer_licence_list, petrinex_well_infrastructure, petrinex_well_licence, aer_frac_chemical_water, aer_oil_pressure_tests), ags.gfa_v4_picks, and wells.*. Always include a LIMIT (<=50).",
      parameters: {
        type: "object",
        required: ["sql", "description"],
        properties: {
          sql: { type: "string", description: "Read-only Standard SQL SELECT or WITH query" },
          description: { type: "string", description: "Short plain-English summary of what this query checks" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_well_planner",
      description: "Search UniqEnergy's Well Planner programs in Firestore for planned mud programs, licences, and estimates.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          licence: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_inventory",
      description: "Query published warehouse inventory views (xpressInventory, mimInventory, lowStock, onRigs, usage, productCatalog).",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Product name, rig, or keyword filter" },
          view: { type: "string", enum: ["xpressInventory", "mimInventory", "lowStock", "onRigs", "usage", "productCatalog"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_document_header",
      description: "Set or update the PDF document header metadata (draft title, reportTitle, wellName, subtitle, dateRange).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short draft title shown in the app top bar" },
          reportTitle: { type: "string", description: "Main report title on the PDF header (e.g. Post-Well Drilling Fluid Recap)" },
          wellName: { type: "string", description: "Well name / UWI displayed on the PDF header" },
          subtitle: { type: "string", description: "Operator, rig, or field subtitle" },
          dateRange: { type: "string", description: "Date range WITH year (e.g. Nov 12, 2026 – Dec 4, 2026)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "append_blocks",
      description: "Add one or more sections/blocks to the PDF document (at the end, or after a specific blockId). Supported block types: well_info, text, kpi_row, table, chart, image, page_break.",
      parameters: {
        type: "object",
        required: ["blocks"],
        properties: {
          afterBlockId: { type: "string", description: "Optional existing blockId to insert after" },
          blocks: {
            type: "array",
            items: {
              type: "object",
              required: ["type"],
              properties: {
                type: { type: "string", enum: ["well_info", "text", "kpi_row", "table", "chart", "image", "page_break"] },
                heading: { type: "string" },
                html: { type: "string", description: "For text blocks: clean HTML (<p>, <ul>, <li>, <strong>, <em>)" },
                items: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "string" }, subtext: { type: "string" } } } },
                columns: { type: "array", items: { type: "string" } },
                rows: { type: "array", items: { type: "array", items: { type: "string" } } },
                totalRow: { type: "array", items: { type: "string" } },
                chartType: { type: "string", enum: ["line", "bar"] },
                xLabel: { type: "string" },
                yLabel: { type: "string" },
                labels: { type: "array", items: { type: "string" } },
                series: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      name: { type: "string" },
                      values: { type: "array", items: { type: ["number", "null"] } },
                      dashed: { type: "boolean" },
                    },
                  },
                },
                src: { type: "string" },
                caption: { type: "string" },
                size: { type: "string", enum: ["small", "medium", "full"] },
              },
            },
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_block",
      description: "Update an existing block on the PDF document by blockId.",
      parameters: {
        type: "object",
        required: ["blockId", "patch"],
        properties: {
          blockId: { type: "string" },
          patch: { type: "object", description: "Fields to update on that block" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_blocks",
      description: "Delete one or more blocks from the PDF document by their blockIds.",
      parameters: {
        type: "object",
        required: ["blockIds"],
        properties: {
          blockIds: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reorder_blocks",
      description: "Reorder the blocks in the PDF document by passing blockIds in the desired order.",
      parameters: {
        type: "object",
        required: ["blockIds"],
        properties: {
          blockIds: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
];

function buildSystemPrompt(docState, memorySummary) {
  const blockSummary = docState.blocks.map((b, i) => ({
    index: i,
    id: b.id,
    type: b.type,
    heading: b.heading || "",
    ...(b.type === "table" ? { columns: b.columns, rowCount: b.rows?.length || 0 } : {}),
    ...(b.type === "chart" ? { chartType: b.chartType, series: b.series?.map((s) => s.name) } : {}),
  }));

  return [
    "You are Grok, the intelligent drilling-fluids Recap agent for UniqEnergy staff.",
    "You have direct on-demand tools to search UniqEnergy's wells database (Firestore), Well Planner, Warehouse Inventory, and Alberta Energy Regulator (AER/Petrinex) BigQuery datasets, AND tools to build and edit the live PDF document on the left side of the screen.",
    "",
    "CORE WORKFLOW:",
    "- Never guess well data or fabricate numbers. Query the database on demand with your tools.",
    "- Start with search_uniq_wells to find wellIds, then call get_uniq_well_detail with only the sections you need.",
    "- When the user asks to add, build, update, compare, or fix anything for the report, call the document editing tools (set_document_header, append_blocks, update_block, delete_blocks, reorder_blocks) directly so the PDF updates live.",
    "- You can answer questions in chat without modifying the PDF if the user is just asking a question, or both answer and add clean sections when they ask for report content.",
    "- Keep PDF sections crisp, executive-ready, and information-dense (concise tables, KPI rows, clean SVG line/bar charts, tight bullet points).",
    "",
    "STRICT CUSTOMER-FACING PDF RULES (NEVER VIOLATE IN ANY PDF BLOCK):",
    "1. NEVER mention Grok, AI, assistant, database, Firestore, BigQuery, or where information came from inside any PDF block.",
    "2. Refer to our own wells as 'UniqEnergy wells' (never 'Uniq Wells' in customer-facing PDF text).",
    "3. ALWAYS include the year on every date (e.g., 'Dec 14, 2026', never 'Dec 14').",
    "4. ALWAYS format rig labels as '<Short Drilling Co> <Rig #>' (e.g., 'Precision 22', 'Stampede 3', dropping 'Drilling'/'Energy Services'/'Rig').",
    "",
    "AER BIGQUERY SCHEMA REFERENCE (project uniqenergy-de71c, location northamerica-northeast2):",
    "- aer.aer_st1_licences: licence_number, well_name, licensee, lic_date, field, terminating_zone, drilling_operation, well_type, substance, purpose, projected_depth_m, uwi_raw, surface_location, ground_elevation_m",
    "- aer.aer_st49_spuds: licence_number, well_name, licensee, activity_date",
    "- aer.aer_st37_surface_hole: licence_number, licensee, spud_date, sh_actual_latitude, sh_actual_longitude",
    "- aer.aer_st37_well_geometry: licence_number, uwi_key, final_total_depth, max_true_vertical_depth",
    "- aer.aer_st37_bottom_hole: licence_number, final_total_depth",
    "- aer.petrinex_well_infrastructure: licence_number, uwi_key, well_status_date, well_status, fluid_type, well_type",
    "- aer.petrinex_well_licence: licence_number, drilling_operation_type, well_substance, terminating_formation, projected_formation",
    "- aer.aer_frac_chemical_water: licence_number, start_date, end_date, number_of_stages, total_water_volume, additive_purpose",
    "- aer.aer_oil_pressure_tests: uwi_key, test_date, test_type_desc, mpp_pressure_kpa, mid_point_perf_depth_m",
    "- ags.gfa_v4_picks: geological formation tops",
    "",
    memorySummary ? `CONVERSATION MEMORY SUMMARY (older turns compacted):\n${memorySummary}\n` : "",
    `CURRENT PDF DOCUMENT STATE:\n${JSON.stringify({ header: { title: docState.title, reportTitle: docState.reportTitle, wellName: docState.wellName, subtitle: docState.subtitle, dateRange: docState.dateRange }, blocks: blockSummary })}`,
  ].filter(Boolean).join("\n");
}

async function callGrokApi(apiKey, messages, tools) {
  const body = {
    model: MODEL,
    messages,
    temperature: 0.2,
    ...(tools ? { tools, tool_choice: "auto" } : {}),
  };
  const res = await fetch(CHAT_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(95_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Grok API error (${res.status}): ${String(data?.error?.message || JSON.stringify(data)).slice(0, 300)}`);
  }
  const choice = data?.choices?.[0];
  if (!choice?.message) throw new Error("Grok returned an empty response.");
  return choice.message;
}

async function compactSessionIfNeeded(apiKey, history, existingSummary) {
  if (!needsCompaction(history)) return { memorySummary: existingSummary || "", trimmedMessages: history, compacted: false };
  const splitIdx = Math.max(2, history.length - KEEP_RECENT_MESSAGES);
  const oldTurns = history.slice(0, splitIdx);
  const recentTurns = history.slice(splitIdx);
  const transcript = oldTurns
    .map((m) => `${m.role.toUpperCase()}: ${String(m.content || "").slice(0, 1800)}`)
    .join("\n");
  try {
    const msg = await callGrokApi(apiKey, [
      {
        role: "system",
        content: "Summarize these earlier Recap chat turns into a compact bulleted memory (<= 1,400 chars). Preserve exact well IDs, licence numbers, user corrections to mudman numbers, formatting preferences for this document, and key findings from uploaded files.",
      },
      {
        role: "user",
        content: [existingSummary ? `Previous summary:\n${existingSummary}` : "", `Older turns to compact:\n${transcript}`].filter(Boolean).join("\n\n"),
      },
    ]);
    return {
      memorySummary: String(msg.content || existingSummary || "").trim().slice(0, 2200),
      trimmedMessages: recentTurns,
      compacted: true,
    };
  } catch {
    return { memorySummary: existingSummary || "", trimmedMessages: recentTurns, compacted: false };
  }
}

function parseAttachments(attachments) {
  if (!Array.isArray(attachments) || !attachments.length) return { textBlocks: [], imageUrls: [] };
  const textBlocks = [];
  const imageUrls = [];
  for (const att of attachments.slice(0, 4)) {
    if (!att || typeof att !== "object") continue;
    const name = String(att.name || "attachment").slice(0, 120);
    const mime = String(att.mimeType || "").toLowerCase();
    if (typeof att.text === "string" && att.text.trim()) {
      textBlocks.push(`[Attached file: ${name}]\n${att.text.trim().slice(0, 18_000)}`);
      continue;
    }
    if (typeof att.base64 !== "string" || !att.base64) continue;
    if (mime.startsWith("image/")) {
      imageUrls.push({ name, url: `data:${mime};base64,${att.base64}` });
      continue;
    }
    const buf = Buffer.from(att.base64, "base64");
    if (mime.includes("spreadsheet") || name.toLowerCase().endsWith(".xlsx")) {
      const extracted = extractXlsxText(buf);
      textBlocks.push(`[Attached Excel: ${name}]\n${extracted || "(No readable worksheet cells extracted.)"}`);
    } else if (mime === "application/pdf" || name.toLowerCase().endsWith(".pdf")) {
      const extracted = extractPdfText(buf);
      textBlocks.push(`[Attached PDF: ${name}]\n${extracted || "(PDF contained no extractable text — may be scanned image.)"}`);
    } else {
      textBlocks.push(`[Attached file: ${name}]\n${buf.toString("utf8").slice(0, 18_000)}`);
    }
  }
  return { textBlocks, imageUrls };
}

async function executeTool(name, rawArgs, docState, trace) {
  let args = {};
  try {
    args = typeof rawArgs === "string" ? JSON.parse(rawArgs || "{}") : (rawArgs || {});
  } catch {
    return { error: "Invalid JSON tool arguments." };
  }
  const addTrace = (label) => trace.push({ tool: name, summary: label });

  try {
    if (name === "search_uniq_wells") {
      addTrace(`Searched Uniq Wells${args.query ? ` ("${String(args.query).slice(0, 40)}")` : ""}`);
      return await toolSearchUniqWells(args);
    }
    if (name === "get_uniq_well_detail") {
      addTrace(`Loaded Uniq Well details (${(args.sections || ["info", "summary"]).join(", ")})`);
      return await toolGetUniqWellDetail(args);
    }
    if (name === "compare_uniq_wells") {
      addTrace(`Compared ${Array.isArray(args.wellIds) ? args.wellIds.length : 0} UniqEnergy wells`);
      return await toolCompareUniqWells(args);
    }
    if (name === "query_aer_bigquery") {
      addTrace(`Queried AER BigQuery: ${String(args.description || "SQL query").slice(0, 60)}`);
      return await runReadOnlyBigQuery(args.sql);
    }
    if (name === "search_well_planner") {
      addTrace(`Checked Well Planner${args.licence ? ` (${args.licence})` : ""}`);
      return await toolSearchWellPlanner(args);
    }
    if (name === "search_inventory") {
      addTrace(`Checked Inventory (${args.view || "xpressInventory"})`);
      return await toolSearchInventory(args);
    }
    if (["set_document_header", "append_blocks", "update_block", "delete_blocks", "reorder_blocks"].includes(name)) {
      const labelMap = {
        set_document_header: "Updated PDF header",
        append_blocks: `Added ${Array.isArray(args.blocks) ? args.blocks.length : 0} section(s) to PDF`,
        update_block: "Updated PDF section",
        delete_blocks: "Removed PDF section(s)",
        reorder_blocks: "Reordered PDF sections",
      };
      addTrace(labelMap[name]);
      return applyDocMutation(docState, name, args);
    }
    return { error: `Unknown tool: ${name}` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export const recapAgent = onCall(
  { ...callable, timeoutSeconds: 300, memory: "512MiB", secrets: [XAI_API_KEY] },
  async (request) => {
    await requireMiniApp(request, APP);
    const apiKey = XAI_API_KEY.value();
    if (!apiKey) throw new HttpsError("failed-precondition", "XAI_API_KEY is not configured.");

    const prompt = String(request.data?.prompt || "").trim();
    const attachments = Array.isArray(request.data?.attachments) ? request.data.attachments : [];
    if (!prompt && !attachments.length) {
      throw new HttpsError("invalid-argument", "Enter a message or attach a file.");
    }

    const docState = normalizeDocState(request.data?.docState);
    const rawHistory = Array.isArray(request.data?.messages)
      ? request.data.messages
          .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
          .map((m) => ({ role: m.role, content: m.content.slice(0, 6000) }))
      : [];
    const existingSummary = typeof request.data?.memorySummary === "string" ? request.data.memorySummary.slice(0, 2500) : "";

    const { memorySummary, trimmedMessages, compacted } = await compactSessionIfNeeded(apiKey, rawHistory, existingSummary);
    const { textBlocks, imageUrls } = parseAttachments(attachments);

    const userText = [prompt || "Please review the attached file(s).", ...textBlocks].join("\n\n");
    const userMsgContent = imageUrls.length
      ? [
          { type: "text", text: userText },
          ...imageUrls.map((img) => ({ type: "image_url", image_url: { url: img.url } })),
        ]
      : userText;

    const llmMessages = [
      { role: "system", content: buildSystemPrompt(docState, memorySummary) },
      ...trimmedMessages,
      { role: "user", content: userMsgContent },
    ];

    const toolTrace = [];
    let finalReply = "";

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const assistantMsg = await callGrokApi(apiKey, llmMessages, TOOLS);
      llmMessages.push(assistantMsg);

      const calls = Array.isArray(assistantMsg.tool_calls) ? assistantMsg.tool_calls : [];
      if (!calls.length) {
        finalReply = String(assistantMsg.content || "").trim();
        break;
      }

      const toolResults = await Promise.all(
        calls.map(async (tc) => {
          const out = await executeTool(tc.function?.name, tc.function?.arguments, docState, toolTrace);
          return {
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(out).slice(0, 32_000),
          };
        })
      );
      llmMessages.push(...toolResults);

      // Refresh system prompt with updated docState block IDs for subsequent rounds
      llmMessages[0] = { role: "system", content: buildSystemPrompt(docState, memorySummary) };
    }

    if (!finalReply) {
      const fallbackMsg = await callGrokApi(apiKey, [
        ...llmMessages,
        { role: "user", content: "Summarize what you found and updated in a concise reply." },
      ]);
      finalReply = String(fallbackMsg.content || "Updated the document.").trim();
    }

    return {
      reply: finalReply,
      docState,
      toolTrace,
      memorySummary,
      ...(compacted ? { trimmedMessages } : {}),
    };
  }
);
