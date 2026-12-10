import { afterEach, expect, it, vi } from "vitest";
import { reloadOnceForStaleBuild, STALE_RELOAD_KEY } from "./staleReload";

afterEach(() => sessionStorage.clear());
it("reloads once, then not again within a minute", () => {
  const reload = vi.fn();
  expect(reloadOnceForStaleBuild(1_000_000, reload)).toBe(true);
  expect(reloadOnceForStaleBuild(1_010_000, reload)).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem(STALE_RELOAD_KEY)).toBe("1000000");
  expect(reloadOnceForStaleBuild(1_070_000, reload)).toBe(true);
});
