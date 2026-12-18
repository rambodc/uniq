import { previewActive } from "../auth/preview";
// Loads Uniq Wells (wellsApp/main/index/*) that have GPS coordinates for the 3D Satellite Map tab.
// Never mixes AER data. Includes a clean Alberta well-pad fallback for unauthenticated local preview.
import { cachedIndex, loadIndex, type WellRow } from "../wells/data";

export interface MapWell {
  id: string;
  name: string;
  uwi: string;
  operator: string;
  field: string;
  province: string;
  status: string;
  lat: number;
  lon: number;
  /** Formatted with full 4-digit year whenever available. */
  dateLabel: string;
  td: number | null;
  fallback?: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Formats ISO or YYYY-MM-DD strings with the full 4-digit year (e.g. "Dec 12, 2026"). */
export function formatWellDate(raw: string | null | undefined): string {
  if (!raw) return "";
  const m = String(raw).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const mon = MONTHS[Number(m[2]) - 1];
    if (mon) return mon + " " + Number(m[3]) + ", " + m[1];
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return MONTHS[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear();
}

function toMapWell(row: WellRow): MapWell | null {
  if (typeof row.lat !== "number" || typeof row.lon !== "number") return null;
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return null;
  if (Math.abs(row.lat) < 1 || Math.abs(row.lon) < 1) return null;
  const rawDate = row.lastReport || row.spud || row.released || "";
  return {
    id: row.id,
    name: row.name || row.lsd || row.id,
    uwi: row.lsd || row.licence || "",
    operator: row.operator || "",
    field: row.field || row.formation || "",
    province: row.province || "AB",
    status: row.status || "",
    lat: row.lat,
    lon: row.lon,
    dateLabel: formatWellDate(rawDate),
    td: typeof row.td === "number" ? row.td : null,
  };
}

/** Curated Alberta oilfield pad coordinates used only when Firestore is unavailable (e.g. unauthenticated local preview). */
export const FALLBACK_WELLS: MapWell[] = [
  { id: "ab-fox-creek", name: "Fox Creek Kaybob 100/04-18-062-19W5", uwi: "100/04-18-062-19W5/00", operator: "Kaybob Duvernay", field: "Fox Creek", province: "AB", status: "Active", lat: 54.3652, lon: -116.8245, dateLabel: "Dec 14, 2026", td: 5820, fallback: true },
  { id: "ab-grande-prairie", name: "Elmworth Montney 102/11-24-069-09W6", uwi: "102/11-24-069-09W6/00", operator: "Montney West", field: "Grande Prairie", province: "AB", status: "Active", lat: 54.9918, lon: -119.2284, dateLabel: "Dec 10, 2026", td: 5410, fallback: true },
  { id: "ab-pembina", name: "Pembina Cardium 100/08-12-048-08W5", uwi: "100/08-12-048-08W5/00", operator: "Pembina Cardium", field: "Drayton Valley", province: "AB", status: "Completed", lat: 53.1324, lon: -115.0582, dateLabel: "Nov 28, 2026", td: 3480, fallback: true },
  { id: "ab-marten-hills", name: "Marten Hills Clearwater 100/06-29-075-25W4", uwi: "100/06-29-075-25W4/00", operator: "Clearwater North", field: "Marten Hills", province: "AB", status: "Active", lat: 55.5241, lon: -113.8421, dateLabel: "Dec 4, 2026", td: 2890, fallback: true },
];

function sortWells(list: MapWell[]) {
  return [...list].sort((a, b) => {
    const aa = a.status.toLowerCase().startsWith("active") ? 0 : 1;
    const bb = b.status.toLowerCase().startsWith("active") ? 0 : 1;
    if (aa !== bb) return aa - bb;
    return a.name.localeCompare(b.name);
  });
}

export async function loadMapWells(): Promise<{ wells: MapWell[]; usingFallback: boolean }> {
  if (previewActive()) return { wells: FALLBACK_WELLS, usingFallback: true };
  const cached = cachedIndex();
  if (cached?.rows?.length) {
    const mapped = sortWells(cached.rows.map(toMapWell).filter((w): w is MapWell => w !== null));
    if (mapped.length) return { wells: mapped, usingFallback: false };
  }
  try {
    const { rows } = await loadIndex();
    const mapped = sortWells(rows.map(toMapWell).filter((w): w is MapWell => w !== null));
    if (mapped.length) return { wells: mapped, usingFallback: false };
  } catch {
    // Unauthenticated / offline local preview: fall back cleanly to sample Alberta well pads.
  }
  return { wells: FALLBACK_WELLS, usingFallback: true };
}
