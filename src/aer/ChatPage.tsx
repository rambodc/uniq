import { Spinner } from "../core/loaders";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Archive, AudioLines, Check, Download, FileText, Loader2, RotateCcw, Send, Square } from "lucide-react";
import WellIcon from "../auth/WellIcon";
import { useAuth } from "../auth/AuthContext";
import { PageShell } from "../auth/Shell";
import ConfirmDialog from "../auth/ConfirmDialog";
import { aerArchiveChat, aerAsk, aerCancel, aerMarkRead, aerRetry, messageOf } from "../core/api";
import { loadIndex } from "../wells/data";
import { fileUrl, sizeLabel, statusLabel, timeLabel, watchChat, watchMessages, type Block, type Chat, type Message } from "./data";
import { useAerStatus, useChats } from "./hooks";
import { ReadyToast } from "./Toast";
import { TalkBar, VoiceButton } from "./voice/TalkBar";
import { useVoice } from "./voice/VoiceContext";

const WELL_CHIPS = ["Compare this well's production with the 10 nearest wells", "What does AER have on this licence?", "Summarize our mud reports for this well"];
const CHIPS = ["How many wells are active in Alberta right now?", "New licences issued this week, by company", "Wells spudded this week, with a map", "Which companies drilled the most wells this year?", "Compare one of our wells to nearby AER wells"];

