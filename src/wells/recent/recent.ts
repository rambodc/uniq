/** Recently viewed wells, per person: users/{uid}/wellsRecent/main = { items: [{ id, at, opened }], updatedAt }.
 *  Capped at 10, newest first. Synced across devices with onSnapshot; localStorage is only an instant first paint. */
import { useEffect, useSyncExternalStore } from "react";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../../core/firebase";

export type RecentItem = { id: string; at: number; opened: boolean };
export const RECENT_MAX = 10;

/** Validate whatever came from Firestore or storage: newest first, one entry per well, at most 10. */
export function cleanRecent(value: unknown): RecentItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter((x): x is RecentItem => !!x && typeof x.id === "string" && x.id !== "" && Number.isFinite(Number(x.at)))
    .map((x) => ({ id: x.id, at: Number(x.at), opened: x.opened === true }))
    .sort((a, b) => b.at - a.at)
    .filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
    .slice(0, RECENT_MAX);
}
/** Put a well at the top. Opening it marks it opened; a later click keeps the mark. */
export function addRecent(list: RecentItem[], id: string, opened: boolean, now = Date.now()): RecentItem[] {
  const before = list.find((x) => x.id === id);
  return [{ id, at: now, opened: opened || !!before?.opened }, ...list.filter((x) => x.id !== id)].slice(0, RECENT_MAX);
}
/** "just now", "4 min ago", "3 h ago", "Yesterday", "5 days ago", or a date. */
export function agoLabel(at: number, now = Date.now()) {
  const m = Math.max(0, Math.round((now - at) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  if (m < 2880) return "Yesterday";
  if (m < 60 * 24 * 30) return `${Math.round(m / 1440)} days ago`;
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const lsKey = (uid: string) => `uniqenergy-wells-recent:${uid}`;
let current = ""; let items: RecentItem[] = []; let stop: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null; let writing = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const ref = (uid: string) => doc(db, "users", uid, "wellsRecent", "main");

function start(uid: string) {
  if (current === uid) return;
  stop?.(); current = uid;
  try { items = cleanRecent(JSON.parse(localStorage.getItem(lsKey(uid)) || "[]")); } catch { items = []; }
  emit();
  if (uid.startsWith("ext_")) return;
  stop = onSnapshot(ref(uid), (snap) => {
    if (writing || current !== uid) return;
    items = cleanRecent(snap.data()?.items);
    try { localStorage.setItem(lsKey(uid), JSON.stringify(items)); } catch { /* private mode */ }
    emit();
  }, () => undefined);
}
function save(uid: string) {
  try { localStorage.setItem(lsKey(uid), JSON.stringify(items)); } catch { /* private mode */ }
  if (uid.startsWith("ext_")) return;
  if (timer) clearTimeout(timer);
  writing = true;
  timer = setTimeout(() => {
    timer = null;
    setDoc(ref(uid), { items, updatedAt: serverTimestamp() }).catch(() => undefined).finally(() => { writing = false; });
  }, 700);
}
export function touchRecent(uid: string | undefined, id: string, opened = false) {
  if (!uid || !id) return;
  start(uid);
  items = addRecent(items, id, opened); emit(); save(uid);
}
export function clearRecent(uid: string | undefined) {
  if (!uid) return;
  start(uid);
  items = []; emit(); save(uid);
}
/** Stop syncing and forget the cached list (log out). */
export function resetRecent() {
  stop?.(); stop = null;
  if (current) try { localStorage.removeItem(lsKey(current)); } catch { /* private mode */ }
  current = ""; items = []; emit();
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snapshot = () => items;
export function useRecentWells(uid: string | undefined): RecentItem[] {
  useEffect(() => { if (uid) start(uid); }, [uid]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
