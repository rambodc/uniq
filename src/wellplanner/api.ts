import { httpsCallable } from "firebase/functions";
import { functions } from "../core/firebase";

/** Well Planner callables. Reads retry once on a dropped connection; Grok steps get a long timeout. */
async function call<T>(name: string, data: unknown = {}, timeout = 60_000): Promise<T> {
  const run = () => httpsCallable<unknown, T>(functions, name, { timeout })(data).then((r) => r.data);
  try { return await run(); } catch (error) {
    const code = String((error as { code?: string })?.code ?? "");
    if (!/unavailable|deadline-exceeded/.test(code) || !/^wp(Home|Licence|Around|MudSystems|MudSystem|Templates|Settings|Program|List)$/.test(name)) throw error;
    await new Promise((r) => setTimeout(r, 800));
    return run();
  }
}

export type Status = "new" | "draft" | "ready";
export type LicenceRow = { licence: string; name: string; operator: string; issued: string | null; lat: number | null; lon: number | null; horizontal: boolean; zone: string; field: string; approx?: boolean };
export type LicenceFacts = LicenceRow & { drilling: string; type: string; elevation: number | null; surface: string; wellType: string; substance: string; purpose: string; md: number | null; uwi: string; mineralRights: string; aerClass: string; fieldCentre: string; surfaceOffsets: string; lsd: string };
export type NearbyWell = { id: string; name: string; km: number; operator: string; spud: string | null; td: number | null; formation: string | null; lat: number; lon: number; system: string | null; systemName: string | null; products: { name: string; unit: string; used: number }[] };
export type LicenceData = { licence: LicenceFacts; nearby: NearbyWell[]; nearbyCount: number; program: { status: Status; rev: number; step: number; templateId: string } | null; templates: { id: string; name: string; title: string }[] };
export type MudInterval = { id: string; name: string };
export type MudProduct = { name: string; unit: string; use: string; qty: Record<string, number>; price?: number | null };
export type MudSystem = { id: string; name: string; type: string; description: string; example: boolean; intervals: MudInterval[]; products: MudProduct[]; version?: number; updatedAt?: string };
export type MudListItem = { id: string; name: string; type: string; example: boolean; products: number; intervals: string[]; cost?: number; priced?: number };
export type TemplateItem = { id: string; name: string; title: string; version: number; pages: { n: number; title: string }[]; used: number };

// ---------- home, search, area ----------
export type HomeStatus = Status | "spudded";
export type HomeRow = { licence: string; name: string; operator: string; issued: string | null; lat: number | null; lon: number | null; approx: boolean; zone: string; field: string; horizontal: boolean; status: HomeStatus; spud?: string | null; contractor?: string; rig?: string };
/** aer: recent AER spuds [licence, name, operator, spud, lat, lon]; wells: UniqEnergy wells [id, name, lat, lon]. */
export type HomeData = { today: string; windowDays: number; newDays: number; defaultDays: number; rows: HomeRow[]; aer: [string, string, string, string | null, number, number][]; wells: [string, string, number, number][] };
export const loadHome = () => call<HomeData>("wpHome", {}, 90_000);
export const searchLicences = (q: string) => call<{ rows: HomeRow[] }>("wpList", { q }, 60_000);
export type AerWell = { licence: string; name: string; operator: string; spud: string | null; td: number | null; formation: string; lat: number; lon: number; km: number };
export type UniqNear = { id: string; name: string; operator: string; spud: string | null; td: number | null; formation: string | null; lat: number; lon: number; km: number; systemName: string | null };
export type PadWell = { licence: string; name: string; operator: string; issued: string | null; zone: string; twin: boolean; samePad: boolean; status: HomeStatus; spud?: string | null; rig?: string; contractor?: string };
export type AroundData = { km: number; aer: AerWell[]; aerPoints: [number, number, number][]; uniq: UniqNear[]; licences: (HomeRow & { km: number })[]; pad: PadWell[];
  formations: { well: { uwi: string; km: number; picks: { name: string; tvd: number }[] } | null; avg: { name: string; tvd: number; n: number }[] } };
