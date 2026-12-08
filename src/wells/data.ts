import { collection, doc, getDoc, getDocs, onSnapshot, type DocumentData } from "firebase/firestore";
import { db } from "../core/firebase";

/** One row of the wells list (wellsApp/main/index/{page}.rows), written by the box from the mud man app's mirror. */
export type WellRow = {
  id: string; name: string; lsd: string; licence: string; operator: string; contractor: string; rig: string; status: string;
  province: string; field: string; formation: string; spud: string; released: string; td: number | null; lat: number | null; lon: number | null;
  reports: number; firstReport: string; lastReport: string; source: string;
};
export type IndexMeta = { version: string; builtAt: string; count: number; pages: number; counts?: Record<string, number>; lastDailyAt?: string };
export type Segment = "active" | "all" | "completed" | "removed";
export type DocMap = Record<string, DocumentData>;
export type DetailRequest = { status: "pending" | "working" | "done" | "error"; error?: string | null; doneAt?: string; requestedAt?: string };

const root = () => doc(db, "wellsApp", "main");

export function segmentOf(status: string): Exclude<Segment, "all"> | "other" {
  const s = status.toLowerCase();
  if (s.startsWith("active")) return "active";
  if (s.startsWith("removed")) return "removed";
  if (s.startsWith("completed")) return "completed";
  return "other";
}
export function inSegment(row: WellRow, segment: Segment) {
  const s = segmentOf(row.status);
  if (segment === "all") return s !== "removed";
  return s === segment;
}

let indexCache: { version: string; meta: IndexMeta; rows: WellRow[] } | null = null;
/** The whole list (about 6,200 wells in 8 pages). Kept in memory for the session and reloaded only when meta/index changes. */
export async function loadIndex(): Promise<{ meta: IndexMeta | null; rows: WellRow[] }> {
  const metaSnap = await getDoc(doc(root(), "meta", "index"));
  const meta = metaSnap.exists() ? (metaSnap.data() as IndexMeta) : null;
  if (!meta) return { meta: null, rows: [] };
  if (indexCache && indexCache.version === meta.version) return { meta, rows: indexCache.rows };
  const pages = await getDocs(collection(root(), "index"));
  const rows = pages.docs.sort((a, b) => a.id.localeCompare(b.id)).flatMap((page) => (page.data().rows || []) as WellRow[]);
  indexCache = { version: meta.version, meta, rows };
  return { meta, rows };
}
let aerIds: Promise<Set<string>> | null = null;
/** Ids of wells with an AER/Petrinex summary (wellsApp/main/meta/aerIndex). */
export function loadAerIds() {
  aerIds ||= getDoc(doc(root(), "meta", "aerIndex")).then((snap) => new Set<string>((snap.data()?.ids as string[]) || [])).catch(() => new Set<string>());
  return aerIds;
}

