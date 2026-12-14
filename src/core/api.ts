import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";
import type { MiniAppId, UserType } from "../auth/miniApps";

const isRead = (name: string) => /^(list|get)[A-Z]/.test(name);
const retryable = (error: unknown) => /deadline-exceeded|unavailable|internal/.test(String((error as { code?: string })?.code ?? ""));
async function invoke<TRequest, TResponse>(name: string, data?: TRequest) {
  const call = () => httpsCallable<TRequest, TResponse>(functions, name, { timeout: isRead(name) ? 20_000 : 30_000 })(data as TRequest);
  try { return (await call()).data; } catch (error) {
    if (!isRead(name) || !retryable(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 800));
    return (await call()).data;
  }
}

export function messageOf(error: unknown, fallback: string) {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
  // firebase/functions 12 appends the HTTP status (" [400]") to callable error messages; people should not see it.
  const message = error instanceof Error ? error.message.replace(/\s*\[\d{3}\]$/, "") : "";
  if (!message || code.endsWith("internal")) return fallback;
  return message;
}

export type InquiryLegacy = Record<string, unknown>;
export type Inquiry = { id: string; inquiryType: string; productName?: string; name: string; email?: string; company?: string; phone?: string; message: string; createdAt: string | null; archived: boolean; legacy?: InquiryLegacy };
export type InquiryList = { inquiries: Inquiry[]; total: number; nextCursor: string | null };
/** 5 newest messages in a folder; pass nextCursor back for the next 5. */
export const listContactInquiries = (data: { archived: boolean; cursor?: string | null }) => invoke<typeof data, InquiryList>("listContactInquiries", data);
/** Up to 5 matches for `query` in a folder, newest first; nextCursor continues the scan. */
export const searchContactInquiries = (data: { archived: boolean; query: string; cursor?: string | null }) => invoke<typeof data, InquiryList>("searchContactInquiries", data);
export const getContactInquiry = (inquiryId: string) => invoke<{ inquiryId: string }, { inquiry: Inquiry }>("getContactInquiry", { inquiryId });
export const archiveContactInquiry = (inquiryId: string) => invoke("archiveContactInquiry", { inquiryId });
export const restoreContactInquiry = (inquiryId: string) => invoke("restoreContactInquiry", { inquiryId });

export type Profile = { firstName: string; lastName: string; email: string; photo: string | null };
export type Access = { type: UserType | null; miniApps: MiniAppId[]; profile: Profile | null; /** Per-user Wells feature: show list prices next to quantities on the Inventory tab. Off unless a super admin turned it on. */ showPricing?: boolean };
export const getAccess = () => invoke<undefined, Access>("getAccess");

/** Errors worth trying again: a 401 from App Check or a stale sign-in token, a dropped connection, a timeout. A real "no access"
 *  answer is a successful call with type null, so it never lands here. */
