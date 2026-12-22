export type WellInfoItem = { label: string; value: string };
export type KpiItem = { label: string; value: string; subtext?: string };
export type ChartType = "line" | "bar" | "stacked_bar" | "combo" | "horizontal_bar";
export type ChartSeries = { name: string; values: (number | null)[]; dashed?: boolean; asLine?: boolean };

export type LocationMapWell = {
  name: string;
  uwi?: string;
  lat: number;
  lng: number;
  distanceKm?: number;
};

export type WellboreCasingString = {
  name: string;
  depthMd: number;
  depthTvd?: number;
  color?: string;
};

export type Wellbore3DPoint = { md: number; tvd: number; ns: number; ew: number };
export type Wellbore2DPoint = { tvd: number; dep: number };
export type Wellbore2DFormation = { name: string; tvd: number };

export type RecapBlock =
  | { id: string; type: "well_info"; heading: string; items: WellInfoItem[] }
  | { id: string; type: "text"; heading: string; html: string }
  | { id: string; type: "kpi_row"; heading: string; items: KpiItem[] }
  | { id: string; type: "table"; heading: string; columns: string[]; rows: string[][]; totalRow?: string[] }
  | {
      id: string;
      type: "chart";
      heading: string;
      chartType: ChartType;
      xLabel?: string;
      yLabel?: string;
      y2Label?: string;
      labels: string[];
      series: ChartSeries[];
    }
  | {
      id: string;
      type: "location_map";
      heading: string;
      centerLat: number;
      centerLng: number;
      zoom: number;
      mapStyle: "terrain" | "satellite";
      targetWell?: LocationMapWell;
      offsetWells: LocationMapWell[];
      caption?: string;
    }
  | {
      id: string;
      type: "wellbore_3d";
      heading: string;
      wellName: string;
      mdTotal: number;
      tvdTotal: number;
      kopMd?: number;
      casingStrings: WellboreCasingString[];
      trajectory?: Wellbore3DPoint[];
      caption?: string;
    }
  | {
      id: string;
      type: "wellbore_2d";
      heading: string;
      wellName: string;
      mdTotal: number;
      tvdTotal: number;
      kopMd?: number;
      horizontalDeparture?: number;
      casingStrings: WellboreCasingString[];
      formations?: Wellbore2DFormation[];
      trajectory?: Wellbore2DPoint[];
      caption?: string;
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
  queued?: boolean;
  attachments?: { name: string; mimeType: string; size?: number; pageCount?: number }[];
  toolTrace?: ToolTraceItem[];
};

export type RecapDocType = "recap";

export type RecapTemplateExample = {
  id: string;
  name: string;
  storagePath: string;
  sizeBytes?: number;
  pageCount: number;
  extractedText: string;
  uploadedAt: string;
};

export type RecapTemplate = {
  id: string;
  docType: RecapDocType;
  name: string;
  description: string;
  instructions: string;
  examples: RecapTemplateExample[];
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

export type RecapDraft = {
  id: string;
  title: string;
  templateId?: string;
  templateName?: string;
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
  pageImages?: string[];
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
      : b.type === "location_map" ? 0.38
      : b.type === "wellbore_3d" || b.type === "wellbore_2d" ? 0.34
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

export function formatDateTimeWithYear(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    + " · "
    + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
