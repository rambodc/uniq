import { useCallback, useEffect, useState } from "react";
import { listActivityLog, messageOf, type ActivityRow } from "../core/api";

/** Access log rows from the server, 25 at a time, newest first. With `uid`, only that person's sign-ins and photo checks. */
export function useActivityLog(uid?: string) {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    listActivityLog(uid ? { uid } : {}).then((page) => { if (active) { setRows(page.rows); setCursor(page.nextCursor); setLoading(false); } }, (cause: unknown) => { if (active) { setError(messageOf(cause, "The access log could not be loaded.")); setLoading(false); } });
    return () => { active = false; };
  }, [uid]);
  const loadMore = useCallback(async () => {
    if (!cursor) return;
    setMore(true);
    try { const page = await listActivityLog(uid ? { uid, cursor } : { cursor }); setRows((all) => [...all, ...page.rows]); setCursor(page.nextCursor); setError(""); }
    catch (cause) { setError(messageOf(cause, "More lines could not be loaded.")); }
    finally { setMore(false); }
  }, [cursor, uid]);
  return { rows, loading, error, hasMore: !!cursor, loadingMore: more, loadMore };
}
