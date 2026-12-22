import { describe, expect, it } from "vitest";
import { fromFirestoreSafe, toFirestoreSafe } from "./draftsStore";
import { createBlankDocState, estimatePageCount, formatDateWithYear, type RecapDocState } from "./types";

describe("recap helpers", () => {
  it("creates a blank doc state", () => {
    const blank = createBlankDocState();
    expect(blank.title).toBe("Untitled Recap");
    expect(blank.blocks).toEqual([]);
    expect(estimatePageCount(blank.blocks)).toBe(1);
  });

  it("counts explicit page breaks", () => {
    const count = estimatePageCount([
      { id: "1", type: "text", heading: "Intro", html: "<p>Hi</p>" },
      { id: "2", type: "page_break" },
      { id: "3", type: "text", heading: "Page 2", html: "<p>Next</p>" },
    ]);
    expect(count).toBe(2);
  });

  it("formats dates with the year", () => {
    expect(formatDateWithYear("2026-12-22T15:00:00Z")).toContain("2026");
  });
});

describe("recap draft Firestore serialization", () => {
  const docState: RecapDocState = {
    title: "Gift recap",
    reportTitle: "Post-Well Recap",
    wellName: "Summerland HZ Gift 14-26-79-12",
    subtitle: "",
    dateRange: "",
    fontFamily: "serif",
    fontSize: "large",
    blocks: [
      { id: "t1", type: "table", heading: "Costs", columns: ["Product", "Cost"], rows: [["Barite", "$325"], ["Gel", "$90"]], totalRow: ["Total", "$415"] },
      { id: "c1", type: "chart", heading: "Density", chartType: "line", labels: ["1", "2"], series: [{ name: "Density", values: [1100, null] }] },
    ],
  };

  function problems(value: unknown, insideArray = false, path = ""): string[] {
    if (value === undefined) return [path + " is undefined"];
    if (Array.isArray(value)) {
      if (insideArray) return [path + " is a nested array"];
      return value.flatMap((v, i) => problems(v, true, path + "[" + i + "]"));
    }
    if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => problems(v, false, path + "." + k));
    return [];
  }

  it("stores no nested arrays or undefined and restores table rows on read", () => {
    const messages = [{ id: "m1", role: "assistant" as const, content: "Done", at: "2026-12-22T00:00:00Z", toolTrace: undefined }];
    const stored = { docState: toFirestoreSafe(docState), messages: toFirestoreSafe(messages) };
    expect(problems(stored)).toEqual([]);
    const restored = fromFirestoreSafe(stored) as { docState: RecapDocState; messages: unknown[] };
    expect(restored.docState).toEqual(docState);
    const table = restored.docState.blocks[0];
    expect(table.type === "table" && table.rows).toEqual([["Barite", "$325"], ["Gel", "$90"]]);
  });
});