export default function ChatPage() {
  const { chatId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const { status, reload } = useAerStatus();
  const { toast, dismiss } = useChats(chatId);
  const [chat, setChat] = useState<Chat | null | undefined>(chatId ? undefined : null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadError, setLoadError] = useState(false);
  const wellParam = !chatId ? params.get("well") || "" : "";
  const [well, setWell] = useState<{ id: string; name: string } | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const voice = useVoice();
  const setVoiceChat = voice?.setChatId;
  useEffect(() => { setVoiceChat?.(chatId); }, [chatId, setVoiceChat]);

  useEffect(() => {
    if (!user || !chatId) return;
    const stopChat = watchChat(user.uid, chatId, setChat, () => setLoadError(true));
    const stopMessages = watchMessages(user.uid, chatId, setMessages, () => setLoadError(true));
    return () => { stopChat(); stopMessages(); };
  }, [user, chatId]);
  useEffect(() => {
    if (!wellParam || !can("wells")) return;
    let active = true;
    loadIndex().then(({ rows }) => { const row = rows.find((r) => r.id === wellParam); if (active && row) setWell({ id: row.id, name: row.name }); }).catch(() => undefined);
    return () => { active = false; };
  }, [wellParam, can]);
  // Opening a chat with a new answer marks it read (clears the dot and the dashboard badge).
  const unread = chat?.unread === true;
  useEffect(() => { if (chatId && unread) aerMarkRead(chatId).catch(() => undefined); }, [chatId, unread]);
  const bottom = useRef<HTMLDivElement>(null);
  const lastKey = messages.length ? `${messages.at(-1)!.id}:${messages.at(-1)!.status}:${messages.at(-1)!.blocks?.length || 0}` : "";
  useEffect(() => { if (lastKey) bottom.current?.scrollIntoView?.({ block: "end" }); }, [lastKey]);

  const title = chat ? chat.title : chatId ? "Chat" : "New chat";
  const open = messages.filter((m) => m.role === "assistant" && (m.status === "queued" || m.status === "working")).length;
  const context = chat?.context || (well ? { type: "well" as const, wellId: well.id, name: well.name } : null);

  return <PageShell title={title} eyebrow="AER" appId="aer" back backTo="/aer?tab=ask">
    <TalkBar />
    <ReadyToast chat={toast} onClose={dismiss} />
    {status?.paused && <p className="aer-paused" role="status">Answers are paused right now. Your question is kept in the queue and answered when answers resume.</p>}
    {chatId && chat === null && !loadError && <p className="portal-empty">That chat was not found.</p>}
    {loadError && <p className="portal-empty" role="alert">This chat could not be loaded. Refresh the page to try again.</p>}
    {context && <p className="aer-context"><WellIcon size={18} aria-hidden="true" /> About <Link to={`/wells/${encodeURIComponent(context.wellId)}`}>{context.name}</Link></p>}
    {chat && <div className="aer-head-row"><h2>{chat.messageCount} messages · started {timeLabel(chat.createdAt)}</h2>
      <button className="aer-ghost" type="button" onClick={() => setConfirmArchive(true)}><Archive size={16} aria-hidden="true" /> {chat.archived ? "Unarchive" : "Archive"}</button></div>}
    <div className="aer-chat">
      {messages.map((message) => message.role === "user" ? <UserMessage key={message.id} message={message} /> : <BotMessage key={message.id} message={message} paused={!!status?.paused} onChange={reload} />)}
      <div ref={bottom} />
    </div>
    {(chat !== undefined || !chatId) && !(chatId && chat === null) && <Composer chatId={chatId} wellId={well?.id} initial={!chatId ? (params.get("q") || "").slice(0, 2000) : ""} emailDefault={status?.emailPref ?? false} chips={messages.length ? [] : well ? WELL_CHIPS : CHIPS}
      limit={status?.limits.maxChars ?? 2000} left={status ? Math.max(0, status.limits.perUserPerDay - status.usage.today) : null} busy={open >= (status?.limits.inFlightPerUser ?? 2)}
      onSent={(id) => { reload(); if (!chatId) navigate(`/aer/${id}`, { replace: true }); }} />}
  <ConfirmDialog
      open={confirmArchive && !!chat}
      icon={chat?.archived ? "unarchive" : "archive"}
      title={chat?.archived ? "Unarchive this chat?" : "Archive this chat?"}
      body={chat ? (chat.archived ? `“${chat.title}” moves back to your current chats.` : `“${chat.title}” moves to your archived chats. You can unarchive it any time from Show archived on the chat list.`) : ""}
      confirmLabel={chat?.archived ? "Unarchive" : "Archive"}
      busyLabel={chat?.archived ? "Unarchiving…" : "Archiving…"}
      busy={archiving}
      onConfirm={() => { if (!chat) return; setArchiving(true); aerArchiveChat(chat.id, !chat.archived).then(() => navigate("/aer?tab=ask")).catch(() => setArchiving(false)); }}
      onCancel={() => { if (!archiving) setConfirmArchive(false); }}
    />
    </PageShell>;
}

function UserMessage({ message }: { message: Message }) {
  if (message.kind === "voice") return <div className="aer-msg user voice"><div className="aer-who"><AudioLines size={13} aria-hidden="true" /> You said · {timeLabel(message.createdAt)}</div><div className="aer-bubble aer-text">{message.text}</div></div>;
  return <div className="aer-msg user"><div className="aer-who">You{message.via === "voice" ? " · asked by voice" : ""} · {timeLabel(message.createdAt)}</div><div className="aer-bubble aer-text">{message.text}</div></div>;
}

function BotMessage({ message, paused, onChange }: { message: Message; paused: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = statusLabel(message.status);
  const act = (fn: () => Promise<unknown>) => { setBusy(true); setError(""); fn().then(onChange).catch((e) => setError(messageOf(e, "That did not work. Try again."))).finally(() => setBusy(false)); };
  const working = message.status === "queued" || message.status === "working";
  if (message.kind === "voice") return <div className="aer-msg bot voice"><div className="aer-who"><AudioLines size={13} aria-hidden="true" /> AER said · {timeLabel(message.createdAt)}</div><div className="aer-bubble">{(message.blocks || []).map((block, i) => <BlockView key={i} block={block} />)}</div></div>;
  return <div className="aer-msg bot">
    <div className="aer-who">AER bot · {timeLabel(message.doneAt || message.createdAt)} {label && <span className={`aer-status ${label.tone}`}>{label.tone === "work" && <i className="aer-dot" />}{message.status === "queued" ? (paused ? "Queued (answers paused)" : "Queued") : label.text}</span>}</div>
    <div className="aer-bubble">
      {working && <>
        {(message.steps || []).length > 0 ? <ul className="aer-steps">{(message.steps || []).map((step, i) => <li key={i} className={step.state}>{step.state === "done" ? <span className="aer-tick"><Check size={13} aria-hidden="true" /></span> : step.state === "now" ? <span className="aer-spin"><Loader2 size={16} aria-hidden="true" /></span> : <span className="aer-ring" />}{step.label}</li>)}</ul>
          : <p>{message.status === "queued" ? (paused ? "Waiting in the queue until answers resume." : "Starting…") : "Researching…"}</p>}
        <div className="aer-wait"><span>Answers usually take under a minute or two. You can leave this page; the chat list shows a dot when it is ready.</span><button className="aer-ghost" type="button" disabled={busy} onClick={() => act(() => aerCancel(message.id))}><Square size={14} aria-hidden="true" /> Stop</button></div>
      </>}
      {message.status === "done" && (message.blocks || []).map((block, i) => <BlockView key={i} block={block} />)}
      {message.status === "refused" && <p>{message.refusal || "That question is outside what AER can answer (public AER and Petrinex data, and our app's well data)."}</p>}
      {(message.status === "failed" || message.status === "cancelled") && <div className="aer-wait"><span>{message.status === "failed" ? (message.error || (message.errorCode === "timeout" ? "This took too long and was stopped." : "Something went wrong while answering.")) : "You stopped this answer."}</span><button className="aer-ghost" type="button" disabled={busy} onClick={() => act(() => aerRetry(message.id))}><RotateCcw size={14} aria-hidden="true" /> Retry</button></div>}
      {error && <p className="aer-error" role="alert">{error}</p>}
    </div>
  </div>;
}

function BlockView({ block }: { block: Block }) {
  if (block.type === "text") return <p className="aer-text">{block.text}</p>;
  if (block.type === "table") return <div className="aer-tablewrap"><table className="aer-table">{block.title && <caption>{block.title}</caption>}<thead><tr>{block.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead><tbody>{block.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell == null ? "—" : String(cell)}</td>)}</tr>)}</tbody></table>{block.note && <p className="aer-note">{block.note}</p>}</div>;
  if (block.type === "file") return <FileBlock block={block} />;
  if (block.type === "image") return <ImageBlock block={block} />;
  if (block.type === "sources") return <div className="aer-src">{block.items.map((item, i) => <span key={i}>{item.name}{item.asOf ? ` · ${item.asOf}` : ""}</span>)}</div>;
  return null;
}

