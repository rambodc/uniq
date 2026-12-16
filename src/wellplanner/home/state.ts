import type { HomeRow, HomeStatus } from "../api";

/** Everything the home shows lives in the URL (replace, never push), so Back from a licence or well page restores it exactly.
 *  d = issued in the last N days (1–100) or since = issued on or after a date; tab; q = search; op = operator; sel = lic:ID or
 *  well:ID; pt = the well panel's tab; v = list (phone: the list sheet is up); s = 1 (phone: the search page is open). */
export type Tab = "all" | "new" | "spudded" | "draft" | "ready";
export const TABS: { id: Tab; label: string }[] = [{ id: "all", label: "All" }, { id: "new", label: "New" }, { id: "spudded", label: "Spudded" }, { id: "draft", label: "Draft" }, { id: "ready", label: "Ready" }];
export type HomeState = { d: number; since: string; tab: Tab; q: string; op: string; sel: string; pt: string; v: "map" | "list"; s: boolean };
export const DAY_CHOICES = [45, 50, 60, 90, 100];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function readState(search: string, defaultDays: number): HomeState {
  const p = new URLSearchParams(search);
  const d = Math.round(Number(p.get("d")));
  const tab = TABS.some((t) => t.id === p.get("tab")) ? (p.get("tab") as Tab) : "all";
  const since = DATE_RE.test(p.get("since") || "") ? String(p.get("since")) : "";
  const sel = /^(lic|well):[^\s]{1,200}$/.test(p.get("sel") || "") ? String(p.get("sel")) : "";
  return { d: d >= 1 && d <= 100 ? d : defaultDays, since, tab, q: (p.get("q") || "").slice(0, 80), op: (p.get("op") || "").slice(0, 120), sel, pt: (p.get("pt") || "").slice(0, 40), v: p.get("v") === "list" ? "list" : "map", s: p.get("s") === "1" };
}
export function writeState(st: HomeState, defaultDays: number): string {
  const p = new URLSearchParams();
  if (st.since) p.set("since", st.since); else if (st.d !== defaultDays) p.set("d", String(st.d));
  if (st.tab !== "all") p.set("tab", st.tab);
  if (st.q) p.set("q", st.q);
  if (st.op) p.set("op", st.op);
  if (st.sel) p.set("sel", st.sel);
  if (st.sel.startsWith("well:") && st.pt && st.pt !== "info") p.set("pt", st.pt);
  if (st.v === "list") p.set("v", "list");
  if (st.s) p.set("s", "1");
  return p.toString();
}

export const addDays = (iso: string, n: number) => { const t = new Date(iso + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
/** The first issue date the filter keeps. */
export const cutoffOf = (st: HomeState, today: string) => st.since || addDays(today, -st.d);
/** Draft and Ready always show; the rest only when issued inside the filter. */
export const inWindow = (r: HomeRow, cutoff: string) => r.status === "draft" || r.status === "ready" || (!!r.issued && r.issued >= cutoff);
export const filterLabel = (st: HomeState) => (st.since ? "Issued since " + niceDate(st.since) : "Issued: last " + st.d + " days");

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Every date with its year: Dec 14, 2026. */
export function niceDate(s: string | null | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  return m ? MON[Number(m[2]) - 1] + " " + Number(m[3]) + ", " + m[1] : "";
}
export function matches(r: HomeRow, q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [r.licence, r.name, r.operator, r.field, r.zone, r.rig, r.contractor].some((v) => String(v || "").toLowerCase().includes(t));
}
export const STATUS_COLOR: Record<HomeStatus, string> = { new: "#ffffff", spudded: "#6f8dff", draft: "#f5a524", ready: "#0c9a78" };
