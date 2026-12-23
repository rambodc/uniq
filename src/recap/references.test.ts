import { describe, expect, it } from "vitest";
import { addReference, blockLabel, cleanQuote, referenceChipText } from "./references";

describe("Recap references", () => {
  it("labels blocks by heading, caption, or type", () => {
    expect(blockLabel({ id: "a", type: "table", heading: "Mud Materials & Cost", columns: [], rows: [] })).toBe("Mud Materials & Cost");
    expect(blockLabel({ id: "b", type: "location_map", heading: "" } as never)).toBe("Location Map");
    expect(blockLabel({ id: "c", type: "image", src: "", caption: "Rig at night" })).toBe("Rig at night");
    expect(blockLabel({ id: "d", type: "page_break" })).toBe("Page Break");
  });

  it("cleans and caps quoted text", () => {
    expect(cleanQuote("  4,215 m\n  MD ")).toBe("4,215 m MD");
    expect(cleanQuote("x".repeat(500)).length).toBe(400);
  });

  it("deduplicates the exact same block/snippet", () => {
    const a = { blockId: "t1", blockType: "table", blockLabel: "Costs" };
    const q = { ...a, quotedText: "Barite" };
    let list = addReference([], a);
    list = addReference(list, { ...a });
    list = addReference(list, q);
    list = addReference(list, { ...q });
    expect(list).toHaveLength(2);
  });

  it("formats chip text", () => {
    expect(referenceChipText({ blockId: "a", blockType: "table", blockLabel: "Mud Materials & Cost" })).toBe("Block: Mud Materials & Cost");
    expect(referenceChipText({ blockId: "w", blockType: "well_info", blockLabel: "Well Info", quotedText: "4,215 m MD" })).toBe("\u201c4,215 m MD\u201d · Well Info");
  });
});
