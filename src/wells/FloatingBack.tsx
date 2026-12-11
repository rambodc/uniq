import { useEffect, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

/** A round teal Back button pinned top-left once the page's own Back link has scrolled out of view.
 *  "always": shown on every screen size (long lists, where it only covers the row icon column).
 *  "wide": only where it fits in the empty margin beside the content (≥ 1240 px), so it never sits on text. */
export default function FloatingBack({ to, onClick, mode = "wide" }: { to: string; onClick?: (e: MouseEvent<HTMLAnchorElement>) => void; mode?: "always" | "wide" }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const target = document.querySelector(".portal-main > .portal-back-link");
    if (!target || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setShow(!entry.isIntersecting && entry.boundingClientRect.bottom < 0));
    io.observe(target);
    return () => io.disconnect();
  }, []);
  return <Link to={to} onClick={onClick} className={`wx-fback wx-fback-${mode}${show ? " show" : ""}`} aria-label="Back" aria-hidden={!show} tabIndex={show ? 0 : -1}>
    <ArrowLeft size={22} aria-hidden="true" />
  </Link>;
}
