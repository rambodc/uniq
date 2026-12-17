import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { BrandLoader } from "../core/loaders";

/* Infinite scroll for the Inventory Bot lists (Dec 17, 2026): 50 rows at first, 50 more each time the end of the list
   comes near. The loaded count is remembered per list and history entry, so Back puts back the same rows before the
   scroll position is restored. A row opened with ?open= / ?rig= past the loaded rows is loaded too. */

export const STEP = 50;
const MKEY = "ib-more:";
const live = new Map<string, number>();
let currentKey = "";
/** The list page tells which history entry is showing (router key), so counts are kept per history entry. */
export function setEntryKey(k: string) { currentKey = k; }

/** Called by rememberScroll: store how many rows each list on this page shows, under this history entry. */
export function saveLoadedCounts() {
  try {
    for (const [id, n] of live) sessionStorage.setItem(MKEY + id + ":" + currentKey, String(n));
  } catch { /* private mode */ }
}

function savedCount(id: string, key: string): number | null {
  try { const v = sessionStorage.getItem(MKEY + id + ":" + key); return v == null ? null : Number(v); } catch { return null; }
}

const ceilStep = (n: number) => Math.max(STEP, Math.ceil(n / STEP) * STEP);

/** useInfinite(id, total, resetKey, needIndex): count = rows to render; resetKey changes with search, sort and filters. */
export function useInfinite(id: string, total: number, resetKey: string, needIndex = -1, oldPage = 0) {
  const loc = useLocation();
  const type = useNavigationType();
  const [count, setCount] = useState(() => {
    // Coming back (Back/Forward, reload of a remembered entry) puts the loaded rows back.
    let forced = false;
    try { forced = sessionStorage.getItem("ib-restore") === loc.pathname + loc.search; } catch { /* private mode */ }
    const saved = type === "POP" || forced ? savedCount(id, loc.key) : null;
    // Old links with ?p=N (25 per page) still show at least the rows of that page.
    return Math.max(STEP, saved || 0, oldPage > 0 ? (oldPage + 1) * 25 : 0);
  });
  useEffect(() => { setEntryKey(loc.key); }, [loc.key]);
  const key = useRef(resetKey);
  const locKey = useRef(loc.key);
  const pendingTop = useRef(false);
  useEffect(() => {
    if (key.current === resetKey) { locKey.current = loc.key; return; }
    key.current = resetKey;
    // Back/Forward to an entry with another search or filter: use that entry's loaded rows.
    if (type === "POP" && locKey.current !== loc.key) { locKey.current = loc.key; setCount(Math.max(STEP, savedCount(id, loc.key) || 0)); return; }
    locKey.current = loc.key;
    // Search, sort or filter changed: start again at 50 and go back to the top of the page.
    setCount(STEP);
    pendingTop.current = true;
  }, [resetKey, loc.key, type, id]);
  useLayoutEffect(() => {
    if (!pendingTop.current) return;
    pendingTop.current = false;
    window.scrollTo(0, 0);
  });
  const need = needIndex >= 0 ? ceilStep(needIndex + 1) : 0;
  const shown = Math.min(total, Math.max(count, need));
  useEffect(() => { live.set(id, shown); return () => { live.delete(id); }; }, [id, shown]);
  const more = shown < total;
  const loadMore = useCallback(() => setCount((c) => Math.max(c, shown) + STEP), [shown]);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    let stopped = false;
    const near = () => el.getBoundingClientRect().top < window.innerHeight + 1000;
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((es) => { if (!stopped && es.some((e) => e.isIntersecting)) loadMore(); }, { rootMargin: "1000px 0px" }) : null;
    io?.observe(el);
    // Tall screens where 50 rows do not fill the page, and browsers without IntersectionObserver.
    const t = window.setTimeout(() => { if (!stopped && near()) loadMore(); }, 60);
    const onScroll = io ? null : () => { if (near()) loadMore(); };
    if (onScroll) window.addEventListener("scroll", onScroll, { passive: true });
    return () => { stopped = true; io?.disconnect(); window.clearTimeout(t); if (onScroll) window.removeEventListener("scroll", onScroll); };
  }, [more, shown, loadMore]);
  return { count: shown, more, sentinel, loadMore, total };
}

export type Infinite = ReturnType<typeof useInfinite>;

/** Under a list: "Showing X of Y", a small globe while more rows can load, and a Show more button for keyboard users. */
export function MoreRows({ inf, noun = "products" }: { inf: Infinite; noun?: string }) {
  const { sentinel, count, total, more, loadMore } = inf;
  if (!total) return null;
  const nf = (n: number) => n.toLocaleString("en-US");
  return <div className="ib-more" ref={sentinel}>
    <span className="ib-more-txt" aria-live="polite">Showing {nf(count)} of {nf(total)} {noun}</span>
    {more && <><span className="ib-more-globe" aria-hidden="true"><BrandLoader small label="" /></span>
      <button type="button" className="ib-chip ib-more-btn" onClick={loadMore}>Show {Math.min(STEP, total - count)} more</button></>}
  </div>;
}
