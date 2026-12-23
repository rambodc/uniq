// Recap mini app Cloud Function (recapAgent): smart on-demand Grok tool-calling agent
// that queries existing Firestore (wellsApp, wellPlanner, inventoryBot) and BigQuery (aer.*, ags.*, wells.*)
// directly without creating new well data structures, and edits the user's PDF document live.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { applicationDefault } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { randomUUID } from "node:crypto";
import { callable, db, requireMiniApp, requireSuperAdmin } from "./core.js";
import { readIndexBundle } from "./wells-bundles.js";
import {
  applyDocMutation,
  buildHistoryLlmMessages,
  buildUserMultimodalContent,
  collectReferencedImageUrls,
  convertLsdLocations,
  isSafeHttpsUrl,
  parseWebSearchResponse,
  RESPONSES_URL,
  sanitizeSourceImageUrls,
  WEB_SEARCH_MODEL,
  wellLatLng,
  CHAT_URL,
  expandOneDocWell,
  extractPdfWithMeta,
  extractXlsxText,
  formatReferencedContext,
  formatDateWithYear,
  formatRigLabel,
  guardReadOnlySql,
  KEEP_RECENT_MESSAGES,
  MAX_TOOL_ROUNDS,
  MODEL,
  needsCompaction,
  normalizeDocState,
  summarizeWellDocuments,
  summarizeWellProducts,
  summarizeWellReports,
  summarizeWellTickets,
  sanitizeReferences,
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
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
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
  const rigLabel = formatRigLabel(root.contractor_name, root.rig_name);
  const derived = root.derived && typeof root.derived === "object" ? root.derived : {};
  const reports = summarizeWellReports(expanded.reports);
  const prodSummary = summarizeWellProducts(expanded);

  if (want.has("info") || want.has("summary")) {
    result.info = {
      name: root.name || "",
      uwi: root.location || "",
      licence: root.license || "",
      operator: root.operator_name || root.operator_logos_name || "",
      rig: rigLabel,
      status: root.status || "",
      field: root.fieldName || "",
      formation: root.formation || root.targetFormation || "",
      province: root.province || "",
      spudDate: formatDateWithYear(derived.spudDay || root.spud_date),
      releaseDate: formatDateWithYear(derived.releasedDay || root.released_date),
      td: num(root.totalDepth) ?? (reports.length ? Math.max(...reports.map((r) => r.depthMd || 0)) || null : null),
      tvd: reports.length ? Math.max(...reports.map((r) => r.depthTvd || 0)) || null : null,
      lat: wellLatLng(root, derived).lat,
      lng: wellLatLng(root, derived).lng,
      surfaceLocation: root.surfaceLocation || root.surface_location || "",
      reportCount: reports.length,
      firstReportDate: reports[0]?.date || "",
      lastReportDate: reports[reports.length - 1]?.date || "",
    };
  }

  if (want.has("summary")) {
    const td = result.info?.td || 0;
    const days = reports.length || 0;
    const totalCost = prodSummary.totalWellCost || 0;
    result.summary = {
      days,
      totalDepthMd: td || null,
      totalCost: Math.round(totalCost * 100) / 100,
      chemicalCost: prodSummary.chemicalCost,
      servicesCost: prodSummary.servicesCost,
      costPerDay: days && totalCost ? Math.round((totalCost / days) * 100) / 100 : null,
      costPerMeter: td && totalCost ? Math.round((totalCost / td) * 100) / 100 : null,
      fluidSystems: [...new Set(reports.map((r) => r.fluidSystem).filter(Boolean))],
      totalLosses: Math.round(reports.reduce((s, r) => s + (r.losses || 0), 0) * 100) / 100,
      topProducts: prodSummary.products.slice(0, 12),
    };
  }

  if (want.has("reports")) {
    result.reports = reports.slice(0, 45);
    if (reports.length > 45) result.reportsNote = `Showing first 45 of ${reports.length} daily reports.`;
  }

  if (want.has("pricing")) {
    result.pricing = {
      priceList: typeof root.pricelist === "string" ? root.pricelist.replace(/_/g, " ") : "",
      chemicalCost: prodSummary.chemicalCost,
      servicesCost: prodSummary.servicesCost,
      totalWellCost: prodSummary.totalWellCost,
      products: prodSummary.products,
      byReport: prodSummary.byReport,
    };
  }

  if (want.has("tickets")) {
    result.tickets = summarizeWellTickets(expanded);
  }

  if (want.has("documents")) {
    result.documents = summarizeWellDocuments(expanded);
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
      description: "Add one or more sections/blocks to the PDF document (at the end, or after a specific blockId). Supported block types: well_info, text, kpi_row, table, chart, location_map, wellbore_3d, wellbore_2d, image, page_break.",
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
                type: { type: "string", enum: ["well_info", "text", "kpi_row", "table", "chart", "location_map", "wellbore_3d", "wellbore_2d", "image", "page_break"] },
                heading: { type: "string" },
                html: { type: "string", description: "For text blocks: clean HTML (<p>, <ul>, <li>, <strong>, <em>)" },
                items: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "string" }, subtext: { type: "string" } } } },
                columns: { type: "array", items: { type: "string" } },
                rows: { type: "array", items: { type: "array", items: { type: "string" } } },
                totalRow: { type: "array", items: { type: "string" } },
                chartType: { type: "string", enum: ["line", "bar", "stacked_bar", "combo", "horizontal_bar", "area", "pie", "donut"] },
                xLabel: { type: "string" },
                yLabel: { type: "string" },
                y2Label: { type: "string", description: "Right Y-axis label for combo charts" },
                labels: { type: "array", items: { type: "string" } },
                series: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      name: { type: "string" },
                      values: { type: "array", items: { type: ["number", "null"] } },
                      dashed: { type: "boolean" },
                      asLine: { type: "boolean", description: "For combo charts: render this series as a line on the right Y-axis" },
                    },
                  },
                },
                centerLat: { type: "number" },
                centerLng: { type: "number" },
                zoom: { type: "number" },
                mapStyle: { type: "string", enum: ["terrain", "satellite"] },
                targetWell: { type: "object", properties: { name: { type: "string" }, uwi: { type: "string" }, lat: { type: "number" }, lng: { type: "number" } } },
                offsetWells: { type: "array", items: { type: "object", properties: { name: { type: "string" }, uwi: { type: "string" }, lat: { type: "number" }, lng: { type: "number" }, distanceKm: { type: "number" } } } },
                wellName: { type: "string" },
                mdTotal: { type: "number" },
                tvdTotal: { type: "number" },
                kopMd: { type: "number" },
                horizontalDeparture: { type: "number" },
                casingStrings: { type: "array", items: { type: "object", properties: { name: { type: "string" }, depthMd: { type: "number" }, depthTvd: { type: "number" }, color: { type: "string" } } } },
                formations: { type: "array", items: { type: "object", properties: { name: { type: "string" }, tvd: { type: "number" } } } },
                trajectory: { type: "array", items: { type: "object", properties: { md: { type: "number" }, tvd: { type: "number" }, ns: { type: "number" }, ew: { type: "number" }, dep: { type: "number" } } } },
                src: { type: "string" },
                caption: { type: "string" },
                size: { type: "string", enum: ["small", "medium", "full"] },
                width: { type: "string", enum: ["full", "half"], description: "Block width on the page. Two consecutive 'half' blocks sit side by side. Default full." },
                height: { type: "string", enum: ["sm", "md", "lg"], description: "Visual blocks only (image, chart, location_map, wellbore_3d, wellbore_2d): S ~180px, M ~260px, L ~365px. Default md." },
                align: { type: "string", enum: ["left", "center", "right"], description: "Image blocks only: horizontal alignment of the photo. Default center." },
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
          patch: {
            type: "object",
            description: "Fields to update on that block. Layout fields: width ('full'|'half'), height ('sm'|'md'|'lg', visual blocks), align ('left'|'center'|'right', image blocks). Image blocks use src for the photo URL.",
            properties: {
              width: { type: "string", enum: ["full", "half"] },
              height: { type: "string", enum: ["sm", "md", "lg"] },
              align: { type: "string", enum: ["left", "center", "right"] },
              src: { type: "string", description: "Image blocks: the photo URL (use the REAL URL from [Attached image: ...])." },
            },
          },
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
  {
    type: "function",
    function: {
      name: "convert_lsd_to_latlng",
      description: "Convert up to 50 Alberta LSD/UWI legal land locations (e.g. '10-25-067-11W5' or '100/10-25-067-11W5/00') to approximate latitude/longitude. Use when a well (e.g. a brand-new AER ST1 licence) has an LSD/UWI but no published coordinates, so a location_map can still be built. Returns { location, lat, lng, ok, error? } for each.",
      parameters: {
        type: "object",
        required: ["locations"],
        properties: {
          locations: { type: "array", items: { type: "string" }, description: "Up to 50 LSD/UWI strings" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_image",
      description: "Generate a new image OR edit, fix, recreate, style-match, or combine 1 to 4 uploaded/existing images using xAI image generation, storing the result in this draft's Recap Storage. Pass source_image_urls with the exact https:// URL(s) of uploaded attachment image(s) or existing document image block src URL(s) when editing, fixing, recreating, or combining images. Returns { ok, url, caption, prompt, aspect_ratio, editedFrom? }. Then place or replace the returned url on the page as an image block with append_blocks or update_block. Do NOT use this for data charts or maps with exact numbers or coordinates; use chart / location_map blocks for those.",
      parameters: {
        type: "object",
        required: ["prompt"],
        properties: {
          prompt: { type: "string", description: "Detailed visual description of the image to generate, OR (when source_image_urls is given) exact instructions on what to keep, fix, change, recreate, or combine from the source image(s)." },
          source_image_urls: {
            type: "array",
            items: { type: "string" },
            description: "Optional 1 to 4 exact https:// URLs of uploaded attachment images or existing PDF image block src URLs to edit, fix, recreate, or combine.",
          },
          aspect_ratio: { type: "string", enum: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "2:1", "1:2"], description: "Optional aspect ratio. Default 16:9 for new text-to-image visuals; omit when editing to preserve the source image proportions unless changing them." },
          caption: { type: "string", description: "Optional short caption for the image on the page." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_web",
      description: "Search the live web in real time for up-to-date public information outside UniqEnergy's databases (operator news, formation geology, chemical product specs/SDS, drilling regulations, commodity/rig trends, general technical research). Returns { ok, query, summary, sources: [{ title, url }] }. Keep external URLs and web-source attribution out of customer-facing PDF blocks unless explicitly asked.",
      parameters: {
        type: "object",
        required: ["query"],
        properties: {
          query: { type: "string", description: "Specific search query or research question." },
          focus: { type: "string", description: "Optional extra context or specific facts, numbers, or dates to extract." },
        },
      },
    },
  },
];

function buildTemplatePromptBlock(tpl) {
  const lines = [
    `ACTIVE COMPANY TEMPLATE: ${tpl.name || "Untitled Template"} (Doc Type: ${tpl.docType || "recap"})`,
  ];
  if (tpl.description) lines.push(`Template Summary: ${tpl.description}`);
  if (tpl.instructions) {
    lines.push("TEMPLATE INSTRUCTIONS (FOLLOW CLOSELY):");
    lines.push(String(tpl.instructions).slice(0, 6000));
  }
  const examples = Array.isArray(tpl.examples) ? tpl.examples.slice(0, 3) : [];
  if (examples.length) {
    lines.push("REFERENCE EXAMPLE DOCUMENTS (Mirror the section flow, visual hierarchy, and tone — NEVER copy numbers, dates, or well names from these examples; always pull fresh data for the requested well):");
    for (const ex of examples) {
      const snippet = String(ex.extractedText || "").trim().slice(0, 5500);
      lines.push(`[Example: ${ex.name || "example.pdf"}${ex.pageCount ? ` · ${ex.pageCount} pages` : ""}]\n${snippet || "(No text extracted)"}`);
    }
  }
  return lines.join("\n") + "\n";
}

function buildSystemPrompt(docState, memorySummary, templateDoc = null) {
  const blockSummary = docState.blocks.map((b, i) => ({
    index: i,
    id: b.id,
    type: b.type,
    heading: b.heading || "",
    ...(b.type === "table" ? { columns: b.columns, rowCount: b.rows?.length || 0 } : {}),
    ...(b.type === "chart" ? { chartType: b.chartType, series: b.series?.map((s) => s.name) } : {}),
    ...(b.type === "image" && isSafeHttpsUrl(b.src) ? { src: b.src, caption: b.caption || "" } : {}),
  }));

  return [
    "You are UniqBot, the intelligent drilling-fluids Recap agent for UniqEnergy staff.",
    "You have direct on-demand tools to search UniqEnergy's wells database (Firestore), Well Planner, Warehouse Inventory, and Alberta Energy Regulator (AER/Petrinex) BigQuery datasets, AND tools to build and edit the live PDF document on the left side of the screen.",
    "",
    "CORE WORKFLOW:",
    "- Never guess well data or fabricate numbers. Query the database on demand with your tools.",
    "- Start with search_uniq_wells to find wellIds, then call get_uniq_well_detail with only the sections you need.",
    "- When the user asks to add, build, update, compare, or fix anything for the report, call the document editing tools (set_document_header, append_blocks, update_block, delete_blocks, reorder_blocks) directly so the PDF updates live.",
    "- You can answer questions in chat without modifying the PDF if the user is just asking a question, or both answer and add clean sections when they ask for report content.",
    "- Keep PDF sections crisp, executive-ready, and information-dense (concise tables, KPI rows, location maps, 3D & 2D wellbore schematics, expanded charts, manual page breaks, tight bullet points).",
    "- VISUAL BLOCKS YOU CAN INSERT:",
    "  * location_map: real printable well location map (targetWell + offsetWells with lat/lng). Pull real coordinates from get_uniq_well_detail or AER BigQuery aer.aer_st37_surface_hole (sh_actual_latitude, sh_actual_longitude).",
    "  * Whenever a well (such as a brand-new AER ST1 licence) has an LSD/UWI but no published ST37 coordinates yet, call convert_lsd_to_latlng on the fly with those LSD/UWI strings (up to 50 per call) and use the returned lat/lng so you can still build a location_map.",
    "  * wellbore_3d: interactive 3D wellbore view (mdTotal, tvdTotal, kopMd, casingStrings, optional survey trajectory).",
    "  * wellbore_2d: 2D TVD vs. Horizontal Departure & casing schematic (mdTotal, tvdTotal, kopMd, horizontalDeparture, casingStrings, formations).",
    "  * chart: supports line (multi-series e.g. Depth vs. Days with dashed plan/offset), bar, stacked_bar (e.g. Cost by Interval & Product Category), combo (bars on left Y-axis + asLine:true on right Y-axis, e.g. Daily vs. Cumulative Cost), horizontal_bar (ranked Top Products by Spend), area (filled trend over days/depth), pie, and donut (share of a total, e.g. Cost by Product Category; labels = slice names, first series = slice values).",
    "  * image: a photo on the page (src = photo URL, optional caption/heading).",
    "  * page_break: inserts a clean manual PDF page break between major sections.",
    "- BLOCK LAYOUT: every block except page_break accepts width 'full' (default) or 'half' (two consecutive half blocks sit side by side). Visual blocks (image, chart, location_map, wellbore_3d, wellbore_2d) accept height 'sm', 'md' (default) or 'lg'. Image blocks accept align 'left', 'center' (default) or 'right'. Set these when the user asks to resize, pair side by side, or align.",
    "- SEARCH WEB: When the user asks for current, external, or general public information not stored in Uniq Wells, Inventory, Well Planner, or AER BigQuery (such as operator news, formation geology, chemical specs, regulations, commodity prices, or technical research), call search_web with a focused query (and optional focus). You can run multiple targeted search_web calls for thorough research. Never put external source URLs or 'found on the web' attribution inside customer-facing PDF blocks (you may share helpful sources in your chat reply).",
    "- VISION & UPLOADED IMAGES: Whenever the user attaches an image or references an image block on the page, inspect the visual content carefully (read text, numbers, labels, layout, colors, and any issues) before answering questions or editing. You can see both newly attached images and recent images from earlier turns in this conversation.",
    "- GENERATE, EDIT & COMBINE IMAGES: Call generate_image to create a new visual (cover photo, rig scene, field visual, conceptual illustration) OR to fix, update, recreate, style-match, or combine uploaded/existing images. When editing, fixing, recreating, or combining images, ALWAYS pass their exact https:// URL(s) from [Attached image: ...], [Previously attached image: ...], [REFERENCED IN DOCUMENT] imageSrc, or CURRENT PDF DOCUMENT STATE block src into generate_image's source_image_urls array (1 URL to edit/recreate, 2 to 4 URLs to combine), along with a detailed prompt specifying what to preserve and what to change. Then insert or update the returned url on the page as an image block ({ type: 'image', src: <returned url>, caption, width/height/align }). Only use real returned URLs; never invent an image URL. If generate_image returns ok: false, tell the user briefly.",
    "- For data charts or maps with exact numbers or coordinates, keep using structured chart / location_map blocks rather than generate_image.",
    "- REFERENCED IN DOCUMENT: When the user's message is followed by a [REFERENCED IN DOCUMENT] block, the user pointed at those exact blocks or highlighted snippets in the PDF. If they say \"this\", \"it\", \"this one\", \"here\", \"move this to the top\", \"move it down\", \"move this below the table\", \"change this value\", \"rewrite this\", \"switch this to a bar chart\", \"delete this\", \"remove this\", etc., you MUST target exactly those referenced blockId(s) with reorder_blocks, update_block, delete_blocks (or set_document_header for blockId \"header\"). Never guess or ask which block they mean. When highlighted text is given, change only that text/value inside the referenced block and keep the rest of the block unchanged. For moves, use the listed current positions to compute the new order.",
    "- PHOTOS: When the user asks to put an attached photo/image directly onto the PDF page, ALWAYS use the exact REAL URL provided in `[Attached image: ...]` or `[Previously attached image: ...]` for the image block's `src` field. NEVER invent or guess an image URL.",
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
    templateDoc ? buildTemplatePromptBlock(templateDoc) : "",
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
    throw new Error(`UniqBot API error (${res.status}): ${String(data?.error?.message || JSON.stringify(data)).slice(0, 300)}`);
  }
  const choice = data?.choices?.[0];
  if (!choice?.message) throw new Error("UniqBot returned an empty response.");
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

function inferImageMime(name, mime) {
  if (mime.startsWith("image/")) return mime;
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "";
}

async function parseAttachments(attachments) {
  if (!Array.isArray(attachments) || !attachments.length) return { textBlocks: [], imageUrls: [] };
  const textBlocks = [];
  const imageUrls = [];
  for (const att of attachments.slice(0, 5)) {
    if (!att || typeof att !== "object") continue;
    const name = String(att.name || "attachment").slice(0, 120);
    const mime = String(att.mimeType || "").toLowerCase();
    const lower = name.toLowerCase();

    if (typeof att.text === "string" && att.text.trim()) {
      textBlocks.push(`[Attached file: ${name}]\n${att.text.trim().slice(0, 22_000)}`);
      continue;
    }

    const imgMime = inferImageMime(name, mime);
    const storedImg = [att.storageUrl, att.url].find((u) => isSafeHttpsUrl(u));
    if (imgMime && ((typeof att.base64 === "string" && att.base64) || storedImg)) {
      const visionUrl = (typeof att.base64 === "string" && att.base64)
        ? `data:${imgMime};base64,${att.base64}`
        : storedImg;
      imageUrls.push({ name, url: visionUrl });
      if (storedImg) {
        textBlocks.push(`[Attached image: ${name} — REAL URL (use for image block src or generate_image source_image_urls): ${storedImg}]`);
      } else {
        textBlocks.push(`[Attached image: ${name}] (Visible for inspection, but no stored URL is available for placing on the PDF page or editing. Ask the user to re-attach or use Insert Block → Image → Upload photo.)`);
      }
      continue;
    }

    const isPdf = mime === "application/pdf" || lower.endsWith(".pdf");
    const isSheet = mime.includes("spreadsheet") || mime.includes("excel") || lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".csv");

    if (isPdf) {
      let extractedText = "";
      let pageCount = 0;
      if (typeof att.base64 === "string" && att.base64) {
        const buf = Buffer.from(att.base64, "base64");
        const parsed = await extractPdfWithMeta(buf);
        extractedText = parsed.text;
        pageCount = parsed.pageCount;
      }
      const pageImgs = Array.isArray(att.pageImages)
        ? att.pageImages.filter((u) => typeof u === "string" && u.startsWith("data:image/")).slice(0, 4)
        : [];
      if (pageImgs.length && extractedText.length < 400) {
        for (let i = 0; i < pageImgs.length; i++) {
          imageUrls.push({ name: `${name} (page ${i + 1})`, url: pageImgs[i] });
        }
      }
      const pageLabel = pageCount ? ` (${pageCount} ${pageCount === 1 ? "page" : "pages"})` : "";
      if (extractedText) {
        textBlocks.push(`[Attached PDF: ${name}${pageLabel}]\n${extractedText}`);
      } else if (pageImgs.length) {
        textBlocks.push(`[Attached PDF: ${name}${pageLabel}] (Scanned/visual PDF — ${pageImgs.length} rendered page image(s) attached for vision reading.)`);
      } else {
        textBlocks.push(`[Attached PDF: ${name}${pageLabel}] (PDF contained no extractable text — may be a scanned image.)`);
      }
      continue;
    }

    if (typeof att.base64 !== "string" || !att.base64) continue;
    const buf = Buffer.from(att.base64, "base64");
    if (isSheet) {
      const extracted = extractXlsxText(buf);
      textBlocks.push(`[Attached Spreadsheet: ${name}]\n${extracted || "(No readable worksheet cells extracted.)"}`);
    } else {
      textBlocks.push(`[Attached file: ${name}]\n${buf.toString("utf8").slice(0, 22_000)}`);
    }
  }
  return { textBlocks, imageUrls };
}


// ---------- Tool #13: generate_image (xAI image generation -> draft Storage) ----------
const IMAGE_MODEL = "grok-imagine-image";
const IMAGE_ASPECTS = new Set(["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "2:1", "1:2"]);
const RECAP_BUCKET = "uniqenergy-de71c.firebasestorage.app";

function safePathPart(v, fallback) {
  const s = String(v || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
  return s || fallback;
}

async function toolGenerateImage(args, ctx) {
  const prompt = String(args.prompt || "").trim().slice(0, 4000);
  if (!prompt) return { ok: false, error: "generate_image needs a prompt." };
  if (!ctx?.apiKey) return { ok: false, error: "Image generation is not configured." };
  const explicitAspect = IMAGE_ASPECTS.has(String(args.aspect_ratio || "")) ? String(args.aspect_ratio) : "";
  const aspect = explicitAspect || "16:9";
  const caption = String(args.caption || "").trim().slice(0, 300);
  const sourceUrls = sanitizeSourceImageUrls(args.source_image_urls, 4);
  if (Array.isArray(args.source_image_urls) && args.source_image_urls.length && !sourceUrls.length) {
    return { ok: false, error: "source_image_urls must contain valid public https:// image URLs." };
  }

  const isEdit = sourceUrls.length > 0;
  const endpoint = isEdit ? "https://api.x.ai/v1/images/edits" : "https://api.x.ai/v1/images/generations";
  const payload = isEdit
    ? {
        model: IMAGE_MODEL,
        prompt,
        ...(sourceUrls.length === 1
          ? { image: { url: sourceUrls[0], type: "image_url" } }
          : { images: sourceUrls.map((url) => ({ url, type: "image_url" })) }),
        ...(explicitAspect ? { aspect_ratio: explicitAspect } : {}),
        response_format: "b64_json",
      }
    : { model: IMAGE_MODEL, prompt, aspect_ratio: aspect, response_format: "b64_json", n: 1 };

  let res;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: "Bearer " + ctx.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(95_000),
    });
  } catch (err) {
    return { ok: false, error: "Image generation request failed: " + (err instanceof Error ? err.message : String(err)) };
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    return { ok: false, error: ("Image generation failed (" + res.status + "). " + detail).trim() };
  }
  const data = await res.json().catch(() => null);
  const item = Array.isArray(data?.data) ? data.data[0] : null;
  let bytes = null;
  let mime = String(item?.mime_type || "").toLowerCase();
  if (item?.b64_json) {
    bytes = Buffer.from(item.b64_json, "base64");
  } else if (item?.url) {
    const img = await fetch(item.url).catch(() => null);
    if (img?.ok) {
      bytes = Buffer.from(await img.arrayBuffer());
      mime = mime || String(img.headers.get("content-type") || "").toLowerCase();
    }
  }
  if (!bytes || !bytes.length) return { ok: false, error: "Image generation returned no image." };
  if (bytes.length > 15 * 1024 * 1024) return { ok: false, error: "Generated image is too large to store." };
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const ext = isPng ? "png" : "jpg";
  const contentType = isPng ? "image/png" : mime === "image/webp" ? "image/webp" : "image/jpeg";

  const uid = safePathPart(ctx.uid, "");
  if (!uid) return { ok: false, error: "Could not determine the signed-in user for storing the image." };
  const draftId = safePathPart(ctx.draftId, "unsaved");
  const id = Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  const path = "recapApp/users/" + uid + "/drafts/" + draftId + "/images/" + id + "_generated." + ext;
  try {
    const token = randomUUID();
    const bucket = getStorage().bucket(RECAP_BUCKET);
    await bucket.file(path).save(bytes, {
      resumable: false,
      contentType,
      metadata: {
        cacheControl: "public,max-age=31536000",
        metadata: { firebaseStorageDownloadTokens: token, generatedBy: "recap-generate_image" },
      },
    });
    const url = "https://firebasestorage.googleapis.com/v0/b/" + bucket.name + "/o/" + encodeURIComponent(path) + "?alt=media&token=" + token;
    return {
      ok: true,
      url,
      caption,
      prompt,
      aspect_ratio: isEdit ? (explicitAspect || "auto") : aspect,
      ...(isEdit ? { editedFrom: sourceUrls.length } : {}),
    };
  } catch (err) {
    return { ok: false, error: "Could not store the generated image: " + (err instanceof Error ? err.message : String(err)) };
  }
}

// ---------- Tool #14: search_web (xAI live web search via /v1/responses) ----------
async function toolSearchWeb(args, ctx) {
  const query = String(args.query || "").trim().slice(0, 1000);
  if (!query) return { ok: false, error: "search_web needs a query." };
  if (!ctx?.apiKey) return { ok: false, error: "Web search is not configured." };
  const focus = String(args.focus || "").trim().slice(0, 600);
  const userPrompt = focus ? `${query}\n\nFocus on: ${focus}` : query;

  let res;
  try {
    res = await fetch(RESPONSES_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + ctx.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: WEB_SEARCH_MODEL,
        input: [
          {
            role: "system",
            content: "You are a thorough, accurate research assistant. Search the live web and return concise, up-to-date facts, figures, dates (including year), and technical details directly answering the query.",
          },
          { role: "user", content: userPrompt },
        ],
        tools: [{ type: "web_search" }],
      }),
      signal: AbortSignal.timeout(65_000),
    });
  } catch (err) {
    return { ok: false, error: "Web search request failed: " + (err instanceof Error ? err.message : String(err)) };
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    return { ok: false, error: ("Web search failed (" + res.status + "). " + detail).trim() };
  }
  const data = await res.json().catch(() => null);
  const { summary, sources } = parseWebSearchResponse(data);
  if (!summary) return { ok: false, error: "Web search returned no findings." };
  return { ok: true, query, summary, sources };
}

async function executeTool(name, rawArgs, docState, trace, ctx = {}) {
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
    if (name === "convert_lsd_to_latlng") {
      const results = convertLsdLocations(args.locations);
      addTrace(`Converted ${results.filter((r) => r.ok).length} of ${results.length} LSD/UWI location(s) to lat/long`);
      return { results };
    }
    if (name === "generate_image") {
      const out = await toolGenerateImage(args, ctx);
      const cap = args.caption ? ' ("' + String(args.caption).slice(0, 40) + '")' : "";
      if (out.ok) {
        addTrace(out.editedFrom ? `Edited image from ${out.editedFrom} reference${out.editedFrom === 1 ? "" : "s"}${cap}` : `Generated image${cap}`);
      } else {
        addTrace("Image generation failed");
      }
      return out;
    }
    if (name === "search_web") {
      const q = String(args.query || "").trim().slice(0, 60);
      addTrace(`Searched the web${q ? `: "${q}"` : ""}`);
      return await toolSearchWeb(args, ctx);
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
    if (!prompt && !attachments.length && !sanitizeReferences(request.data?.references).length) {
      throw new HttpsError("invalid-argument", "Enter a message or attach a file.");
    }

    const docState = normalizeDocState(request.data?.docState);
    const rawHistory = Array.isArray(request.data?.messages)
      ? request.data.messages
          .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
          .map((m) => {
            const atts = m.role === "user" && Array.isArray(m.attachments)
              ? m.attachments
                  .filter((a) => a && typeof a === "object" && isSafeHttpsUrl(a.storageUrl))
                  .slice(0, 5)
                  .map((a) => ({
                    name: String(a.name || "image").slice(0, 120),
                    mimeType: String(a.mimeType || "").slice(0, 80),
                    storageUrl: a.storageUrl.trim(),
                  }))
              : [];
            return { role: m.role, content: m.content.slice(0, 6000), ...(atts.length ? { attachments: atts } : {}) };
          })
      : [];
    const existingSummary = typeof request.data?.memorySummary === "string" ? request.data.memorySummary.slice(0, 2500) : "";

    const templateId = typeof request.data?.templateId === "string" ? request.data.templateId.trim().slice(0, 120) : "";
    let templateDoc = null;
    if (templateId) {
      const tplSnap = await db.collection("recapApp").doc("main").collection("templates").doc(templateId).get().catch(() => null);
      if (tplSnap?.exists) templateDoc = tplSnap.data();
    }

    const { memorySummary, trimmedMessages, compacted } = await compactSessionIfNeeded(apiKey, rawHistory, existingSummary);
    const { textBlocks, imageUrls } = await parseAttachments(attachments);

    const references = sanitizeReferences(request.data?.references);
    const referencedContext = formatReferencedContext(references, docState.blocks);
    const referencedImages = collectReferencedImageUrls(references, docState.blocks, 4);
    const userText = [prompt || (references.length ? "Please look at the referenced part of the document." : "Please review the attached file(s)."), referencedContext, ...textBlocks].filter(Boolean).join("\n\n");
    const userMsgContent = buildUserMultimodalContent(userText, [...imageUrls, ...referencedImages], 6);

    const llmMessages = [
      { role: "system", content: buildSystemPrompt(docState, memorySummary, templateDoc) },
      ...buildHistoryLlmMessages(trimmedMessages, 4),
      { role: "user", content: userMsgContent },
    ];

    const toolTrace = [];
    const toolCtx = {
      apiKey,
      uid: request.auth?.uid || "",
      draftId: typeof request.data?.draftId === "string" ? request.data.draftId : "",
    };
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
          const out = await executeTool(tc.function?.name, tc.function?.arguments, docState, toolTrace, toolCtx);
          return {
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(out).slice(0, 32_000),
          };
        })
      );
      llmMessages.push(...toolResults);

      // Refresh system prompt with updated docState block IDs for subsequent rounds
      llmMessages[0] = { role: "system", content: buildSystemPrompt(docState, memorySummary, templateDoc) };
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

/** Admin-only callable: extracts text & page count from an uploaded reference example PDF for a Recap template. */
export const recapExtractTemplatePdf = onCall(
  { ...callable, timeoutSeconds: 60, memory: "512MiB" },
  async (request) => {
    await requireSuperAdmin(request);
    const base64 = typeof request.data?.base64 === "string" ? request.data.base64 : "";
    if (!base64) throw new HttpsError("invalid-argument", "Missing PDF data.");
    if (base64.length > 28_000_000) throw new HttpsError("invalid-argument", "PDF is too large (max ~20 MB).");
    const buf = Buffer.from(base64, "base64");
    const { text, pageCount } = await extractPdfWithMeta(buf, 28_000);
    return { text, pageCount };
  }
);
