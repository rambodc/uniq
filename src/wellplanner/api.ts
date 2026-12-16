import { httpsCallable } from "firebase/functions";
import { functions } from "../core/firebase";

/** Well Planner callables. Reads retry once on a dropped connection; Grok steps get a long timeout. */
async function call<T>(name: string, data: unknown = {}, timeout = 60_000): Promise<T> {
  const run = () => httpsCallable<unknown, T>(functions, name, { timeout })(data).then((r) => r.data);
  try { return await run(); } catch (error) {
    const code = String((error as { code?: string })?.code ?? "");
    if (!/unavailable|deadline-exceeded/.test(code) || !/^wp(Home|Licence|MudSystems|MudSystem|Templates|Settings|Program|History|List|Well|AerWell)$/.test(name)) throw error;
    await new Promise((r) => setTimeout(r, 800));
    return run();
  }
}

export type Status = "new" | "draft" | "ready";
export type LicenceRow = { licence: string; name: string; operator: string; issued: string | null; lat: number | null; lon: number | null; horizontal: boolean; zone: string; field: string; approx?: boolean };
export type HomeData = { days: number; licences: LicenceRow[]; status: Record<string, { status: Status; updatedAt: string | null }>; wells: [string, string, number, number][]; spuds: Spud[] };
export type Spud = { licence: string; name: string; operator: string; spud: string | null; td: number | null; formation: string; lat: number; lon: number };
export type LicenceFacts = LicenceRow & { wellType: string; substance: string; purpose: string; md: number | null; uwi: string; mineralRights: string; aerClass: string; fieldCentre: string; surfaceOffsets: string; lsd: string };
export type NearbyWell = { id: string; name: string; km: number; operator: string; spud: string | null; td: number | null; formation: string | null; lat: number; lon: number; system: string | null; systemName: string | null; products: { name: string; unit: string; used: number }[] };
export type LicenceData = { licence: LicenceFacts; nearby: NearbyWell[]; nearbyCount: number; program: { status: Status; rev: number; step: number; templateId: string } | null; templates: { id: string; name: string; title: string }[] };
export type MudInterval = { id: string; name: string };
export type MudProduct = { name: string; unit: string; use: string; qty: Record<string, number>; price?: number | null };
export type MudSystem = { id: string; name: string; type: string; description: string; example: boolean; intervals: MudInterval[]; products: MudProduct[]; version?: number; updatedAt?: string };
export type MudListItem = { id: string; name: string; type: string; example: boolean; products: number; intervals: string[]; cost?: number; priced?: number };
export type TemplateItem = { id: string; name: string; title: string; version: number; pages: { n: number; title: string }[]; used: number };

export type ListPage = { rows: LicenceRow[]; total: number; counts: { all: number; new: number; draft: number; ready: number }; next: number | null; matches?: string[] };
export const loadList = (d: { tab: string; q: string; bounds: [number, number, number, number] | null; offset: number; limit: number; desk: boolean }) => call<ListPage>("wpList", d, 90_000);
export type WellSummary = { id: string; name: string; operator: string; licence: string; spud: string | null; released: string | null; td: number | null; formation: string; field: string; reports: number; lastReport: string | null; contractor: string; rig: string; status?: string; location?: string; province?: string; reportList?: { id: string; n: number | null; date: string | null; section: string; mud: string }[]; documents?: { name: string; kind: string; date: string | null; url: string }[]; products: { name: string; unit: string; used: number; price?: number }[]; showPricing: boolean };
export const wellCache = new Map<string, WellSummary>();
export const loadWell = (id: string) => call<WellSummary>("wpWell", { id }, 60_000).then((d) => { wellCache.set(id, d); return d; });
export type AerWellDetail = {
  licence: string; name: string; operator: string; status: string; statusDate: string | null; licenceStatus: string; fluid: string; wellType: string; spud: string | null;
  td: number | null; tvd: number | null; formation: string; formationTvd: number | null; production: { m: string; oil: number; gas: number; water: number }[];
  frac: { jobs: { start: string | null; end: string | null; stages: number | null; water: number | null }[]; purposes: string[] } | null;
  pressureTests: { date: string | null; kind: string; kpa: number | null; depth: number | null }[];
};
export const aerWellCache = new Map<string, AerWellDetail>();
export const loadAerWell = (licence: string) => call<AerWellDetail>("wpAerWell", { licence }, 60_000).then((d) => { aerWellCache.set(licence, d); return d; });
export const loadHome = () => call<HomeData>("wpHome", {}, 90_000);
export const licenceCache = new Map<string, LicenceData>();
export const aroundCache = new Map<string, AroundData>();
export type AerWell = { licence: string; name: string; operator: string; spud: string | null; td: number | null; formation?: string; lat: number; lon: number; km: number };
export type AroundData = { aer: AerWell[]; formations: { well: { uwi: string; km: number; picks: { name: string; tvd: number }[] } | null; avg: { name: string; tvd: number; n: number }[] } };
export const loadLicence = (licence: string) => call<LicenceData>("wpLicence", { licence }, 90_000).then((d) => { licenceCache.set(licence, d); return d; });
export const loadAround = (licence: string) => call<AroundData>("wpAround", { licence }, 90_000).then((d) => { aroundCache.set(licence, d); return d; });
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
export type HistoryData = { status: Status; rev: number; revisions: { rev: number; at: string; by: string; pdf: string | null }[]; changeLog: LogEntry[] };
export const loadHistory = (licence: string) => call<HistoryData>("wpHistory", { licence });
export const restoreRev = (licence: string, rev: number) => call<Program>("wpRestore", { licence, rev });
export function errorText(error: unknown, fallback = "Something went wrong. Try again.") {
  const code = String((error as { code?: string })?.code ?? "");
  const message = error instanceof Error ? error.message.replace(/\s*\[\d{3}\]$/, "") : "";
  if (!message || code.endsWith("internal")) return fallback;
  return message;
}
