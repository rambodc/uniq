import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CircleCheck, RefreshCw } from "lucide-react";
import { messageOf, photoCheckConsent, photoCheckStatus, type PhotoCheckStatus } from "../core/api";
import { useAuth } from "../auth/AuthContext";
import { PageShell } from "../auth/Shell";
import { miniAppById, type MiniAppId } from "../auth/miniApps";
import CameraStage from "./CameraStage";
import QrHandoff from "./QrHandoff";
import PhoneCheck from "./PhoneCheck";
import { isPhoneLike, type CameraState } from "./faceCapture";
import { Consent, Denied, type Phase } from "./parts";
import "./photocheck.css";

type View = "loading" | "error" | "consent" | "camera" | "denied" | "qr" | "open";
const SUCCESS_MS = 1400, REVEAL_MS = 1250, TOUCH_MS = 4 * 60_000;
const cacheKey = (app: MiniAppId, uid: string) => `photoCheck:${app}:${uid}`;
/** This tab already knows the check is not due (Never, or a pass that is still valid): open at once and confirm in the background. */
function cachedOpen(app: MiniAppId, uid: string | undefined) {
  if (!uid) return false;
  try {
    const value = JSON.parse(sessionStorage.getItem(cacheKey(app, uid)) || "null") as { frequency: string; validUntil: string | null } | null;
    return !!value && (value.frequency === "never" || (value.frequency !== "always" && !!value.validUntil && Date.parse(value.validUntil) > Date.now() + 5000));
  } catch { return false; }
}
function remember(app: MiniAppId, uid: string | undefined, status: Pick<PhotoCheckStatus, "frequency" | "validUntil"> | null) {
  if (!uid) return;
  try { if (status) sessionStorage.setItem(cacheKey(app, uid), JSON.stringify({ frequency: status.frequency, validUntil: status.validUntil })); else sessionStorage.removeItem(cacheKey(app, uid)); } catch { /* private mode */ }
}
const originOf = (el: Element | null) => { if (!el) return "50% 40%"; const r = el.getBoundingClientRect(); return `${Math.round(r.left + r.width / 2)}px ${Math.round(r.top + r.height / 2)}px`; };

/** Photo check in front of a mini app: consent once, then camera + location when a check is due, then the unlock opens into the app.
 *  The app's data rules need the pass the server writes, so this page is the way in, not the lock itself.
 *  With `enroll` (Profile → Face ID → Set up, `/profile/face-id/<app>`): the same consent and camera run now even when no check is due,
 *  the first photo becomes the reference face, and it returns to Profile instead of opening the app. */
export default function PhotoGate({ app, enroll = false, children }: { app: MiniAppId; enroll?: boolean; children?: ReactNode }) {
  const { isExternal } = useAuth();
  const { pathname } = useLocation();
  if (isExternal && !enroll) return <>{children}</>;
  const mini = miniAppById(app);
  const phone = pathname.match(new RegExp(`^${mini.route}/phone-check/([A-Za-z0-9_-]{32})$`));
  if (phone) return <PhoneCheck app={app} token={phone[1]} />;
  return <Gate app={app} enroll={enroll}>{children}</Gate>;
}

export const PROFILE_FACE_TAB = "/profile?tab=photocheck";

