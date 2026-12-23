import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Blocks, ChevronDown, ChevronRight, FileSpreadsheet, FileText, Image as ImageIcon, Paperclip, Quote, SendHorizontal, Sparkles, X } from "lucide-react";
import { referenceChipText, type RecapReference } from "./references";
import { BrandLoader } from "../core/loaders";
import RecapMarkdown from "./RecapMarkdown";
import { formatBytes, formatDateTimeWithYear, type PendingAttachment, type RecapMessage } from "./types";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_IMG_DIM = 1600;
const COMPRESS_IMG_BYTES = 1.2 * 1024 * 1024;

function inferMimeFromName(name: string, rawMime: string): string {
  if (rawMime) return rawMime;
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (lower.endsWith(".xls")) return "application/vnd.ms-excel";
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".txt")) return "text/plain";
  return "application/octet-stream";
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("Could not read file."));
    r.readAsText(file);
  });
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result || "");
      const idx = s.indexOf(",");
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    r.onerror = () => reject(new Error("Could not read file."));
    r.readAsDataURL(file);
  });
}

/** Auto-resizes/compresses large images onto an offscreen canvas so Grok vision uploads never fail size limits. */
function readImageBase64(file: File, mime: string): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const needsResize = img.width > MAX_IMG_DIM || img.height > MAX_IMG_DIM || file.size > COMPRESS_IMG_BYTES;
      if (!needsResize) {
        readAsBase64(file).then((base64) => resolve({ base64, mimeType: mime })).catch(reject);
        return;
      }
      const scale = Math.min(1, MAX_IMG_DIM / Math.max(img.width, img.height, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        readAsBase64(file).then((base64) => resolve({ base64, mimeType: mime })).catch(reject);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
      const idx = dataUrl.indexOf(",");
      resolve({ base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl, mimeType: "image/jpeg" });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      readAsBase64(file).then((base64) => resolve({ base64, mimeType: mime })).catch(reject);
    };
    img.src = url;
  });
}

const STARTER_PROMPTS = [
  "Build a post-well drilling fluid recap with KPIs, location map, and 3D & 2D wellbore views",
  "Compare our last 3 UniqEnergy wells side-by-side with Depth vs. Days and cost charts",
  "Summarize mud costs, top products, and daily vs. cumulative spend for a well",
];

function iconForFile(name: string, mime: string) {
  const lower = name.toLowerCase();
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/.test(lower)) return <ImageIcon size={13} />;
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".csv")) return <FileSpreadsheet size={13} />;
  return <FileText size={13} />;
}

