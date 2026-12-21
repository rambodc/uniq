import { describe, expect, it } from "vitest";
import { rigLabel, rigNumber, shortCompany } from "./rigLabel";

describe("rigLabel", () => {
  it("uses the core company name plus the rig number", () => {
    expect(rigLabel("Stampede Drilling", "3")).toBe("Stampede 3");
    expect(rigLabel("Stampede", 3)).toBe("Stampede 3");
    expect(rigLabel("Savanna Energy Services", "439")).toBe("Savanna 439");
    expect(rigLabel("Iron Hand Drilling", "5")).toBe("Iron Hand 5");
    expect(rigLabel("Concord Well Servicing", "102")).toBe("Concord 102");
    expect(rigLabel("Crossing Company", "2")).toBe("Crossing 2");
    expect(rigLabel("Precision Drilling Ltd.", "151")).toBe("Precision 151");
    expect(rigLabel("Star Valley", "7")).toBe("Star Valley 7");
  });
  it("does not repeat a company name or abbreviation already in the rig", () => {
    expect(rigLabel("Precision Drilling", "PD 151")).toBe("Precision 151");
    expect(rigLabel("Precision Drilling", "PD144")).toBe("Precision 144");
    expect(rigLabel("Precision Drilling", "Pd 149")).toBe("Precision 149");
    expect(rigLabel("Twilight Drilling", "Twilight 3")).toBe("Twilight 3");
    expect(rigLabel("Savanna Drilling", "Savanna 439")).toBe("Savanna 439");
    expect(rigLabel("Tempco Drilling", "Tempco #6")).toBe("Tempco 6");
    expect(rigLabel("Stampede Drilling", "Rig 3")).toBe("Stampede 3");
    expect(rigLabel("Kevin and Curtis", "PD 255")).toBe("Kevin and Curtis PD 255");
  });
  it("falls back cleanly", () => {
    expect(rigLabel("", "12")).toBe("12");
    expect(rigLabel("N/A", "1")).toBe("1");
    expect(rigLabel("Stampede Drilling", "")).toBe("Stampede");
    expect(rigLabel("CWC", "CWC")).toBe("CWC");
    expect(rigLabel("Vesta plant", "Inventory tracking.")).toBe("Vesta plant");
    expect(rigLabel("N/A", "")).toBe("");
    expect(shortCompany("NA")).toBe("");
    expect(rigNumber("Rig #4")).toBe("4");
  });
});
