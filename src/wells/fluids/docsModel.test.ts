import { describe, expect, it } from "vitest";
import {
  buildDocGroups,
  docReportKey,
  docReportNumber,
  fileDisplayName,
  fileKind,
  mudDisplayInfo,
  ticketLabel,
  type DocRow,
} from "./docsModel";

describe("docsModel", () => {
  it("merges manual pdfs and auto-submitted pdfs into one Mud reports category using submitted_epoc", () => {
    const rows: DocRow[] = [
      // Auto-submitted has a UTC yymmddhhmm that looks later as a string ("2611142335"),
      // while manual save has MT yymmddhhmm ("2611141800") but a newer submitted_epoc.
      {
        source: "pdfsAutoReportSubmitted",
        key: "2026-11-14_23-35-00_rep14",
        name: "Report #14 (ReportSubmitted)",
        yymmddhhmm: "2611142335",
        submitted_epoc: 1794695700000,
      },
      {
        source: "pdfs",
        key: "2026-11-14_18-00-00_rep14",
        name: "Report #14 (Chris Wickenheiser)",
        yymmddhhmm: "2611141800",
        submitted_epoc: 1794700800000,
      },
      {
        source: "pdfs",
        key: "2026-11-14_16-00-00_rep14",
        name: "Report #14 (Kirk Scholpp)",
        yymmddhhmm: "2611141600",
        submitted_epoc: 1794693600000,
      },
      // Report #2 exists only as auto-submitted
      {
        source: "pdfsAutoReportSubmitted",
        key: "2026-10-26_09-00-00_rep2",
        name: "Report #2 (ReportSubmitted)",
        yymmddhhmm: "2610260900",
        submitted_epoc: 1793005200000,
      },
      {
        source: "tickets",
        key: "t1",
        name: "OnSiteInventoryTicket_Nathan Sharkey",
        submitted_epoc: 1794705000000,
      },
    ];

    const res = buildDocGroups(rows);
    expect(res.byCategory.mud).toHaveLength(2);
    expect(res.byCategory.mud[0].primary.key).toBe("2026-11-14_18-00-00_rep14");
    expect(res.byCategory.mud[0].earlier.map((r) => r.key)).toEqual([
      "2026-11-14_23-35-00_rep14",
      "2026-11-14_16-00-00_rep14",
    ]);
    expect(res.byCategory.mud[1].primary.key).toBe("2026-10-26_09-00-00_rep2");
    expect(res.byCategory.tickets).toHaveLength(1);
    expect(res.allLatest).toHaveLength(3);
    expect(res.hiddenInAll).toBe(2);
  });

  it("sorts numbered mud reports by report number descending (Spud below #1) even when an older report was re-saved later", () => {
    const rows: DocRow[] = [
      { source: "pdfs", key: "a_rep23", name: "Report #23 (Kirk)", submitted_epoc: 1794690000000 },
      { source: "pdfs", key: "a_rep8_resaved", name: "Report #8 (Chris)", submitted_epoc: 1797500000000 },
      { source: "pdfs", key: "a_rep8_orig", name: "Report #8 (Chris)", submitted_epoc: 1793200000000 },
      { source: "pdfs", key: "a_rep7", name: "Report #7 (Chris)", submitted_epoc: 1793100000000 },
      { source: "pdfs", key: "a_rep1", name: "Report #1 (Chris)", submitted_epoc: 1792900000000 },
      { source: "pdfs", key: "a_Spud", name: "Spud Report (Chris)", submitted_epoc: 1792800000000 },
      { source: "pdfsAutoReportSubmitted", key: "b_Spud", name: "Spud Report (ReportSubmitted)", submitted_epoc: 1792805000000 },
    ];

    const res = buildDocGroups(rows);
    expect(res.byCategory.mud.map((g) => g.primary.key)).toEqual([
      "a_rep23",
      "a_rep8_resaved",
      "a_rep7",
      "a_rep1",
      "b_Spud",
    ]);
    // Show all still sorts by report number descending first, then newest save within the same report
    expect(res.raw.map((r) => r.key)).toEqual([
      "a_rep23",
      "a_rep8_resaved",
      "a_rep8_orig",
      "a_rep7",
      "a_rep1",
      "b_Spud",
      "a_Spud",
    ]);
  });

  it("extracts report keys, report numbers, and clean mud display info", () => {
    expect(docReportKey({ source: "pdfs", key: "2026-10-25_rep14" })).toBe("rep:14");
    expect(docReportKey({ source: "pdfsAutoReportSubmitted", name: "Spud Report (ReportSubmitted)" })).toBe("spud");
    expect(docReportKey({ source: "tickets", name: "Report #1" })).toBeNull();
    expect(docReportNumber({ source: "pdfs", key: "x_rep14" })).toBe(14);
    expect(docReportNumber({ source: "pdfs", key: "x_Spud" })).toBe(0);

    expect(mudDisplayInfo({ source: "pdfs", name: "Report #14 (Chris Wickenheiser)" })).toEqual({
      title: "Report #14",
      author: "Chris Wickenheiser",
      origin: "Manual save",
    });
    expect(mudDisplayInfo({ source: "pdfsAutoReportSubmitted", name: "Report #14 (ReportSubmitted)" })).toEqual({
      title: "Report #14",
      author: "",
      origin: "Auto-submitted",
    });
  });

  it("classifies all 8 operational ticket types with clean human labels", () => {
    expect(ticketLabel({ name: "serviceTicket_Jane" })).toBe("Service Ticket");
    expect(ticketLabel({ name: "deliveryTicket_Cordell" })).toBe("Delivery Ticket");
    expect(ticketLabel({ name: "EnviromentalTicket_Cordell" })).toBe("Environmental Ticket");
    expect(ticketLabel({ name: "OnSiteInventoryTicket_Nathan" })).toBe("On-Site Inventory");
    expect(ticketLabel({ name: "returnedTicket_Alex" })).toBe("Returned Ticket");
    expect(ticketLabel({ name: "TransferTicket_Cordell" })).toBe("Transfer Ticket");
    expect(ticketLabel({ name: "wellDeliveriesTicket_Bob" })).toBe("Well Deliveries");
    expect(ticketLabel({ name: "mudServiceTicket_Sam" })).toBe("Mud Service Ticket");
  });

  it("distinguishes PDFs vs Photos vs Spreadsheets in Files & Photos and prefers fullFilePath", () => {
    expect(fileKind({ fullFilePath: "11-25-47-1W4 Stick Diagram_Final.pdf" })).toBe("PDF");
    expect(fileKind({ name: "upload_123", pdfUrl: "https://example.com/o/wells%2Fphoto.JPG?alt=media" })).toBe("Photo");
    expect(fileKind({ fullFilePath: "Volume_Tracker.xlsx" })).toBe("Spreadsheet");
    expect(fileDisplayName({ fullFilePath: "folder/Signed Ticket 13-27-65-25.pdf", key: "raw_key" })).toBe("Signed Ticket 13-27-65-25.pdf");
  });
});
