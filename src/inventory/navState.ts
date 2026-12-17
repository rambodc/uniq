import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { saveLoadedCounts } from "./infinite";

/* Back memory for the Inventory Bot: each list remembers its scroll position under its history entry,
   and detail pages remember the list address (with its query) they were opened from. */
const SKEY = "ib-scroll:", RKEY = "ib-return:", RESTORE = "ib-restore";
const scrollKey = () => SKEY + location.pathname + location.search;

/** Remember the list's scroll now (called when a row opens a detail page or an inline detail). */
export function rememberScroll() {
  try { sessionStorage.setItem(scrollKey(), String(Math.round(window.scrollY))); } catch { /* private mode */ }
  saveLoadedCounts();

}

/** Link into a detail page that lives on its own route: remember scroll and the list address for Back. */
export function useDetailLink() {
  const loc = useLocation();
  const here = loc.pathname + loc.search;
  return {
    state: { ibFrom: here },
    onClick: (e: MouseEvent) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) rememberScroll(); },
  };
}

/** Back target for a detail page: the list it was opened from (same tab, filters, search, page), else the plain list. */
export function useBackTo(fallback: string, stepBack = true, anyVisit = false) {
  const loc = useLocation();
  const nav = useNavigate();
  const from = (loc.state as { ibFrom?: string } | null)?.ibFrom || "";
  const pop = useNavigationType() === "POP";
  useEffect(() => { if (from) try { sessionStorage.setItem(RKEY + loc.pathname, from); } catch { /* ignore */ } }, [from, loc.pathname]);
  let saved = "";
  // anyVisit: also use the remembered origin on a fresh load (reload, pasted link), not only when coming back with Back.
  if (!from && (pop || anyVisit)) try { saved = sessionStorage.getItem(RKEY + loc.pathname) || ""; } catch { /* ignore */ }
  const to = from || saved || fallback;
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  // In-app Back steps back in history when the list is the previous entry, so browser Back and in-app Back land the same way.
  const onBack = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (stepBack && idx > 0 && (from || saved)) { e.preventDefault(); nav(-1); return; }
    try { sessionStorage.setItem(RESTORE, to); } catch { /* ignore */ }
  };
  return { to, onBack };
}

/** Put the list's scroll back when returning to it with Back (browser or in-app), once its rows are on screen. */
export function useRestoreScroll(ready: boolean) {
  const loc = useLocation();
  const type = useNavigationType();
  const done = useRef("");
  const first = useRef(true);
  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    return () => { if ("scrollRestoration" in history) history.scrollRestoration = "auto"; };
  }, []);
  // A new page visit starts at the top; coming back (POP) keeps the remembered position.
  const path = useRef(loc.pathname);
  useLayoutEffect(() => {
    const moved = path.current !== loc.pathname; path.current = loc.pathname;
    if (first.current) { first.current = false; if (type !== "POP") window.scrollTo(0, 0); return; }
    // Opening an inline detail only changes the query; keep the scroll where it is.
    if (type === "PUSH" && moved) window.scrollTo(0, 0);
  }, [loc.key, loc.pathname, type]);
  useLayoutEffect(() => {
    if (!ready || done.current === loc.key) return;
    done.current = loc.key;
    let forced = false;
    try { forced = sessionStorage.getItem(RESTORE) === location.pathname + location.search; if (forced) sessionStorage.removeItem(RESTORE); } catch { /* ignore */ }
    if (type !== "POP" && !forced) return;
    let y: string | null = null;
    try { y = sessionStorage.getItem(scrollKey()); } catch { /* ignore */ }
    if (y == null) return;
    const top = Number(y);
    window.scrollTo(0, top);
    // Rows can still settle (fonts, images); correct once more on the next frame.
    requestAnimationFrame(() => { if (Math.abs(window.scrollY - top) > 1) window.scrollTo(0, top); });
  }, [ready, type, loc.key]);
}
