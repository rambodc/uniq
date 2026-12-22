import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { ArrowLeft, Check, Download, FileText, FolderOpen, Plus, Sparkles } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import BarAvatar from "../auth/BarAvatar";
import RecapIcon from "../auth/RecapIcon";
import { ThemeToggle } from "../auth/Theme";
import { functions } from "../core/firebase";
import { BrandLoader } from "../core/loaders";
import RecapChat from "./RecapChat";
import RecapDocument from "./RecapDocument";
import { listDrafts, loadDraft, newDraftId, saveDraft } from "./draftsStore";
import {
  createBlankDocState,
  type PendingAttachment,
  type RecapDocState,
  type RecapMessage,
  type ToolTraceItem,
} from "./types";

type AgentResponse = {
  reply: string;
  docState: RecapDocState;
  toolTrace?: ToolTraceItem[];
  memorySummary?: string;
  trimmedMessages?: { role: "user" | "assistant"; content: string }[];
};

const MAX_UNDO = 30;

export default function RecapEditorPage() {
  const { user } = useAuth();
  const uid = user?.uid || "";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const draftParam = searchParams.get("draft") || "";

  const [draftId, setDraftId] = useState<string>(() => draftParam || newDraftId());
  const [persisted, setPersisted] = useState<boolean>(Boolean(draftParam));
  const [createdAt, setCreatedAt] = useState<string>("");
  const [draftCount, setDraftCount] = useState<number>(0);

  const [docState, setDocState] = useState<RecapDocState>(createBlankDocState);
  const [undoStack, setUndoStack] = useState<RecapDocState[]>([]);
  const [redoStack, setRedoStack] = useState<RecapDocState[]>([]);

  const [messages, setMessages] = useState<RecapMessage[]>([]);
  const [memorySummary, setMemorySummary] = useState<string>("");

  const [loadedDraftParam, setLoadedDraftParam] = useState<string>("");
  const loadingDraft = Boolean(draftParam && loadedDraftParam !== draftParam);
  const [busy, setBusy] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string>("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [mobileTab, setMobileTab] = useState<"doc" | "grok">("doc");

  const saveTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef<boolean>(false);

  // Load draft count for the top bar button
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listDrafts(uid)
      .then((list) => { if (!cancelled) setDraftCount(list.length); })
      .catch(() => { /* non-fatal */ });
    return () => { cancelled = true; };
  }, [uid, persisted]);

  // Load specific draft if ?draft=<id> is in the URL
  useEffect(() => {
    if (!uid || !draftParam) return;
    let cancelled = false;
    loadDraft(uid, draftParam)
      .then((found) => {
        if (cancelled) return;
        if (found) {
          setDraftId(found.id);
          setPersisted(true);
          setCreatedAt(found.createdAt || "");
          setDocState(found.docState);
          setMessages(found.messages);
          setMemorySummary(found.memorySummary);
          setUndoStack([]);
          setRedoStack([]);
          setSaveStatus("saved");
        } else {
          setDraftId(newDraftId());
          setPersisted(false);
          setDocState(createBlankDocState());
          setMessages([]);
          setMemorySummary("");
          setSearchParams({}, { replace: true });
        }
      })
      .catch(() => { if (!cancelled) setChatError("Could not load that draft."); })
      .finally(() => { if (!cancelled) setLoadedDraftParam(draftParam); });
    return () => { cancelled = true; };
  }, [uid, draftParam, setSearchParams]);

  const persistNow = useCallback(
    async (
      idToSave: string,
      nextDoc: RecapDocState,
      nextMsgs: RecapMessage[],
      nextMem: string,
      wasPersisted: boolean,
      existingCreatedAt: string
    ) => {
      if (!uid) return;
      setSaveStatus("saving");
      try {
        const ts = await saveDraft(uid, idToSave, {
          docState: nextDoc,
          messages: nextMsgs,
          memorySummary: nextMem,
          createdAt: existingCreatedAt || undefined,
        });
        if (!existingCreatedAt) setCreatedAt(ts);
        if (!wasPersisted) {
          setPersisted(true);
          setDraftCount((c) => c + 1);
          setSearchParams({ draft: idToSave }, { replace: true });
        }
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      }
    },
    [uid, setSearchParams]
  );

  const scheduleSave = useCallback(
    (nextDoc: RecapDocState, nextMsgs: RecapMessage[], nextMem: string) => {
      dirtyRef.current = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void persistNow(draftId, nextDoc, nextMsgs, nextMem, persisted, createdAt);
      }, 650);
    },
    [draftId, persisted, createdAt, persistNow]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleDocChange = (next: RecapDocState) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), docState]);
    setRedoStack([]);
    setDocState(next);
    scheduleSave(next, messages, memorySummary);
  };

  const handleUndo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, docState]);
    setDocState(prev);
    scheduleSave(prev, messages, memorySummary);
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, docState]);
    setDocState(next);
    scheduleSave(next, messages, memorySummary);
  };

  const handleNewDraft = () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    const freshId = newDraftId();
    setDraftId(freshId);
    setPersisted(false);
    setCreatedAt("");
    setDocState(createBlankDocState());
    setUndoStack([]);
    setRedoStack([]);
    setMessages([]);
    setMemorySummary("");
    setChatError("");
    setSaveStatus("idle");
    dirtyRef.current = false;
    setSearchParams({}, { replace: true });
  };

  const handleSend = async (prompt: string, attachments: PendingAttachment[]) => {
    setChatError("");
    const userMsg: RecapMessage = {
      id: `m_${Date.now().toString(36)}_u`,
      role: "user",
      content: prompt || `Attached ${attachments.map((a) => a.name).join(", ")}`,
      at: new Date().toISOString(),
      attachments: attachments.map((a) => ({ name: a.name, mimeType: a.mimeType })),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setBusy(true);

    try {
      const callAgent = httpsCallable<Record<string, unknown>, AgentResponse>(functions, "recapAgent", {
        timeout: 300_000,
      });
      const res = await callAgent({
        prompt,
        docState,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        memorySummary,
        attachments: attachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          ...(a.text !== undefined ? { text: a.text } : {}),
          ...(a.base64 !== undefined ? { base64: a.base64 } : {}),
        })),
      });

      const data = res.data;
      const updatedDoc = data.docState || docState;
      const updatedMemory = data.memorySummary ?? memorySummary;

      const assistantMsg: RecapMessage = {
        id: `m_${Date.now().toString(36)}_a`,
        role: "assistant",
        content: data.reply || "Updated the document.",
        at: new Date().toISOString(),
        toolTrace: Array.isArray(data.toolTrace) ? data.toolTrace : [],
      };

      const baseMsgs = Array.isArray(data.trimmedMessages)
        ? [
            ...data.trimmedMessages.map((m, idx) => ({
              id: `m_c_${idx}_${Date.now().toString(36)}`,
              role: m.role,
              content: m.content,
              at: new Date().toISOString(),
            })),
            userMsg,
          ]
        : nextMessages;

      const finalMessages = [...baseMsgs, assistantMsg];

      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), docState]);
      setRedoStack([]);
      setDocState(updatedDoc);
      setMessages(finalMessages);
      setMemorySummary(updatedMemory);

      await persistNow(draftId, updatedDoc, finalMessages, updatedMemory, persisted, createdAt);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reach Grok. Please try again.";
      setChatError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPdf = () => {
    const prevTitle = document.title;
    document.title = (docState.title || "UniqEnergy Recap").replace(/[\\/:*?"<>|]/g, "-");
    window.print();
    window.setTimeout(() => {
      document.title = prevTitle;
    }, 300);
  };

  if (loadingDraft) {
    return <BrandLoader page label="Opening recap draft…" />;
  }

  return (
    <div className="rc-shell" style={{ "--accent": "#0ea58a" } as React.CSSProperties}>
      <header className="rc-topbar rc-no-print">
        <div className="rc-top-left">
          <Link to="/dashboard" className="rc-brand-link" title="Back to Dashboard">
            <img src="/brand/uniqenergy-mark-64.png" alt="" width={28} height={28} />
            <span className="rc-back-chip">
              <ArrowLeft size={14} /> Dashboard
            </span>
          </Link>
          <span className="rc-top-divider" />
          <div className="rc-app-badge">
            <span className="rc-app-icon-sm">
              <RecapIcon size={16} />
            </span>
            <span className="rc-app-name">Recap</span>
          </div>
          <input
            type="text"
            className="rc-title-input"
            value={docState.title}
            aria-label="Draft title"
            placeholder="Untitled Recap"
            onChange={(e) => handleDocChange({ ...docState, title: e.target.value })}
          />
          {saveStatus === "saving" && <span className="rc-save-badge">Saving…</span>}
          {saveStatus === "saved" && (
            <span className="rc-save-badge is-saved">
              <Check size={12} /> Saved
            </span>
          )}
          {saveStatus === "error" && <span className="rc-save-badge is-err">Save failed</span>}
        </div>

        <div className="rc-top-right">
          <button
            type="button"
            className="rc-top-btn"
            onClick={() => navigate("/recap/drafts")}
          >
            <FolderOpen size={14} />
            <span>My Drafts{draftCount > 0 ? ` (${draftCount})` : ""}</span>
          </button>
          <button type="button" className="rc-top-btn" onClick={handleNewDraft}>
            <Plus size={14} />
            <span>New</span>
          </button>
          <button type="button" className="rc-top-btn is-primary" onClick={handleDownloadPdf}>
            <Download size={14} />
            <span>Download PDF</span>
          </button>
          <ThemeToggle />
          <BarAvatar />
        </div>
      </header>

      {/* Mobile Document | Grok segmented switcher */}
      <div className="rc-mobile-switch rc-no-print" role="tablist" aria-label="Editor view">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "doc"}
          className={mobileTab === "doc" ? "is-active" : ""}
          onClick={() => setMobileTab("doc")}
        >
          <FileText size={14} /> Document
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "grok"}
          className={mobileTab === "grok" ? "is-active" : ""}
          onClick={() => setMobileTab("grok")}
        >
          <Sparkles size={14} /> Grok
        </button>
      </div>

      <main className={`rc-workspace is-mobile-${mobileTab}`}>
        <RecapDocument
          docState={docState}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onChange={handleDocChange}
        />
        <RecapChat
          messages={messages}
          busy={busy}
          error={chatError}
          onSend={handleSend}
        />
      </main>
    </div>
  );
}
