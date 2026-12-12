import { useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Camera, CameraOff, Check, Clock3, Info, LocateFixed, MapPin, RefreshCw, ScrollText, ShieldCheck, Smartphone, TriangleAlert } from "lucide-react";
import type { PhotoCheckFrequency } from "../core/api";
import { HINT_TEXT, WARN_HINTS, type CameraState, type Hint } from "./faceCapture";

export type Phase = "preview" | "flash" | "verify" | "success" | "reveal" | "done";
export const ORDER: Phase[] = ["preview", "flash", "verify", "success", "reveal", "done"];
export const at = (p: Phase, from: Phase) => ORDER.indexOf(p) >= ORDER.indexOf(from);
export const FREQUENCY_TEXT: Record<PhotoCheckFrequency, string> = { always: "every time you open it", "15m": "after 15 minutes away", daily: "once a day", never: "never" };

export function UnlockLock({ open }: { open: boolean }) {
  return <svg className={open ? "pc-lock is-open" : "pc-lock"} viewBox="0 0 64 64" aria-hidden="true">
    <path className="pc-shackle" d="M22 29V21a10 10 0 0 1 20 0v8" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
    <rect x="14" y="28" width="36" height="26" rx="8" fill="currentColor" />
    <circle cx="32" cy="39.5" r="3.4" fill="var(--pc-lock-hole)" /><rect x="30.4" y="40" width="3.2" height="8" rx="1.6" fill="var(--pc-lock-hole)" />
  </svg>;
}

export function Stepper({ phase }: { phase: Phase }) {
  const step = phase === "preview" ? 0 : phase === "flash" || phase === "verify" ? 1 : phase === "success" ? 2 : 3;
  return <ol className="pc-steps" aria-label="Steps">{["Camera", "Location", "Unlock"].map((label, i) => <li key={label} className={step > i ? "is-done" : step === i ? "is-now" : ""}>
    <span className="pc-step-dot">{step > i ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : i + 1}</span><span>{label}</span>
  </li>)}</ol>;
}

/** The live camera card: mirrored preview, oval guide with the fill ring, hints, small manual shutter, then flash → ticks → unlocked. */
export function CameraCard({ phase, camera, hint, still, videoRef, cardRef, ovalRef, onShoot, onTurnOn, failure, onRetry, appName }: {
  phase: Phase; camera: CameraState; hint: Hint; still: string | null; appName: string;
  videoRef: RefObject<HTMLVideoElement | null>; cardRef: RefObject<HTMLDivElement | null>; ovalRef: RefObject<HTMLDivElement | null>;
  onShoot: () => void; onTurnOn: () => void; failure: string; onRetry: () => void;
}) {
  const shot = at(phase, "flash");
  const warn = phase === "preview" && WARN_HINTS.includes(hint);
  const counting = phase === "preview" && hint === "lock";
  const cls = ["pc-cam", warn && "is-warn", warn && hint === "covered" && "is-covered", counting && "is-counting", shot && "is-shot", at(phase, "success") && "is-ok", camera === "starting" && "is-starting"].filter(Boolean).join(" ");
  return <div ref={cardRef} className={cls} data-phase={phase}>
    <video ref={videoRef} className="pc-feed" playsInline muted autoPlay aria-label="Camera preview" hidden={!!still} />
    {still && <img className="pc-feed" src={`data:image/jpeg;base64,${still}`} alt="You, as captured" />}
    <div ref={ovalRef} className="pc-oval" aria-hidden="true" />
    <i className="pc-corner tl" /><i className="pc-corner tr" /><i className="pc-corner bl" /><i className="pc-corner br" />
    <span className="pc-live"><i />{shot ? "Photo taken" : camera === "live" ? "Live · front camera" : camera === "off" ? "Camera off" : "Camera"}</span>
    {camera === "off" && !shot && phase === "preview" && <div className="pc-cam-wait pc-cam-off"><button type="button" className="pc-btn is-primary" onClick={onTurnOn}><Camera size={18} aria-hidden="true" />Turn on camera</button></div>}
    {camera === "starting" && !shot && <div className="pc-cam-wait"><p><span className="pc-dots"><i /><i /><i /></span>Starting the camera…</p></div>}
    {!shot && camera === "live" && <p className={`pc-hint${warn ? " is-warn" : ""}`} key={hint} aria-live="polite">{warn ? <TriangleAlert size={15} aria-hidden="true" /> : counting ? <Check size={15} aria-hidden="true" /> : null}{HINT_TEXT[hint]}</p>}
    {phase === "flash" && <div className="pc-flash" aria-hidden="true" />}
    {phase === "verify" && !failure && <ul className="pc-verify" aria-live="polite">
      <li style={{ "--d": "80ms" } as CSSProperties}><span><Camera size={16} aria-hidden="true" /></span>Photo saved<Check size={16} className="pc-tick" aria-hidden="true" /></li>
      <li style={{ "--d": "620ms" } as CSSProperties}><span><MapPin size={16} aria-hidden="true" /></span>Location captured<Check size={16} className="pc-tick" aria-hidden="true" /></li>
      <li style={{ "--d": "1160ms" } as CSSProperties}><span><ScrollText size={16} aria-hidden="true" /></span>Logged<Check size={16} className="pc-tick" aria-hidden="true" /></li>
    </ul>}
    {(phase === "success" || phase === "reveal") && <div className="pc-unlocked"><div className="pc-lockdisc"><i className="pc-ripple" /><i className="pc-ripple r2" /><UnlockLock open /></div><strong>Unlocked</strong><span>Opening {appName}…</span></div>}
    {phase === "preview" && camera === "live" && <button type="button" className="pc-shutter" onClick={onShoot} aria-label="Take the photo now"><i /></button>}
    {failure && <div className="pc-cam-error" role="alert"><p>{failure}</p><button type="button" className="pc-btn is-primary" onClick={onRetry}><RefreshCw size={18} aria-hidden="true" />Try again</button></div>}
  </div>;
}

