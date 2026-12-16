import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { Monitor } from "lucide-react";
import { AppIcon } from "../auth/AppIcon";
import { ICONS, miniAppById } from "../auth/miniApps";
import { STATUS_LABEL } from "../../functions/wellplanner.js";
import type { HomeStatus } from "./api";

export const BASE = "/well-planner";
export { fmtDate } from "../../functions/wellplanner.js";

/** Page title block: the app icon, a small eyebrow, the title, an optional chip and actions on the right. */
export function Head({ eyebrow, title, chip, actions }: { eyebrow?: string; title: string; chip?: ReactNode; actions?: ReactNode }) {
  const Icon = ICONS[miniAppById("wellPlanner").icon];
  return <div className="wp-head">
    <AppIcon icon={Icon} />
    <div className="wp-head-text">
      {eyebrow && <p className="portal-eyebrow">{eyebrow}</p>}
      <div className="wp-head-title"><h1>{title}</h1>{chip}</div>
    </div>
    {actions && <div className="wp-head-actions">{actions}</div>}
  </div>;
}

export function StatusChip({ status }: { status: HomeStatus }) {
  return <span className={"wp-status is-" + status}><i aria-hidden="true" />{STATUS_LABEL[status]}</span>;
}
export const ExampleBadge = ({ label = "Example" }: { label?: string }) => <span className="wp-example">{label}</span>;

/** Heavy screens on a phone: one line pointing to the desktop. */
export function DesktopNote({ what = "finish the review" }: { what?: string }) {
  return <p className="wp-desktop-note"><Monitor size={16} aria-hidden="true" />Open on desktop to {what}</p>;
}

export const money = (n: number | null | undefined, cents = false) => (n == null || !Number.isFinite(n) ? "—" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }));
export const qty = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 }));

// The pages visited inside Well Planner (path + query). Tabs and page steps replace their entry, so Back skips them.
const navStack: string[] = [];
const HOME_SEARCH = "wp.home.search";
/** Keeps navStack in step with the router. Mounted once in WellPlannerApp. */
export function useNavTrack() {
  const location = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    const here = location.pathname + location.search;
    if (type === "REPLACE" && navStack.length) navStack[navStack.length - 1] = here;
    else if (type === "POP") { const i = navStack.lastIndexOf(here); if (i >= 0) navStack.length = i + 1; else navStack.push(here); }
    else navStack.push(here);
    if (location.pathname === BASE || location.pathname === BASE + "/") { try { sessionStorage.setItem(HOME_SEARCH, location.search); } catch { /* private */ } }
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
}
/** Home with the tab and search it had last time. */
export const homeHref = () => { try { return BASE + (sessionStorage.getItem(HOME_SEARCH) || ""); } catch { return BASE; } };
/** Back goes to the parent page (licence -> home, program -> licence, ...). When the page before this one is that parent it steps
 *  back in history (so scroll and filters come back exactly); otherwise it opens the parent in place of this page. */
export function useBack(parent: string) {
  const navigate = useNavigate();
  return useCallback((e?: { preventDefault: () => void }) => {
    e?.preventDefault();
    const want = parent.split("?")[0];
    const prev = navStack[navStack.length - 2];
    if (prev && prev.split("?")[0] === want) { navigate(-1); return; }
    navigate(want === BASE ? homeHref() : parent, { replace: true });
  }, [navigate, parent]);
}

/** Small loader: the UniqEnergy globe inside a turning ring, with a short label. No backdrop. */
export function WpLoader({ label = "Loading…", block = false }: { label?: string; block?: boolean }) {
  return <span className={"wp-loader" + (block ? " is-block" : "")} role="status" aria-live="polite">
    <span className="wp-loader-ring" aria-hidden="true"><img src="/brand/logo-globe-centered.png" alt="" width={14} height={14} /></span>
    <span>{label}</span>
  </span>;
}

/** Phone layout (the same breakpoint as the Wells map). */
export function usePhone() {
  const query = "(max-width: 760px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

export function useIsDesktop() {
  const query = "(min-width: 900px) and (pointer: fine), (min-width: 1100px)";
  const [desk, setDesk] = useState(() => typeof window === "undefined" || window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setDesk(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return desk;
}

/** Inline yes/no under a button (no popups): shows the question with two buttons. */
export function InlineConfirm({ question, yes, no = "Cancel", danger, busy, onYes, onNo }: { question: ReactNode; yes: string; no?: string; danger?: boolean; busy?: boolean; onYes: () => void; onNo: () => void }) {
  return <div className="wp-confirm" role="group">
    <span>{question}</span>
    <div className="wp-confirm-actions">
      <button type="button" className={danger ? "wp-btn is-danger" : "wp-btn is-primary"} disabled={busy} onClick={onYes}>{yes}</button>
      <button type="button" className="wp-btn" disabled={busy} onClick={onNo}>{no}</button>
    </div>
  </div>;
}

/** Saves and restores the window scroll for a screen (Back returns to the same spot). */
export function useScrollMemory(key: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const k = "wp.scroll." + key;
    const saved = Number(sessionStorage.getItem(k) || 0);
    if (saved) requestAnimationFrame(() => window.scrollTo(0, saved));
    const save = () => { try { sessionStorage.setItem(k, String(window.scrollY)); } catch { /* private mode */ } };
    window.addEventListener("scroll", save, { passive: true });
    return () => { save(); window.removeEventListener("scroll", save); };
  }, [key, ready]);
}
