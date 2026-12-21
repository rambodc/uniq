export type DocRow = Record<string, string | number | boolean | null | undefined>;

export type DocCategory = "mud" | "tickets" | "files";

export type DocGroup = {
  primary: DocRow;
  earlier: DocRow[];
  reportKey: string | null;
  category: DocCategory;
};

const str = (v: unknown) => (v == null ? "" : String(v).trim());

/** Map a raw Firestore document source into one of the 3 clean user-facing categories. */
export function docCategoryOf(row: DocRow): DocCategory {
  const src = str(row.source);
  if (src === "pdfs" || src === "pdfsAutoReportSubmitted") return "mud";
  if (src === "tickets") return "tickets";
  return "files";
}

/** Extract a stable per-report key for mud reports (both manual and auto-submitted) so revisions merge together. */
export function docReportKey(row: DocRow): string | null {
  if (docCategoryOf(row) !== "mud") return null;
  const key = str(row.key);
  const name = str(row.name);
  const repMatch = key.match(/_rep(\d+)\b/i) || name.match(/Report\s*#?(\d+)\b/i);
  if (repMatch) return `rep:${Number(repMatch[1])}`;
  if (/_Spud\b/i.test(key) || /\bSpud\s+Report\b/i.test(name)) return "spud";
  return null;
}

/** Report number for a numbered report PDF (Spud report = 0); null for non-report files or unnumbered report files. */
export function docReportNumber(row: DocRow): number | null {
  const rk = docReportKey(row);
  if (!rk) return null;
  if (rk === "spud") return 0;
  const m = rk.match(/^rep:(\d+)$/);
  return m ? Number(m[1]) : null;
}

/** True Unix epoch ms from submitted_epoc (preferred over yymmddhhmm because pdfs use MT while auto-reports use UTC). */
export function docEpochMs(row: DocRow): number | null {
  const raw = row.submitted_epoc;
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 1_000_000_000_000) return n;
  if (n > 1_000_000_000) return n * 1000;
  return null;
}

/** Deterministic fallback timestamp key when submitted_epoc is missing. */
export function docSortKey(row: DocRow): string {
  if (row.yymmddhhmm) return String(row.yymmddhhmm);
  const y = row.year ? String(row.year).padStart(4, "0") : "";
  const mo = row.month ? String(row.month).padStart(2, "0") : "";
  const d = row.day ? String(row.day).padStart(2, "0") : "";
  const h = row.hour != null ? String(row.hour).padStart(2, "0") : "00";
  const mi = row.min != null ? String(row.min).padStart(2, "0") : "00";
  const base = y && mo && d ? `${y}-${mo}-${d} ${h}:${mi}` : str(row.date);
  return `${base}|${str(row.key)}`;
}

/** Sort newest-saved first, always preferring submitted_epoc (Unix ms) over local-string yymmddhhmm. */
export function compareDocsByNewest(a: DocRow, b: DocRow): number {
  const ea = docEpochMs(a);
  const eb = docEpochMs(b);
  if (ea != null && eb != null && ea !== eb) return eb - ea;
  return docSortKey(b).localeCompare(docSortKey(a));
}

/**
 * Display order: numbered mud reports (and the Spud report) first, highest report number at the top
 * and Spud (report 0) below #1, newest save first within the same report number.
 * Tickets and Files & Photos follow, newest first.
 */
export function compareDocsDisplay(a: DocRow, b: DocRow): number {
  const na = docReportNumber(a);
  const nb = docReportNumber(b);
  if (na != null && nb != null) return nb - na || compareDocsByNewest(a, b);
  if (na != null) return -1;
  if (nb != null) return 1;
  return compareDocsByNewest(a, b);
}

/** Clean origin label for mud report PDFs. */
export function mudSaveOrigin(row: DocRow): "Auto-submitted" | "Manual save" {
  return str(row.source) === "pdfsAutoReportSubmitted" ? "Auto-submitted" : "Manual save";
}

/** Clean title, author and origin for a mud report row. */
export function mudDisplayInfo(row: DocRow): { title: string; author: string; origin: "Auto-submitted" | "Manual save" } {
  const origin = mudSaveOrigin(row);
  const rawName = str(row.name) || str(row.key) || "Mud report";
  const paren = rawName.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (paren) {
    const title = paren[1].trim() || rawName;
    const inside = paren[2].trim();
    const author = /report\s*submitted|cloud\s*app/i.test(inside) ? "" : inside;
    return { title, author, origin };
  }
  return { title: rawName, author: "", origin };
}

