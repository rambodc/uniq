import type { RecapBlock } from "./types";

/** A block or highlighted text the user pointed UniqBot at from the Recap document. */
export type RecapReference = {
  /** The containing block's id, or "header" for the document header. */
  blockId: string;
  blockType: string;
  blockLabel: string;
  /** Highlighted text (absent for whole-block references). Up to ~400 chars is sent to the backend. */
  quotedText?: string;
};

export const MAX_QUOTE_CHARS = 400;

const TYPE_LABELS: Record<string, string> = {
  well_info: "Well Info",
  text: "Text",
  kpi_row: "KPI Row",
  table: "Table",
  chart: "Chart",
  location_map: "Location Map",
  wellbore_3d: "3D Wellbore",
  wellbore_2d: "2D Wellbore",
  image: "Photo",
  page_break: "Page Break",
  header: "Document Header",
};

export function blockTypeLabel(type: string): string {
  return TYPE_LABELS[type] || type;
}

/** Human-readable label: the block heading (or caption) when it has one, else the type name. */
export function blockLabel(b: RecapBlock): string {
  if (b.type === "page_break") return "Page Break";
  const heading = "heading" in b && typeof b.heading === "string" ? b.heading.trim() : "";
  if (heading) return heading;
  if (b.type === "image" && b.caption?.trim()) return b.caption.trim();
  return blockTypeLabel(b.type);
}

export function cleanQuote(text: string, max = MAX_QUOTE_CHARS): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

export function sameReference(a: RecapReference, b: RecapReference): boolean {
  return a.blockId === b.blockId && (a.quotedText || "") === (b.quotedText || "");
}

/** Adds a reference unless the exact same block/snippet is already attached. */
export function addReference(list: RecapReference[], ref: RecapReference): RecapReference[] {
  return list.some((r) => sameReference(r, ref)) ? list : [...list, ref];
}

/** Short chip text, e.g. "Block: Mud Materials & Cost" or "“4,215 m MD” · Well Info". */
export function referenceChipText(ref: RecapReference, quoteMax = 40): string {
  if (ref.quotedText) {
    const q = ref.quotedText;
    const short = q.length > quoteMax ? q.slice(0, quoteMax - 1).trimEnd() + "…" : q;
    return "\u201c" + short + "\u201d · " + ref.blockLabel;
  }
  return "Block: " + ref.blockLabel;
}
