import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { useAuth } from "../../auth/AuthContext";
import { aerAsk, aerVoiceNote, messageOf, type AerVoiceItem } from "../../core/api";
import { db } from "../../core/firebase";
import type { Message } from "../data";
import { CONNECT_MESSAGE, connectVoice, type VoicePhase, type VoiceSession } from "./session";
import { answerSummary, isFinal } from "./summary";

type Voice = {
  active: boolean; phase: VoicePhase; muted: boolean; error: string;
  /** Latest level 0..1 and whose voice it is, read by the waveform on each frame. */
  level: React.MutableRefObject<{ value: number; who: "you" | "aer" }>;
  start: () => void; end: () => void; toggleMute: () => void; clearError: () => void;
  /** The chat the page shows; voice turns and questions go there (a new chat is made on the first turn). */
  setChatId: (chatId: string | undefined) => void;
};
const VoiceContext = createContext<Voice | null>(null);
export const useVoice = () => useContext(VoiceContext);

const ANSWER_WAIT_MS = 9 * 60_000;
function waitForAnswer(uid: string, chatId: string, messageId: string) {
  return new Promise<Message>((resolve, reject) => {
    const timer = window.setTimeout(() => { stop(); reject(new Error("The answer is taking long; it will appear in the chat when ready.")); }, ANSWER_WAIT_MS);
    const stop = onSnapshot(doc(db, "aer", uid, "chats", chatId, "messages", messageId), (snap) => {
      const message = snap.exists() ? ({ id: snap.id, ...snap.data() } as Message) : null;
      if (message && isFinal(message)) { window.clearTimeout(timer); stop(); resolve(message); }
    }, () => { window.clearTimeout(timer); stop(); reject(new Error("The answer could not be read.")); });
  });
}

export function VoiceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<VoicePhase>("connecting");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const level = useRef<{ value: number; who: "you" | "aer" }>({ value: 0, who: "you" });
  const session = useRef<VoiceSession | null>(null);
  const chatRef = useRef<string | undefined>(undefined);
  const pending = useRef<AerVoiceItem[]>([]);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<number>(0);

  const openChat = useCallback((id: string) => {
    if (chatRef.current === id) return;
    chatRef.current = id;
    navigate(`/aer/${id}`, { replace: true });
  }, [navigate]);

  /** Writes the queued spoken turns into the chat, one call at a time. */
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      const items = pending.current.splice(0, 20);
      if (!items.length) return;
      try {
        const result = await aerVoiceNote({ chatId: chatRef.current, items });
        if (result.chatId && !chatRef.current) openChat(result.chatId);
      } catch { /* the transcript is a convenience; the spoken answer already happened */ }
    });
    return chain.current;
  }, [openChat]);
  const note = useCallback((item: AerVoiceItem) => {
    pending.current.push(item);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void flush(); }, 1200);
  }, [flush]);

  const ask = useCallback(async (question: string) => {
    if (!user) return "You are signed out.";
    await new Promise((r) => window.setTimeout(r, 700)); // let the spoken question's transcript arrive first
    await flush();
    let sent;
    try {
      sent = await aerAsk({ chatId: chatRef.current, text: question.slice(0, 2000), emailOnDone: false, via: "voice" });
    } catch (e) {
      return `AER could not take the question: ${messageOf(e, "try again in a moment")}`;
    }
    if (!chatRef.current) openChat(sent.chatId);
    if (sent.paused) return "Answers are paused right now. The question is queued in the chat and will be answered when answers resume.";
    try {
      return answerSummary(await waitForAnswer(user.uid, sent.chatId, sent.messageId));
    } catch (e) {
      return e instanceof Error ? e.message : "The answer will appear in the chat.";
    }
  }, [user, flush, openChat]);

  const end = useCallback(() => {
    session.current?.stop();
    session.current = null;
    setActive(false);
    setMuted(false);
    level.current = { value: 0, who: "you" };
    void flush();
  }, [flush]);

  const start = useCallback(() => {
    if (session.current || active) return;
    setError(""); setActive(true); setPhase("connecting"); setMuted(false);
    connectVoice({
      onPhase: setPhase,
      onLevel: (value, who) => { level.current = { value, who }; },
      onUserText: (text) => note({ role: "user", text }),
      onBotText: (text) => note({ role: "assistant", text }),
      onTool: async (name, args) => (name === "ask_aer" ? ask(String(args.question || "")) : `Unknown tool ${name}.`),
      onError: (message) => { session.current = null; setActive(false); setError(message); void flush(); },
    }).then((s) => { session.current = s; }).catch((e) => { setActive(false); setError(e instanceof Error ? e.message : CONNECT_MESSAGE); });
  }, [active, ask, note, flush]);

  const toggleMute = useCallback(() => setMuted((m) => { session.current?.setMuted(!m); return !m; }), []);
  useEffect(() => () => { session.current?.stop(); }, []);
  const setChatId = useCallback((id: string | undefined) => { chatRef.current = id; }, []);
  const value = useMemo(() => ({ active, phase, muted, error, level, start, end, toggleMute, clearError: () => setError(""), setChatId }), [active, phase, muted, error, start, end, toggleMute, setChatId]);
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}
