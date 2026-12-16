import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { ArrowUpRight, X } from "lucide-react";
import { BadgeCheck, CircleDot, MapPin, PauseCircle } from "lucide-react";
import { AppIcon } from "../auth/AppIcon";
import { ICONS, miniAppById } from "../auth/miniApps";
import { STATUS_COLORS, statusKey } from "./geo";
import "./tabs/tabs.css";
import { messageOf, requestWellDetail } from "../core/api";
import { loadIndex, loadWell, loadWellAer, watchRequest, type DetailRequest, type WellRow } from "./data";
import { WellTempPage } from "./chrome";
import { touchRecent } from "./recent/recent";
import { useAuth } from "../auth/AuthContext";
import Well3DPage from "./overview/Well3DPage";
import { useOverview } from "./overview/useOverview";
import { useKeepFrom } from "./nav";
import type { WellAer } from "./aer/model";
import { SECTIONS, locate } from "./sections/registry";
import SectionNav from "./sections/SectionNav";
import { DetailWaiting, type Well } from "./sections/shared";
import type { SectionCtx } from "./sections/types";
import { plannerReadOnly, startPlannerWellSource, stopPlannerWellSource } from "./plannerReadOnly";
import "./plannerReadOnly.css";

/** The same well page in two places: the full page at /wells/:id/:tab, and (desktop) docked on the right of the Wells map.
 *  The map passes `panel`; everything below it is shared, only the frame (bar, tab links) differs. */
export type WellPanel = { id: string; tab: string; onTab: (tab: string) => void; onBack3d?: () => void; onFull: () => void; onClose: () => void;
  /** Well Planner, for people without Wells access: read-only, data from the Well Planner server function, no links into the Wells mini app. */
  readOnly?: boolean; plannerHref?: (wellId: string) => string };