export async function loadWell(id: string): Promise<DocumentData | null> {
  const snap = await getDoc(doc(root(), "wells", id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}
export async function loadGroup(wellId: string, group: string): Promise<DocMap> {
  const snap = await getDocs(collection(root(), "wells", wellId, group));
  return Object.fromEntries(snap.docs.map((item) => [item.id, item.data()]));
}
export async function loadReport(wellId: string, reportId: string): Promise<{ report: DocumentData | null; inventory: DocMap }> {
  const [reportSnap, inventorySnap] = await Promise.all([
    getDoc(doc(root(), "wells", wellId, "reports", reportId)),
    getDocs(collection(root(), "wells", wellId, "reports", reportId, "inventory")),
  ]);
  return { report: reportSnap.exists() ? reportSnap.data() : null, inventory: Object.fromEntries(inventorySnap.docs.map((item) => [item.id, item.data()])) };
}
export async function loadAer(wellId: string): Promise<AerSummary | null> {
  const snap = await getDoc(doc(root(), "aer", wellId));
  return snap.exists() ? (snap.data() as AerSummary) : null;
}
export function watchRequest(wellId: string, onChange: (request: DetailRequest | null) => void) {
  return onSnapshot(doc(root(), "requests", wellId), (snap) => onChange(snap.exists() ? (snap.data() as DetailRequest) : null), () => onChange(null));
}

export type AerNearby = { licence: string; km: number; name?: string; licensee?: string; mode?: string; fluid?: string; uwi?: string; oil12?: number; oursWellId?: string };
export type AerSummary = {
  wellId: string; match: { method: string; licence: string; legs: number }; uwi?: string; name?: string; licensee?: string; field?: string; pool?: string;
  status?: { fluid?: string; mode?: string; type?: string; structure?: string; date?: string }; spud?: string; finishedDrill?: string; td?: number; tvd?: number; horizontal?: string;
  facility?: { id?: string; name?: string; type?: string; operator?: string };
  licence?: { number?: string; issued?: string; status?: string; statusDate?: string; substance?: string; purpose?: string; projFormation?: string; termFormation?: string; projTD?: number; drillOp?: string; aerClass?: string; licensee?: string };
  legsList?: { uwi: string; mode?: string; fluid?: string; td?: number }[];
  st1?: { date?: string; projDepth?: number; termZone?: string; drillOp?: string; wellType?: string; substance?: string };
  st49?: { date: string; contractor?: string; rig?: string; uwi?: string }[];
  surface?: { lat: number; lon: number }; bottom?: { lat?: number; lon?: number };
  frac?: { events: number; stages: number; waterM3?: number; additives?: string[]; list?: { start: string; end: string; stages?: string; waterM3?: number }[]; submitted?: string };
  casingFailures?: { detected?: string; type?: string; top?: string; bottom?: string; resolution?: string; resolved?: string; status?: string }[];
  production?: { months: string[]; oil: (number | null)[]; gas: (number | null)[]; water: (number | null)[]; hrs: (number | null)[]; cumOil?: number; cumGas?: number; cumWater?: number; oil12?: number; lastMonth?: string };
  nearby?: AerNearby[];
  asOf?: Record<string, string>;
};

export function asList<T = DocumentData>(value: unknown): T[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => item != null) as T[];
  if (typeof value === "object") {
    return Object.keys(value as object).sort((a, b) => (Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a) - Number(b) : a.localeCompare(b))).map((key) => (value as Record<string, T>)[key]).filter((item) => item != null);
  }
  return [];
}
export function grouped(value: unknown, digits = 2) {
  if (typeof value === "string" && /[%a-z]/i.test(value)) return value;
  const number = Number(value);
  if (value == null || value === "" || !Number.isFinite(number)) return value == null || value === "" ? "—" : String(value);
  return new Intl.NumberFormat("en-CA", { maximumFractionDigits: digits }).format(number);
}
/** Staff ids in the copy replace @ and . so they can be map keys. */
export function prettyEmail(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text || text.includes("@")) return text;
  const at = text.indexOf("at");
  if (at <= 0) return text;
  return `${text.slice(0, at)}@${text.slice(at + 2).replaceAll("dot", ".")}`;
}
export function dayLabel(value: unknown) {
  const text = String(value ?? "");
  const iso = text.match(/\d{4}-\d{2}-\d{2}/);
  if (!iso) return text ? text.slice(0, 24) : "—";
  const parsed = new Date(`${iso[0]}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso[0];
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export function whenLabel(value?: string) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
/** Great-circle distance in km. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export function nearestOurs(rows: WellRow[], from: WellRow, count = 10) {
  if (from.lat == null || from.lon == null) return [];
  const origin = { lat: from.lat, lon: from.lon };
  return rows.filter((row) => row.id !== from.id && row.lat != null && row.lon != null)
    .map((row) => ({ row, km: km(origin, { lat: row.lat as number, lon: row.lon as number }) }))
    .sort((a, b) => a.km - b.km).slice(0, count);
}
/** Search across the list fields. Every word must match somewhere. */
export function matches(row: WellRow, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${row.name} ${row.lsd} ${row.licence} ${row.operator} ${row.contractor} ${row.rig} ${row.field} ${row.formation} ${row.province} ${row.status}`.toLowerCase();
  return words.every((word) => hay.includes(word));
}
