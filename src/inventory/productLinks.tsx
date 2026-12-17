import type { MouseEvent, ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { productHref, useCatalog } from "./catalog";

/** Links to the shared product page, opened in a NEW browser tab so the list keeps its place (Dec 16, 2026).
 *  The address uses productHref, the same product key the Xpress / MIM links and the picture picker use. */
export function useProductHref() {
  const cat = useCatalog();
  return (name: string, pack?: string, src?: "xpress" | "mim") => productHref(cat, name, pack, src);
}
const stop = (e: MouseEvent) => e.stopPropagation();

/** "Open product page ↗" button for the top right of an expanded product. */
export function OpenProductPage({ name, pack, src }: { name: string; pack?: string; src?: "xpress" | "mim" }) {
  const href = useProductHref()(name, pack, src);
  return <a className="pl-open" href={href} target="_blank" rel="noopener noreferrer" onClick={stop}>Open product page<ArrowUpRight size={15} aria-hidden="true" /><span className="pl-sr"> (opens in a new tab)</span></a>;
}

/** Wraps a product picture so tapping it opens the product page in a new tab. Sits above the row's expand overlay. */
export function PicLink({ name, pack, src, children, className = "" }: { name: string; pack?: string; src?: "xpress" | "mim"; children: ReactNode; className?: string }) {
  const href = useProductHref()(name, pack, src);
  return <a className={"ib-thumblink pl-pic " + className} href={href} target="_blank" rel="noopener noreferrer" onClick={stop} aria-label={"Open product page for " + name + " (new tab)"} title="Open product page">{children}</a>;
}
