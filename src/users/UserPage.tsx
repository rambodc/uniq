import { Spinner } from "../core/loaders";
import { useEffect, useState, type CSSProperties } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import { Ban, Check, ChevronDown, ChevronRight, CircleUser, Clock, KeyRound, Pencil, RotateCcw, ScanFace, ScrollText, Send, ShieldCheck, TriangleAlert } from "lucide-react";
import { ICONS, PHOTO_CHECK_APP_IDS, USER_TYPE_LABELS, findMiniApp, miniAppById, type MiniAppId } from "../auth/miniApps";
import { approveFaceRequest, getUser, messageOf, sendUserInvite, setPhotoCheckFrequency, setBuilderReportButton, setWellsPricing, setUserDisabled, updateUser, type ActivityRow, type PhotoCheckFrequency, type UserRecord } from "../core/api";
import { useAuth } from "../auth/AuthContext";
import { PageShell } from "../auth/Shell";
import Avatar from "../auth/Avatar";
import ConfirmDialog from "../auth/ConfirmDialog";
import { FaceReference } from "./FaceReference";
import AppAccessList, { type AppAccessValue } from "./AppAccessList";
import ActivityList from "./ActivityList";
import { dateOnly, whenFull, type FaceRequest } from "./activity";
import { useActivityLog } from "./useActivityLog";
import type { RequestsState } from "./Requests";
import type { ToastTone } from "./Toasts";
import { fullName, inviteBadge } from "./userHelpers";

