import type { DocMap } from "../data";

export type VolumeFlagKind = "negative" | "mismatch" | "zero_drilling";
export type VolumeFlag = { kind: VolumeFlagKind; label: string; detail: string };
export type VolumeNote = { tone: "warn" | "info"; title: string; detail: string };

export type ReportLossRow = {
  id: string;
  n: number | null;
  date: string;
  md: number | null;
  deltaMd: number | null;
  section: string;
  downhole: number;
  shakers: number;
  centrifuges: number;
  other: number;
  total: number;
  runningTotal: number;
  flags: VolumeFlag[];
};

export type ReportLossesSummary = {
  rows: ReportLossRow[];
  total: number;
  downhole: number;
  shakers: number;
  centrifuges: number;
  other: number;
  hasOther: boolean;
  peak: { n: number | null; date: string; total: number } | null;
  notes: VolumeNote[];
  flaggedCount: number;
};

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

function isoDay(v: unknown): string {
  const s = String(v || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Sums per-report losses chronologically across all daily reports on a well.
 * Verified across 2026 wells with volumeTracking sheets:
 *   volumes.downhole          -> Downhole / formation losses
 *   volumes.cuttings          -> Shakers (matches sl_ShakerLosses)
 *   volumes.shakersCentrifuge -> Centrifuges (matches sl_CentrifugeLosses)
 *   volumes.holeEnlargement + volumes.other -> Other / washout
 */
export function buildReportLosses(reports: DocMap): ReportLossesSummary {
  const entries = Object.entries(reports || {}).map(([id, raw]) => {
    const rep = obj(raw);
    const info = obj(rep.info);
    const drillInfo = obj(obj(rep.drilling).drillinginfo);
    const vol = obj(rep.volumes);
    const n = num(rep.reportNumber ?? info.reportNumber);
    const date = isoDay(rep.reportDay || rep.date || info.date);
    const rawMd = num(drillInfo.depthMD ?? info.depthMD ?? info.md ?? info.depth ?? info.currentDepth);
    const md = rawMd != null && rawMd > 0 ? rawMd : null;
    const section = String(rep.holeSectionType || info.holeSection || info.section || "").trim();
    const downhole = num(vol.downhole) ?? 0;
    const shakers = num(vol.cuttings) ?? 0;
    const centrifuges = num(vol.shakersCentrifuge) ?? 0;
    const other = (num(vol.holeEnlargement) ?? 0) + (num(vol.other) ?? 0);
    const rawTotal = num(vol.totalLosses);
    const componentSum = downhole + shakers + centrifuges + other;
    const total = rawTotal != null ? rawTotal : componentSum;
    return { id, n, date, md, section, downhole, shakers, centrifuges, other, total, rawTotal, componentSum };
  });

  entries.sort((a, b) => {
    if (a.n != null && b.n != null && a.n !== b.n) return a.n - b.n;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.id.localeCompare(b.id);
  });

  let running = 0;
  let prevMd: number | null = null;
  let totDownhole = 0;
  let totShakers = 0;
  let totCentrifuges = 0;
  let totOther = 0;
  let peak: { n: number | null; date: string; total: number } | null = null;

  const rows: ReportLossRow[] = entries.map((e) => {
    const deltaMd = e.md != null && prevMd != null ? round1(e.md - prevMd) : null;
    if (e.md != null) prevMd = e.md;
    running = round2(running + e.total);
    totDownhole = round2(totDownhole + e.downhole);
    totShakers = round2(totShakers + e.shakers);
    totCentrifuges = round2(totCentrifuges + e.centrifuges);
    totOther = round2(totOther + e.other);
    if (e.total > 0 && (!peak || e.total > peak.total)) peak = { n: e.n, date: e.date, total: round2(e.total) };

    const flags: VolumeFlag[] = [];
    if (e.total < 0 || e.downhole < 0 || e.shakers < 0 || e.centrifuges < 0 || e.other < 0) {
      flags.push({ kind: "negative", label: "Negative", detail: "One or more loss fields are negative." });
    }
    if (e.rawTotal != null && (e.rawTotal > 0 || e.componentSum > 0) && Math.abs(e.componentSum - e.rawTotal) > 0.5) {
      flags.push({
        kind: "mismatch",
        label: "Sum ≠ total",
        detail: `Components sum to ${round1(e.componentSum)} m³ vs ${round1(e.rawTotal)} m³ reported total.`,
      });
    }
    if (e.total === 0 && deltaMd != null && deltaMd >= 20) {
      flags.push({
        kind: "zero_drilling",
        label: `0 loss · +${Math.round(deltaMd)} m`,
        detail: `Drilled ${round1(deltaMd)} m with 0 m³ losses logged.`,
      });
    }
    return {
      id: e.id,
      n: e.n,
      date: e.date,
      md: e.md,
      deltaMd,
      section: e.section,
      downhole: round2(e.downhole),
      shakers: round2(e.shakers),
      centrifuges: round2(e.centrifuges),
      other: round2(e.other),
      total: round2(e.total),
      runningTotal: running,
      flags,
    };
  });

  const notes: VolumeNote[] = [];
  const firstPosIdx = rows.findIndex((r) => r.total > 0);
  if (firstPosIdx >= 2) {
    const startMd = rows[0]?.md ?? 0;
    const endEarlyMd = rows[firstPosIdx - 1]?.md ?? 0;
    if (endEarlyMd - startMd >= 50) {
      const firstLabel = rows[0]?.n != null ? `#${rows[0].n}` : "first report";
      const lastEarlyLabel = rows[firstPosIdx - 1]?.n != null ? `#${rows[firstPosIdx - 1].n}` : `report ${firstPosIdx}`;
      const startTrackLabel = rows[firstPosIdx]?.n != null ? `#${rows[firstPosIdx].n}` : `report ${firstPosIdx + 1}`;
      notes.push({
        tone: "warn",
        title: "Early interval not tracked",
        detail: `Reports ${firstLabel}–${lastEarlyLabel} drilled to ${Math.round(endEarlyMd).toLocaleString()} m with 0 m³ logged before loss tracking started on ${startTrackLabel}.`,
      });
    }
  }

  const trackedSlice = firstPosIdx >= 0 ? rows.slice(firstPosIdx) : rows;
  const zeroAfterStart = trackedSlice
    .map((r, idx) => ({ r, idx }))
    .filter(({ r }) => r.flags.some((f) => f.kind === "zero_drilling"));
  if (zeroAfterStart.length >= 3) {
    const followedByPos = zeroAfterStart.filter(({ idx }) => {
      const next = trackedSlice[idx + 1];
      return next != null && next.total > 0;
    }).length;
    if (followedByPos >= Math.ceil(zeroAfterStart.length * 0.6)) {
      notes.push({
        tone: "info",
        title: "Likely 24-hour shift rollups",
        detail: `${zeroAfterStart.length} reports logged 0 m³ while drilling and alternate with positive-loss reports — one shift is likely rolling full 24-hour losses into the next report.`,
      });
    } else {
      notes.push({
        tone: "warn",
        title: "Drilling reports with 0 m³ logged",
        detail: `${zeroAfterStart.length} reports drilled 20+ m of new hole with 0 m³ losses recorded.`,
      });
    }
  } else if (zeroAfterStart.length > 0 && firstPosIdx >= 0) {
    const nums = zeroAfterStart.map(({ r }) => (r.n != null ? `#${r.n}` : r.date)).join(", ");
    notes.push({
      tone: "warn",
      title: "Zero-loss drilling report" + (zeroAfterStart.length > 1 ? "s" : ""),
      detail: `${nums} drilled 20+ m with 0 m³ losses logged.`,
    });
  }

  const mismatches = rows.filter((r) => r.flags.some((f) => f.kind === "mismatch"));
  if (mismatches.length > 0) {
    const nums = mismatches.slice(0, 5).map((r) => (r.n != null ? `#${r.n}` : r.date)).join(", ");
    notes.push({
      tone: "warn",
      title: "Breakdown doesn't match report total",
      detail: `On ${mismatches.length} report${mismatches.length > 1 ? "s" : ""} (${nums}${mismatches.length > 5 ? "…" : ""}), downhole + shakers + centrifuges does not equal totalLosses.`,
    });
  }

  const negatives = rows.filter((r) => r.flags.some((f) => f.kind === "negative"));
  if (negatives.length > 0) {
    notes.push({
      tone: "warn",
      title: "Negative loss entries",
      detail: `${negatives.length} report${negatives.length > 1 ? "s" : ""} contain negative loss values.`,
    });
  }

  return {
    rows,
    total: running,
    downhole: totDownhole,
    shakers: totShakers,
    centrifuges: totCentrifuges,
    other: totOther,
    hasOther: totOther !== 0 || rows.some((r) => r.other !== 0),
    peak,
    notes,
    flaggedCount: rows.filter((r) => r.flags.length > 0).length,
  };
}
