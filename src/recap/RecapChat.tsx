import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileSpreadsheet, FileText, Image as ImageIcon, Paperclip, SendHorizontal, Sparkles, X } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import RecapMarkdown from "./RecapMarkdown";
import type { PendingAttachment, RecapMessage } from "./types";

const STARTER_PROMPTS = [
  "Recap a finished well",
  "Compare 2–3 wells",
  "Compare against a mud program PDF",
  "Pull AER offsets & production",
];

const MAX_FILE_BYTES = 10 * 1024 * 1024;

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || "");
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsText(file);
  });
}

export default function RecapChat({
  messages,
  busy,
  error,
  onSend,
}: {
  messages: RecapMessage[];
  busy: boolean;
  error: string;
  onSend: (prompt: string, attachments: PendingAttachment[]) => Promise<void>;
}) {
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [fileError, setFileError] = useState("");
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, busy]);

  const ingestFiles = async (fileList: FileList | File[]) => {
    setFileError("");
    const files = Array.from(fileList).slice(0, 4);
    const added: PendingAttachment[] = [];
    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) {
        setFileError(`${file.name} is larger than 10 MB.`);
        continue;
      }
      const lower = file.name.toLowerCase();
      const id = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
        const text = await readAsText(file);
        added.push({ id, name: file.name, mimeType: file.type || "text/csv", size: file.size, text });
      } else {
        const base64 = await readAsBase64(file);
        added.push({ id, name: file.name, mimeType: file.type || "application/octet-stream", size: file.size, base64 });
      }
    }
    if (added.length) setAttachments((prev) => [...prev, ...added].slice(0, 4));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (busy) return;
    const text = input.trim();
    if (!text && !attachments.length) return;
    const toSend = [...attachments];
    setInput("");
    setAttachments([]);
    setFileError("");
    await onSend(text, toSend);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files || []);
    if (files.length) {
      e.preventDefault();
      void ingestFiles(files);
    }
  };

  const iconForFile = (name: string, mime: string) => {
    if (mime.startsWith("image/")) return <ImageIcon size={13} />;
    if (/\.(xlsx|xls|csv)$/i.test(name) || mime.includes("spreadsheet")) return <FileSpreadsheet size={13} />;
    return <FileText size={13} />;
  };

  return (
    <aside
      className={`rc-chat-pane${dragOver ? " is-drag" : ""}`}
      aria-label="Grok assistant"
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
          <span>Grok</span>
        </div>
        <span className="rc-chat-sub">Queries Uniq Wells, Inventory &amp; AER on demand</span>
      </div>

      <div className="rc-chat-scroll" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="rc-chat-empty">
            <p className="rc-chat-welcome">
              Tell me which well, comparison, or AER offset data you want on the PDF — or drop a mud program PDF or Excel sheet to compare.
            </p>
            <div className="rc-starters">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="rc-starter-pill"
                  disabled={busy}
                  onClick={() => {
                    setInput(prompt + ": ");
                  }}
                >
                  {prompt}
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
                  {hasTrace && (
                    <div className="rc-trace-wrap">
                      <button
                        type="button"
                        className="rc-trace-toggle"
                        onClick={() => setExpandedTrace((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                      >
                        {traceOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        <span>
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
                            {iconForFile(a.name, a.mimeType)} {a.name}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="rc-msg-text">{m.role === "assistant" ? <RecapMarkdown text={m.content} /> : m.content}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {busy && (
          <div className="rc-chat-loading">
            <BrandLoader small label="Querying data & updating PDF…" />
          </div>
        )}
      </div>

      {(error || fileError) && (
        <div className="rc-chat-error" role="alert">
          {error || fileError}
        </div>
      )}

      <form className="rc-chat-composer" onSubmit={handleSubmit}>
        {attachments.length > 0 && (
          <div className="rc-pending-atts">
            {attachments.map((a) => (
              <span key={a.id} className="rc-att-chip">
                {iconForFile(a.name, a.mimeType)}
                <span className="rc-att-name">{a.name}</span>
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
            disabled={busy}
            title="Attach PDF, Excel, CSV, or image"
            aria-label="Attach file"
          >
            <Paperclip size={16} />
          </button>
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder="Ask Grok to pull well data, compare wells, or edit the PDF…"
            disabled={busy}
          />
          <button
            type="submit"
            className="rc-send-btn"
            disabled={busy || (!input.trim() && !attachments.length)}
            title="Send to Grok"
            aria-label="Send"
          >
            <SendHorizontal size={16} />
          </button>
        </div>
      </form>
    </aside>
  );
}
