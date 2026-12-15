import { httpsCallable } from "firebase/functions";
import { functions } from "../core/firebase";

/** Well Planner callables. Reads retry once on a dropped connection; Grok steps get a long timeout. */
async function call<T>(name: string, data: unknown = {}, timeout = 60_000): Promise<T> {
  const run = () => httpsCallable<unknown, T>(functions, name, { timeout })(data).then((r) => r.data);
  try { return await run(); } catch (error) {
    const code = String((error as { code?: string })?.code ?? "");
    if (!/unavailable|deadline-exceeded/.test(code) || !/^wp(Home|Licence|MudSystems|MudSystem|Templates|Settings|Program|History)$/.test(name)) throw error;
    await new Promise((r) => setTimeout(r, 800));
    return run();
  }
}

export type Status = "new" | "draft" | "ready";
export type LicenceRow = { licence: string; name: string; operator: string; issued: string | null; lat: number | null; lon: number | null; horizontal: boolean; zone: string; field: string };
export type HomeData = { days: number; licences: LicenceRow[]; status: Record<string, { status: Status; updatedAt: string | null }>; wells: [string, string, number, number][] };
export type LicenceFacts = LicenceRow & { wellType: string; substance: string; purpose: string; md: number | null; uwi: string; mineralRights: string; aerClass: string; fieldCentre: string; surfaceOffsets: string; lsd: string };
export type NearbyWell = { id: string; name: string; km: number; operator: string; spud: string | null; td: number | null; formation: string | null; lat: number; lon: number; system: string | null; systemName: string | null; products: { name: string; unit: string; used: number }[] };
export type LicenceData = { licence: LicenceFacts; nearby: NearbyWell[]; program: { status: Status; rev: number; step: number; templateId: string } | null; templates: { id: string; name: string; title: string }[] };
export type MudInterval = { id: string; name: string };
export type MudProduct = { name: string; unit: string; use: string; qty: Record<string, number>; price?: number | null };
export type MudSystem = { id: string; name: string; type: string; description: string; example: boolean; intervals: MudInterval[]; products: MudProduct[]; version?: number; updatedAt?: string };
export type MudListItem = { id: string; name: string; type: string; example: boolean; products: number; intervals: string[]; cost?: number; priced?: number };
export type TemplateItem = { id: string; name: string; title: string; version: number; pages: { n: number; title: string }[]; used: number };

export const loadHome = () => call<HomeData>("wpHome", {}, 90_000);
export const loadLicence = (licence: string) => call<LicenceData>("wpLicence", { licence }, 90_000);
export const loadMudSystems = () => call<{ list: MudListItem[]; showPricing: boolean }>("wpMudSystems");
export const loadMudSystem = (id: string) => call<{ mudSystem: MudSystem; usedBy: number; showPricing: boolean }>("wpMudSystem", { id });
export const saveMudSystem = (id: string | null, mudSystem: Omit<MudSystem, "id">) => call<{ id: string; priceChanges: { name: string; unit: string; before: number | null; after: number | null }[]; openDrafts: number }>("wpSaveMudSystem", { id, mudSystem });
export const deleteMudSystem = (id: string) => call<{ ok: true }>("wpDeleteMudSystem", { id });
export const applyPriceChange = (id: string, mode: "open" | "future") => call<{ updated: number }>("wpApplyPriceChange", { id, mode });
export const loadTemplates = () => call<{ list: TemplateItem[] }>("wpTemplates");
export const loadSettings = () => call<{ settings: { licenceDays: number } }>("wpSettings");
export const saveSettings = (licenceDays: number) => call<{ settings: { licenceDays: number } }>("wpSaveSettings", { licenceDays });

export function errorText(error: unknown, fallback = "Something went wrong. Try again.") {
  const code = String((error as { code?: string })?.code ?? "");
  const message = error instanceof Error ? error.message.replace(/\s*\[\d{3}\]$/, "") : "";
  if (!message || code.endsWith("internal")) return fallback;
  return message;
}