function FileBlock({ block }: { block: Extract<Block, { type: "file" }> }) {
  const [error, setError] = useState("");
  const download = () => { setError(""); fileUrl(block.path).then((url) => window.open(url, "_blank", "noopener")).catch(() => setError("This file could not be opened. Files are kept for 90 days.")); };
  return <div className="aer-file"><FileText size={22} aria-hidden="true" /><span className="grow"><strong>{block.name}</strong><small>{[sizeLabel(block.size), block.note].filter(Boolean).join(" · ")}</small>{error && <small className="aer-error">{error}</small>}</span>
    {block.expired ? <span className="aer-quota">Expired</span> : <button className="aer-ghost" type="button" onClick={download}><Download size={16} aria-hidden="true" /> Download</button>}</div>;
}

/** Inline preview of a map or chart PNG (or a well photo), with a download button. */
function ImageBlock({ block }: { block: Extract<Block, { type: "image" }> }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (block.expired) return;
    let live = true;
    fileUrl(block.path).then((u) => { if (live) setUrl(u); }).catch(() => { if (live) setError("This image could not be loaded. Files are kept for 90 days."); });
    return () => { live = false; };
  }, [block.path, block.expired]);
  return <figure className="aer-image">
    {url ? <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={block.alt || block.name} loading="lazy" /></a> : <div className="aer-image-ph">{block.expired ? "Expired" : error || <Loader2 size={20} aria-hidden="true" className="aer-spin-svg" />}</div>}
    <figcaption><span className="grow"><strong>{block.name}</strong><small>{[sizeLabel(block.size), block.note].filter(Boolean).join(" · ")}</small></span>
      {!block.expired && url && <a className="aer-ghost" href={url} target="_blank" rel="noopener noreferrer" download={block.name}><Download size={16} aria-hidden="true" /> Download</a>}</figcaption>
  </figure>;
}

const EMAIL_KEY = "aer-email-choice";
function Composer({ chatId, wellId, initial = "", emailDefault, chips, limit, left, busy, onSent }: { chatId?: string; wellId?: string; initial?: string; emailDefault: boolean; chips: string[]; limit: number; left: number | null; busy: boolean; onSent: (chatId: string) => void }) {
  const [text, setText] = useState(initial);
  const [email, setEmail] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const emailOn = email ?? emailDefault;
  const length = text.trim().length;
  const blocked = useMemo(() => left === 0 ? "You have used today's questions." : busy ? "Wait for an answer to finish before asking more." : "", [left, busy]);
  async function send() {
    if (!length || length > limit || sending || blocked) return;
    setSending(true); setError("");
    try {
      const result = await aerAsk({ chatId, text, emailOnDone: emailOn, ...(wellId && !chatId ? { context: { type: "well" as const, wellId } } : {}) });
      try { localStorage.setItem(EMAIL_KEY, emailOn ? "1" : "0"); } catch { /* private mode */ }
      setText("");
      onSent(result.chatId);
    } catch (e) { setError(messageOf(e, "Your question could not be sent. Try again.")); }
    finally { setSending(false); }
  }
  return <form className="aer-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
    {chips.length > 0 && <div className="aer-chips">{chips.map((chip) => <button key={chip} className="aer-chip" type="button" onClick={() => setText(chip)}>{chip}</button>)}</div>}
    <textarea aria-label="Your question" placeholder={chatId ? "Ask a follow-up…" : "Ask about AER, Petrinex or our wells…"} value={text} maxLength={limit + 200} onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void send(); } }} />
    <div className="row">
      <label className="aer-email"><input type="checkbox" checked={emailOn} onChange={(event) => setEmail(event.target.checked)} /> Receive email when the answer is ready</label>
      <span className={length > limit ? "aer-count over" : "aer-count"}>{length.toLocaleString()} / {limit.toLocaleString()}{left != null ? ` · ${left} left today` : ""}</span>
      <span className="aer-send">
        <VoiceButton disabled={!!blocked} />
        <button className="aer-primary" type="submit" disabled={!length || length > limit || sending || !!blocked} aria-busy={sending}>{sending ? <Spinner size={16} /> : <Send size={17} aria-hidden="true" />} {sending ? "Sending…" : "Send"}</button>
      </span>
    </div>
    {blocked && <p className="aer-count">{blocked}</p>}
    {error && <p className="aer-error" role="alert">{error}</p>}
    <p className="aer-count">The email only links to this chat; it never includes the answer.</p>
  </form>;
}