type Props = { users: UserRecord[]; loading: boolean; reload: () => Promise<void>; requests: RequestsState; toast: (tone: ToastTone, text: string) => void };
const TABS = [
  { path: "", label: "Overview", Icon: CircleUser, color: "#2f8cff" },
  { path: "access", label: "Access", Icon: ShieldCheck, color: "#12caa7" },
  { path: "face", label: "Face ID", Icon: ScanFace, color: "#9b6bff" },
  { path: "log", label: "Access log", Icon: ScrollText, color: "#f5a524" },
] as const;
const ago = (iso: string | null | undefined) => { if (!iso) return ""; const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000); return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`; };

/** `/users/:uid`, `/users/:uid/access`, `/users/:uid/face`, `/users/:uid/log`: one person on their own page, with Back to the list they came from. */
export default function UserPage({ users, loading, reload, requests, toast }: Props) {
  const { uid = "", tab = "" } = useParams();
  const listed = users.find((u) => u.uid === uid);
  const [fresh, setFresh] = useState<{ uid: string; user: UserRecord } | null>(null);
  const [missing, setMissing] = useState("");
  const [flip, setFlip] = useState<"disable" | "invite" | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    getUser(uid).then((result) => { if (active) setFresh({ uid, user: result.user }); }, (cause: unknown) => { if (active) setMissing(messageOf(cause, "That user could not be loaded.")); });
    return () => { active = false; };
  }, [uid, listed]);
  const user = fresh?.uid === uid ? { ...listed, ...fresh.user } : listed;
  const log = useActivityLog(user ? uid : undefined);
  if (!user) return <PageShell title="User" eyebrow="User Access" appId="users" back backTo="/users">{loading || !missing ? <div className="users-state" role="status"><span className="users-spinner" aria-hidden="true" /><p>Loading user…</p></div> : <div className="users-state"><p>{missing}</p><Link className="users-btn" to="/users">Back to users</Link></div>}</PageShell>;
  const name = fullName(user);
  const invite = inviteBadge(user);
  const base = `/users/${encodeURIComponent(user.uid)}`;
  const pendingRequest = requests.rows.find((r) => r.uid === user.uid && r.status === "pending");
  const people = new Map(users.map((u) => [u.uid, u]));
  async function act(work: () => Promise<[ToastTone, string]>, failure: string) {
    setBusy(true);
    try { const [tone, text] = await work(); toast(tone, text); await reload(); } catch (cause) { toast("error", messageOf(cause, failure)); } finally { setBusy(false); setFlip(null); }
  }
  const enable = () => void act(async () => { await setUserDisabled(user.uid, false); return ["success", `${name} is enabled again.`]; }, "That user could not be enabled.");
  const disable = () => void act(async () => { await setUserDisabled(user.uid, true); return ["success", `${name} is disabled.`]; }, "That user could not be disabled.");
  const sendInvite = () => void act(async () => { const { invite: sent } = await sendUserInvite(user.uid); return sent.sent ? ["success", `Invite sent to ${user.email}.`] : ["error", `The invite was not sent. ${sent.reason}`]; }, "The invite could not be sent.");
  return <PageShell title={name} eyebrow="User Access" appId="users" back backTo={user.disabled ? "/users/disabled" : "/users"}>
    <section className="ua-head" aria-label="Person">
      <Avatar src={user.photo} firstName={user.firstName} lastName={user.lastName} size={84} />
      <div className="ua-head-id">
        <p className="ua-head-name">{name}{user.you && <span className="user-badge is-you">You</span>}</p>
        <p className="ua-head-email">{user.email}</p>
        <div className="ua-head-badges">
          <span className={user.type === "super_admin" ? "ua-type is-admin" : "ua-type"}>{USER_TYPE_LABELS[user.type]}</span>
          <span className={user.disabled ? "user-badge is-danger" : "user-badge is-ok"}>{user.disabled ? "Disabled" : "Active"}</span>
          {invite && !user.disabled && <span className={`user-badge is-${invite.tone}`}>{invite.label}</span>}
        </div>
      </div>
      <div className="ua-head-actions">
        <Link className="users-btn is-small" to={`${base}/edit`}><Pencil size={15} aria-hidden="true" />Edit</Link>
        {!user.disabled && <button type="button" className="users-btn is-small" disabled={busy} onClick={() => setFlip("invite")}><Send size={15} aria-hidden="true" />{user.invite ? "Resend invite" : "Send invite"}</button>}
        {!user.you && (user.disabled
          ? <button type="button" className="users-btn is-small" disabled={busy} onClick={enable}>{busy ? <Spinner size={15} /> : <RotateCcw size={15} aria-hidden="true" />}Enable</button>
          : <button type="button" className="users-btn is-small is-danger-text" disabled={busy} onClick={() => setFlip("disable")}><Ban size={15} aria-hidden="true" />Disable</button>)}
      </div>
    </section>
    <nav className="ua-tabs is-sub" aria-label={`${name} sections`}>
      {TABS.map(({ path, label, Icon, color }) => <NavLink key={label} end to={path ? `${base}/${path}` : base} className={({ isActive }) => (isActive ? "ua-tab is-active" : "ua-tab")} style={{ "--tab": color } as CSSProperties}>
        <span className="ua-tab-icon" aria-hidden="true"><Icon size={17} /></span><span className="ua-tab-label">{label}</span>{label === "Face ID" && pendingRequest && <span className="ua-tab-count is-alert">1</span>}
      </NavLink>)}
    </nav>
    {tab === "" && <Overview user={user} log={log.rows} loading={log.loading} pending={!!pendingRequest} base={base} people={people} />}
    {tab === "access" && <Access key={JSON.stringify([user.miniApps, user.photoCheck])} user={user} toast={toast} base={base} reload={reload} />}
    {tab === "face" && <FaceId user={user} request={pendingRequest} requests={requests} toast={toast} />}
    {tab === "log" && <section aria-label="Access log">
      <p className="portal-lead users-lead">{name}&rsquo;s sign-ins and photo checks, newest first.</p>
      {log.error && <div className="users-alert" role="alert">{log.error}</div>}
      {log.loading ? <div className="users-state" role="status"><span className="users-spinner" aria-hidden="true" /><p>Loading…</p></div>
        : log.rows.length ? <ActivityList rows={log.rows} people={people} showPerson={false} /> : <div className="users-state"><p>No sign-ins or photo checks yet.</p></div>}
      {log.hasMore && <div className="mail-more"><button type="button" className="mail-more-button" disabled={log.loadingMore} onClick={() => void log.loadMore()}>{log.loadingMore ? <Spinner size={16} /> : <ChevronDown size={18} aria-hidden="true" />}{log.loadingMore ? "Loading…" : "Load 25 more"}</button></div>}
    </section>}
    <ConfirmDialog open={flip === "disable"} tone="danger" title={`Disable ${name}?`} body={`${user.email} won't be able to sign in or open any mini app until you enable the account again. Nothing is deleted.`} confirmLabel="Disable user" busy={busy} onConfirm={disable} onCancel={() => setFlip(null)} />
    <ConfirmDialog open={flip === "invite"} title={user.invite ? "Resend invite?" : "Send invite?"} body={`${user.email} will get an email with a link to set a password and sign in to uniqenergy.com.`} confirmLabel={user.invite ? "Resend invite" : "Send invite"} busyLabel="Sending…" busy={busy} onConfirm={sendInvite} onCancel={() => setFlip(null)} />
  </PageShell>;
}

