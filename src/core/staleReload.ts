/** After a deploy, a page that is still running the previous build can fail to fetch a code chunk that no longer exists (the
 *  map page is lazy-loaded). Vite reports that as `vite:preloadError`. Reload once to pick up the new build; the sessionStorage
 *  stamp stops a reload loop when the new build fails too. The stamp expires after a minute so a later deploy can reload again. */
export const STALE_RELOAD_KEY = "uniqenergy-stale-reload";
const COOLDOWN_MS = 60_000;

export function reloadOnceForStaleBuild(now = Date.now(), reload: () => void = () => window.location.reload()): boolean {
  try {
    const last = Number(sessionStorage.getItem(STALE_RELOAD_KEY) || 0);
    if (last && now - last < COOLDOWN_MS) return false;
    sessionStorage.setItem(STALE_RELOAD_KEY, String(now));
  } catch { return false; } // no sessionStorage (private mode quirks): never risk a loop
  reload();
  return true;
}

export function installStaleBuildReload() {
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadOnceForStaleBuild()) event.preventDefault();
  });
}
