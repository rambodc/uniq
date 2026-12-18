// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkForNewBuild, installVersionCheck, isTyping, onRouteChange, resetRouteTracking, resetVersionCheckState, VERSION_RELOAD_KEY } from "./versionCheck";

const jsonResponse = (buildId: string) => ({ ok: true, json: async () => ({ buildId, builtAt: "x" }) }) as unknown as Response;
let clock = 1_000_000;
const now = () => clock;

beforeEach(() => { clock = 1_000_000; resetVersionCheckState(); resetRouteTracking(); sessionStorage.clear(); document.body.innerHTML = ""; });
afterEach(() => vi.restoreAllMocks());

it("same buildId: no reload", async () => {
  const reload = vi.fn(), fetchImpl = vi.fn(async () => jsonResponse("A"));
  expect(await checkForNewBuild("navigation", { buildId: "A", fetchImpl, reload, now })).toBe(false);
  expect(fetchImpl).toHaveBeenCalledWith(expect.stringMatching(/^\/version\.json\?t=\d+$/), { cache: "no-store" });
  expect(reload).not.toHaveBeenCalled();
});

it("new buildId on navigation: reloads once; loop guard blocks a second reload for the same remote build", async () => {
  const reload = vi.fn(), fetchImpl = vi.fn(async () => jsonResponse("B"));
  expect(await checkForNewBuild("navigation", { buildId: "A", fetchImpl, reload, now })).toBe(true);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(JSON.parse(sessionStorage.getItem(VERSION_RELOAD_KEY)!)).toEqual({ id: "B", at: clock });
  // Still on the old build (e.g. a cached copy): within a minute it must not reload again.
  clock += 40_000;
  expect(await checkForNewBuild("navigation", { buildId: "A", fetchImpl, reload, now })).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
  clock += 30_000; // guard expired after a minute
  expect(await checkForNewBuild("navigation", { buildId: "A", fetchImpl, reload, now })).toBe(true);
  expect(reload).toHaveBeenCalledTimes(2);
});

it("throttles requests on rapid navigation", async () => {
  const fetchImpl = vi.fn(async () => jsonResponse("A"));
  await checkForNewBuild("navigation", { buildId: "A", fetchImpl, reload: vi.fn(), now });
  clock += 5_000;
  await checkForNewBuild("navigation", { buildId: "A", fetchImpl, reload: vi.fn(), now });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("tab return while typing waits, then reloads on the next page change", async () => {
  const reload = vi.fn(), fetchImpl = vi.fn(async () => jsonResponse("B"));
  document.body.innerHTML = '<input type="text" id="f">';
  (document.getElementById("f") as HTMLInputElement).focus();
  expect(isTyping()).toBe(true);
  expect(await checkForNewBuild("return", { buildId: "A", fetchImpl, reload, now })).toBe(false);
  expect(reload).not.toHaveBeenCalled();
  (document.getElementById("f") as HTMLInputElement).blur();
  clock += 1_000; // throttled, but the known update is used without another request
  expect(await checkForNewBuild("navigation", { buildId: "A", fetchImpl, reload, now })).toBe(true);
  expect(reload).toHaveBeenCalledTimes(1);
});

it("tab return when idle reloads right away", async () => {
  const reload = vi.fn();
  expect(await checkForNewBuild("return", { buildId: "A", fetchImpl: async () => jsonResponse("B"), reload, now })).toBe(true);
});

it("route tracking ignores the first load and same-route changes", async () => {
  const reload = vi.fn(), fetchImpl = vi.fn(async () => jsonResponse("B"));
  const opts = { buildId: "A", fetchImpl, reload, now };
  expect(await onRouteChange("/dashboard", opts)).toBe(false);
  expect(await onRouteChange("/dashboard", opts)).toBe(false);
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(await onRouteChange("/wells", opts)).toBe(true);
});

it("dev mode is a no-op", async () => {
  const reload = vi.fn(), fetchImpl = vi.fn(async () => jsonResponse("B"));
  expect(await checkForNewBuild("navigation", { buildId: "dev", fetchImpl, reload, now })).toBe(false);
  installVersionCheck({ buildId: "dev" });
  document.dispatchEvent(new Event("visibilitychange"));
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});

it("a failed or missing version.json never reloads", async () => {
  const reload = vi.fn();
  expect(await checkForNewBuild("navigation", { buildId: "A", fetchImpl: async () => ({ ok: false }) as Response, reload, now })).toBe(false);
  clock += 60_000;
  expect(await checkForNewBuild("navigation", { buildId: "A", fetchImpl: async () => { throw new Error("offline"); }, reload, now })).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});