export default function RecapChat({
  messages,
  busy,
  queuedCount,
  error,
  onSend,
  references = [],
  onRemoveReference,
  focusSignal = 0,
}: {
  messages: RecapMessage[];
  busy: boolean;
  queuedCount: number;
  error: string;
  onSend: (prompt: string, attachments: PendingAttachment[], references: RecapReference[]) => void;
  /** Blocks / highlighted text the user referenced from the document. */
  references?: RecapReference[];
  onRemoveReference?: (index: number) => void;
  /** Increment to move focus into the chat textarea. */
  focusSignal?: number;
}) {
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attError, setAttError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusSignal > 0) textareaRef.current?.focus();
  }, [focusSignal]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, busy]);

  const ingestFiles = async (files: FileList | File[]) => {
    setAttError("");
    const list = Array.from(files).slice(0, 4);
    const added: PendingAttachment[] = [];
    for (const file of list) {
      if (file.size > MAX_FILE_BYTES) {
        setAttError(`"${file.name}" is over 15 MB.`);
        continue;
      }
      const mime = inferMimeFromName(file.name, file.type);
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith(".csv") || lower.endsWith(".txt") || mime === "text/plain" || mime === "text/csv") {
          const text = await readAsText(file);
          added.push({ id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: file.name, mimeType: mime, size: file.size, text });
        } else if (mime.startsWith("image/")) {
          const { base64, mimeType } = await readImageBase64(file, mime);
          added.push({ id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: file.name, mimeType, size: file.size, base64 });
        } else {
          const base64 = await readAsBase64(file);
          added.push({ id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: file.name, mimeType: mime, size: file.size, base64 });
        }
      } catch {
        setAttError(`Could not read "${file.name}".`);
      }
    }
    if (added.length) setAttachments((prev) => [...prev, ...added].slice(0, 4));
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  // Auto-grow the composer up to 4 lines, then scroll.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const cs = getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || 19;
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const max = line * 4 + pad;
    const base = el.scrollHeight;
    const next = Math.min(base, max);
    el.style.height = `${next}px`;
    el.style.overflowY = base > max + 1 ? "auto" : "hidden";
  }, [input]);

  const submit = () => {
    const trimmed = input.trim();
    if (!trimmed && !attachments.length && !references.length) return;
    const toSendAtts = attachments;
    const toSendRefs = references;
    setInput("");
    setAttachments([]);
    setAttError("");
    onSend(trimmed, toSendAtts, toSendRefs);
    // Keep cursor focused in the chat box so the user can immediately type a follow-up message
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      e.preventDefault();
      void ingestFiles(files);
    }
  };

  return (
    <aside
      className={`rc-chat-pane${dragOver ? " is-drag" : ""}`}
      aria-label="UniqBot Recap assistant"
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) void ingestFiles(e.dataTransfer.files);
      }}
    >
      <div className="rc-chat-head">
        <div className="rc-chat-title">
          <Sparkles size={15} />
          <span>UniqBot</span>
        </div>
        <p className="rc-chat-sub">Ask for edits, charts, maps, or a full recap from your template.</p>
      </div>

      <div className="rc-chat-scroll">
        {messages.length === 0 ? (
          <div className="rc-chat-welcome">
            <p>Tell UniqBot which well(s) to recap, or drop a PDF, Excel sheet, or screenshot here.</p>
            <div className="rc-starters">
              {STARTER_PROMPTS.map((p) => (
                <button key={p} type="button" className="rc-starter-pill" onClick={() => onSend(p, [], [])}>
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="rc-msg-list">
            {messages.map((m) => {
              const hasTrace = Boolean(m.toolTrace && m.toolTrace.length > 0);
              const traceOpen = Boolean(expandedTrace[m.id]);
              return (
                <div key={m.id} className={`rc-msg is-${m.role}`}>
                  <div className="rc-msg-meta">
                    <span>{m.role === "user" ? "You" : "UniqBot"}</span>
                    {m.at && <span> · {formatDateTimeWithYear(m.at)}</span>}
                    {m.queued && <span className="rc-queued-pill">Queued</span>}
                  </div>
                  {hasTrace && (
                    <div className="rc-trace-wrap">
                      <button
                        type="button"
                        className="rc-trace-toggle"
                        onClick={() => setExpandedTrace((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                      >
                        {traceOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        <span>
                          Used {m.toolTrace!.length} {m.toolTrace!.length === 1 ? "tool" : "tools"}:{" "}
                          {m.toolTrace!.slice(0, 2).map((t) => t.summary).join(" · ")}
                          {m.toolTrace!.length > 2 ? ` (+${m.toolTrace!.length - 2} more)` : ""}
                        </span>
                      </button>
                      {traceOpen && (
                        <ul className="rc-trace-list">
                          {m.toolTrace!.map((t, i) => (
                            <li key={i}>{t.summary}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  <div className="rc-msg-bubble">
                    {m.attachments && m.attachments.length > 0 && (
                      <div className="rc-msg-atts">
                        {m.attachments.map((a, i) => (
                          <span key={i} className="rc-att-chip">
                            {a.storageUrl ? <img src={a.storageUrl} alt="" className="rc-att-thumb" /> : iconForFile(a.name, a.mimeType)}
                            <span className="rc-att-name">{a.name}</span>
                            {a.size ? <span className="rc-att-size">{formatBytes(a.size)}</span> : null}
                          </span>
                        ))}
                      </div>
                    )}
                    {m.references && m.references.length > 0 && (
                      <div className="rc-msg-refs">
                        {m.references.map((r, i) => (
                          <span key={i} className="rc-ref-chip is-readonly" title={r.quotedText ? `${r.blockLabel}: ${r.quotedText}` : r.blockLabel}>
                            {r.quotedText ? <Quote size={10} /> : <Blocks size={10} />}
                            <span className="rc-ref-chip-text">{referenceChipText(r)}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="rc-msg-text">{m.role === "assistant" ? <RecapMarkdown text={m.content} /> : m.content}</div>
                  </div>
                </div>
              );
            })}
            {busy && (
              <div className="rc-msg is-assistant">
                <div className="rc-msg-bubble rc-thinking">
                  <BrandLoader
                    small
                    label={queuedCount > 0 ? `Working… (${queuedCount} follow-up queued)` : "Querying data & updating PDF…"}
                  />
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {(error || attError) && <div className="rc-chat-error">{error || attError}</div>}

      <form
        className="rc-chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {attachments.length > 0 && (
          <div className="rc-pending-atts">
            {attachments.map((a) => (
              <span key={a.id} className="rc-att-chip">
                {iconForFile(a.name, a.mimeType)}
                <span className="rc-att-name">{a.name}</span>
                {a.size ? <span className="rc-att-size">{formatBytes(a.size)}</span> : null}
                <button
                  type="button"
                  aria-label={`Remove ${a.name}`}
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className={`rc-composer-box${references.length ? " has-refs" : ""}`}>
        {references.length > 0 && (
          <div className="rc-ref-chips" aria-label="Referenced in document">
            {references.map((r, i) => (
              <span key={`${r.blockId}-${r.quotedText || ""}-${i}`} className="rc-ref-chip" title={r.quotedText ? `${r.blockLabel}: ${r.quotedText}` : r.blockLabel}>
                {r.quotedText ? <Quote size={11} /> : <Blocks size={11} />}
                <span className="rc-ref-chip-text">{referenceChipText(r)}</span>
                <button
                  type="button"
                  aria-label={`Remove reference ${r.blockLabel}`}
                  onClick={() => onRemoveReference?.(i)}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="rc-composer-row">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.xlsx,.xls,.csv,.txt,image/*"
            className="rc-sr-only"
            onChange={(e) => {
              if (e.target.files?.length) void ingestFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="rc-attach-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Attach PDF, Excel, CSV, or image"
            aria-label="Attach file"
          >
            <Paperclip size={16} />
          </button>
          <textarea
            ref={textareaRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={busy ? "Type a follow-up message (Enter to queue)…" : references.length ? "Tell UniqBot what to do with this…" : "Message UniqBot, or attach a PDF, Excel or image…"}
          />
          <button
            type="submit"
            className="rc-send-btn"
            disabled={!input.trim() && !attachments.length && !references.length}
            title={busy ? "Queue follow-up message" : "Send to UniqBot (Enter)"}
            aria-label="Send"
          >
            <SendHorizontal size={16} />
          </button>
        </div>
        </div>
      </form>
    </aside>
  );
}