/** Clean human label for all 8 operational ticket types. */
export function ticketLabel(row: DocRow): string {
  const hay = `${str(row.type)} ${str(row.ticketType)} ${str(row.name)} ${str(row.key)}`.toLowerCase().replace(/[\s_-]+/g, "");
  if (hay.includes("onsiteinventory")) return "On-Site Inventory";
  if (hay.includes("welldeliver")) return "Well Deliveries";
  if (hay.includes("mudservice")) return "Mud Service Ticket";
  if (hay.includes("delivery")) return "Delivery Ticket";
  if (hay.includes("enviro")) return "Environmental Ticket";
  if (hay.includes("return")) return "Returned Ticket";
  if (hay.includes("transfer")) return "Transfer Ticket";
  if (hay.includes("service")) return "Service Ticket";
  return "Ticket";
}

/** Clean title and subtitle for a ticket row (e.g. "OnSiteInventoryTicket_Nathan Sharkey"). */
export function ticketDisplayInfo(row: DocRow): { title: string; subtitle: string; badge: string } {
  const badge = ticketLabel(row);
  const rawName = str(row.name) || str(row.key);
  const stripped = rawName
    .replace(/^(?:on[\s_-]*site[\s_-]*inventory|well[\s_-]*deliver(?:y|ies)|mud[\s_-]*service|delivery|enviro(?:n)?mental|returned?|transfer|service)[\s_-]*ticket[\s_-]*/i, "")
    .replace(/^ticket[\s_-]*/i, "")
    .trim();
  if (stripped && stripped.toLowerCase() !== badge.toLowerCase()) {
    return { title: `${badge} · ${stripped}`, subtitle: stripped, badge };
  }
  return { title: badge, subtitle: "", badge };
}

export type UploadedFileKind = "PDF" | "Photo" | "Spreadsheet" | "File";

/** Distinguish PDFs vs Photos vs Spreadsheets cleanly inside Files & Photos (wellphotos). */
export function fileKind(row: DocRow): UploadedFileKind {
  const candidates = [str(row.fullFilePath), str(row.fileName), str(row.name), str(row.pdfUrl), str(row.url)];
  for (const raw of candidates) {
    if (!raw) continue;
    let decoded = raw;
    try { decoded = decodeURIComponent(raw); } catch { /* keep raw */ }
    const clean = decoded.split(/[?#]/)[0].toLowerCase();
    if (/\.pdf$/.test(clean)) return "PDF";
    if (/\.(xlsx?|csv)$/.test(clean)) return "Spreadsheet";
    if (/\.(jpe?g|png|webp|heic|heif|gif)$/.test(clean)) return "Photo";
  }
  return "File";
}

/** Prefer the real uploaded filename (fullFilePath / fileName) over raw upload keys. */
export function fileDisplayName(row: DocRow): string {
  const raw = str(row.fullFilePath) || str(row.fileName) || str(row.name) || str(row.key) || "Uploaded file";
  const last = raw.split("/").filter(Boolean).pop();
  return last || raw;
}

export type DeduplicatedDocs = {
  /** All raw rows in display order: numbered reports by report number descending (newest save first within a report), then other files newest first. */
  raw: DocRow[];
  /** Latest-per-report groups by clean category ("mud", "tickets", "files"), in display order. */
  byCategory: Record<DocCategory, DocGroup[]>;
  /** Default "All" view: merged latest mud reports + tickets + files & photos, in display order. */
  allLatest: DocGroup[];
  /** Number of earlier saves hidden in default "All" mode. */
  hiddenInAll: number;
};

export function buildDocGroups(rawRows: DocRow[]): DeduplicatedDocs {
  // Group from newest-saved first (using submitted_epoc when present) so each report's primary row
  // is its true latest saved revision across both manual and auto-submitted saves.
  const byTime = [...rawRows].sort(compareDocsByNewest);
  const byCategory: Record<DocCategory, DocGroup[]> = { mud: [], tickets: [], files: [] };

  for (const row of byTime) {
    const category = docCategoryOf(row);
    const list = byCategory[category];
    const rk = docReportKey(row);
    if (rk) {
      const existing = list.find((g) => g.reportKey === rk);
      if (existing) {
        existing.earlier.push(row);
        continue;
      }
    }
    list.push({ primary: row, earlier: [], reportKey: rk, category });
  }

  byCategory.mud.sort((a, b) => compareDocsDisplay(a.primary, b.primary));
  byCategory.tickets.sort((a, b) => compareDocsByNewest(a.primary, b.primary));
  byCategory.files.sort((a, b) => compareDocsByNewest(a.primary, b.primary));

  const allLatest: DocGroup[] = [...byCategory.mud, ...byCategory.tickets, ...byCategory.files].sort((a, b) =>
    compareDocsDisplay(a.primary, b.primary)
  );
  const raw = [...rawRows].sort(compareDocsDisplay);

  return {
    raw,
    byCategory,
    allLatest,
    hiddenInAll: Math.max(0, rawRows.length - allLatest.length),
  };
}