export default function WellView({ panel }: { panel?: WellPanel } = {}) {
  const keepFrom = useKeepFrom();
  const params = useParams();
  const wellId = panel ? encodeURIComponent(panel.id) : params.wellId || "";
  const tab = panel ? panel.tab : [params.tab, params.sub].filter(Boolean).join("/") || "info";
  const id = decodeURIComponent(wellId);
  const readOnly = !!panel?.readOnly;
  // Read-only (Well Planner without Wells access): the loaders below read through the Well Planner server function.
  const [source] = useState(() => (panel?.readOnly ? panel.id : ""));
  if (source && !plannerReadOnly()) startPlannerWellSource(source);
  useEffect(() => {
    if (!source) return;
    startPlannerWellSource(source);
    return () => stopPlannerWellSource(source);
  }, [source]);
  // Another well opened from this page (same component, new id).
  if (source && source !== panel?.id && panel?.readOnly) startPlannerWellSource(panel.id);
  const here = locate(tab);
  const [rows, setRows] = useState<WellRow[] | null>(null);
  const [well, setWell] = useState<Well | null | undefined>(undefined);
  const [request, setRequest] = useState<DetailRequest | null>(null);
  const asked = useRef("");
  const [aer, setAer] = useState<{ id: string; doc: WellAer | null } | null>(null);
  const [askError, setAskError] = useState("");
  const { user, showPricing } = useAuth();
  const uid = user?.uid;
  // Opening a well (from the map, a link or the address bar) puts it at the top of Recently viewed.
  useEffect(() => { if (!readOnly) touchRecent(uid, id, true); }, [uid, id, readOnly]);

  useEffect(() => {
    let active = true;
    loadIndex().then((result) => { if (active) setRows(result.rows); }).catch(() => { if (active) setRows([]); });
    loadWell(id).then((doc) => { if (active) setWell(doc); }).catch(() => { if (active) setWell(null); });
    const stop = watchRequest(id, (next) => { if (active) setRequest(next); });
    loadWellAer(id).then((doc) => { if (active) setAer({ id, doc: doc as WellAer | null }); }).catch(() => { if (active) setAer({ id, doc: null }); });
    return () => { active = false; stop(); };
  }, [id]);
  // First open: no detail copy yet, so ask the box for it once.
  useEffect(() => {
    if (readOnly || well !== null || asked.current === id) return;
    asked.current = id;
    requestWellDetail(id).catch((error) => setAskError(messageOf(error, "The well's details could not be requested.")));
  }, [well, id, readOnly]);
  // The box finished: reload the detail copy.
  const doneAt = request?.status === "done" ? request.doneAt || "" : "";
  useEffect(() => {
    if (!doneAt) return;
    let active = true;
    loadWell(id).then((doc) => { if (active && doc) setWell(doc); });
    return () => { active = false; };
  }, [doneAt, id]);

  const row = useMemo(() => rows?.find((item) => item.id === id) || null, [rows, id]);
  const version = well ? String(well.detailSyncedAt || "") : "";
  const busy = request?.status === "pending" || request?.status === "working";
  const model = useOverview(id, well, version);
  const refresh = () => { setAskError(""); requestWellDetail(id).catch((error) => setAskError(messageOf(error, "The well could not be refreshed."))); };
  const aerState = { loaded: aer?.id === id, doc: aer?.id === id ? aer.doc : null };
  const ctx: SectionCtx = { id, row, rows: rows || [], well, model, version, request, busy, refresh, aer: aerState, showPricing };
  // Tabs that do not exist for this well (AER without AER data) are not listed.
  const sections = SECTIONS.filter((section) => !section.exists || section.exists(ctx));
  const { section } = here;
  const subs = section.subs ? section.subs.filter((s) => !s.exists || s.exists(ctx)) : null;
  const sub = subs ? (here.sub && subs.includes(here.sub) ? here.sub : subs[0]) : null;
  const pageUrl = (path: string) => keepFrom(`/wells/${encodeURIComponent(id)}/${path}`);
  const go = panel ? panel.onTab : undefined;
  // In the panel, "Open 3D view" shows the 3D page right there (its Back returns to this well) instead of leaving the map.
  const open3d = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest?.("a[href*='/3d']");
    if (a && panel && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); panel.onTab("3d"); return; }
    if (!readOnly || !panel) return;
    // Read-only: links into the Wells mini app would bounce to the dashboard. Another well opens its read-only page in a new tab;
    // report pages, the Wells map and anything else under /wells are not opened.
    const link = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link) return;
    const url = new URL(link.href, window.location.origin);
    if (url.origin !== window.location.origin || !/^\/wells(\/|$)/.test(url.pathname)) return;
    e.preventDefault(); e.stopPropagation();
    const m = /^\/wells\/([^/]+)(?:\/(info|fluids|aer|nearby))?\/?$/.exec(url.pathname);
    const other = m ? decodeURIComponent(m[1]) : "";
    if (other && other !== id && !/\/3d$/.test(url.pathname) && panel.plannerHref) window.open(panel.plannerHref(other), "_blank", "noopener");
  };
  const frame = (title: string, status: string | undefined, head: React.ReactNode, body: React.ReactNode) => panel
    ? <div className={"wt-panel" + (readOnly ? " wt-ro" : "")}><div className="wt-panelbar">{readOnly ? <span className="wt-ro-note">Read-only</span> : <button type="button" className="wt-full" onClick={panel.onFull}><ArrowUpRight size={16} aria-hidden="true" /> Open full page</button>}<button type="button" className="wt-x" aria-label="Close well page" onClick={panel.onClose}><X size={18} /></button></div><div className="wt-panelbody" onClickCapture={open3d}>{panel.tab === "3d" ? <div className="wx"><Well3DPage panel={{ id, onBack: () => (panel.onBack3d ? panel.onBack3d() : panel.onTab("info")) }} /></div> : <div className="wx">{head}{body}</div>}</div></div>
    : <WellTempPage title={title} status={status} head={head}>{body}</WellTempPage>;
  if (rows && !row && well === null) return frame("Well", undefined, null, <p className="portal-empty">That well is not in the Wells index.</p>);
  const name = row?.name || String(well?.name || "Well");
  const sk = statusKey(row?.status || "");
  const pill = { active: { label: "Active", Icon: CircleDot }, paused: { label: "Paused", Icon: PauseCircle }, completed: { label: /reviewed/i.test(row?.status || "") ? "Completed · reviewed" : "Completed", Icon: BadgeCheck }, other: { label: row?.status || "—", Icon: CircleDot } }[sk];
  const place = [row?.lsd, row?.field && `${row.field} field`, row?.province].filter(Boolean).join(" · ");
  const WellsIcon = ICONS[miniAppById("wells").icon];
  const head = <header className="wt-head">
    <AppIcon icon={WellsIcon} />
    <div className="wt-id"><h1>{name}</h1>{place && <p className="wt-loc"><MapPin size={14} aria-hidden="true" />{place}</p>}</div>
    {typeof well?.operatorLogo === "string" && /^https:\/\//.test(well.operatorLogo) && <img className="wt-oplogo" src={well.operatorLogo} alt={`${row?.operator || String(well.operator_name || "Operator")} logo`} loading="lazy" />}
    {row && <span className="wt-status" style={{ "--c": STATUS_COLORS[sk] } as React.CSSProperties}><pill.Icon size={15} aria-hidden="true" />{pill.label}</span>}
  </header>;
  return frame(name, row?.status, head, <>
    {askError && <p className="portal-empty" role="alert">{askError}</p>}
    {request?.status === "error" && <p className="portal-empty" role="alert">The last refresh failed: {request.error || "unknown error"}. Try again in a minute.</p>}
    <SectionNav label="Well sections" id={id} panel={go} to={pageUrl} items={sections.map((item) => ({ path: item.key, label: item.label, on: item === section }))} />
    {section.subs && <SectionNav sub label={`${section.label} sections`} id={id} panel={go} to={pageUrl} items={(subs || []).map((item) => ({ path: `${section.key}/${item.key}`, label: item.label, on: item === sub, count: item.count?.(ctx) }))} />}
    {section.needsDetail && !well ? <DetailWaiting well={well} request={request} /> : (sub ? sub.render(ctx) : section.render?.(ctx))}
  </>);
}
