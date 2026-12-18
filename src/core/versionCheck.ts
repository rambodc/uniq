/** After a deploy, a tab that is still running the previous build picks up the new one without anyone pressing refresh.
 *  Every production build writes /version.json (vite.config.ts buildVersionStamp) and bakes the same ID into the bundle
 *  as __APP_BUILD_ID__. This checks /version.json when the user moves to another page, or when the tab becomes visible again:
 *  - on a page change: if a newer build is live, load the new page as a full page load, so it arrives with the new files;
 *  - on tab return: reload right away only if nobody is typing in a field; otherwise wait for the next page change.
 *  A sessionStorage guard stops reloading for the same remote build more than once a minute, so a stale cached copy can
 *  never cause a reload loop. Does nothing in dev (vite dev). */
export const VERSION_RELOAD_KEY = "uniqenergy-version-reload";
export const CHECK_INTERVAL_MS = 30_000;
const GUARD_MS = 60_000;

type Reason = "navigation" | "return";
export type VersionCheckOptions = {
  buildId?: string;
  fetchImpl?: typeof fetch;
  reload?: () => void;
  now?: () => number;
};

const currentBuildId = () => (typeof __APP_BUILD_ID__ === "string" ? __APP_BUILD_ID__ : "dev");

let lastCheckAt = -Infinity;
let pending: string | null = null; // remote build ID known to be newer than this tab's build

export function resetVersionCheckState() { lastCheckAt = -Infinity; pending = null; }

export function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const type = ((el as HTMLInputElement).type || "text").toLowerCase();
  return !["button", "submit", "reset", "checkbox", "radio", "file", "range", "color", "image", "hidden"].includes(type);
}

function guardAllows(remoteId: string, now: number): boolean {
  try {
    const raw = sessionStorage.getItem(VERSION_RELOAD_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { id?: string; at?: number };
      if (saved.id === remoteId && typeof saved.at === "number" && now - saved.at < GUARD_MS) return false;
    }
    sessionStorage.setItem(VERSION_RELOAD_KEY, JSON.stringify({ id: remoteId, at: now }));
    return true;
  } catch { return false; } // no usable sessionStorage: never risk a loop
}

async function fetchRemoteBuildId(fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const res = await fetchImpl("/version.json?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { buildId?: unknown };
    return typeof data?.buildId === "string" && data.buildId ? data.buildId : null;
  } catch { return null; }
}

/** Checks for a new build (throttled) and reloads when it is safe to. Returns true if a reload was started. */
export async function checkForNewBuild(reason: Reason, opts: VersionCheckOptions = {}): Promise<boolean> {
  const buildId = opts.buildId ?? currentBuildId();
  if (!buildId || buildId === "dev") return false;
  const now = opts.now ?? Date.now;
  const reload = opts.reload ?? (() => window.location.reload());

  const act = (): boolean => {
    if (!pending) return false;
    if (reason === "return" && isTyping()) return false;
    if (!guardAllows(pending, now())) return false;
    reload();
    return true;
  };

  // A newer build was already seen earlier (e.g. while the user was typing): act on it without another request.
  if (pending && act()) return true;
  const t = now();
  if (t - lastCheckAt < CHECK_INTERVAL_MS) return false;
  lastCheckAt = t;
  const remote = await fetchRemoteBuildId(opts.fetchImpl ?? fetch);
  if (!remote) return false;
  pending = remote !== buildId ? remote : null;
  return act();
}

/** Call when the route changes. The first call (initial page load) only records the route. */
let lastRoute: string | null = null;
export function onRouteChange(route: string, opts: VersionCheckOptions = {}): Promise<boolean> {
  if (lastRoute === null) { lastRoute = route; return Promise.resolve(false); }
  if (route === lastRoute) return Promise.resolve(false);
  lastRoute = route;
  return checkForNewBuild("navigation", opts);
}
export function resetRouteTracking() { lastRoute = null; }

export function installVersionCheck(opts: VersionCheckOptions = {}) {
  if ((opts.buildId ?? currentBuildId()) === "dev") return;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void checkForNewBuild("return", opts); });
  window.addEventListener("pageshow", (event) => { if ((event as PageTransitionEvent).persisted) void checkForNewBuild("return", opts); });
}
