import { useSyncExternalStore } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../core/firebase";
import { previewActive } from "../auth/preview";
import { PALLETS, PICKER } from "./packaging";

/** Product picture choices (Dec 16, 2026): any user with Inventory can pick the picture (package and colour) a product shows.
 *  Stored in inventoryBot/v2/productPhotos: one doc per picture key, written only by the inventoryBotSetProductPhoto callable
 *  (which checks Inventory access). Every Inventory tab and the product page read the same choices, so a product looks the same everywhere. */
export const ALL_PICTURES: string[] = [...new Set([...Object.values(PALLETS).flat(), ...Object.values(PICKER).flat(), "polysack-white", "polysack-blue"])];
export const isPicture = (id: string) => ALL_PICTURES.includes(id);

export type PhotoChoice = { picture: string; whole?: boolean; updatedAt?: string; updatedBy?: { uid: string; name: string } | null };
type Choices = Map<string, PhotoChoice>;

const LS = "uniq-inv-preview-photos";
let choices: Choices = new Map();
let started = false;
const subs = new Set<() => void>();
const emit = () => { for (const f of subs) f(); };

function readLocal(): Choices {
  try { return new Map(Object.entries(JSON.parse(localStorage.getItem(LS) || "{}") as Record<string, PhotoChoice>)); } catch { return new Map(); }
}
function start() {
  if (started) return;
  started = true;
  if (previewActive()) {
    choices = readLocal();
    window.addEventListener("storage", (e) => { if (e.key === LS) { choices = readLocal(); emit(); } });
    return;
  }
  try {
    onSnapshot(collection(db, "inventoryBot", "v2", "productPhotos"), (snap) => {
      const next: Choices = new Map();
      snap.forEach((d) => { const p = (d.data() as PhotoChoice).picture; if (typeof p === "string" && isPicture(p)) next.set(d.id, d.data() as PhotoChoice); });
      choices = next; emit();
    }, () => { /* no access or offline: keep the automatic pictures */ });
  } catch { /* Firestore unavailable */ }
}

const subscribe = (f: () => void) => { start(); subs.add(f); return () => { subs.delete(f); }; };
const get = () => choices;
/** The saved choices, live. */
export function usePhotoChoices(): Choices { return useSyncExternalStore(subscribe, get, get); }
/** Non-React read (starts listening on first use). */
export function photoChoices(): Choices { start(); return choices; }

/** Save (picture id) or reset (null = back to the automatic picture) one product's picture. */
export async function savePhotoChoice(key: string, picture: string | null, whole = false): Promise<PhotoChoice | null> {
  if (previewActive()) {
    await new Promise((r) => setTimeout(r, 700));
    const next = readLocal();
    const c: PhotoChoice | null = picture ? { picture, whole, updatedAt: new Date().toISOString(), updatedBy: { uid: "preview", name: "Rambod Admin" } } : null;
    if (c) next.set(key, c); else next.delete(key);
    localStorage.setItem(LS, JSON.stringify(Object.fromEntries(next)));
    choices = next; emit();
    return c;
  }
  const res = await httpsCallable<{ key: string; picture: string | null; whole: boolean }, { ok: boolean; choice: PhotoChoice | null }>(functions, "inventoryBotSetProductPhoto")({ key, picture, whole });
  return res.data.choice;
}
