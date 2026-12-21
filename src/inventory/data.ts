import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../core/firebase";

export type WarehouseQty = { code: string; name: string; onHand: number; committed: number; available: number };
export type InvRow = { name: string; unit: string; wh: WarehouseQty[]; committed: number; available: number; total: number; inTransit: number; activeWells: number };
export type XpressInventory = { date: string; collectedAt: string; warehouses: { code: string; name: string }[]; rows: InvRow[] };
export type MimRow = { name: string; pack: string; committed: number; available: number; total: number; inTransit: number };
export type MimInventory = { collectedAt: string; warehouse: string; rows: MimRow[] };
export type TicketState = "linked" | "unmatched" | "nowell";
export type TicketRow = { id: string; no: string; type: string; typeLabel: string; date: string; posted: string; wh: string; whName: string; customer: string; lsd: string; state: TicketState; wellId: string | null; method: string | null; by: string; reason: string; cands: number; multi: boolean; pdf: boolean; lines: number };
export type TicketList = { rows: TicketRow[]; counts: Record<"all" | TicketState, number>; updatedAt: string; wells: Record<string, { name: string; uwi: string }> };
export type Well = { id: string; name: string; uwi: string; operator: string; status: string; lastReport: string; rig?: string };
export type HistoryItem = { at: string; by: { uid: string; name: string } | string; action: "link" | "change" | "remove"; from: string | null; to: string | null; note: string };
export type Ticket = { id: string; ticketNumber: string; type: string; typeLabel: string; date: string; customer: string; warehouseName: string; warehouseCode: string; lsd: string; rig: string; totalWeight: number | null;
  lines: { name: string; description: string; qty: number | null; unit: string }[]; hasPdf: boolean; pdfPath: string; wellId: string | null; matchState: TicketState; matchMethod: string | null;
  matchedBy: { uid: string; name: string } | "auto" | null; matchedAt: string | null; notes: string; reason: string; history: HistoryItem[]; wellBound: boolean };
export type TicketDetail = { ticket: Ticket; well: Well | null; candidates: Well[]; cited: Well[]; previous: Well[] };

function call<Req, Res>(name: string, timeout = 30_000) {
  return async (data: Req) => (await httpsCallable<Req, Res>(functions, name, { timeout })(data)).data;
}
export const fetchTickets = call<Record<string, never>, TicketList>("inventoryBotTickets", 60_000);
export const fetchTicket = call<{ id: string }, TicketDetail>("inventoryBotTicket");
export const searchWells = call<{ query: string }, { wells: Well[] }>("inventoryBotSearchWells");
export const setTicketWell = call<{ id: string; wellId: string | null; note: string }, { ok: boolean }>("inventoryBotSetTicketWell");

async function view<T>(id: string) {
  if (import.meta.env.DEV) {
    const mock = (globalThis as { __UNIQ_PREVIEW_V2__?: Record<string, unknown> }).__UNIQ_PREVIEW_V2__?.[id];
    if (mock) return mock as T;
  }
  const snap = await getDoc(doc(db, "inventoryBot", "v2", "views", id));
  return snap.exists() ? (snap.data() as T) : null;
}
export const loadXpressInventory = () => view<XpressInventory>("xpressInventory");
export const loadMimInventory = () => view<MimInventory>("mimInventory");
/** Run notes: one doc inventoryBot/v2/views/runNotes, newest first, about 30 kept. Written by the daily collection routine after each run. */
export type RunState = "ok" | "warn" | "error";
export type RunNote = { id: string; at: string; state: RunState; title: string; text: string; items: { source: string; state: RunState; text: string }[] };
export type RunNotes = { updatedAt: string; notes: RunNote[] };
export const loadRunNotes = () => view<RunNotes>("runNotes");

/** Ticket list kept for the session, so Back from a ticket shows the list at once. A change on a ticket page clears it. */
let ticketCache: TicketList | null = null;
export const cachedTickets = () => ticketCache;
export async function loadTickets(force = false) { if (!ticketCache || force) ticketCache = await fetchTickets({}); return ticketCache; }
export const forgetTickets = () => { ticketCache = null; };

const TZ = "America/Edmonton";
/** Every date shows its year. Day-only values (YYYY-MM-DD) are not shifted by the time zone. */
export function fmtDate(value: string | null | undefined) {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(value + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
}
export function fmtDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ });
}
export const nf = (n: number) => n.toLocaleString("en-US");
export const qty = (n: number | null | undefined) => (n == null ? "—" : Number.isInteger(n) ? nf(n) : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));
export const statusLabel = (s: string) => (s === "active" ? "Active" : s === "active-pause" ? "Active (paused)" : s.startsWith("completed") ? (s === "completed" ? "Completed" : "Completed, reviewed") : s || "—");
export const REASONS: Record<string, string> = {
  noLsd: "No LSD on the ticket and no report cites it",
  lsdMatch: "LSD matches a well, but no report cites this ticket",
  lsdNotFound: "LSD is not on any main well",
  removed: "Marked “not this well”",
};
export const reasonText = (r: string) => REASONS[r] || "No report cites this ticket";
