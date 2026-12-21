export type DocRow = Record<string, string>;

export type DocGroup = {
  primary: DocRow;
  earlier: DocRow[];
  reportKey: string | null;
};

/** Extract a stable per-report key for mud reports and auto-submitted reports so revisions group together. */
export function docReportKey(row: DocRow): string | null {
  if (row.source !== "pdfs" && row.source !== "pdfsAutoReportSubmitted") return null;
  const key = String(row.key || "");
  const name = String(row.name || "");
  const repMatch = key.match(/_rep(\d+)\b/i) || name.match(/Report\s*#?(\d+)\b/i);
  if (repMatch) return `rep:${Number(repMatch[1])}`;
  if (/_Spud\b/i.test(key) || /\bSpud\s+Report\b/i.test(name)) return "spud";
  return null;
}

/** Deterministic newest-first timestamp key for sorting revisions. */
export function docSortKey(row: DocRow): string {
  if (row.yymmddhhmm) return String(row.yymmddhhmm);
  const y = row.year ? String(row.year).padStart(4, "0") : "";
  const mo = row.month ? String(row.month).padStart(2, "0") : "";
  const d = row.day ? String(row.day).padStart(2, "0") : "";
  const h = row.hour != null ? String(row.hour).padStart(2, "0") : "00";
  const mi = row.min != null ? String(row.min).padStart(2, "0") : "00";
  const base = y && mo && d ? `${y}-${mo}-${d} ${h}:${mi}` : String(row.date || "");
  return `${base}|${String(row.key || "")}`;
}

export type DeduplicatedDocs = {
  /** All raw rows sorted newest-first. */
  raw: DocRow[];
  /** Latest-per-report groups by source (for Mud reports, Auto reports, Tickets, Photos). */
  bySource: Record<string, DocGroup[]>;
  /** Default "All" view: latest Mud reports + Tickets + Photos + any Auto report whose report # has no Mud report. */
  allLatest: DocGroup[];
  /** Number of earlier saves + redundant auto-reports hidden in default "All" mode. */
  hiddenInAll: number;
};

export function buildDocGroups(rawRows: DocRow[]): DeduplicatedDocs {
  const raw = [...rawRows].sort((a, b) => docSortKey(b).localeCompare(docSortKey(a)));
  const bySource: Record<string, DocGroup[]> = {};

  for (const row of raw) {
    const src = row.source || "other";
    const list = (bySource[src] ||= []);
    const rk = docReportKey(row);
    if (rk) {
      const existing = list.find((g) => g.reportKey === rk);
      if (existing) {
        existing.earlier.push(row);
        continue;
      }
    }
    list.push({ primary: row, earlier: [], reportKey: rk });
  }

  const mudKeys = new Set((bySource.pdfs || []).map((g) => g.reportKey).filter((k): k is string => Boolean(k)));
  const allLatest: DocGroup[] = [];
  for (const [src, groups] of Object.entries(bySource)) {
    if (src === "pdfsAutoReportSubmitted") {
      for (const g of groups) {
        if (!g.reportKey || !mudKeys.has(g.reportKey)) allLatest.push(g);
      }
    } else {
      allLatest.push(...groups);
    }
  }
  allLatest.sort((a, b) => docSortKey(b.primary).localeCompare(docSortKey(a.primary)));

  return {
    raw,
    bySource,
    allLatest,
    hiddenInAll: Math.max(0, raw.length - allLatest.length),
  };
}
