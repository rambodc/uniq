import { describe, expect, it } from "vitest";
import { createBlankDocState, estimatePageCount, formatDateWithYear } from "./types";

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