function Row({ icon, tone, title, children }: { icon: ReactNode; tone: string; title: string; children: ReactNode }) {
  return <li className="pc-row" style={{ "--tone": tone } as CSSProperties}><span className="pc-row-icon">{icon}</span><div><strong>{title}</strong><p>{children}</p></div></li>;
}

export function Consent({ appName, frequency, onAgree, busy, failure }: { appName: string; frequency: PhotoCheckFrequency; onAgree: () => void; busy: boolean; failure: string }) {
  const [clicked, setAgreed] = useState(false);
  const agreed = clicked && !failure;
  return <div className="pc-consent pc-rise">
    <div className="pc-hero"><span className="pc-hero-badge"><ShieldCheck size={30} aria-hidden="true" /></span>
      <h2>{appName} access is photographed, located and logged</h2>
      <p>Before you open {appName} for the first time, please read and agree. You will only see this once.</p></div>
    <ul className="pc-rows">
      <Row icon={<Camera size={20} aria-hidden="true" />} tone="#17b8a8" title="Photo and face match">A photo is taken with your camera when a check is due. Your first photo becomes your reference face, and later photos must match it, checked on this device and our server. If the camera is blocked or the face does not match, {appName} stays locked.</Row>
      <Row icon={<MapPin size={20} aria-hidden="true" />} tone="#2899f5" title="Location">Your browser’s location is saved with it. If you block location, we log the approximate area of your network instead.</Row>
      <Row icon={<ScrollText size={20} aria-hidden="true" />} tone="#e5a50e" title="Log">Photos are kept for 90 days, then deleted. Only super admins can see the log.</Row>
    </ul>
    <p className="pc-freq"><Clock3 size={16} aria-hidden="true" />How often you are asked is set by a super admin. Yours is <b>{FREQUENCY_TEXT[frequency]}</b>.</p>
    {failure && <div className="portal-status error" role="alert">{failure}</div>}
    <div className="pc-actions">
      <button type="button" className={`pc-btn is-primary${agreed ? " is-done" : ""}`} disabled={busy} onClick={() => { setAgreed(true); onAgree(); }}><span className="pc-btn-in" key={String(agreed)}>{agreed ? <><Check size={18} strokeWidth={3} aria-hidden="true" />Agreed</> : <>I agree<ArrowRight size={18} aria-hidden="true" /></>}</span></button>
      <Link to="/dashboard" className="pc-btn">Not now</Link>
    </div>
    <p className="pc-fine">Your agreement is recorded with today’s date.</p>
  </div>;
}

