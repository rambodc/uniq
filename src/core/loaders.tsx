import type { CSSProperties } from "react";
import "./loaders.css";

/** Small ring that inherits the text colour: put it inside a button next to (or instead of) its icon. */
export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="ld-spin" style={{ "--s": `${size}px` } as CSSProperties} aria-hidden="true" />;
}

/** One grey shimmering block. Build a skeleton from a few of these, shaped like the thing that is loading. */
export function Skel({ w, h = 12, r = 8, circle = false, className = "" }: { w?: number | string; h?: number | string; r?: number; circle?: boolean; className?: string }) {
  return <span className={`ld-sk ${className}`} style={{ width: w, height: h, borderRadius: circle ? "50%" : r }} aria-hidden="true" />;
}

/** The UniqEnergy globe inside a turning arc. By default it has no background and sits in the middle of the area that is loading,
 *  so the rest of the page stays usable. `page` gives it the portal background and the full height of the window: use it only
 *  where the whole page has to wait (opening the workspace, Builder, UniqGroup Logo, the Wells page code). `small` is for narrow areas. */
export function BrandLoader({ label = "Loading…", sub, page = false, small = false }: { label?: string; sub?: string; page?: boolean; small?: boolean }) {
  return <div className={`ld-brand${page ? " is-page" : ""}${small ? " is-small" : ""}`} role="status" aria-live="polite">
    <div className="ld-stage" aria-hidden="true">
      <svg className="ld-arc" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" fill="none" strokeWidth="3" strokeLinecap="round" /></svg>
      <img className="ld-mark" src="/brand/logo-globe-centered.png" alt="" width={195} height={195} />
    </div>
    <p className="ld-label">{label}</p>
    {sub && <p className="ld-sub">{sub}</p>}
  </div>;
}

/** A card-shaped skeleton for a tab or page that is waiting on data: a title line and a few text lines. `label` is read out to screen readers. */
export function SkelCard({ label = "Loading…", lines = 4, cards = 1 }: { label?: string; lines?: number; cards?: number }) {
  return <div className="ld-skelcards" role="status" aria-busy="true" aria-label={label}>
    {Array.from({ length: cards }, (_, c) => <div className="ld-skelcard" key={c}>
      <Skel w="38%" h={18} />
      {Array.from({ length: lines }, (_, i) => <Skel key={i} w={`${[92, 78, 86, 64, 70][i % 5]}%`} h={12} />)}
    </div>)}
  </div>;
}

/** Skeleton table rows, for lists of reports, documents and the like. */
export function SkelRows({ label = "Loading…", rows = 5 }: { label?: string; rows?: number }) {
  return <div className="ld-skelrows" role="status" aria-busy="true" aria-label={label}>
    {Array.from({ length: rows }, (_, i) => <div className="ld-skelrow" key={i}><Skel w={34} h={34} r={10} /><span><Skel w={`${55 - (i % 3) * 8}%`} h={13} /><Skel w="35%" h={11} /></span><Skel w={60} h={12} /></div>)}
  </div>;
}

/** A small spinner with a text line, for a note inside a card ("Loading wellbore legs…"). */
export function InlineLoading({ children }: { children: string }) {
  return <span className="ld-inline-note" role="status"><Spinner size={14} />{children}</span>;
}
