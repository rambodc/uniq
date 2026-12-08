import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { aerStatus, type AerStatus } from "../core/api";
import { watchChats, type Chat } from "./data";

export function useAerStatus() {
  const [status, setStatus] = useState<AerStatus | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    aerStatus().then((next) => { if (active) setStatus(next); }).catch(() => { if (active) setStatus(null); });
    return () => { active = false; };
  }, [version]);
  return { status, reload: () => setVersion((v) => v + 1) };
}

/** Live chat list plus "answer ready" toasts: a chat that was working and is now ready/refused/failed, other than `currentId`. */
export function useChats(currentId?: string) {
  const { user } = useAuth();
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [error, setError] = useState(false);
  const [toast, setToast] = useState<Chat | null>(null);
  const last = useRef<Map<string, string> | null>(null);
  const current = useRef(currentId);
  useEffect(() => { current.current = currentId; }, [currentId]);
  useEffect(() => {
    if (!user) return;
    return watchChats(user.uid, (next) => {
      const before = last.current;
      if (before) {
        const ready = next.find((chat) => before.get(chat.id) === "working" && ["ready", "done", "refused", "failed"].includes(chat.lastStatus) && chat.id !== current.current);
        if (ready) setToast(ready);
      }
      last.current = new Map(next.map((chat) => [chat.id, chat.lastStatus]));
      setChats(next);
    }, () => setError(true));
  }, [user]);
  return { chats, error, toast, dismiss: () => setToast(null) };
}
