import { describe, expect, it } from "vitest";
import {
  extractEmbedParams,
  isAllowedEmbedOrigin,
  isPartnerEmbedApp,
  PARTNER_EMBED_APPS,
  partnerAppToMiniApp,
  parseReturnUrl,
} from "./embedConfig";

describe("embedConfig", () => {
  it("maps enabled partner apps to internal mini-app IDs", () => {
    expect([...PARTNER_EMBED_APPS]).toEqual(["uniq-wells", "inventory"]);
    expect(isPartnerEmbedApp("uniq-wells")).toBe(true);
    expect(isPartnerEmbedApp("inventory")).toBe(true);
    expect(isPartnerEmbedApp("well-planner")).toBe(false);
    expect(partnerAppToMiniApp("uniq-wells")).toBe("wells");
    expect(partnerAppToMiniApp("inventory")).toBe("inventoryBot");
    expect(partnerAppToMiniApp("users")).toBeNull();
  });

  it("validates allowed origins and returnUrl strictly", () => {
    expect(isAllowedEmbedOrigin("https://uniqapp.web.app")).toBe(true);
    expect(isAllowedEmbedOrigin("https://uniqapp.firebaseapp.com")).toBe(true);
    expect(isAllowedEmbedOrigin("https://uniqenergy.com")).toBe(true);
    expect(isAllowedEmbedOrigin("http://localhost:5173")).toBe(true);
    expect(isAllowedEmbedOrigin("http://127.0.0.1:8080")).toBe(true);
    expect(isAllowedEmbedOrigin("https://attacker.com")).toBe(false);

    expect(parseReturnUrl("https://uniqapp.web.app/dashboard?tab=1")).toBe("https://uniqapp.web.app/dashboard?tab=1");
    expect(parseReturnUrl("https://attacker.com/phish")).toBeNull();
    expect(parseReturnUrl("javascript:alert(1)")).toBeNull();
  });

  it("extracts and strips token from hash and query parameters", () => {
    const fromHash = extractEmbedParams("?hideBack=1&returnUrl=https%3A%2F%2Funiqapp.web.app%2Fhome", "#token=abc.def");
    expect(fromHash.token).toBe("abc.def");
    expect(fromHash.hideBack).toBe(true);
    expect(fromHash.returnUrl).toBe("https://uniqapp.web.app/home");
    expect(fromHash.cleanedSearch).toBe("?hideBack=1&returnUrl=https%3A%2F%2Funiqapp.web.app%2Fhome");
    expect(fromHash.cleanedHash).toBe("");

    const fromQuery = extractEmbedParams("?token=xyz.123&hideBack=0", "");
    expect(fromQuery.token).toBe("xyz.123");
    expect(fromQuery.hideBack).toBe(false);
    expect(fromQuery.cleanedSearch).toBe("?hideBack=0");
    expect(fromQuery.cleanedHash).toBe("");
  });
});
