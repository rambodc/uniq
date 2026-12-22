import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc } from "firebase/firestore";
import { db } from "../core/firebase";
import { createBlankDocState, estimatePageCount, type RecapDocState, type RecapDraft, type RecapMessage } from "./types";

const draftsCol = (uid: string) => collection(db, "recapApp", "main", "users", uid, "drafts");
const draftRef = (uid: string, draftId: string) => doc(db, "recapApp", "main", "users", uid, "drafts", draftId);

export function toFirestoreSafe(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => (Array.isArray(item) ? { cells: toFirestoreSafe(item) } : toFirestoreSafe(item))).filter((item) => item !== undefined);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = toFirestoreSafe(v);
    }
    return out;
  }
  return value;
}

export function fromFirestoreSafe(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (item && typeof item === "object" && !Array.isArray(item) && Array.isArray((item as { cells?: unknown }).cells) && Object.keys(item).length === 1) {
        return fromFirestoreSafe((item as { cells: unknown[] }).cells);
      }
      return fromFirestoreSafe(item);
    });
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = fromFirestoreSafe(v);
    return out;
  }
  return value;
}

function draftFromData(id: string, raw: Record<string, unknown>): RecapDraft {
  const data = fromFirestoreSafe(raw) as Record<string, unknown>;
  const stored = data.docState as Partial<RecapDocState> | undefined;
  const docState: RecapDocState = stored ? { ...createBlankDocState(), ...stored } : createBlankDocState();
  return {
    id,
    title: String(data.title || docState.title || "Untitled Recap"),
    ...(typeof data.templateId === "string" && data.templateId ? { templateId: data.templateId } : {}),
    ...(typeof data.templateName === "string" && data.templateName ? { templateName: data.templateName } : {}),
    docState,
    messages: Array.isArray(data.messages) ? (data.messages as RecapMessage[]) : [],
    memorySummary: String(data.memorySummary || ""),
    pageCount: Number(data.pageCount) || estimatePageCount(docState.blocks),
    blockCount: Number(data.blockCount) || docState.blocks.length,
    createdAt: String(data.createdAt || ""),
    updatedAt: String(data.updatedAt || ""),
  };
}

export function newDraftId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function listDrafts(uid: string): Promise<RecapDraft[]> {
  const q = query(draftsCol(uid), orderBy("updatedAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => draftFromData(d.id, d.data() || {}));
}

export async function loadDraft(uid: string, draftId: string): Promise<RecapDraft | null> {
  const snap = await getDoc(draftRef(uid, draftId));
  if (!snap.exists()) return null;
  return draftFromData(snap.id, snap.data() || {});
}

export async function saveDraft(
  uid: string,
  draftId: string,
  payload: {
    docState: RecapDocState;
    messages: RecapMessage[];
    memorySummary: string;
    templateId?: string;
    templateName?: string;
    createdAt?: string;
  }
): Promise<string> {
  const now = new Date().toISOString();
  const title = payload.docState.title?.trim() || "Untitled Recap";
  const cleanMsgs = payload.messages.map((m) => { const copy = { ...m }; delete copy.queued; return copy; });
  await setDoc(
    draftRef(uid, draftId),
    {
      title,
      ...(payload.templateId ? { templateId: payload.templateId } : {}),
      ...(payload.templateName ? { templateName: payload.templateName } : {}),
      docState: toFirestoreSafe(payload.docState),
      messages: toFirestoreSafe(cleanMsgs),
      memorySummary: payload.memorySummary || "",
      pageCount: estimatePageCount(payload.docState.blocks),
      blockCount: payload.docState.blocks.length,
      createdAt: payload.createdAt || now,
      updatedAt: now,
    },
    { merge: true }
  );
  return now;
}

export async function deleteDraft(uid: string, draftId: string): Promise<void> {
  await deleteDoc(draftRef(uid, draftId));
}
