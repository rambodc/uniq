import { blockWidth, type RecapBlock } from "./types";

/** US Letter at 96 CSS px per inch. */
export const PAGE_W = 816;
export const PAGE_H = 1056;
/** Visible desk gap between sheets on screen (removed in print). */
export const PAGE_GAP = 28;
/** Sheet padding: identical on screen and in print. */
export const PAD_TOP = 36;
export const PAD_X = 42;
/** Space reserved at the bottom of every sheet for the footer. */
export const FOOTER_RESERVE = 46;
/** Vertical gap between block rows (matches the old grid row gap). */
export const ROW_GAP = 12;

export const CONTENT_W = PAGE_W - PAD_X * 2;
export const CONTENT_BOTTOM = PAGE_H - FOOTER_RESERVE;

export type RecapRow =
  | { kind: "break"; id: string; blockIndex: number }
  | { kind: "row"; key: string; ids: string[]; half: boolean };

/**
 * Groups blocks into layout rows exactly like the old 2-column CSS grid:
 * full-width blocks take a whole row; consecutive half-width blocks pair up
 * (an unpaired half stays on the left). Manual page breaks are their own item.
 */
export function groupBlockRows(blocks: RecapBlock[]): RecapRow[] {
  const rows: RecapRow[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.type === "page_break") {
      rows.push({ kind: "break", id: b.id, blockIndex: i });
      i += 1;
      continue;
    }
    if (blockWidth(b) === "half") {
      const next = blocks[i + 1];
      if (next && next.type !== "page_break" && blockWidth(next) === "half") {
        rows.push({ kind: "row", key: b.id + "+" + next.id, ids: [b.id, next.id], half: true });
        i += 2;
      } else {
        rows.push({ kind: "row", key: b.id, ids: [b.id], half: true });
        i += 1;
      }
      continue;
    }
    rows.push({ kind: "row", key: b.id, ids: [b.id], half: false });
    i += 1;
  }
  return rows;
}

export interface PlacedRow {
  key: string;
  /** Offset from the top of the page's content area. */
  top: number;
  height: number;
  /** < 1 only for a single row taller than a whole page (scaled down to fit). */
  scale: number;
}

export interface PagePlan {
  rows: PlacedRow[];
  /** Manual page break block that starts this page (shown as a pill in the gap above it). */
  startedByBreak?: string;
}

export interface PaginationInput {
  rows: RecapRow[];
  /** Measured height of each content row, keyed by row key. Missing = 0. */
  heights: Record<string, number>;
  /** Height of the page-1 header including its bottom margin. */
  headerHeight: number;
  /** Extra height of the blank-state hint on page 1 (0 when not shown). */
  blankHeight?: number;
}

const EPS = 0.75;

export function pageCapacity(pageIndex: number, headerHeight: number): number {
  const top = PAD_TOP + (pageIndex === 0 ? headerHeight : 0);
  return Math.max(40, CONTENT_BOTTOM - top);
}

export function paginateRows({ rows, heights, headerHeight, blankHeight = 0 }: PaginationInput): PagePlan[] {
  const pages: PagePlan[] = [{ rows: [] }];
  let used = blankHeight > 0 ? blankHeight : 0;

  const cap = () => pageCapacity(pages.length - 1, headerHeight);

  for (const row of rows) {
    if (row.kind === "break") {
      pages.push({ rows: [], startedByBreak: row.id });
      used = 0;
      continue;
    }
    const h = Math.max(0, heights[row.key] ?? 0);
    let page = pages[pages.length - 1];
    let gap = page.rows.length || used > 0 ? ROW_GAP : 0;
    if (page.rows.length > 0 && used + gap + h > cap() + EPS) {
      pages.push({ rows: [] });
      used = 0;
      gap = 0;
      page = pages[pages.length - 1];
    }
    const capacity = cap();
    const scale = h > capacity + EPS ? capacity / h : 1;
    const placedH = h * scale;
    page.rows.push({ key: row.key, top: used + gap, height: h, scale });
    used += gap + placedH;
  }

  // Never leave a trailing blank sheet (e.g. a manual break as the very last block).
  while (pages.length > 1 && pages[pages.length - 1].rows.length === 0) pages.pop();
  return pages;
}