function Overview({ user, log, loading, pending, base, people }: { user: UserRecord; log: ActivityRow[]; loading: boolean; pending: boolean; base: string; people: Map<string, UserRecord> }) {
  const rows = log;
  const lastDevice = rows.find((r) => r.kind === "signin");
  const wells = user.photoCheck?.wells;
  const apps = user.type === "super_admin" ? null : user.miniApps.filter((id) => findMiniApp(id));
  return <div className="ua-grid">
    {pending && <Link className="users-alert ua-span" to={`${base}/face`} role="alert"><TriangleAlert size={18} aria-hidden="true" /><span>{user.firstName} asked for a Face ID reset.</span><span className="users-link">Review</span></Link>}
    <section className="ua-card"><h2><span className="ua-h-icon" style={{ "--tab": "#2f8cff" } as CSSProperties}><KeyRound size={15} aria-hidden="true" /></span>Sign-in</h2>
      <dl className="ua-facts">
        <div><dt>Last login</dt><dd>{(user.lastLoginAt || user.lastSignInAt) ? <>{whenFull(user.lastLoginAt || user.lastSignInAt)}<small>{ago(user.lastLoginAt || user.lastSignInAt)}</small></> : "Never signed in"}</dd></div>
        <div><dt>Total logins</dt><dd><b className="ua-big">{user.loginCount ?? 0}</b><small>counted from Dec 11, 2026</small></dd></div>
        <div><dt>Last device</dt><dd>{lastDevice ? <>{[lastDevice.device?.kind, lastDevice.device?.browser].filter(Boolean).join(" · ")}<small>{lastDevice.area}</small></> : "—"}</dd></div>
        <div><dt>Account created</dt><dd>{dateOnly(user.createdAt)}{user.createdBy && <small>by {user.createdBy}</small>}</dd></div>
      </dl>
    </section>
    <section className="ua-card"><h2><span className="ua-h-icon" style={{ "--tab": "#12caa7" } as CSSProperties}><ShieldCheck size={15} aria-hidden="true" /></span>Access</h2>
      <dl className="ua-facts">
        <div><dt>Type</dt><dd>{USER_TYPE_LABELS[user.type]}</dd></div>
        <div><dt>Mini apps</dt><dd>{apps ? <span className="ua-chips">{apps.length ? apps.map((id) => <AppChip key={id} id={id} />) : <span className="user-chip is-muted">Profile only</span>}</span> : <span className="user-chip is-all">All mini apps</span>}</dd></div>
        <div><dt>Photo check</dt><dd>{wells ? <>{{ always: "Every time", "15m": "Every 15 min", daily: "Once a day", never: "Never" }[wells.frequency as PhotoCheckFrequency]}<small>{wells.face ? `Face ID set ${dateOnly(wells.face.enrolledAt)}` : "Face ID not set up yet"}</small></> : "Not used"}</dd></div>
      </dl>
      <Link className="ua-more" to={`${base}/access`}>Manage access<ChevronRight size={16} aria-hidden="true" /></Link>
    </section>
    <section className="ua-card ua-span"><h2><span className="ua-h-icon" style={{ "--tab": "#f5a524" } as CSSProperties}><Clock size={15} aria-hidden="true" /></span>Recent activity</h2>
      {loading ? <p className="users-field-hint">Loading…</p> : rows.length ? <><ActivityList rows={rows.slice(0, 4)} people={people} showPerson={false} /><Link className="ua-more" to={`${base}/log`}>See the full access log<ChevronRight size={16} aria-hidden="true" /></Link></> : <p className="users-field-hint">No sign-ins yet.</p>}
    </section>
  </div>;
}

function AppChip({ id }: { id: MiniAppId }) {
  const app = findMiniApp(id); if (!app) return null; const I = ICONS[app.icon];
  return <span className="pc-appchip" style={{ "--accent": app.accent } as CSSProperties}><I size={14} aria-hidden="true" />{app.name}</span>;
}

