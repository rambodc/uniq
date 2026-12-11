import { Skel } from "../core/loaders";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, ArchiveRestore, ArrowRight, DatabaseZap, Fuel, MessageSquarePlus } from "lucide-react";
import WellIcon from "../auth/WellIcon";
import { AppIcon } from "../auth/AppIcon";
import ConfirmDialog from "../auth/ConfirmDialog";
import { aerArchiveChat, messageOf } from "../core/api";
import { statusLabel, timeLabel, type Chat } from "./data";
import { useAerStatus, useChats } from "./hooks";
import { ReadyToast } from "./Toast";

/** The Ask AI tab of AER Insights: your chats (typed or voice). Chats open on their own page (/aer/:chatId). */
export default function ChatList() {
  const { status } = useAerStatus();
  const { chats, error, toast, dismiss } = useChats();
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [pending, setPending] = useState<Chat | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => (chats || []).filter((chat) => !!chat.archived === archived && (!needle || `${chat.title} ${chat.lastPreview}`.toLowerCase().includes(needle))), [chats, archived, needle]);
  const lastChat = (chats || []).find((chat) => !chat.archived);
  const wells = !!status?.canUseWells;
  async function confirmArchive() {
    if (!pending) return;
    setBusy(true);
    setActionError("");
    try {
      await aerArchiveChat(pending.id, !pending.archived);
      setPending(null);
    } catch (e) {
      setActionError(messageOf(e, "That did not work. Try again."));
      setPending(null);
    } finally {
      setBusy(false);
    }
  }
  const left = status ? Math.max(0, status.limits.perUserPerDay - status.usage.today) : null;

  return <>
    <ReadyToast chat={toast} onClose={dismiss} />
    <p className="portal-lead">Ask about public AER and Petrinex data (Alberta and Saskatchewan){wells ? " and our app's wells, reports and documents" : ""}, by typing or by voice. AER looks it up, replies here usually within a minute or two, and can attach CSV, Excel, PDF, charts and maps. Your chats are private to you.</p>
    <div className="aer-scope"><span><DatabaseZap size={14} aria-hidden="true" /> AER</span><span><Fuel size={14} aria-hidden="true" /> Petrinex</span>{wells && <span><WellIcon size={16} aria-hidden="true" /> Our wells</span>}</div>
    {status?.paused && <p className="aer-paused" role="status">Answers are paused right now. You can still ask: questions wait in the queue and are answered when answers resume.</p>}
    {lastChat && <div className="aer-resume">{lastChat.unread && <span className="aer-unread" title="Unread" />}<span className="grow"><small>Continue your last chat</small><strong>{lastChat.title}</strong></span><Link className="aer-ghost" to={`/aer/${lastChat.id}`}>Open <ArrowRight size={16} aria-hidden="true" /></Link></div>}
    <div className="aer-actions"><Link className="aer-primary" to="/aer/new"><MessageSquarePlus size={18} aria-hidden="true" /> New chat</Link>{left != null && <span className="aer-quota">{left} of {status!.limits.perUserPerDay} questions left today</span>}</div>
    <div className="portal-toolbar"><form onSubmit={(event) => event.preventDefault()}><input type="search" placeholder="Search your chats" aria-label="Search your chats" value={query} onChange={(event) => setQuery(event.target.value)} /></form></div>
    {actionError && <p className="portal-empty" role="alert">{actionError}</p>}
    {error && <p className="portal-empty" role="alert">Your chats could not be loaded. Refresh the page to try again.</p>}
    {!chats && !error && <ul className="mail-list" aria-busy="true" aria-label="Loading chats">{[0, 1, 2, 3, 4].map((i) => <li key={i}><div className="mail-row"><Skel w={44} h={44} r={12} /><span className="mail-row-body"><Skel w="50%" h={14} /><Skel w="30%" h={11} className="ld-gap" /></span></div></li>)}</ul>}
    {chats && <>
      <p className="mail-count">{shown.length === 1 ? "1 chat" : `${shown.length} chats`}{archived ? " archived" : ""} · <button type="button" className="aer-toggle" onClick={() => setArchived((v) => !v)}>{archived ? "Show current chats" : "Show archived"}</button></p>
      {shown.length === 0 ? <p className="portal-empty">{archived ? "No archived chats." : needle ? "No chats match." : "No chats yet. Start one with New chat."}</p> : <ul className="mail-list">
        {shown.map((chat) => { const label = statusLabel(chat.lastStatus); const ActionIcon = chat.archived ? ArchiveRestore : Archive; return <li key={chat.id} className="aer-chat-item"><Link className="mail-row" to={`/aer/${chat.id}`}>
          <AppIcon icon={chat.context?.type === "well" ? WellIcon : DatabaseZap} />
          <span className="mail-row-body">
            <span className="mail-row-top"><strong>{chat.title}</strong><time dateTime={chat.updatedAt}>{timeLabel(chat.updatedAt)}</time></span>
            {label && <span className={`aer-status ${label.tone}`}>{label.tone === "work" && <i className="aer-dot" />}{label.text}</span>}
            <span className="mail-preview">{chat.lastPreview}</span>
          </span>
          {chat.unread && <span className="aer-unread" title="Unread" />}
        </Link>
        <button type="button" className="aer-row-action" aria-label={`${chat.archived ? "Unarchive" : "Archive"} “${chat.title}”`} title={chat.archived ? "Unarchive" : "Archive"} onClick={() => { setActionError(""); setPending(chat); }}>
          <ActionIcon size={18} aria-hidden="true" /><span>{chat.archived ? "Unarchive" : "Archive"}</span>
        </button></li>; })}
      </ul>}
    </>}
    <ConfirmDialog
      open={!!pending}
      icon={pending?.archived ? "unarchive" : "archive"}
      title={pending?.archived ? "Unarchive this chat?" : "Archive this chat?"}
      body={pending ? (pending.archived ? `“${pending.title}” moves back to your current chats.` : `“${pending.title}” moves to your archived chats. You can unarchive it any time from Show archived.`) : ""}
      confirmLabel={pending?.archived ? "Unarchive" : "Archive"}
      busyLabel={pending?.archived ? "Unarchiving…" : "Archiving…"}
      busy={busy}
      onConfirm={() => void confirmArchive()}
      onCancel={() => { if (!busy) setPending(null); }}
    />
    <p className="aer-foot">In scope: AER and Petrinex public data (licences, well records, spuds, production, locations){wells ? ", and our app's well data (status, reports, products used, notes, safety, documents)" : ""}. Not Inventory Bot data. No prices or dollar figures. Each person can ask {status?.limits.perUserPerDay ?? 100} questions a day; questions are up to {status?.limits.maxChars ?? 2000} characters. Files in answers are kept for 90 days.</p>
  </>;
}
