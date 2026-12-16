/** ONE Back mechanism for every page opened from Wells (well page, report, 3D, and any future one).
 *  - Every link that opens a page from another Wells page carries `?from=<the page it was clicked on>` (a full app URL, so it
 *    survives reloads, shared links and new tabs). The map's URL already holds its tab, filters, search, page and picked well.
 *  - Back goes to `from`. When that page is somewhere behind us in this tab's history (a small sessionStorage trail of visited
 *    URLs, see useTrail) it steps back to it exactly with history.go(-n), so nothing is pushed and nothing can loop. Otherwise it
 *    replaces this page with `from`.
 *  - No `from` (a direct link): the page's own sensible fallback, e.g. a report goes to its well's Reports tab.
 *  - Tabs and prev/next links inside one page keep `from` (keepFrom) instead of making themselves the origin. */
import { useEffect, type MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const TRAIL = "uniqenergy.wellsTrail";
const here = (l: { pathname: string; search: string }) => l.pathname + l.search;
const idxNow = () => { const i = (window.history.state as { idx?: number } | null)?.idx; return typeof i === "number" ? i : 0; };
const readTrail = (): Record<number, string> => { try { return JSON.parse(sessionStorage.getItem(TRAIL) || "{}") as Record<number, string>; } catch { return {}; } };

/** Mount once (WellsApp): remembers the URL of every history entry visited in this tab. */
export function useTrail() {
  const loc = useLocation();
  useEffect(() => {
    const t = readTrail(); t[idxNow()] = here(loc);
    try { sessionStorage.setItem(TRAIL, JSON.stringify(t)); } catch { /* private mode */ }
  }, [loc]);
}

/** Only our own Wells URLs are accepted as an origin. */
export function fromOf(search: string): string | null {
  const v = new URLSearchParams(search).get("from");
  return v && /^\/(?:wells|well-planner)(?:[/?]|$)/.test(v) && v.length < 1500 ? v : null;
}
const join = (to: string, from: string) => `${to}${to.includes("?") ? "&" : "?"}from=${encodeURIComponent(from)}`;

/** to -> to + ?from=<this page> (use for every link that opens another page). */
export function useFromHere() { const loc = useLocation(); return (to: string) => join(to, here(loc)); }
/** to -> to + this page's own ?from= (tabs, prev/next: same level, same origin). */
export function useKeepFrom() { const loc = useLocation(); const f = fromOf(loc.search); return (to: string) => (f ? join(to, f) : to); }

/** `to` is the Back target (also the href for middle-click / new tab); `onClick` does the exact history step. */
export function useWellsBack(fallback: string) {
  const loc = useLocation(); const navigate = useNavigate();
  const from = fromOf(loc.search); const to = from || fallback;
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const idx = idxNow(), t = readTrail();
    for (let i = idx - 1; i >= 0 && from; i--) if (t[i] === from) { navigate(i - idx); return; }
    navigate(to, { replace: true });
  };
  return { to, onClick };
}
