import { describe, expect, it } from "vitest";
import { buildDocGroups, docReportKey } from "./docsModel";

describe("docsModel", () => {
  it("groups multiple PDF revisions per report and hides redundant auto-reports in All Latest", () => {
    const res = buildDocGroups([
      { source: "pdfs", key: "2026-10-24_15-03-42_rep1", name: "Report #1 (Chris)", yymmddhhmm: "2610241503" },
      { source: "pdfs", key: "2026-10-25_02-54-57_rep1", name: "Report #1 (Chris)", yymmddhhmm: "2610250254" },
      { source: "pdfsAutoReportSubmitted", key: "2026-10-24_15-52-57_rep1", name: "Report #1 (ReportSubmitted)", yymmddhhmm: "2610241552" },
      { source: "pdfsAutoReportSubmitted", key: "2026-10-26_09-00-00_rep2", name: "Report #2 (ReportSubmitted)", yymmddhhmm: "2610260900" },
      { source: "tickets", key: "t1", name: "Delivery #1", yymmddhhmm: "2610251200" },
    ]);
    expect(docReportKey({ source: "pdfs", key: "2026-01-13_11-34-12_Spud", name: "Spud Report" })).toBe("spud");
    expect(res.bySource.pdfs).toHaveLength(1);
    expect(res.bySource.pdfs[0].primary.key).toBe("2026-10-25_02-54-57_rep1");
    expect(res.bySource.pdfs[0].earlier).toHaveLength(1);
    expect(res.bySource.pdfsAutoReportSubmitted).toHaveLength(2);
    // All Latest includes rep1 from pdfs, rep2 from auto (since no mud PDF for rep2), and ticket t1
    expect(res.allLatest).toHaveLength(3);
    expect(res.hiddenInAll).toBe(2);
  });
});
