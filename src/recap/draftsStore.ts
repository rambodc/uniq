import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc } from "firebase/firestore";
import { db } from "../core/firebase";
import { createBlankDocState, estimatePageCount, type RecapDocState, type RecapDraft, type RecapMessage } from "./types";

const draftsCol = (uid: string) => collection(db, "recapApp", "users", uid, "drafts");
const draftRef = (uid: string, draftId: string) => doc(db, "recapApp", "users", uid, "drafts", draftId);

export function newDraftId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function listDrafts(uid: string): Promise<RecapDraft[]> {
  const q = query(draftsCol(uid), orderBy("updatedAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() || {};
    const docState: RecapDocState = data.docState ? { ...createBlankDocState(), ...data.docState } : createBlankDocState();
    return {
      id: d.id,
      title: String(data.title || docState.title || "Untitled Recap"),
      docState,
      messages: Array.isArray(data.messages) ? (data.messages as RecapMessage[]) : [],
      memorySummary: String(data.memorySummary || ""),
      pageCount: Number(data.pageCount) || estimatePageCount(docState.blocks),
      blockCount: Number(data.blockCount) || docState.blocks.length,
      createdAt: String(data.createdAt || ""),
      updatedAt: String(data.updatedAt || ""),
    };
  });
}

export async function loadDraft(uid: string, draftId: string): Promise<RecapDraft | null> {
  const snap = await getDoc(draftRef(uid, draftId));
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  const docState: RecapDocState = data.docState ? { ...createBlankDocState(), ...data.docState } : createBlankDocState();
  return {
    id: snap.id,
    title: String(data.title || docState.title || "Untitled Recap"),
    docState,
    messages: Array.isArray(data.messages) ? (data.messages as RecapMessage[]) : [],
    memorySummary: String(data.memorySummary || ""),
    pageCount: Number(data.pageCount) || estimatePageCount(docState.blocks),
    blockCount: Number(data.blockCount) || docState.blocks.length,
    createdAt: String(data.createdAt || ""),
    updatedAt: String(data.updatedAt || ""),
  };
}

export async function saveDraft(
  uid: string,
  draftId: string,
  payload: { docState: RecapDocState; messages: RecapMessage[]; memorySummary: string; createdAt?: string }
): Promise<string> {
  const now = new Date().toISOString();
  const title = payload.docState.title?.trim() || "Untitled Recap";
  await setDoc(
    draftRef(uid, draftId),
    {
      title,
      docState: payload.docState,
      messages: payload.messages,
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