function Access({ user, toast, base, reload }: { user: UserRecord; toast: Props["toast"]; base: string; reload: () => Promise<void> }) {
  const { refreshAccess } = useAuth();
  const initial = (): AppAccessValue => ({ apps: [...user.miniApps], checks: Object.fromEntries(PHOTO_CHECK_APP_IDS.map((id) => [id, user.photoCheck?.[id]?.frequency ?? "daily"])) as Record<MiniAppId, PhotoCheckFrequency>, pricing: user.wellsPricing === true, reportButton: user.builderReportButton === true });
  const [value, setValue] = useState<AppAccessValue>(initial);
  const [busy, setBusy] = useState(false);
  const start = initial();
  const admin = user.type === "super_admin";
  const appsChanged = JSON.stringify([...value.apps].sort()) !== JSON.stringify([...start.apps].sort());
  const checksChanged = (PHOTO_CHECK_APP_IDS as readonly MiniAppId[]).filter((id) => value.checks[id] !== start.checks[id]);
  const pricingChanged = value.pricing !== start.pricing;
  const reportBtnChanged = admin && (value.reportButton === true) !== (start.reportButton === true);
  const dirty = appsChanged || checksChanged.length > 0 || pricingChanged || reportBtnChanged;
  async function save() {
    setBusy(true);
    try {
      if (appsChanged) await updateUser(user.uid, { firstName: user.firstName, lastName: user.lastName, email: user.email, type: user.type, miniApps: value.apps });
      for (const app of checksChanged) await setPhotoCheckFrequency({ uid: user.uid, app, frequency: value.checks[app] });
      if (pricingChanged) await setWellsPricing({ uid: user.uid, on: value.pricing });
      if (reportBtnChanged) await setBuilderReportButton({ uid: user.uid, on: value.reportButton === true });
      if (user.you && (pricingChanged || reportBtnChanged)) await refreshAccess();
      toast("success", `Access saved for ${fullName(user)}.`);
      await reload();
    } catch (cause) { toast("error", messageOf(cause, "Access could not be saved.")); } finally { setBusy(false); }
  }
  return <section className="ua-card" aria-label="Mini app access">
    <h2><span className="ua-h-icon" style={{ "--tab": "#12caa7" } as CSSProperties}><ShieldCheck size={15} aria-hidden="true" /></span>Mini apps</h2>
    {user.you && !admin && <p className="users-field-hint">Ask another super admin to change your own access.</p>}
    <AppAccessList admin={admin} value={value} onChange={setValue} photoCheck={user.photoCheck} faceHref={`${base}/face`} disabled={busy || (user.you && !admin)} />
    {dirty && <div className="users-form-bar"><button type="button" className="users-btn" disabled={busy} onClick={() => setValue(initial())}>Undo</button><button type="button" className="users-btn is-primary" disabled={busy} onClick={() => void save()}>{busy ? <><Spinner size={15} />Saving…</> : "Save changes"}</button></div>}
  </section>;
}

function FaceId({ user, request, requests, toast }: { user: UserRecord; request?: FaceRequest; requests: RequestsState; toast: Props["toast"] }) {
  const apps = (PHOTO_CHECK_APP_IDS as readonly MiniAppId[]).filter((id) => user.type === "super_admin" || user.miniApps.includes(id));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  async function approve(r: FaceRequest) {
    setBusy(true);
    try { await approveFaceRequest({ app: r.app, uid: r.uid }); setConfirm(false); toast("success", "Approved. Their next photo check becomes the new Face ID."); await requests.reload(); }
    catch (cause) { toast("error", messageOf(cause, "The request could not be approved.")); } finally { setBusy(false); }
  }
  return <div className="ua-stack">
    {request && <div className="ua-req-banner" role="status"><TriangleAlert size={18} aria-hidden="true" /><div><strong>{user.firstName} asked for a Face ID reset</strong><span>{request.reason ? `“${request.reason}” · ` : ""}{whenFull(request.at)}</span></div>
      {confirm ? <span className="ua-req-confirm"><span>Reset the reference face?</span><button type="button" className="users-btn is-small is-primary" disabled={busy} onClick={() => void approve(request)}>{busy ? <><Spinner size={14} />Approving…</> : "Yes, approve"}</button><button type="button" className="users-btn is-small" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button></span>
        : <button type="button" className="users-btn is-small is-primary" onClick={() => setConfirm(true)}><Check size={15} aria-hidden="true" />Approve</button>}
    </div>}
    <section className="ua-card" aria-label="Face ID"><h2><span className="ua-h-icon" style={{ "--tab": "#9b6bff" } as CSSProperties}><ScanFace size={15} aria-hidden="true" /></span>Face ID</h2>
      <p className="users-field-hint">The reference face comes from the person&rsquo;s first photo check (or their own setup in Profile), and later checks must match it. Only a super admin can reset it; people ask from their own settings. How often photo check runs is set on the Access tab.{user.type === "super_admin" ? " Super admins don't have to set up Face ID; until they do, Wells opens without a photo check." : ""}</p>
      {apps.length === 0 ? <p className="users-field-hint">Turn on a mini app that uses photo check (Wells) on the Access tab first.</p> : apps.map((id) => <div key={id} className="ua-faceapp">
        <p className="ua-opt-title">{miniAppById(id).name}</p>
        <FaceReference key={`${id}-${user.photoCheck?.[id]?.face?.enrolledAt ?? "none"}`} uid={user.uid} app={id} info={user.photoCheck?.[id]} />
      </div>)}
    </section>
  </div>;
}
