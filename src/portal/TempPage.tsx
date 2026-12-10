/** Temporary full-page view of a mini-app detail. Close (style #1: round X with a thumbnail ring of where you came from)
 *  returns to the saved origin. Esc closes. Reusable across mini apps. */
import { useEffect, type ReactNode } from "react";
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
  /** Optional status pill next to the title. */
  status?: ReactNode;
  /** Small note on the right when there is a saved origin (e.g. "Your map is saved"). */
  note?: string;
  /** Extra controls on the right of the bar (e.g. the theme toggle). */
  actions?: ReactNode;
  children: ReactNode;
};

export default function TempPage({ fallbackTo, fallbackLabel = "Back", title, status, note, actions, children }: TempPageProps) {
  const navigate = useNavigate();
  const origin: TempOrigin | null = peekTempOrigin();
  const to = origin?.to || fallbackTo;
  const label = origin?.label || fallbackLabel;
  const thumb = origin?.thumb || "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      popTempOrigin();
      navigate(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, to]);

  const close = () => { popTempOrigin(); };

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
