import { collection, doc, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { getDownloadURL, ref } from "firebase/storage";
import { db, storage } from "../core/firebase";

export type AerProfile = { lastChatId?: string | null; unreadCount?: number; emailPref?: boolean; day?: string; dayCount?: number };
export type ChatContext = { type: "well"; wellId: string; name: string; lsd?: string; licence?: string } | null;
export type Chat = { id: string; title: string; createdAt: string; updatedAt: string; lastPreview: string; lastStatus: "idle" | "working" | "ready" | "done" | "refused" | "failed" | "cancelled"; unread: boolean; messageCount: number; archived: boolean; context: ChatContext };
export type Step = { at?: string; label: string; state: "done" | "now" | "todo" };
export type Block =
  | { type: "text"; text: string }
  | { type: "table"; title?: string; columns: string[]; rows: (string | number | null)[][]; note?: string }
  | { type: "file"; name: string; path: string; size?: number; contentType?: string; note?: string; expired?: boolean }
  | { type: "image"; name: string; path: string; size?: number; contentType?: string; alt?: string; note?: string; expired?: boolean }
  | { type: "sources"; items: { name: string; asOf?: string }[] };
export type Message = { id: string; role: "user" | "assistant"; kind?: "voice"; via?: "voice" | "text"; text?: string; createdAt: string; status?: "queued" | "working" | "done" | "refused" | "failed" | "cancelled"; steps?: Step[]; blocks?: Block[]; refusal?: string | null; errorCode?: string | null; error?: string | null; doneAt?: string | null };

export function watchProfile(uid: string, onChange: (profile: AerProfile) => void) {
  return onSnapshot(doc(db, "aer", uid), (snap) => onChange((snap.data() as AerProfile) || {}), () => onChange({}));
}
export function watchChats(uid: string, onChange: (chats: Chat[]) => void, onError: () => void) {
  return onSnapshot(query(collection(db, "aer", uid, "chats"), orderBy("updatedAt", "desc"), limit(200)), (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Chat)), onError);
}
export function watchChat(uid: string, chatId: string, onChange: (chat: Chat | null) => void, onError: () => void) {
  return onSnapshot(doc(db, "aer", uid, "chats", chatId), (snap) => onChange(snap.exists() ? ({ id: snap.id, ...snap.data() } as Chat) : null), onError);
}
export function watchMessages(uid: string, chatId: string, onChange: (messages: Message[]) => void, onError: () => void) {
  // Message ids sort by time (the callable makes them), so ordering by id keeps a question before its answer.
  return onSnapshot(collection(db, "aer", uid, "chats", chatId, "messages"), (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Message).sort((a, b) => a.id.localeCompare(b.id))), onError);
}
export function fileUrl(path: string) { return getDownloadURL(ref(storage, path)); }

export function statusLabel(status: Chat["lastStatus"] | Message["status"]) {
  switch (status) {
    case "working": case "queued": return { text: "Working on it", tone: "work" };
    case "ready": case "done": return { text: "Answer ready", tone: "ready" };
    case "refused": return { text: "Out of scope", tone: "refused" };
    case "failed": return { text: "Failed", tone: "failed" };
    case "cancelled": return { text: "Stopped", tone: "" };
    default: return null;
  }
}
export function timeLabel(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export function sizeLabel(bytes?: number) {
  if (!bytes) return "";
  return bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
