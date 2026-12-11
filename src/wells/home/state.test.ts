import { describe, expect, it } from "vitest";
import { fromSearch, segOf, toSearch, DEFAULT_STATE } from "./state";

describe("wells map state in the URL", () => {
  it("round-trips tab, search, filters, picked well and camera exactly", () => {
    const s = { seg: "completed" as const, q: "charlk", op: "CNRL", ctr: "182", sel: "w1", pt: "reports", c: [-110.407463, 54.234995] as [number, number], z: 13.1796 };
    expect(fromSearch(toSearch(s))).toEqual(s);
  });
  it("sends old list links to the map with the closest tab", () => {
    expect(segOf("removed")).toBe("all");
    expect(fromSearch("view=list&seg=completed&prov=AB&sort=name")?.seg).toBe("completed");
    expect(fromSearch("seg=removed")?.seg).toBe("all");
    expect(fromSearch("view=list")).toBeNull();
    expect(fromSearch("")).toBeNull();
  });
  it("ignores a bad camera", () => {
    expect(fromSearch("c=abc&z=4")?.c).toBeNull();
    expect(fromSearch("c=-110,54&z=99")?.z).toBeNull();
    expect(toSearch(DEFAULT_STATE)).toBe("");
  });
});
