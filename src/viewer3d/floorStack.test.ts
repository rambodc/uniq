import { describe, expect, it } from "vitest";
import { FLOOR_STACK as F, MIN_FLOOR_GAP } from "./floorStack";
import { MODELS } from "./models";

describe("3D floor stack (no z-fighting between horizontal ground layers)", () => {
  it("orders every layer strictly top-down", () => {
    expect(F.rigMats.top).toBeGreaterThan(F.rigMats.bottom);
    expect(F.contactShadowY).toBeGreaterThan(F.leasePad.top);
    expect(F.leasePad.top).toBeGreaterThan(F.leasePad.bottom);
    expect(F.leasePad.bottom).toBeGreaterThan(F.satelliteMapY);
    expect(F.satelliteMapY).toBeGreaterThan(F.prairie.top);
    expect(F.prairie.top).toBeGreaterThan(F.prairie.bottom);
    expect(F.prairie.bottom).toBeGreaterThan(F.bedrockTop);
  });

  it("keeps generous gaps between neighbouring surfaces", () => {
    // upward-facing surfaces that can be visible at the same time
    expect(F.leasePad.top - F.prairie.top).toBeGreaterThanOrEqual(MIN_FLOOR_GAP); // Explore / Downhole
    expect(F.leasePad.top - F.satelliteMapY).toBeGreaterThanOrEqual(MIN_FLOOR_GAP); // Map well open
    expect(F.leasePad.bottom - F.satelliteMapY).toBeGreaterThanOrEqual(MIN_FLOOR_GAP); // pad underside vs map
    expect(F.prairie.bottom - F.bedrockTop).toBeGreaterThanOrEqual(MIN_FLOOR_GAP);
    expect(F.satelliteMapY - F.bedrockTop).toBeGreaterThanOrEqual(MIN_FLOOR_GAP);
  });

  it("never lets solid slabs overlap in Y", () => {
    expect(F.prairie.top).toBeLessThan(F.leasePad.bottom);
  });

  it("satellite ground covers the whole scaled prairie (+/-1800 m)", () => {
    expect(F.satelliteHalfSpan).toBeGreaterThanOrEqual(1800);
  });

  it("contact shadow height comes from the stack", () => {
    const rig = MODELS.find((m) => m.id === "rig")!;
    expect(rig.ground!.contact.y).toBe(F.contactShadowY);
  });
});
