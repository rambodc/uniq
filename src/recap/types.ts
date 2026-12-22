export type WellInfoItem = { label: string; value: string };
export type KpiItem = { label: string; value: string; subtext?: string };
export type ChartSeries = { name: string; values: (number | null)[]; dashed?: boolean };

export type RecapBlock =
  | { id: string; type: "well_info"; heading: string; items: WellInfoItem[] }
  | { id: string; type: "text"; heading: string; html: string }
  | { id: string; type: "kpi_row"; heading: string; items: KpiItem[] }
  | { id: string; type: "table"; heading: string; columns: string[]; rows: string[][]; totalRow?: string[] }
  | {
      id: string;
      type: "chart";
      heading: string;
      chartType: "line" | "bar";
      xLabel?: string;
      yLabel?: string;
      labels: string[];
      series: ChartSeries[];
    }
  | { id: string; type: "image"; heading?: string; src: string; caption?: string; size: "small" | "medium" | "full" }
  | { id: string; type: "page_break" };

export type RecapFontFamily = "sans" | "serif" | "geometric" | "mono";
export type RecapFontSize = "small" | "normal" | "large";

export const RECAP_FONT_STACKS: Record<RecapFontFamily, string> = {
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif',
  serif: 'Georgia, "Times New Roman", Times, serif',
  geometric: 'Century Gothic, "Avenir Next", Avenir, "Trebuchet MS", sans-serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};
export const RECAP_FONT_SCALES: Record<RecapFontSize, number> = { small: 0.88, normal: 1, large: 1.15 };

export type RecapDocState = {
  fontFamily?: RecapFontFamily;
  fontSize?: RecapFontSize;
  title: string;
  reportTitle: string;
  wellName: string;
  subtitle: string;
  dateRange: string;
  blocks: RecapBlock[];
};

export type ToolTraceItem = { tool: string; summary: string };

export type RecapMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: string;
  attachments?: { name: string; mimeType: string }[];
  toolTrace?: ToolTraceItem[];
};

export type RecapDraft = {
  id: string;
  title: string;
  docState: RecapDocState;
  messages: RecapMessage[];
  memorySummary: string;
  pageCount: number;
  blockCount: number;
  createdAt: string;
  updatedAt: string;
};

export type PendingAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  text?: string;
  base64?: string;
};

export function createBlankDocState(): RecapDocState {
  return {
    title: "Untitled Recap",
    reportTitle: "",
    wellName: "",
    subtitle: "",
    dateRange: "",
    blocks: [],
  };
}

export function estimatePageCount(blocks: RecapBlock[]): number {
  if (!blocks.length) return 1;
  let pages = 1;
  let weight = 0;
  for (const b of blocks) {
    if (b.type === "page_break") {
      pages += 1;
      weight = 0;
      continue;
    }
    const w =
      b.type === "chart" ? 0.36
      : b.type === "table" ? Math.min(0.65, 0.14 + (b.rows?.length || 0) * 0.025)
      : b.type === "image" ? (b.size === "full" ? 0.45 : b.size === "medium" ? 0.3 : 0.2)
      : b.type === "well_info" ? 0.18
      : b.type === "kpi_row" ? 0.14
      : 0.16;
    if (weight + w > 1.0 && weight > 0) {
      pages += 1;
      weight = w;
    } else {
      weight += w;
    }
  }
  return Math.max(1, pages);
}

export function formatDateWithYear(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
