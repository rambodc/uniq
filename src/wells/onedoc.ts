import type { DocumentData } from "firebase/firestore";

/** One Firestore doc per well (layout "onedoc-v1"), written by the box (inventory-bot/sync/wells/onedoc.mjs).
 *  Root fields stay as they were; everything that used to be a subcollection is in x.* as JSON strings; overflow pieces
 *  ("key~0", "key~1"...) live in wellsApp/main/wells/{id}__part2 / __part3 (listed in xParts). */
export const ONEDOC = "onedoc-v1";
export type DocMap = Record<string, DocumentData>;
export type Expanded = { root: DocumentData; groups: Record<string, DocMap>; reports: DocMap; inventory: Record<string, DocMap> };
type Pair = [string, DocumentData];
type InvEnc = { part?: string; i?: string; raw?: DocumentData };

export function isOneDoc(data: DocumentData | undefined | null) {
  return !!data && data.layout === ONEDOC && !!data.x && typeof data.x === "object";
}
/** Strip the packed fields so the root looks exactly like the old root doc. */
export function rootOf(data: DocumentData): DocumentData {
  const root: DocumentData = { ...data };
  for (const key of ["x", "layout", "xParts", "xBytes"]) delete root[key];
  return root;
}
export function expandWell(main: DocumentData, parts: DocumentData[] = []): Expanded {
  const all: Record<string, string> = {};
  for (const src of [main, ...parts]) for (const [key, value] of Object.entries((src?.x || {}) as Record<string, string>)) all[key] = value;
  const joined: Record<string, string> = {};
  const pieces: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(all)) {
    const cut = key.indexOf("~");
    if (cut < 0) joined[key] = value;
    else (pieces[key.slice(0, cut)] ||= [])[Number(key.slice(cut + 1))] = value;
  }
  for (const [key, list] of Object.entries(pieces)) joined[key] = list.join("");

  const reports: DocMap = {};
  const packed = JSON.parse(joined.reports || '{"sec":[],"r":[]}') as { sec: DocumentData[]; r: [string, DocumentData, Record<string, number>][] };
  for (const [rid, flat, refs] of packed.r) {
    const data: DocumentData = { ...flat };
    for (const [key, index] of Object.entries(refs)) data[key] = packed.sec[index];
    reports[rid] = data;
  }
  const inventory: Record<string, DocMap> = {};
  const inv = JSON.parse(joined.inv || '{"rows":[],"r":[]}') as { rows: DocumentData[]; r: [string, [string, InvEnc][]][] };
  for (const [rid, enc] of inv.r) {
    const docs: DocMap = {};
    for (const [pid, entry] of enc) docs[pid] = entry.raw !== undefined ? entry.raw : { part: entry.part, lines: entry.i ? entry.i.split(",").map((token) => inv.rows[parseInt(token, 36)]) : [] };
    inventory[rid] = docs;
  }
  const groups: Record<string, DocMap> = { reports };
  for (const key of Object.keys(joined).filter((item) => item.startsWith("g."))) groups[key.slice(2)] = Object.fromEntries(JSON.parse(joined[key]) as Pair[]);
  return { root: rootOf(main), groups, reports, inventory };
}
