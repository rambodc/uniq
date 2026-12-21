import { describe, expect, it } from "vitest";
import { buildReportLosses } from "./volumeModel";

describe("buildReportLosses", () => {
  it("sums per-report losses chronologically and maps cuttings -> shakers and shakersCentrifuge -> centrifuges", () => {
    const summary = buildReportLosses({
      r2: { info: { reportNumber: 2, date: "2026-11-02", md: 600 }, volumes: { downhole: 10, cuttings: 3.5, shakersCentrifuge: 5.5, totalLosses: 19 } },
      r1: { info: { reportNumber: 1, date: "2026-11-01", md: 400 }, volumes: { downhole: 4, cuttings: 1.5, shakersCentrifuge: 2.5, totalLosses: 8 } },
    });
    expect(summary.total).toBe(27);
    expect(summary.downhole).toBe(14);
    expect(summary.shakers).toBe(5);
    expect(summary.centrifuges).toBe(8);
    expect(summary.rows.map((r) => r.runningTotal)).toEqual([8, 27]);
    expect(summary.peak?.n).toBe(2);
    expect(summary.notes).toHaveLength(0);
  });

  it("flags untracked early intervals, 24h alternating shift rollups, and component mismatches", () => {
    const summary = buildReportLosses({
      r1: { info: { reportNumber: 1, date: "2026-10-24", md: 100 }, volumes: { totalLosses: 0 } },
      r2: { info: { reportNumber: 2, date: "2026-10-25", md: 350 }, volumes: { totalLosses: 0 } },
      r3: { info: { reportNumber: 3, date: "2026-10-26", md: 500 }, volumes: { downhole: 10, cuttings: 2, shakersCentrifuge: 3, totalLosses: 15 } },
      r4: { info: { reportNumber: 4, date: "2026-10-27", md: 620 }, volumes: { totalLosses: 0 } },
      r5: { info: { reportNumber: 5, date: "2026-10-28", md: 760 }, volumes: { downhole: 12, cuttings: 4, shakersCentrifuge: 4, totalLosses: 20 } },
      r6: { info: { reportNumber: 6, date: "2026-10-29", md: 900 }, volumes: { totalLosses: 0 } },
      r7: { info: { reportNumber: 7, date: "2026-10-30", md: 1050 }, volumes: { downhole: 15, cuttings: 3, shakersCentrifuge: 2, totalLosses: 25 } },
      r8: { info: { reportNumber: 8, date: "2026-10-31", md: 1200 }, volumes: { totalLosses: 0 } },
      r9: { info: { reportNumber: 9, date: "2026-11-01", md: 1350 }, volumes: { downhole: 8, cuttings: 2, shakersCentrifuge: 2, totalLosses: 12 } },
    });
    expect(summary.notes.some((n) => n.title === "Early interval not tracked")).toBe(true);
    expect(summary.notes.some((n) => n.title === "Likely 24-hour shift rollups")).toBe(true);
    expect(summary.notes.some((n) => n.title === "Breakdown doesn't match report total")).toBe(true);
  });
});