function Gate({ app, enroll, children }: { app: MiniAppId; enroll: boolean; children?: ReactNode }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const uid = user?.uid;
  const mini = miniAppById(app);
  const [view, setView] = useState<View>(() => (!enroll && cachedOpen(app, uid) ? "open" : "loading"));
  const [status, setStatus] = useState<PhotoCheckStatus | null>(null);
  const [phase, setPhase] = useState<Phase>(() => (!enroll && cachedOpen(app, uid) ? "done" : "preview"));
  const [already, setAlready] = useState(false);
  const [origin, setOrigin] = useState("50% 40%");
  const [problem, setProblem] = useState<CameraState>("denied");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [cameraKey, setCameraKey] = useState(0);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const lock = useCallback((next: PhotoCheckStatus) => {
    remember(app, uid, null);
    setPhase("preview"); setCameraKey((k) => k + 1);
    setView(next.consented ? "camera" : "consent");
  }, [app, uid]);

  useEffect(() => {
    let active = true;
    photoCheckStatus({ app, opening: true }).then((next) => {
      if (!active) return;
      setStatus(next);
      if (enroll) { if (next.enrolled) { setAlready(true); setView("open"); } else lock(next); return; }
      if (next.due) lock(next); else { remember(app, uid, next); setView("open"); setPhase("done"); }
    }, (error: unknown) => { if (active) { setFailure(messageOf(error, "Photo check could not start.")); setView((v) => (v === "open" ? v : "error")); } });
    return () => { active = false; };
  }, [app, uid, attempt, lock, enroll]);

  // While open: "Every 15 min" is kept alive while the page is in use; other passes relock when they end.
  useEffect(() => {
    if (enroll || view !== "open" || !status || status.frequency === "never") return;
    let active = true;
    const recheck = (touch: boolean) => photoCheckStatus({ app, touch }).then((next) => { if (!active) return; setStatus(next); if (next.due) lock(next); else remember(app, uid, next); }, () => undefined);
    const onVisible = () => { if (document.visibilityState === "visible") void recheck(status.frequency === "15m"); };
    document.addEventListener("visibilitychange", onVisible);
    const interval = status.frequency === "15m" ? window.setInterval(() => { if (document.visibilityState === "visible") void recheck(true); }, TOUCH_MS) : 0;
    const until = status.validUntil ? Date.parse(status.validUntil) - Date.now() + 1000 : 0;
    const timeout = status.frequency !== "15m" && until > 0 && until < 2 ** 31 ? window.setTimeout(() => void recheck(false), until) : 0;
    return () => { active = false; document.removeEventListener("visibilitychange", onVisible); window.clearInterval(interval); window.clearTimeout(timeout); };
  }, [view, status, app, uid, lock, enroll]);

  const unlock = useCallback((validUntil: string | null, from: Element | null) => {
    const next = status ? { ...status, due: false, consented: true, validUntil } : null;
    if (next) { setStatus(next); remember(app, uid, next); }
    setOrigin(originOf(from));
    setPhase("success");
    if (enroll) { timers.current.push(window.setTimeout(() => navigate(PROFILE_FACE_TAB, { replace: true }), SUCCESS_MS)); return; }
    timers.current.push(window.setTimeout(() => setPhase("reveal"), SUCCESS_MS));
    timers.current.push(window.setTimeout(() => { setPhase("done"); setView("open"); }, SUCCESS_MS + REVEAL_MS));
  }, [app, uid, status, enroll, navigate]);
  const onPassed = useCallback((result: { validUntil: string | null }, from: Element | null) => unlock(result.validUntil, from), [unlock]);
  const onQrDone = useCallback((from: Element | null) => {
    if (enroll) { unlock(null, from); return; }
    photoCheckStatus({ app }).then((next) => { if (!next.due) unlock(next.validUntil, from); else lock(next); }, () => setAttempt((n) => n + 1));
  }, [app, unlock, lock, enroll]);
  const onCameraProblem = useCallback((state: CameraState) => { setProblem(state); setView(state === "nocamera" && !isPhoneLike() ? "qr" : "denied"); }, []);
  const agree = async () => {
    setBusy(true); setFailure("");
    try { await photoCheckConsent(app); setStatus((s) => (s ? { ...s, consented: true } : s)); window.setTimeout(() => { setView("camera"); setBusy(false); }, 650); }
    catch (error) { setFailure(messageOf(error, "Your agreement could not be saved. Try again.")); setBusy(false); }
  };

  if (enroll && view === "open") return <PageShell title="Face ID" eyebrow={`${mini.name} · Face ID`} appId="profile" back backTo={PROFILE_FACE_TAB}>
    <div className="pc-stage"><div className="pc-error pc-rise" role="status"><CircleCheck size={28} aria-hidden="true" /><p className="pc-lede">{already ? `Your Face ID for ${mini.name} is already set up. To change it, ask a super admin to reset it.` : "Face ID is set up."}</p><Link className="pc-btn is-primary" to={PROFILE_FACE_TAB} replace>Back to settings</Link></div></div>
  </PageShell>;
  const mountApp = !enroll && (view === "open" || phase === "success" || phase === "reveal");
  const title = enroll ? (view === "consent" ? "Set up Face ID" : view === "denied" ? "Camera needed" : view === "qr" ? "Use your phone" : "Set up Face ID") : view === "consent" ? `Before you open ${mini.name}` : view === "denied" ? "Camera needed" : view === "qr" ? "Use your phone" : "Photo check";
  return <>
    {view !== "open" && <PageShell title={title} eyebrow={`${mini.name} · ${enroll ? "Face ID" : "Photo check"}`} appId={enroll ? "profile" : app} back backTo={enroll ? PROFILE_FACE_TAB : "/dashboard"}>
      <div className={`pc-stage${phase === "reveal" ? " is-leaving" : ""}`} key={view === "camera" ? `camera-${cameraKey}` : view}>
        {view === "loading" && <div className="pc-loading" role="status"><span className="pc-dots" aria-hidden="true"><i /><i /><i /></span><span className="pc-sr">Checking access…</span></div>}
        {view === "error" && <div className="pc-error pc-rise" role="alert"><p className="pc-lede">{failure}</p><button type="button" className="pc-btn is-primary" onClick={() => { setView("loading"); setAttempt((n) => n + 1); }}><RefreshCw size={18} aria-hidden="true" />Try again</button></div>}
        {view === "consent" && <Consent appName={mini.name} frequency={status?.frequency ?? "daily"} onAgree={() => void agree()} busy={busy} failure={failure} />}
        {view === "camera" && <CameraStage app={app} appName={mini.name} phase={phase} setPhase={setPhase} onPassed={onPassed} onCameraProblem={onCameraProblem} onUsePhone={isPhoneLike() ? undefined : () => setView("qr")} />}
        {view === "denied" && <Denied appName={mini.name} reason={problem === "nocamera" ? "nocamera" : "denied"} onRetry={() => { setPhase("preview"); setCameraKey((k) => k + 1); setView("camera"); }} onUsePhone={isPhoneLike() ? undefined : () => setView("qr")} />}
        {view === "qr" && <QrHandoff app={app} onDone={onQrDone} />}
      </div>
    </PageShell>}
    {mountApp && <div className={view === "open" ? "pc-revealed" : `pc-reveal${phase === "reveal" ? " is-on" : ""}`} style={view === "open" ? undefined : { "--o": origin } as CSSProperties}>{children}</div>}
  </>;
}
