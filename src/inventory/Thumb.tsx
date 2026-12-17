import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, FlaskConical, Layers, Package, Recycle, Ruler, ShoppingBag } from "lucide-react";
import { KIND_LABEL, type Pick } from "./packaging";
import { palletFor, useCatalog } from "./catalog";

/** A line icon for things that are not chemicals (ATP Test, Corrosion Ring, Drum Recycling …). */
function iconFor(name: string, size: number): ReactNode {
  const p = { size, strokeWidth: 1.5 };
  if (/recycl/i.test(name)) return <Recycle {...p} />;
  if (/shrink|stretch|wrap/i.test(name)) return <Layers {...p} />;
  if (/atp/i.test(name)) return <FlaskConical {...p} />;
  if (/corrosion|ring/i.test(name)) return <Ruler {...p} />;
  if (/sds|book/i.test(name)) return <BookOpen {...p} />;
  if (/bag|disperser/i.test(name)) return <ShoppingBag {...p} />;
  return <Package {...p} />;
}
export const packLabel = (pick: Pick, unit: string) => (pick.kind === "icon" ? unit || "Not a chemical" : KIND_LABEL[pick.kind] + (unit ? " · " + unit : ""));

/** The picture tile of a product: its pallet, or an icon. "sm" in table rows, "md" on phone cards, "lg" on the product page. */
export function Thumb({ pick, name, size = "sm" }: { pick: Pick; name: string; size?: "sm" | "md" | "lg" }) {
  if (pick.kind === "icon") {
    return <span className={"ib-thumb ib-thumb-" + size + " is-icon"} aria-hidden="true">{iconFor(name, size === "lg" ? 96 : size === "md" ? 30 : 26)}</span>;
  }
  return <span className={"ib-thumb ib-thumb-" + size}><SwapImg src={size === "lg" ? pick.src : pick.thumb} size={size} /></span>;
}

/** The picture itself. When the product's picture changes (a new colour saved), the old one cross-fades into the new one. */
function SwapImg({ src, size }: { src: string; size: "sm" | "md" | "lg" }) {
  const [cur, setCur] = useState(src);
  const [prev, setPrev] = useState<string | null>(null);
  const last = useRef(src);
  useEffect(() => {
    if (src === last.current) return;
    setPrev(last.current); last.current = src; setCur(src);
    const t = setTimeout(() => setPrev(null), 420);
    return () => clearTimeout(t);
  }, [src]);
  const px = size === "lg" ? 480 : 160;
  return <>
    {prev && <img className="ib-swap-out" src={prev} alt="" width={px} height={px} aria-hidden="true" />}
    <img key={cur} className={prev ? "ib-swap-in" : undefined} src={cur} alt="" width={px} height={px} loading={size === "lg" ? "eager" : "lazy"} decoding="async" />
  </>;
}

/** Thumb for a row that only has a name and a pack (Product Usage, On Rigs). */
export function RowThumb({ name, pack }: { name: string; pack: string }) {
  const cat = useCatalog();
  return <Thumb pick={palletFor(cat, name, pack)} name={name} />;
}