export function LocNote({ status, accuracy }: { status: "pending" | "ok" | "blocked"; accuracy: number | null }) {
  if (status === "blocked") return <div className="pc-note is-warn" role="status"><TriangleAlert size={18} aria-hidden="true" /><div><strong>Location is blocked</strong><p>You can still continue. We will log the approximate area of your network instead.</p></div></div>;
  if (status === "pending") return <div className="pc-note is-ok" role="status"><LocateFixed size={18} aria-hidden="true" /><div><strong>Finding your location…</strong><p>Allow location if your browser asks.</p></div></div>;
  return <div className="pc-note is-ok" role="status"><LocateFixed size={18} aria-hidden="true" /><div><strong>Location found</strong><p>Accurate to ±{Math.round(accuracy ?? 0)} m</p></div></div>;
}

export function StatusList({ camera, location, logged }: { camera: CameraState; location: "pending" | "ok" | "blocked"; logged: boolean }) {
  return <ul className="pc-status">
    <li className={camera === "live" ? "is-done" : ""}><span><Camera size={16} aria-hidden="true" /></span>Camera<b>{camera === "live" ? "Ready" : camera === "off" ? "Off" : "Starting"}</b></li>
    <li className={location === "ok" ? "is-done" : location === "blocked" ? "is-warn" : ""}><span><MapPin size={16} aria-hidden="true" /></span>Location<b>{location === "ok" ? "Allowed" : location === "blocked" ? "Network area" : "Finding…"}</b></li>
    <li className={logged ? "is-done" : ""}><span><ScrollText size={16} aria-hidden="true" /></span>Log<b>{logged ? "Saved" : "After photo"}</b></li>
  </ul>;
}

export function Denied({ appName, reason, onRetry, onUsePhone }: { appName: string; reason: "denied" | "nocamera" | "busy" | "error"; onRetry: () => void; onUsePhone?: () => void }) {
  const why = reason === "nocamera" ? "this device has no camera we can use" : reason === "busy" ? "the camera is being used by another app" : reason === "error" ? "the camera could not be started" : "this browser is not letting us use the camera";
  return <div className="pc-denied pc-rise">
    <div className="pc-blocked-badge"><span className="pc-blocked-ring" /><CameraOff size={34} aria-hidden="true" /></div>
    <h2>{appName} is locked</h2>
    <p className="pc-lede">{appName} needs a photo to open, and {why}. Nobody can open {appName} without the check.</p>
    <ol className="pc-help">
      {reason === "busy" ? <li><span>1</span><div><strong>Close the other app</strong><p>Quit video calls or other apps that use the camera.</p></div></li> : <>
        <li><span>1</span><div><strong>Chrome or Edge</strong><p>Click the icon left of the address, then <b>Site settings</b> → <b>Camera</b> → <b>Allow</b>.</p></div></li>
        <li><span>2</span><div><strong>Mac: the Mac itself may be blocking the browser</strong><p>Open <b>System Settings</b> → <b>Privacy &amp; Security</b> → <b>Camera</b> and turn on your browser (Google Chrome, Safari or Edge). If there was no camera question at all, this is usually why. Then quit the browser fully and open it again.</p></div></li>
        <li><span>3</span><div><strong>iPhone or iPad (Safari)</strong><p>Tap <b>aA</b> in the address bar, then <b>Website Settings</b> → <b>Camera</b> → <b>Allow</b>.</p></div></li>
      </>}
      <li><span>{reason === "busy" ? 2 : 4}</span><div><strong>Then come back here</strong><p>Press Try again. The check starts right away.</p></div></li>
    </ol>
    <div className="pc-actions">
      <button type="button" className="pc-btn is-primary" onClick={onRetry}><RefreshCw size={18} aria-hidden="true" />Try again</button>
      {onUsePhone && <button type="button" className="pc-btn" onClick={onUsePhone}><Smartphone size={18} aria-hidden="true" />Use my phone instead</button>}
    </div>
  </div>;
}

export function Fine({ children }: { children: ReactNode }) {
  return <p className="pc-fine"><Info size={14} aria-hidden="true" />{children}</p>;
}
