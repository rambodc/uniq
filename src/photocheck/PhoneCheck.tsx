import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock3, Monitor, ShieldCheck, TriangleAlert } from "lucide-react";
import { messageOf, photoCheckConsent, photoCheckQrClaim, photoCheckStatus, type PhotoCheckStatus } from "../core/api";
import { PageShell } from "../auth/Shell";
import { miniAppById, type MiniAppId } from "../auth/miniApps";
import CameraStage from "./CameraStage";
import type { CameraState } from "./faceCapture";
import { Consent, Denied, UnlockLock, type Phase } from "./parts";
import "./photocheck.css";

type View = "loading" | "error" | "consent" | "camera" | "denied" | "sent";

/** What the phone shows after scanning the computer's code: the same camera check, then "your computer is unlocking". */
export default function PhoneCheck({ app, token }: { app: MiniAppId; token: string }) {
  const mini = miniAppById(app);
  const [view, setView] = useState<View>("loading");
  const [computer, setComputer] = useState("your computer");
  const [status, setStatus] = useState<PhotoCheckStatus | null>(null);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>("preview");
  const [problem, setProblem] = useState<CameraState>("denied");
  const [key, setKey] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([photoCheckQrClaim(app, token), photoCheckStatus({ app })]).then(([claim, next]) => {
      if (!active) return;
      setComputer(claim.computer); setStatus(next); setView(next.consented ? "camera" : "consent");
    }, (error: unknown) => { if (active) { setFailure(messageOf(error, "That code could not be used.")); setView("error"); } });
    return () => { active = false; };
  }, [app, token]);
  const onPassed = useCallback(() => { setPhase("success"); window.setTimeout(() => setView("sent"), 1100); }, []);
  const onCameraProblem = useCallback((state: CameraState) => { setProblem(state); setView("denied"); }, []);
  const agree = async () => {
    setBusy(true); setFailure("");
    try { await photoCheckConsent(app); window.setTimeout(() => { setView("camera"); setBusy(false); }, 650); }
    catch (error) { setFailure(messageOf(error, "Your agreement could not be saved.")); setBusy(false); }
  };
  return <PageShell title="Photo check" eyebrow={`${mini.name} · from your computer`} appId={app} back backTo="/dashboard">
    <div className="pc-stage pc-rise" key={view === "camera" ? `camera-${key}` : view}>
      <div className="pc-phone">
        {view !== "error" && <p className="pc-link"><Monitor size={16} aria-hidden="true" />Unlocking <b>{computer}</b></p>}
        {view === "loading" && <div className="pc-loading" role="status"><span className="pc-dots" aria-hidden="true"><i /><i /><i /></span></div>}
        {view === "error" && <div className="pc-error" role="alert"><div className="pc-note is-warn"><TriangleAlert size={18} aria-hidden="true" /><div><strong>This code cannot be used</strong><p>{failure}</p></div></div><Link className="pc-btn" to={mini.route}>Open {mini.name} on this phone</Link></div>}
        {view === "consent" && <Consent appName={mini.name} frequency={status?.frequency ?? "daily"} onAgree={() => void agree()} busy={busy} failure={failure} />}
        {view === "camera" && <CameraStage app={app} appName="your computer" qrToken={token} phase={phase} setPhase={setPhase} onPassed={onPassed} onCameraProblem={onCameraProblem} />}
        {view === "denied" && <Denied appName={mini.name} reason={problem === "nocamera" ? "nocamera" : "denied"} onRetry={() => { setPhase("preview"); setKey((k) => k + 1); setView("camera"); }} />}
        {view === "sent" && <div className="pc-sent pc-rise">
          <div className="pc-lockdisc is-big"><i className="pc-ripple" /><i className="pc-ripple r2" /><UnlockLock open /></div>
          <h2>Sent. Your computer is unlocking.</h2>
          <p className="pc-lede">You can close this page. {mini.name} is opening on your computer now.</p>
          <span className="pc-pill"><ShieldCheck size={14} aria-hidden="true" />Logged and kept 90 days. Only super admins can see it.</span>
          <span className="pc-qr-exp"><Clock3 size={14} aria-hidden="true" />This code is now used up.</span>
        </div>}
      </div>
    </div>
  </PageShell>;
}
