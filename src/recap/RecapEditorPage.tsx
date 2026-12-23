import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { ArrowLeft, Check, Download, FileText, Layers, Plus, Sparkles } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import BarAvatar from "../auth/BarAvatar";
import RecapIcon from "../auth/RecapIcon";
import { ThemeToggle } from "../auth/Theme";
import { functions } from "../core/firebase";
import { BrandLoader } from "../core/loaders";
import RecapChat from "./RecapChat";
import RecapDocument from "./RecapDocument";
import { listDrafts, loadDraft, newDraftId, saveDraft } from "./draftsStore";
import { base64ToBlob, blobToBase64, uploadRecapImage } from "./imageStore";
import { loadTemplate } from "./templatesStore";
import { addReference, type RecapReference } from "./references";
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

type QueuedTurn = {
  msgId: string;
  prompt: string;
  attachments: PendingAttachment[];
  references: RecapReference[];
};

const MAX_UNDO = 30;

export default function RecapEditorPage() {
  const { user } = useAuth();
  const uid = user?.uid || "";
  const navigate = useNavigate();
  const draftParam = useParams().draftId || "";
  const [searchParams] = useSearchParams();
  const templateParam = searchParams.get("template") || "";

  const [draftId, setDraftId] = useState<string>(() => draftParam || newDraftId());
  const [persisted, setPersisted] = useState<boolean>(Boolean(draftParam));
  const [createdAt, setCreatedAt] = useState<string>("");
  const [draftCount, setDraftCount] = useState<number>(0);

  const [templateId, setTemplateId] = useState<string>(templateParam);
  const [templateName, setTemplateName] = useState<string>("");

  const [docState, setDocState] = useState<RecapDocState>(createBlankDocState);
  const [undoStack, setUndoStack] = useState<RecapDocState[]>([]);
  const [redoStack, setRedoStack] = useState<RecapDocState[]>([]);

  const [messages, setMessages] = useState<RecapMessage[]>([]);
  const [memorySummary, setMemorySummary] = useState<string>("");

  const [loadedDraftParam, setLoadedDraftParam] = useState<string>("");
  const loadingDraft = Boolean(draftParam && loadedDraftParam !== draftParam);
  const [busy, setBusy] = useState<boolean>(false);
  const [queuedCount, setQueuedCount] = useState<number>(0);
  const [chatError, setChatError] = useState<string>("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [mobileTab, setMobileTab] = useState<"doc" | "grok">("doc");
  const [references, setReferences] = useState<RecapReference[]>([]);
  const [chatFocusSignal, setChatFocusSignal] = useState(0);

  const saveTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef<boolean>(false);

  // Refs for sequential queued chat turns so 2+ rapid messages never drop or use stale state
  const inFlightRef = useRef<boolean>(false);
  const queueRef = useRef<QueuedTurn[]>([]);
  const docStateRef = useRef<RecapDocState>(docState);
  const messagesRef = useRef<RecapMessage[]>(messages);
  const memoryRef = useRef<string>(memorySummary);
  const draftIdRef = useRef<string>(draftId);
  const persistedRef = useRef<boolean>(persisted);
  const createdAtRef = useRef<string>(createdAt);
  const templateRef = useRef<{ id: string; name: string }>({ id: templateId, name: templateName });

  useEffect(() => {
    docStateRef.current = docState;
    messagesRef.current = messages;
    memoryRef.current = memorySummary;
    draftIdRef.current = draftId;
    persistedRef.current = persisted;
    createdAtRef.current = createdAt;
    templateRef.current = { id: templateId, name: templateName };
  }, [docState, messages, memorySummary, draftId, persisted, createdAt, templateId, templateName]);

  // Load draft count for the top bar button
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listDrafts(uid)
      .then((list) => { if (!cancelled) setDraftCount(list.length); })
      .catch(() => { /* non-fatal */ });
    return () => { cancelled = true; };
  }, [uid, persisted]);

  // Load template metadata when starting /recap/new?template=<id>
  useEffect(() => {
    if (draftParam || !templateParam) return;
    let cancelled = false;
    loadTemplate(templateParam)
      .then((tpl) => {
        if (cancelled || !tpl) return;
        setTemplateId(tpl.id);
        setTemplateName(tpl.name);
      })
      .catch(() => { /* non-fatal */ });
    return () => { cancelled = true; };
  }, [draftParam, templateParam]);

  // Load specific draft if /recap/draft/:draftId is in the URL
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
          setTemplateId(found.templateId || "");
          setTemplateName(found.templateName || "");
          setDocState(found.docState);
          setMessages(found.messages);
          setMemorySummary(found.memorySummary);
          setUndoStack([]);
          setRedoStack([]);
          setSaveStatus("saved");
        } else {
          setDraftId(newDraftId());
          setPersisted(false);
          setTemplateId("");
          setTemplateName("");
          setDocState(createBlankDocState());
          setMessages([]);
          setMemorySummary("");
          navigate("/recap/new", { replace: true });
        }
      })
      .catch(() => { if (!cancelled) setChatError("Could not load that draft."); })
      .finally(() => { if (!cancelled) setLoadedDraftParam(draftParam); });
    return () => { cancelled = true; };
  }, [uid, draftParam, navigate]);

  const persistNow = useCallback(
    async (
      idToSave: string,
      nextDoc: RecapDocState,
      nextMsgs: RecapMessage[],
      nextMem: string,
      wasPersisted: boolean,
      existingCreatedAt: string,
      tpl?: { id: string; name: string }
    ) => {
      if (!uid) return;
      setSaveStatus("saving");
      try {
        const ts = await saveDraft(uid, idToSave, {
          docState: nextDoc,
          messages: nextMsgs,
          memorySummary: nextMem,
          templateId: tpl?.id || undefined,
          templateName: tpl?.name || undefined,
          createdAt: existingCreatedAt || undefined,
        });
        if (!existingCreatedAt) {
          setCreatedAt(ts);
          createdAtRef.current = ts;
        }
        if (!wasPersisted) {
          setPersisted(true);
          persistedRef.current = true;
          setDraftCount((c) => c + 1);
          navigate(`/recap/draft/${encodeURIComponent(idToSave)}`, { replace: true });
        }
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      }
    },
    [uid, navigate]
  );

  const scheduleSave = useCallback(
    (nextDoc: RecapDocState, nextMsgs: RecapMessage[], nextMem: string) => {
      dirtyRef.current = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void persistNow(draftIdRef.current, nextDoc, nextMsgs, nextMem, persistedRef.current, createdAtRef.current, templateRef.current);
      }, 650);
    },
    [persistNow]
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
    docStateRef.current = next;
    scheduleSave(next, messagesRef.current, memoryRef.current);
  };

  const handleUndo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, docState]);
    setDocState(prev);
    docStateRef.current = prev;
    scheduleSave(prev, messagesRef.current, memoryRef.current);
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, docState]);
    setDocState(next);
    docStateRef.current = next;
    scheduleSave(next, messagesRef.current, memoryRef.current);
  };

  // Keyboard shortcuts: Cmd/Ctrl+Z = undo, Cmd/Ctrl+Shift+Z or Ctrl+Y = redo (document edits).
  const undoRedoRef = useRef({ undo: handleUndo, redo: handleRedo });
  useEffect(() => {
    undoRedoRef.current = { undo: handleUndo, redo: handleRedo };
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const isUndo = key === "z" && !e.shiftKey;
      const isRedo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
      if (!isUndo && !isRedo) return;
      const el = (e.target as HTMLElement | null) || (document.activeElement as HTMLElement | null);
      // Leave native text undo alone inside the Grok chat panel and inside form inputs.
      if (el && (el.closest(".rc-chat-pane") || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      e.preventDefault();
      if (isUndo) undoRedoRef.current.undo();
      else undoRedoRef.current.redo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleNewDraft = () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    queueRef.current = [];
    setQueuedCount(0);
    const freshId = newDraftId();
    setDraftId(freshId);
    setPersisted(false);
    setCreatedAt("");
    setTemplateId("");
    setTemplateName("");
    setDocState(createBlankDocState());
    setUndoStack([]);
    setRedoStack([]);
    setMessages([]);
    setMemorySummary("");
    setChatError("");
    setSaveStatus("idle");
    dirtyRef.current = false;
    navigate("/recap/new", { replace: true });
  };

  // Upload image attachments to Storage once so every photo gets a permanent URL Grok can place on the page.
  const storeImageAttachments = async (attachments: PendingAttachment[]): Promise<PendingAttachment[]> => {
    const out: PendingAttachment[] = [];
    for (const att of attachments) {
      if (!att.mimeType.startsWith("image/") || !att.base64 || att.storageUrl) {
        out.push(att);
        continue;
      }
      try {
        const up = await uploadRecapImage(uid, draftIdRef.current, base64ToBlob(att.base64, att.mimeType), att.name);
        if (up.stored) {
          out.push({ ...att, storageUrl: up.url, base64: await blobToBase64(up.blob), mimeType: up.mimeType });
          continue;
        }
      } catch {
        // keep original attachment; Grok can still see it
      }
      out.push(att);
    }
    return out;
  };

  const runAgentTurn = async (rawPrompt: string, rawAttachments: PendingAttachment[], historyForCall: RecapMessage[], userMsgIds: string[] = [], references: RecapReference[] = []) => {
      inFlightRef.current = true;
      setBusy(true);
      setChatError("");

      const currentDoc = docStateRef.current;
      const currentMem = memoryRef.current;
      const prompt = rawPrompt;
      let attachments = rawAttachments;

      try {
        attachments = await storeImageAttachments(rawAttachments);
        if (userMsgIds.length && attachments.some((a) => a.storageUrl)) {
          const stored = attachments.filter((a) => a.storageUrl);
          const withThumbs = messagesRef.current.map((m) => {
            if (!userMsgIds.includes(m.id) || !m.attachments) return m;
            return {
              ...m,
              attachments: m.attachments.map((a) => {
                const hit = stored.find((s) => s.name === a.name && s.mimeType.startsWith("image/"));
                return hit?.storageUrl ? { ...a, storageUrl: hit.storageUrl } : a;
              }),
            };
          });
          setMessages(withThumbs);
          messagesRef.current = withThumbs;
        }
        const callAgent = httpsCallable<Record<string, unknown>, AgentResponse>(functions, "recapAgent", {
          timeout: 300_000,
        });
        const res = await callAgent({
          prompt,
          docState: currentDoc,
          draftId: draftIdRef.current,
          ...(references.length ? { references } : {}),
          templateId: templateRef.current.id || undefined,
          messages: historyForCall.map((m) => {
            const storedAtts = (m.attachments || [])
              .filter((a) => typeof a.storageUrl === "string" && a.storageUrl.startsWith("https://"))
              .map((a) => ({ name: a.name, mimeType: a.mimeType, storageUrl: a.storageUrl }));
            return { role: m.role, content: m.content, ...(storedAtts.length ? { attachments: storedAtts } : {}) };
          }),
          memorySummary: currentMem,
          attachments: attachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            ...(a.text !== undefined ? { text: a.text } : {}),
            ...(a.base64 !== undefined ? { base64: a.base64 } : {}),
            ...(a.pageImages?.length ? { pageImages: a.pageImages } : {}),
            ...(a.storageUrl ? { storageUrl: a.storageUrl } : {}),
          })),
        });

        const data = res.data;
        const updatedDoc = data.docState || currentDoc;
        const updatedMemory = data.memorySummary ?? currentMem;

        const assistantMsg: RecapMessage = {
          id: `m_${Date.now().toString(36)}_a`,
          role: "assistant",
          content: data.reply || "Updated the document.",
          at: new Date().toISOString(),
          toolTrace: data.toolTrace,
        };

        if (JSON.stringify(updatedDoc) !== JSON.stringify(currentDoc)) {
          setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), currentDoc]);
          setRedoStack([]);
        }

        // Insert assistant reply BEFORE any messages that were queued while this turn ran
        const queuedIds = new Set(queueRef.current.map((q) => q.msgId));
        const liveMsgs = messagesRef.current;
        const firstQueuedIdx = liveMsgs.findIndex((m) => queuedIds.has(m.id));
        const mergedMessages =
          firstQueuedIdx >= 0
            ? [...liveMsgs.slice(0, firstQueuedIdx), assistantMsg, ...liveMsgs.slice(firstQueuedIdx)]
            : [...liveMsgs, assistantMsg];

        setDocState(updatedDoc);
        docStateRef.current = updatedDoc;
        setMessages(mergedMessages);
        messagesRef.current = mergedMessages;
        setMemorySummary(updatedMemory);
        memoryRef.current = updatedMemory;

        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        await persistNow(
          draftIdRef.current,
          updatedDoc,
          mergedMessages,
          updatedMemory,
          persistedRef.current,
          createdAtRef.current,
          templateRef.current
        );
      } catch (err) {
        setChatError(err instanceof Error ? err.message : "UniqBot could not complete that request.");
      } finally {
        // Drain any follow-up messages queued while Grok was working
        if (queueRef.current.length > 0) {
          const drained = queueRef.current.splice(0);
          setQueuedCount(0);
          const drainedIds = new Set(drained.map((q) => q.msgId));
          const clearedMsgs = messagesRef.current.map((m) => (drainedIds.has(m.id) ? { ...m, queued: false } : m));
          setMessages(clearedMsgs);
          messagesRef.current = clearedMsgs;

          const combinedPrompt = drained.map((q) => q.prompt).filter(Boolean).join("\n\n");
          const combinedAtts = drained.flatMap((q) => q.attachments).slice(0, 5);
          const combinedRefs = drained.reduce<RecapReference[]>((acc, q) => q.references.reduce(addReference, acc), []);
          const historyBeforeDrained = clearedMsgs.filter((m) => !drainedIds.has(m.id));
          void runAgentTurn(combinedPrompt, combinedAtts, historyBeforeDrained, drained.map((q) => q.msgId), combinedRefs);
        } else {
          inFlightRef.current = false;
          setBusy(false);
        }
      }
    };

  const handleSend = (prompt: string, attachments: PendingAttachment[], refs: RecapReference[] = []) => {
    setChatError("");
    setReferences([]);
    const msgId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}_u`;
    const isQueued = inFlightRef.current;

    const userMsg: RecapMessage = {
      id: msgId,
      role: "user",
      content: prompt || (attachments.length ? `Attached ${attachments.map((a) => a.name).join(", ")}` : "Please look at the referenced part of the document."),
      ...(refs.length ? { references: refs } : {}),
      at: new Date().toISOString(),
      ...(isQueued ? { queued: true } : {}),
      attachments: attachments.map((a) => ({ name: a.name, mimeType: a.mimeType, size: a.size })),
    };

    const historyBefore = messagesRef.current;
    const nextMessages = [...historyBefore, userMsg];
    setMessages(nextMessages);
    messagesRef.current = nextMessages;

    if (isQueued) {
      queueRef.current.push({ msgId, prompt, attachments, references: refs });
      setQueuedCount(queueRef.current.length);
      return;
    }

    void runAgentTurn(prompt, attachments, historyBefore, [msgId], refs);
  };

  const handleReference = (ref: RecapReference) => {
    setReferences((prev) => addReference(prev, ref));
    if (window.matchMedia("(max-width: 960px)").matches) setMobileTab("grok");
    setChatFocusSignal((n) => n + 1);
  };

  const handlePrintPdf = () => {
    const prevTitle = document.title;
    document.title = docState.title || "UniqEnergy Recap";
    window.print();
    window.setTimeout(() => { document.title = prevTitle; }, 400);
  };

  return (
    <div className="rc-shell" style={{ "--accent": "#0ea58a" } as React.CSSProperties}>
      {/* Standard UniqEnergy top bar: logo + name left, theme + profile icon right */}
      <header className="portal-bar rc-portal-bar rc-no-print">
        <Link to="/dashboard" className="portal-brand">
          <img src="/brand/uniqenergy-mark-64.png" alt="" width={32} height={32} />
          <span>UniqEnergy</span>
        </Link>
        <div className="portal-bar-actions">
          <ThemeToggle />
          <BarAvatar />
        </div>
      </header>

      {/* Back sits below the logo, like Profile / Contact Form; draft tools on the right */}
      <div className="rc-editor-subbar rc-no-print">
        <Link to="/recap" className="portal-back-link rc-editor-back">
          <ArrowLeft size={18} aria-hidden="true" /> Back
        </Link>
        <div className="rc-editor-subbar-main">
          <span className="rc-app-badge">
            <span className="rc-app-icon-sm">
              <RecapIcon size={16} />
            </span>
            <span className="rc-app-name">Recap</span>
          </span>
          <input
            type="text"
            className="rc-title-input"
            value={docState.title}
            onChange={(e) => handleDocChange({ ...docState, title: e.target.value })}
            aria-label="Draft title"
            placeholder="Untitled Recap"
          />
          {templateName && (
            <span className="rc-tpl-active-pill" title={`Using company template: ${templateName}`}>
              <Layers size={11} aria-hidden="true" /> {templateName}
            </span>
          )}
          <span className={`rc-save-badge is-${saveStatus}`} aria-live="polite">
            {saveStatus === "saving" && "Saving…"}
            {saveStatus === "saved" && <><Check size={12} /> Saved</>}
            {saveStatus === "error" && "Save failed"}
          </span>
        </div>
        <div className="rc-top-right rc-editor-actions">
          <button type="button" className="rc-top-btn" onClick={() => navigate("/recap")}>
            <FileText size={14} /> <span>My Drafts{draftCount > 0 ? ` (${draftCount})` : ""}</span>
          </button>
          <button type="button" className="rc-top-btn" onClick={handleNewDraft}>
            <Plus size={14} /> <span>New</span>
          </button>
          <button type="button" className="rc-top-btn is-primary" onClick={handlePrintPdf}>
            <Download size={14} /> <span>Download PDF</span>
          </button>
        </div>
      </div>

      <div className="rc-mobile-switch rc-no-print" role="tablist" aria-label="Recap view">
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
          <Sparkles size={14} /> UniqBot Chat
        </button>
      </div>

      {loadingDraft ? (
        <div className="rc-editor-loading">
          <BrandLoader label="Loading draft…" />
        </div>
      ) : (
        <main className={`rc-workspace is-mobile-${mobileTab}`}>
          <RecapDocument
            docState={docState}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onChange={handleDocChange}
            uid={uid}
            draftId={draftId}
            onReference={handleReference}
          />
          <RecapChat
            messages={messages}
            busy={busy}
            queuedCount={queuedCount}
            error={chatError}
            onSend={handleSend}
            references={references}
            onRemoveReference={(i) => setReferences((prev) => prev.filter((_, idx) => idx !== i))}
            focusSignal={chatFocusSignal}
          />
        </main>
      )}
    </div>
  );
}
