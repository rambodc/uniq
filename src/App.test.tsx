import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-router-dom", async (original) => ({ ...await original<typeof import("react-router-dom")>(), Navigate: ({ to }: { to: string }) => <span>{`Redirect to ${to}`}</span> }));

const session = vi.hoisted(() => ({
  user: null as { emailVerified: boolean } | null,
  loading: false,
  type: null as string | null,
  accessLoading: false,
  accessError: null as string | null,
  can: (id: string) => id.length < 0,
  logout: async () => {},
  profile: null,
  miniApps: [] as string[],
  refreshAccess: async () => {},
  isExternal: false,
  allowedPartnerApps: [] as string[],
}));
vi.mock("./auth/AuthContext", () => ({ AuthProvider: ({ children }: { children: ReactNode }) => children, useAuth: () => session }));
vi.mock("./public/PublicSite", () => ({ default: () => <span>Public site</span> }));
vi.mock("./auth/SignIn", () => ({ default: () => <span>Sign in</span> }));
vi.mock("./auth/Dashboard", () => ({ default: () => <span>Dashboard</span> }));
vi.mock("./contact/ContactInbox", () => ({ default: () => <span>Contact inbox</span> }));
vi.mock("./contact/ContactDetail", () => ({ default: () => <span>Contact message</span> }));
vi.mock("./users/UsersApp", () => ({ default: () => <span>User access</span> }));
vi.mock("./profile/ProfileApp", () => ({ default: () => <span>Profile</span> }));
vi.mock("./inventory/InventoryApp", () => ({ default: () => <span>Inventory Bot</span> }));
import App from "./App";

const render = (path: string) => renderToString(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);

beforeEach(() => {
  session.user = null;
  session.loading = false;
  session.type = null;
  session.accessLoading = false;
  session.accessError = null;
  session.can = () => false;
  session.isExternal = false;
  session.allowedPartnerApps = [];
});

describe("workspace routes", () => {
  it("waits for authentication", () => {
    session.loading = true;
    expect(render("/dashboard")).toContain("Opening your UniqEnergy workspace");
  });
  it("sends signed-out visitors to sign-in", () => {
    expect(render("/dashboard")).toContain("Redirect to /signin");
    expect(render("/contact-inbox")).toContain("Redirect to /signin");
    expect(render("/contact-inbox/abc")).toContain("Redirect to /signin");
    expect(render("/inventory-bot")).toContain("Redirect to /signin");
  });
  it("opens the dashboard and profile for an authorized account", () => {
    session.user = { emailVerified: true };
    session.type = "staff";
    session.can = (id) => id === "profile";
    expect(render("/dashboard")).toContain("Dashboard");
    expect(render("/profile")).toContain("Profile");
    expect(render("/users")).toContain("Redirect to /dashboard");
    expect(render("/inventory-bot")).toContain("Redirect to /dashboard");
  });
  it("opens contact and user access only when granted", () => {
    session.user = { emailVerified: true };
    session.type = "super_admin";
    session.can = () => true;
    expect(render("/contact-inbox")).toContain("Contact inbox");
    expect(render("/contact-inbox/abc")).toContain("Contact message");
    expect(render("/inventory-bot")).toContain("Inventory Bot");
    expect(render("/inventory-bot/tickets/xpress_WBFS-DT-1")).toContain("Inventory Bot");
    expect(render("/users")).toContain("User access");
  });
  it("locks external partner sessions strictly to their allowed mini app", () => {
    session.user = { emailVerified: false };
    session.isExternal = true;
    session.allowedPartnerApps = ["inventory"];
    session.can = (id) => id === "inventoryBot";
    expect(render("/inventory-bot")).toContain("Inventory Bot");
    expect(render("/dashboard")).toContain("Access restricted");
    expect(render("/users")).toContain("Access restricted");
    expect(render("/contact-inbox")).toContain("Access restricted");
  });
  it("keeps the public site on marketing routes", () => {
    expect(render("/")).toContain("Public site");
    expect(render("/contact-us")).toContain("Public site");
    expect(render("/apps/fluidlab")).toContain("Public site");
  });
});