export const licenceCache = new Map<string, LicenceData>();
export const aroundCache = new Map<string, AroundData>();
export const loadLicence = (licence: string) => call<LicenceData>("wpLicence", { licence }, 90_000).then((d) => { licenceCache.set(licence, d); return d; });
export const loadAround = (licence: string) => call<AroundData>("wpAround", { licence }, 120_000).then((d) => { aroundCache.set(licence, d); return d; });
export const loadMudSystems = () => call<{ list: MudListItem[]; showPricing: boolean }>("wpMudSystems");
export const loadMudSystem = (id: string) => call<{ mudSystem: MudSystem; usedBy: number; showPricing: boolean }>("wpMudSystem", { id });
export const saveMudSystem = (id: string | null, mudSystem: Omit<MudSystem, "id">) => call<{ id: string; priceChanges: { name: string; unit: string; before: number | null; after: number | null }[]; openDrafts: number }>("wpSaveMudSystem", { id, mudSystem });
export const deleteMudSystem = (id: string) => call<{ ok: true }>("wpDeleteMudSystem", { id });
export const applyPriceChange = (id: string, mode: "open" | "future") => call<{ updated: number }>("wpApplyPriceChange", { id, mode });
export const loadTemplates = () => call<{ list: TemplateItem[] }>("wpTemplates");
export const loadSettings = () => call<{ settings: { licenceDays: number } }>("wpSettings");
export const saveSettings = (licenceDays: number) => call<{ settings: { licenceDays: number } }>("wpSaveSettings", { licenceDays });

// ---------- programs ----------
export type ProposalState = "pending" | "accepted" | "edited" | "rejected" | "replaced";
export type Proposal = { id: string; page: number; field: string; proposed: unknown; reason: string; state: ProposalState; final?: unknown; at: string; by?: string; source: "page" | "chat" };
export type Person = { uid: string; name: string };
export type ProgramMud = { id: string; name: string; reason: string; by: string; state: "pending" | "approved"; approvedAt?: string; approvedBy?: Person; pickedBy?: Person };
export type PageReview = { state: "open" | "approved"; prepared?: boolean; at?: string; by?: string; reopened?: string };
export type ChatMessage = { role: "user" | "assistant"; text: string; at: string; by?: string; page: number | null; proposals?: string[] };
export type LogEntry = { at: string; by: string; name: string; type: string; note: string; page?: number; field?: string };
export type Revision = { rev: number; at: string; by: string; json: string; pdf?: string | null };
export type Program = {
  licence: string; templateId: string; status: Status; rev: number; createdAt: string; createdBy: Person | null; updatedAt: string; updatedBy: Person | null;
  mudSystem: ProgramMud | null; mudProposal: { id: string; name: string; reason: string; at: string } | null; declined: string[];
  values: Record<string, unknown>; review: { step: number; pages: Record<string, PageReview> }; proposals: Proposal[]; chat: ChatMessage[]; changeLog: LogEntry[];
  prices?: Record<string, number>; priceOverrides?: Record<string, boolean>; readyAt: string | null; readyBy: Person | null; revisions: Revision[];
};
export type ProgramData = { program: Program; licence: LicenceFacts; nearby: NearbyWell[]; tops: { name: string; tvd: number; n: number }[]; mudSystems: MudSystem[]; images: Record<string, string>; showPricing: boolean };
export const loadProgram = (licence: string) => call<ProgramData>("wpProgram", { licence }, 90_000);
export const startDraft = (licence: string, templateId: string) => call<Program>("wpProgramAct", { licence, action: "start", templateId });
export const act = (licence: string, action: string, data: Record<string, unknown> = {}) => call<Program>("wpProgramAct", { ...data, licence, action });
export const grok = (licence: string, action: "proposeMud" | "preparePage" | "chat", data: Record<string, unknown> = {}) => call<{ program: Program }>("wpGrok", { ...data, licence, action }, 290_000).then((r) => r.program);

export const markReady = (licence: string) => call<Program>("wpMarkReady", { licence });
export const makeChanges = (licence: string) => call<Program>("wpMakeChanges", { licence });
export const exportPdf = (licence: string) => call<{ url: string; rev: number }>("wpExportPdf", { licence }, 170_000);
export function errorText(error: unknown, fallback = "Something went wrong. Try again.") {
  const code = String((error as { code?: string })?.code ?? "");
  const message = error instanceof Error ? error.message.replace(/\s*\[\d{3}\]$/, "") : "";
  if (!message || code.endsWith("internal")) return fallback;
  return message;
}