const transientAccess = (error: unknown) => {
  const code = String((error as { code?: unknown })?.code ?? "");
  const status = Number((error as { status?: unknown; httpStatus?: unknown })?.status ?? (error as { httpStatus?: unknown })?.httpStatus ?? 0);
  return /unauthenticated|unavailable|deadline-exceeded|internal|app-check|network/i.test(code) || status === 401 || /app.?check|401|unauthenticated/i.test(String((error as Error)?.message ?? ""));
};
/** getAccess with up to 3 retries (about 0.8 s, 2 s, 4 s apart) when the failure looks temporary. */
export async function getAccessWithRetry(delays: number[] = [800, 2000, 4000]): Promise<Access> {
  for (let attempt = 0; ; attempt++) {
    try { return await getAccess(); } catch (error) {
      if (attempt >= delays.length || !transientAccess(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}

export type InviteStatus = "sent" | "delivered" | "delayed" | "bounced" | "complained" | "failed";
export type UserInvite = { status: InviteStatus; at: string | null; by: string; error: string | null; checkedAt: string | null };
export type InviteResult = { sent: true; id: string } | { sent: false; reason: string };
export type UserRecord = { uid: string; firstName: string; lastName: string; photo: string | null; email: string; type: UserType; miniApps: MiniAppId[]; photoCheck?: Partial<Record<MiniAppId, UserPhotoCheck>>; wellsPricing?: boolean; disabled: boolean; createdAt: string | null; updatedAt: string | null; createdBy: string; invite: UserInvite | null; lastSignInAt: string | null; loginCount?: number; lastLoginAt?: string | null; you: boolean };
export type UserInput = { firstName: string; lastName: string; email: string; type: UserType; miniApps: MiniAppId[] };
export const listUsers = () => invoke<undefined, { users: UserRecord[] }>("listUsers");
export const createUser = (data: UserInput) => invoke<typeof data, { uid: string; email: string; invite: InviteResult }>("createUser", data);
export const updateUser = (uid: string, data: UserInput) => invoke("updateUser", { uid, ...data });
export const setUserDisabled = (uid: string, disabled: boolean) => invoke("setUserDisabled", { uid, disabled });
export const sendUserInvite = (uid: string) => invoke<{ uid: string }, { invite: InviteResult }>("sendUserInvite", { uid });

export type InventorySeverity = "high" | "medium" | "low";
export type InventoryIssueStatus = "open" | "resolved" | "ignored";
export type InventoryIssue = { id: string; date: string; rule: string; severity: InventorySeverity; title: string; detail: string; wellId: string; rig: string; lsd: string; ticketIds: string[]; products: { name: string; qty: number; value: number }[]; dollarValue: number; status: InventoryIssueStatus; note: string; resolvedBy: string; resolvedAt: string | null };
export type InventorySourceStatus = { ok: boolean; counts?: Record<string, number>; error?: string };
export type InventorySummary = { text: string; issueCounts: { high: number; medium: number; low: number; open: number }; dollarsAtRisk: number; mimTtCharges: number };
export type InventoryRun = { date: string; startedAt: string | null; finishedAt: string | null; checkedAt: string | null; sources: Record<string, InventorySourceStatus>; summary: InventorySummary | null };
export type InventoryConfig = { graceDays: number; valuation: string; receivedWindowDays: number; staleReportDays: number };
export type InventoryToday = { date: string; config: InventoryConfig; run: InventoryRun | null; issues: InventoryIssue[] };
export type WellSummary = { id: string; name: string; lsd: string; rig: string; status: string; operator: string; lastReportDate: string | null; remainingCount: number };
export type WellLine = { product: string; qty: number; date?: string | null; price?: number };
export type AppTicketEntry = { id: string; kind: string; rawTicket: string; ticketNorm: string; date: string | null; otherWellUWI: string; lines: { name?: string; product?: string; qty: number; price?: number | null; unit?: string }[] };
export type InventoryWell = { id: string; name: string; lsd: string; lsdNorm: string; rig: string; contractor: string; operator: string; province: string; status: string; spudDate: string | null; pricelist: string; lastReportId: string; lastReportDate: string | null; remaining: WellLine[]; received: WellLine[]; returned: WellLine[]; used: WellLine[]; costs?: { dailyProductCost?: number; totalProductCost?: number; dailyServiceCost?: number; totalServiceCost?: number; dailyTotalCost?: number } | null; updatedAt: string | null };
export type RigInventory = { id: string; date: string; wellId: string; rig: string; name: string; expected: { product: string; qty: number }[]; appRemaining: { product: string; qty: number }[]; diff: { product: string; qty: number }[]; ticketIds?: string[] };
export type TicketLine = { code: string; name: string; qty: number; unit?: string | null; unitWeight?: number | null; weight?: number | null; description?: string | null; productId?: string | null };
export type TicketCharge = { service: string; qty: number; billingMethod: string; price: number; total: number };
export type TicketSummary = { id: string; source: string; company: string; type: string; warehouseCode: string; warehouseName: string; rig: string; lsd: string; lsdNorm: string; customer: string; wellName: string; shippedAt: string | null; postedAt: string | null; total: number | null; hasPdf: boolean };
export type InventoryTicket = TicketSummary & { orderedBy: string; carrier: string; poAfe: string; refTicket: string; lsdGrid?: string; pdfPath?: string; relatedTickets: string[]; lines: TicketLine[]; charges: TicketCharge[]; collectedAt: string | null; runId: string };
export type StockVariant = { name?: string; unit?: string; pack?: string; size?: string; qty?: number; onHand?: number; quantity?: number };
export type StockItem = { key?: string; code: string; productId?: string; name: string; unit?: string; unitWeight: number | null; onHand: number | null; committed: number | null; inTransit: number | null; available: number | null; previousOnHand: number | null; delta: number | null; variants?: StockVariant[] };
export type WarehouseStock = { id: string; date: string; source: string; company: string; warehouseCode: string; warehouseName: string; previousDate: string | null; items: StockItem[] };
export type InventoryChatMessage = { id?: string; role: "user" | "assistant"; content: string; createdAt: string | null };
export type TicketFilters = { query?: string; source?: string; company?: string; type?: string; warehouseCode?: string; rig?: string; lsd?: string; from?: string; to?: string };

export type TicketCoverageStatus = "logged" | "pending" | "overdue" | "mismatch" | "not_well_bound";
export type TicketCoverage = { id: string; date: string; ticketDate?: string; ticketId: string; number: string; source: string; company: string; type: string; warehouseCode: string; rig: string; lsd: string; ageDays: number; dollarValue: number; wellId: string; wellName: string; reportId: string; appTicketId: string; lagDays: number | null; match: string; escalate: boolean; status: TicketCoverageStatus; reason: string; auto?: boolean; locationNote?: { severity: "low"; text: string } | null; state?: string; staleSince?: string | null };
export type ReviewItem = { id: string; date?: string; kind: string; title: string; detail?: string; reason?: string; wellId?: string; wellName?: string; dollarValue?: number; auto?: boolean; category?: string; series?: string; numbers?: number[]; rawTicket?: string; warehouseCode?: string; state?: string; staleSince?: string | null };
export type FlagNote = { at: string; by: string; text: string };
export type FlagStatus = "new" | "seen" | "watching" | "done";
export type InventoryFlag = { id: string; entityType: string; entityId: string; status: FlagStatus; notes: FlagNote[]; forGrokBot: boolean; grokBotReply: string; updatedAt: string };
export type CoverageWell = { id: string; name: string; lsd: string; lsdNorm: string; rig: string; contractor: string; status: string; operator: string; lastReportDate: string | null; lat: number | null; lon: number | null };
export type InventoryCoverage = { date: string; tickets: TicketCoverage[]; reviews: ReviewItem[]; wells: CoverageWell[]; flags: InventoryFlag[] };
export type XpressTicket = { id: string; number: string; type: string; date: string; customer: string; shipTo: string; rig: string; lsd: string; value: number; return: boolean; hasPdf?: boolean; pdfPath?: string; warehouseName?: string; charges?: TicketCharge[]; lines: { name: string; qty: number; unit: string; price: number }[]; suggestion: { cardId: string; reason: string; confidence: string } | null };
export type WellCandidate = { id: string; name: string; lsd: string; rig: string; operator?: string; status?: string };
export type XpressCard = { id: string; name: string; operator: string; lsd: string; lsdNorm: string; rig: string; ticketCount: number; totalValue: number; tickets: XpressTicket[]; status: { tone: "green" | "amber" | "red" | "grey"; label: string }; link: { state: "linked" | "suggested" | "none"; appWellId: string; reason: string; source: string; name?: string; candidates?: WellCandidate[]; citedWellIds?: string[]; grok?: { appWellId: string; name?: string; reason: string } | null }; match: { matched: number; waiting: number; missing: number; compared: boolean } };
export type AppWellOption = { id: string; name: string; lsd: string; lsdNorm: string; rig: string; operator: string; status: string };
export type XpressBoard = { cards: XpressCard[]; unassigned: XpressTicket[]; warehouseOnly?: number; pulledAt: string; directory: { reads: number; added: number; operators?: number; cardsAsked?: number; error: string; linkError?: string }; appWells: AppWellOption[] };
export type XrefProduct = { name: string; pack: string; qty: number; productId?: string };
export type XrefSuggestion = { number: string; date: string; shared: number; compared: number; wellId: string; reportId: string; index: string; xpress: string; ticketId: string };
export type XrefSide = { number: string; pill: string; summary: string; date: string; type?: string; hasPdf?: boolean; pdfPath?: string; rig?: string; lsd?: string; customer?: string; products?: XrefProduct[] };
export type XrefRow = { id: string; date: string; number: string; pill: string; summary: string; tone: "needs" | "placeholder" | "transfer" | "matched" | "loose"; side: "app" | "xpress" | "pair"; reason: string; how?: string; typoFixed: boolean; paired: boolean; moved: boolean; correctionId: string; appId: string; ticketId: string; wellId: string; reportId: string; index: string; hasPdf: boolean; pdfPath: string; lsd?: string; fromWell?: string; toWell?: string; label?: string; suggestions?: XrefSuggestion[]; app: XrefSide | null; xpress: XrefSide | null };
export type StoredSuggestion = { side: string; number: string; date: string; wellId: string; reportId: string; index: string; ticketId: string; xpress: string; matches: XrefSuggestion[] };
export type RigAlias = { key: string; correctionId: string };
export type RigCard = { key: string; name: string; operator: string; tone: "green" | "amber"; matched: number; onlyApp: number; onlyXpress: number; placeholders: number; merged: boolean; aliases: RigAlias[]; needs: XrefRow[]; pending: XrefRow[]; transfers: XrefRow[]; pairs: XrefRow[]; suggestions?: StoredSuggestion[] };
export type RigBoard = { since: string; appSince: string; rigs: RigCard[]; loose: XrefRow[] };
export type AppWellView = { well: { id: string; name: string; lsd: string; status: string; operator: string; rig: string; firstReport: string; lastReport: string }; reports: { id: string; date: string; number: string }[] };
export type OpenXpressWell = { appWell: AppWellOption | null; appTickets: { reportId: string; reportNumber?: string; index: string; date: string; rawTicket: string; kind: string; products: number; warehouse: boolean; description: string; lines?: { name: string; qty: number; unit: string }[] }[]; tickets: (XpressTicket & { inApp?: string })[]; match: { matched: number; missing: number; waiting: number }; reads: { well: number; reports: number; reportCount: number }; unavailable?: boolean; note?: string; appDataAsOf?: string; syncStatus?: string };
export const inventoryBotXpressBoard = () => invoke<undefined, RigBoard>("inventoryBotXpressBoard");
export const inventoryBotMimBoard = () => invoke<undefined, XpressBoard>("inventoryBotMimBoard");
export const inventoryBotMoveTicket = (data: { ticketId: string; cardId?: string; source?: "xpress" | "mim"; create?: { name: string; operator?: string; lsd?: string; rig?: string } }) => invoke<typeof data, { ok: boolean; cardId: string }>("inventoryBotMoveTicket", data);
export const inventoryBotLinkAppWell = (data: { cardId: string; appWellId: string; appWellName?: string; source?: "xpress" | "mim" }) => invoke<typeof data, { ok: boolean }>("inventoryBotLinkAppWell", data);
export const inventoryBotOpenXpressWell = (cardId: string) => invoke<{ cardId: string }, OpenXpressWell>("inventoryBotOpenXpressWell", { cardId });
export const inventoryBotOpenMimWell = (cardId: string) => invoke<{ cardId: string }, OpenXpressWell>("inventoryBotOpenMimWell", { cardId });
export const inventoryBotRequestWellRefresh = (wellId: string) => invoke<{ wellId: string }, { ok: boolean }>("inventoryBotRequestWellRefresh", { wellId });
export const inventoryBotGrokSort = () => invoke<undefined, { suggestions: { ticketId: string; cardId: string; confidence: string; reason: string }[]; accepted: number }>("inventoryBotGrokSort");
export const inventoryBotSaveCorrection = (data: { type: "pair" | "unpair" | "rig" | "alias"; wellId?: string; reportId?: string; index?: string; xpress?: string; rig?: string; into?: string; note?: string }) => invoke<typeof data, { ok: boolean; id: string }>("inventoryBotSaveCorrection", data);
export const inventoryBotRecomputeXref = () => invoke<undefined, { ok: boolean; rigs: number; matched: number; onlyApp: number; onlyXpress: number; loose: number; since: string }>("inventoryBotRecomputeXref");
export const inventoryBotUndoCorrection = (data: { id?: string; ids?: string[] }) => invoke<typeof data, { ok: boolean }>("inventoryBotUndoCorrection", data);
export const inventoryBotOpenAppWell = (wellId: string) => invoke<{ wellId: string }, AppWellView>("inventoryBotOpenAppWell", { wellId });

export const setMyPhoto = (photo: { photo: string; thumb: string }) => invoke<typeof photo, { photo: string }>("setMyPhoto", photo);
export const removeMyPhoto = () => invoke("removeMyPhoto");
export const getMyPhoto = () => invoke<undefined, { dataUrl: string | null }>("getMyPhoto");

// ---- Builder mini app (super admins only; Cursor stays on the server) ----
export type BuilderStatus = "running" | "finished" | "error";
export type ShipPhase = "pr" | "checks" | "merged" | "deploying" | "live" | "failed";
export type BuilderShip = { phase: ShipPhase; detail: string | null };
export type BuilderAdminNotice = { at: string | null; by: string };
export type BuilderSummary = { id: string; title: string; status: BuilderStatus; prUrl: string | null; branch: string | null; error: string | null; askedBy: string; updatedAt: string | null; ship: BuilderShip | null; adminNotice: BuilderAdminNotice | null };
export type BuilderMessage = { id: string; kind: "user" | "assistant" | "notice"; text: string; at: string; tone?: "live" | "note"; href?: string | null; prUrl?: string | null };
export type BuilderLive = { step: string; text: string; updatedAt: string | null };
export type BuilderConversation = BuilderSummary & { agentUrl: string | null; messages: BuilderMessage[]; live?: BuilderLive | null };
export type BuilderWatch = { status: BuilderStatus; live: BuilderLive | null; held: boolean; holdUntil: string | null; done: boolean };
export const listBuilderConversations = (limit?: number) => invoke<{ limit?: number }, { conversations: BuilderSummary[]; hasMore: boolean }>("listBuilderConversations", limit == null ? {} : { limit });
export const getBuilderConversation = (conversationId: string, force = false) => invoke<{ conversationId: string; force: boolean }, { conversation: BuilderConversation }>("getBuilderConversation", { conversationId, force });
export const watchBuilderRun = async (conversationId: string) => (await httpsCallable<{ conversationId: string }, BuilderWatch>(functions, "watchBuilderRun", { timeout: 80_000 })({ conversationId })).data;
export type BuilderUpload = { path: string; name: string; size: number; contentType: string };
export const startBuilderConversation = (text: string, files: BuilderUpload[] = []) => invoke<{ text: string; files: BuilderUpload[] }, { conversation: BuilderConversation }>("startBuilderConversation", { text, files });
export const sendBuilderMessage = (conversationId: string, text: string, files: BuilderUpload[] = []) => invoke<{ conversationId: string; text: string; files: BuilderUpload[] }, { conversation: BuilderConversation }>("sendBuilderMessage", { conversationId, text, files });
export const notifyBuilderAdmin = (conversationId: string) => invoke<{ conversationId: string }, { already: boolean; conversation: BuilderConversation }>("notifyBuilderAdmin", { conversationId });
export const renameBuilderConversation = (conversationId: string, title: string) => invoke<{ conversationId: string; title: string }, { conversation: BuilderConversation }>("renameBuilderConversation", { conversationId, title });
export type BuilderArtifact = { available: false; name: string } | { available: true; name: string; url: string; expiresAt: string | null; bytes: number | null; kind: "image" | "video" | "file" };
export const getBuilderArtifact = (conversationId: string, path: string) => invoke<{ conversationId: string; path: string }, BuilderArtifact>("getBuilderArtifact", { conversationId, path });

export const requestWellDetail = (wellId: string) => invoke<{ wellId: string }, { status: string }>("requestWellDetail", { wellId });
/** One well's own prices from the box backfill (Show pricing users only). Product key = "name|unit". Report lines: [name, unit, price]. */
export type WellPricing = {
  wellId: string; pricelist: string | null; builtAt?: string | null;
  products: Record<string, { name: string; unit: string; price: number; from: string }>;
  reports: Record<string, { costs?: Record<string, number | string | null>; services?: Record<string, number | string | null>; otherServices?: Record<string, Record<string, number | string | null>>; used?: [string, string, number | null][] }>;
  moneyDocs: { source: string; key: string; name: string; date: string; year: number | null; month: string | null; day: string | null; hour: string | null; min: string | null; submitted_epoc: number | null; pdfUrl: string; ref: string }[];
};
export const getWellPricing = (wellId: string) => invoke<{ wellId: string }, { pricing: WellPricing | null }>("getWellPricing", { wellId });
export const getWellPrices = () => invoke<undefined, { prices: { name: string; unit: string; price: number }[] }>("getWellPrices");

export type AerStatus = { paused: boolean; enabled: boolean; limits: { perUserPerDay: number; inFlightPerUser: number; maxChars: number }; usage: { today: number; inFlight: number }; emailPref: boolean; unreadCount: number; canUseWells: boolean };
export type AerAskInput = { chatId?: string; text: string; context?: { type: "well"; wellId: string }; emailOnDone: boolean; via?: "voice" };
export const aerStatus = () => invoke<undefined, AerStatus>("aerStatus");
export const aerAsk = (data: AerAskInput) => invoke<AerAskInput, { chatId: string; messageId: string; paused: boolean; sent: boolean }>("aerAsk", data);
export const aerCancel = (messageId: string) => invoke("aerCancel", { messageId });
export const aerRetry = (messageId: string) => invoke<{ messageId: string }, { status: string; paused: boolean }>("aerRetry", { messageId });
export const aerMarkRead = (chatId: string) => invoke<{ chatId: string }, { unreadCount: number }>("aerMarkRead", { chatId });
export const aerArchiveChat = (chatId: string, archived: boolean) => invoke("aerArchiveChat", { chatId, archived });
export const aerVoiceToken = () => invoke<undefined, { token: string; expiresAt: number | null }>("aerVoiceToken");
export type AerVoiceItem = { role: "user" | "assistant"; text: string };
export const aerVoiceNote = (data: { chatId?: string; items: AerVoiceItem[] }) => invoke<typeof data, { chatId: string | null }>("aerVoiceNote", data);

// Photo check (src/photocheck/, functions/photo-check-functions.js).
export type PhotoCheckFrequency = "always" | "15m" | "daily" | "never";
export type PhotoCheckStatus = { due: boolean; consented: boolean; frequency: PhotoCheckFrequency; validUntil: string | null; exempt?: boolean; enrolled?: boolean };
export type PhotoCheckGeo = { lat: number; lon: number; accuracy: number } | null;
export type UserPhotoCheck = { frequency: PhotoCheckFrequency; consentAt: string | null; lastCheckAt: string | null; face?: { enrolledAt: string | null; thumb: string | null } | null; lastMismatchAt?: string | null };
export type FaceResult = { result: "enrolled" | "match" | "unsure" | "mismatch"; distance: number | null; threshold: number | null; unsureMax?: number };
export type DeviceInfo = { kind: string; browser: string; os: string; mobile: boolean };
export type AccessLogRow = { id: string; app: MiniAppId; uid: string; name: string; email: string; at: string | null; expiresAt: string | null; thumb: string | null; locSource: "gps" | "ip"; geo: { lat: number; lon: number; accuracyM: number } | null; ipArea: { label: string; lat: number | null; lon: number | null } | null; ip: string; device: DeviceInfo | null; viaQr: boolean; frequency: PhotoCheckFrequency | null; face: FaceResult | null };
export const photoCheckStatus = (data: { app: MiniAppId; opening?: boolean; touch?: boolean }) => invoke<typeof data, PhotoCheckStatus>("photoCheckStatus", data);
export const photoCheckConsent = (app: MiniAppId) => invoke<{ app: MiniAppId }, { ok: true }>("photoCheckConsent", { app });
export const photoCheckSubmit = (data: { app: MiniAppId; photo: string; thumb: string; descriptor: number[]; geo: PhotoCheckGeo; qrToken?: string }) => invoke<typeof data, { ok: true; validUntil: string | null; place: string | null; face: FaceResult["result"] }>("photoCheckSubmit", data);
export const photoCheckQrStart = (app: MiniAppId) => invoke<{ app: MiniAppId }, { token: string; expiresAt: string }>("photoCheckQrStart", { app });
export const photoCheckQrClaim = (app: MiniAppId, token: string) => invoke<{ app: MiniAppId; token: string }, { computer: string; expiresAt: string | null }>("photoCheckQrClaim", { app, token });
export const getPhotoCheckQr = (app: MiniAppId, token: string) => invoke<{ app: MiniAppId; token: string }, { status: "waiting" | "linked" | "done" | "expired" }>("getPhotoCheckQr", { app, token });
export const setWellsPricing = (data: { uid: string; on: boolean }) => invoke<typeof data, { ok: true }>("setWellsPricing", data);
export const setPhotoCheckFrequency = (data: { uid: string; app: MiniAppId; frequency: PhotoCheckFrequency }) => invoke<typeof data, { ok: true }>("setPhotoCheckFrequency", data);
export const resetPhotoCheckFace = (data: { uid: string; app: MiniAppId }) => invoke<typeof data, { ok: true }>("resetPhotoCheckFace", data);
export const getPhotoCheckFace = (data: { uid: string; app: MiniAppId }) => invoke<typeof data, { enrolledAt: string | null; photo: string | null; logId: string | null }>("getPhotoCheckFace", data);
export const getAccessEntry = (app: MiniAppId, id: string) => invoke<{ app: MiniAppId; id: string }, { entry: AccessLogRow; photo: string | null; consentAt: string | null }>("getAccessEntry", { app, id });

// Face ID for the signed-in person (Profile → Face ID) and reset requests (User Access → Requests).
export type FaceRequestState = { status: "pending" | "approved"; at: string | null; reason: string; decidedAt: string | null; decidedBy: string | null };
export type MyFaceId = { enrolled: boolean; enrolledAt: string | null; thumb: string | null; frequency: PhotoCheckFrequency; consented: boolean; validUntil: string | null; required: boolean; request: FaceRequestState | null };
export type FaceRequestRow = FaceRequestState & { id: string; app: MiniAppId; uid: string; name: string; email: string; photo: string | null };
export const getMyFaceId = (app: MiniAppId) => invoke<{ app: MiniAppId }, MyFaceId>("getMyFaceId", { app });
export const requestFaceReset = (data: { app: MiniAppId; reason: string }) => invoke<typeof data, { ok: true }>("requestFaceReset", data);
export const listFaceRequests = () => invoke<undefined, { requests: FaceRequestRow[] }>("listFaceRequests");
export const approveFaceRequest = (data: { app: MiniAppId; uid: string }) => invoke<typeof data, { ok: true }>("approveFaceRequest", data);

// Sign-ins, own settings and the company access log (functions/account-functions.js).
export type ActivityRow = { id: string; kind: "signin" | "photocheck"; uid: string; name: string; email: string; at: string | null; device: DeviceInfo | null; area: string; locSource: "gps" | "ip"; app: MiniAppId | null; face: FaceResult | null; thumb: string | null };
export type MySettings = { notifications: { contactEmail: boolean; contactAvailable: boolean }; loginCount: number; lastLoginAt: string | null; signIns: ActivityRow[] };
export const recordSignIn = () => invoke<undefined, { ok: true; counted: boolean }>("recordSignIn");
export const getMySettings = () => invoke<undefined, MySettings>("getMySettings");
export const setMyNotifications = (data: { contactEmail: boolean }) => invoke<typeof data, { ok: true; contactEmail: boolean }>("setMyNotifications", data);
export const getUser = (uid: string) => invoke<{ uid: string }, { user: UserRecord }>("getUser", { uid });
export const listActivityLog = (data: { cursor?: string | null; uid?: string }) => invoke<typeof data, { rows: ActivityRow[]; nextCursor: string | null }>("listActivityLog", data);
