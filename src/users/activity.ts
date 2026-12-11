import type { DeviceInfo } from "../core/api";
export type { ActivityRow, FaceRequestRow as FaceRequest } from "../core/api";

const TZ = "America/Edmonton";
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-CA", { timeZone: TZ, ...opts });
export const whenFull = (iso: string | null | undefined) => (iso ? fmt(iso, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Never");
export const dateOnly = (iso: string | null | undefined) => (iso ? fmt(iso, { month: "short", day: "numeric", year: "numeric" }) : "—");
const key = (iso: string) => fmt(iso, { year: "numeric", month: "2-digit", day: "2-digit" });
export function dayLabel(iso: string | null, now = Date.now()) {
  if (!iso) return "Unknown day";
  if (key(iso) === key(new Date(now).toISOString())) return "Today";
  if (key(iso) === key(new Date(now - 86_400_000).toISOString())) return "Yesterday";
  return fmt(iso, { weekday: "long", month: "short", day: "numeric", year: "numeric" });
}
export const deviceText = (d: DeviceInfo | null) => [d?.kind, d?.browser].filter(Boolean).join(" · ") || "Unknown device";
