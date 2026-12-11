import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import type { UserRecord } from "../core/api";
import { UserRow } from "./UserRows";
import AppAccessList from "./AppAccessList";
import { cleanInput, inviteBadge, lastSeen, matchesSearch, validateUser } from "./userHelpers";
import { dayLabel, whenFull } from "./activity";

const user = (over: Partial<UserRecord> = {}): UserRecord => ({ uid: "ann", firstName: "Ann", lastName: "Nguyen", photo: null, email: "ann@uniqenergy.com", type: "staff", miniApps: ["contact", "inventoryBot", "wells", "uniqGroupLogo"], disabled: false, createdAt: null, updatedAt: null, createdBy: "x", invite: null, lastSignInAt: null, you: false, ...over });
const html = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);

describe("User Access", () => {
  it("list rows show only photo, name, email and type, and open the person's page", () => {
    const out = html(<UserRow user={user()} />);
    expect(out).toContain("Ann Nguyen");
    expect(out).toContain("ann@uniqenergy.com");
    expect(out).toContain("Staff");
    expect(out).toContain('href="/users/ann"');
    expect(out).not.toContain("Contact Form");
    expect(html(<UserRow user={user({ type: "super_admin" })} />)).toContain("Super admin");
  });
  it("mini app rows: a switch each, photo check options only for Wells", () => {
    const out = html(<AppAccessList admin={false} value={{ apps: ["wells", "contact"], checks: { wells: "15m" } as never, pricing: false }} onChange={() => {}} />);
    expect(out).toContain("How often should photo check run?");
    expect(out).toContain("No extra options");
    expect(out).toContain('aria-checked="true"');
    expect(out.match(/role="switch"/g)?.length).toBeGreaterThan(3);
  });
  it("labels invite problems and searches", () => {
    expect(inviteBadge(user({ invite: { status: "bounced" } as UserRecord["invite"] }))).toEqual({ label: "Invite bounced", tone: "danger" });
    expect(inviteBadge(user({ invite: { status: "delivered" } as UserRecord["invite"] }))).toEqual({ label: "Invite delivered", tone: "ok" });
    expect(matchesSearch(user(), "inventory ann")).toBe(true);
    expect(matchesSearch(user(), "zed")).toBe(false);
  });
  it("validates and cleans the form", () => {
    expect(validateUser({ firstName: " ", lastName: "A", email: "nope", type: "staff", miniApps: [] })).toEqual({ firstName: "Enter a first name.", email: "Enter a valid email address." });
    expect(cleanInput({ firstName: " Ann ", lastName: "N", email: " Ann@X.ca ", type: "super_admin", miniApps: ["wells"] })).toEqual({ firstName: "Ann", lastName: "N", email: "ann@x.ca", type: "super_admin", miniApps: [] });
    expect(lastSeen(null)).toBe("Never signed in");
    expect(lastSeen("2026-11-20T12:00:00.000Z", Date.parse("2026-11-24T12:00:00.000Z"))).toBe("Signed in 4 days ago");
  });
  it("log dates always carry the year", () => {
    expect(whenFull("2026-03-19T18:00:00.000Z")).toContain("2026");
    expect(dayLabel("2026-03-19T18:00:00.000Z", Date.parse("2026-12-11T12:00:00.000Z"))).toContain("2026");
  });
  it("uses no browser popups", () => {
    for (const file of ["UsersApp.tsx", "UserRows.tsx", "UserPage.tsx", "UserForm.tsx", "Requests.tsx"]) expect(readFileSync(new URL(file, import.meta.url), "utf8")).not.toMatch(/window\.(confirm|alert)|\balert\(/);
  });
});
