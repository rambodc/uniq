/** Temporary full-page view of a mini-app detail. Close (style #1: round X with a thumbnail ring of where you came from)
 *  returns to the saved origin. Esc closes. Reusable across mini apps. */
import { useEffect, type ReactNode, type MouseEvent as ReactMouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { peekTempOrigin, popTempOrigin, type TempOrigin } from "./useRestorableView";
import "./tempPage.css";

export type TempPageProps = {
  /** Fallback when there is no saved origin (e.g. the person opened the URL directly). */
  fallbackTo: string;
  fallbackLabel?: string;
  /** Shown in the crumb after the origin label. */
  title: string;
  /** Overrides how Close steps back (the Wells pages pass their shared Back). */
  onClose?: (e: ReactMouseEvent<HTMLAnchorElement>) => void;
  /** Optional status pill next to the title. */
  status?: ReactNode;
  /** Small note on the right when there is a saved origin (e.g. "Your map is saved"). */
  note?: string;
  /** Extra controls on the right of the bar (e.g. the theme toggle). */
  actions?: ReactNode;
  children: ReactNode;
};

export default function TempPage({ fallbackTo, onClose, fallbackLabel = "Back", title, status, note, actions, children }: TempPageProps) {
  const navigate = useNavigate();
  const origin: TempOrigin | null = peekTempOrigin();
  const to = onClose ? fallbackTo : origin?.to || fallbackTo;
  const label = origin?.label || fallbackLabel;
  const thumb = origin?.thumb || "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (onClose) { if (!(e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) document.querySelector<HTMLAnchorElement>(".tp-close")?.click(); return; }
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      const i = (window.history.state as { idx?: number } | null)?.idx;
      if (typeof i === "number" && i > 0) { navigate(-1); return; }
      popTempOrigin();
      navigate(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, to, onClose]);

  // Close = Back through the in-app history (well A -> B -> C ... each Close steps back one), and only when there is no
  // in-app entry behind this one (deep link) it goes to the saved origin / fallback.
  const idx = (window.history.state as { idx?: number } | null)?.idx;
  const canGoBack = typeof idx === "number" && idx > 0;
  const close = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    if (onClose) { onClose(e); return; }
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (canGoBack) { e.preventDefault(); navigate(-1); return; }
    popTempOrigin();
  };

  return <div className="tp">
    <header className="tp-bar">
      <Link to={to} className="tp-close" onClick={close} aria-label={`Close · return to ${label}`} title={`Close · return to ${label}`}>
        <span className="tp-chip" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}><span className="tp-x"><X size={16} aria-hidden="true" /></span></span>
        <span className="tp-close-l"><b>Close</b><small>Back to {label}</small></span>
      </Link>
      <div className="tp-crumb"><span>{label}</span><i>/</i><b>{title}</b>{status}</div>
      <div className="tp-state">{origin && note && <span className="tp-pill">{note}</span>}<span className="tp-pill">Esc closes</span></div>
      {actions && <div className="tp-actions">{actions}</div>}
    </header>
    <div className="tp-body">{children}</div>
  </div>;
}
