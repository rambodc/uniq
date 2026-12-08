import { Link } from "react-router-dom";
import { Bell, X } from "lucide-react";
import type { Chat } from "./data";

export function ReadyToast({ chat, onClose }: { chat: Chat | null; onClose: () => void }) {
  if (!chat) return null;
  const word = chat.lastStatus === "refused" ? "Reply" : chat.lastStatus === "failed" ? "Update" : "Answer ready";
  return <div className="aer-toast" role="status" aria-live="polite">
    <Bell size={18} aria-hidden="true" />
    <span className="grow">{word}: <Link to={`/aer/${chat.id}`} onClick={onClose}>{chat.title}</Link></span>
    <button className="aer-ghost" type="button" onClick={onClose} aria-label="Dismiss"><X size={16} aria-hidden="true" /></button>
  </div>;
}
