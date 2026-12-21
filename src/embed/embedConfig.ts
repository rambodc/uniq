import type { MiniAppId } from "../auth/miniApps";

/**
 * Central allowlist of mini apps enabled for external partner embeds.
 * Keep in sync with functions/partner-embed.js (PARTNER_EMBED_APPS).
 */
export const PARTNER_EMBED_APPS = ["uniq-wells", "inventory"] as const;
export type PartnerEmbedAppId = (typeof PARTNER_EMBED_APPS)[number];

export const PARTNER_EMBED_META: Record<PartnerEmbedAppId, { miniAppId: MiniAppId; route: string; label: string }> = {
  "uniq-wells": { miniAppId: "wells", route: "/wells", label: "Uniq Wells" },
  inventory: { miniAppId: "inventoryBot", route: "/inventory-bot/usage", label: "Inventory" },
};

export const ALLOWED_EMBED_ORIGINS = [
  "https://uniqapp.web.app",
  "https://uniqapp.firebaseapp.com",
  "https://uniqenergy.com",
] as const;

const LOCALHOST_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;

export const PARTNER_EMBED_AUTH_URL =
  import.meta.env.VITE_PARTNER_EMBED_AUTH_URL ||
  "https://us-central1-uniqenergy-de71c.cloudfunctions.net/partnerEmbedAuth";

export function isPartnerEmbedApp(app: string | null | undefined): app is PartnerEmbedAppId {
  return typeof app === "string" && (PARTNER_EMBED_APPS as readonly string[]).includes(app);
}

export function partnerAppToMiniApp(app: string): MiniAppId | null {
  return isPartnerEmbedApp(app) ? PARTNER_EMBED_META[app].miniAppId : null;
}

export function isAllowedEmbedOrigin(origin: string | null | undefined): boolean {
  if (typeof origin !== "string" || !origin) return false;
  return (ALLOWED_EMBED_ORIGINS as readonly string[]).includes(origin) || LOCALHOST_ORIGIN_RE.test(origin);
}

/** Validates an optional returnUrl for direct-link embed handoffs against the partner origin allowlist. */
export function parseReturnUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (!isAllowedEmbedOrigin(parsed.origin)) return null;
    if (parsed.protocol !== "https:" && !LOCALHOST_ORIGIN_RE.test(parsed.origin)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export type ExtractedEmbedParams = {
  token: string | null;
  hideBack: boolean;
  returnUrl: string | null;
  cleanedSearch: string;
  cleanedHash: string;
};

/**
 * Extracts embed parameters from URL query and hash, prioritizing #token= over ?token=.
 * Returns cleanedSearch and cleanedHash with `token` removed so it can be stripped via history.replaceState.
 */
export function extractEmbedParams(search: string, hash: string): ExtractedEmbedParams {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const rawHash = hash.startsWith("#") ? hash.slice(1) : hash;
  const hashParams = rawHash.includes("=") ? new URLSearchParams(rawHash) : null;

  const hashToken = hashParams?.get("token")?.trim() || null;
  const queryToken = query.get("token")?.trim() || null;
  const token = hashToken || queryToken || null;

  const hideBackRaw = (query.get("hideBack") ?? hashParams?.get("hideBack") ?? "").trim().toLowerCase();
  const hideBack = hideBackRaw === "1" || hideBackRaw === "true";

  const returnUrl = parseReturnUrl(query.get("returnUrl") ?? hashParams?.get("returnUrl"));

  query.delete("token");
  if (hashParams) hashParams.delete("token");

  const nextQuery = query.toString();
  const cleanedSearch = nextQuery ? `?${nextQuery}` : "";
  const cleanedHash = hashParams
    ? (hashParams.toString() ? `#${hashParams.toString()}` : "")
    : (rawHash ? `#${rawHash}` : "");

  return { token, hideBack, returnUrl, cleanedSearch, cleanedHash };
}
