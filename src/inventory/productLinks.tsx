import type { MouseEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { isPackagingName, productHref, useCatalog } from "./catalog";
import { useDetailLink } from "./navState";

/** Links to the shared product page, in the SAME tab (Dec 17, 2026). Each link remembers the list address (tab, filters,
 *  expanded row) and the scroll position, so Back on the product page returns exactly here.
 *  The address uses productHref, the same product key on every tab. */
export function useProductHref() {
  const cat = useCatalog();
  return (name: string, pack?: string, src?: "xpress" | "mim") => productHref(cat, name, pack, src);
}
const stop = (e: MouseEvent) => e.stopPropagation();

/** "Open product page →" button for the top right of an expanded product. */
export function OpenProductPage({ name, pack, src }: { name: string; pack?: string; src?: "xpress" | "mim" }) {
  const href = useProductHref()(name, pack, src);
  const dl = useDetailLink();
  if (isPackagingName(name)) return null;
  return <Link className="pl-open" to={href} state={dl.state} onClick={(e) => { stop(e); dl.onClick(e); }}>Open product page<ArrowRight size={15} aria-hidden="true" /></Link>;
}

/** Wraps a product picture so tapping it opens the product page in the same tab. Sits above the row's link overlay. */
export function PicLink({ name, pack, src, children, className = "" }: { name: string; pack?: string; src?: "xpress" | "mim"; children: ReactNode; className?: string }) {
  const href = useProductHref()(name, pack, src);
  const dl = useDetailLink();
  if (isPackagingName(name)) return <span className={"ib-thumblink pl-pic " + className}>{children}</span>;
  return <Link className={"ib-thumblink pl-pic " + className} to={href} state={dl.state} onClick={(e) => { stop(e); dl.onClick(e); }} aria-label={"Open product page for " + name} title="Open product page">{children}</Link>;
}

/** Invisible link stretched over a whole product row (or mobile card): clicking anywhere on the row opens the product page
 *  in the same tab. The chevron sits above it (z-index) and only expands the row. Packaging rows get no link. */
export function RowOpen({ name, pack, src, onPackaging }: { name: string; pack?: string; src?: "xpress" | "mim"; onPackaging?: () => void }) {
  const href = useProductHref()(name, pack, src);
  const dl = useDetailLink();
  if (isPackagingName(name)) return onPackaging ? <button type="button" className="pr-rowlink pr-rowbtn" tabIndex={-1} aria-hidden="true" onClick={onPackaging} /> : null;
  return <Link className="pr-rowlink" to={href} state={dl.state} onClick={dl.onClick} aria-label={"Open product page for " + name} tabIndex={-1} />;
}

/** The product name as a link to its product page (keyboard users reach the page here; the row overlay is for the mouse). */
export function NameLink({ name, pack, src, className = "", children }: { name: string; pack?: string; src?: "xpress" | "mim"; className?: string; children: ReactNode }) {
  const href = useProductHref()(name, pack, src);
  const dl = useDetailLink();
  if (isPackagingName(name)) return <span className={className}>{children}</span>;
  return <Link className={className} to={href} state={dl.state} onClick={(e) => { stop(e); dl.onClick(e); }}>{children}</Link>;
}
