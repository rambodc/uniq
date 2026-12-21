// Shared reader for the Uniq Wells gzipped JSON bundles in Firebase Storage (wellsApp/bundles/*.json.gz).
// Written by the box sync (inventory-bot/sync/wells/lib.mjs & geo.mjs); paths and versions live on wellsApp/main/meta/index.
import zlib from "node:zlib";
import { getApps, initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { db } from "./core.js";

const DEFAULT_BUCKET = "uniqenergy-de71c.firebasestorage.app";

let indexCache = null; // { version, rows }
let geoCache = null; // { version, wells }

async function downloadJsonBundle(path) {
  const app = getApps().length ? getApps()[0] : initializeApp();
  const bucket = getStorage(app).bucket(DEFAULT_BUCKET);
  const [raw] = await bucket.file(path).download();
  const isGzip = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
  const text = (isGzip ? zlib.gunzipSync(raw) : raw).toString("utf8");
  return JSON.parse(text);
}

/** Reads the full Uniq Wells list bundle from Storage, cached per instance until meta/index.version changes. */
export async function readIndexBundle(database = db) {
  const meta = (await database.doc("wellsApp/main/meta/index").get()).data() || {};
  const version = String(meta.version || "");
  if (indexCache && version && indexCache.version === version) return indexCache.rows;
  if (!meta.indexPath) return [];
  const rows = await downloadJsonBundle(meta.indexPath);
  const list = Array.isArray(rows) ? rows : [];
  if (version) indexCache = { version, rows: list };
  return list;
}

/** Reads the Uniq Wells wellbore-legs geo bundle from Storage, cached per instance until meta/index.geoVersion changes. */
export async function readGeoBundle(database = db) {
  const meta = (await database.doc("wellsApp/main/meta/index").get()).data() || {};
  const version = String(meta.geoVersion || "");
  if (geoCache && version && geoCache.version === version) return geoCache.wells;
  if (!meta.geoPath) return [];
  const wells = await downloadJsonBundle(meta.geoPath);
  const list = Array.isArray(wells) ? wells : [];
  if (version) geoCache = { version, wells: list };
  return list;
}
