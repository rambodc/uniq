import { Spinner } from "../core/loaders";
import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Clock, RotateCcw, ScanFace, Send } from "lucide-react";
import { getMyFaceId, messageOf, requestFaceReset, type MyFaceId } from "../core/api";
import { AppIcon } from "../auth/AppIcon";
import { ICONS, miniAppById, type MiniAppId } from "../auth/miniApps";

const FREQ: Record<string, string> = { always: "Every time you open it", "15m": "Every 15 minutes", daily: "Once a day", never: "Never (no photo needed)" };
/** Dates always show the year (owner rule, Dec 10, 2026). */
export const withYear = (iso: string | null | undefined, time = true) => (iso ? new Date(iso).toLocaleString("en-CA", time ? { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" } : { month: "long", day: "numeric", year: "numeric" }) : "—");

/** Profile → Face ID for one mini app: status, the reference photo and when it was set, how often checks run, Set up, and Request reset. */
export default function FaceIdPanel({ app }: { app: MiniAppId }) {
  const mini = miniAppById(app); const Icon = ICONS[mini.icon];
  const [info, setInfo] = useState<MyFaceId | null>(null);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    getMyFaceId(app).then((result) => { if (active) setInfo(result); }, (cause: unknown) => { if (active) setError(messageOf(cause, "Your Face ID could not be loaded.")); });
    return () => { active = false; };
  }, [app]);
  async function ask() {
    setBusy(true); setError("");
    try { await requestFaceReset({ app, reason }); setInfo((i) => (i ? { ...i, request: { status: "pending", at: new Date().toISOString(), reason, decidedAt: null, decidedBy: null } } : i)); setAsking(false); setNotice("Request sent. A super admin will reset it, then your next photo check sets the new one."); }
    catch (cause) { setError(messageOf(cause, "The request could not be sent.")); }
    finally { setBusy(false); }
  }
  const pending = info?.request?.status === "pending";
  return <div className="pp-block" style={{ "--accent": mini.accent } as CSSProperties}>
    <div className="pp-line pp-app-line"><AppIcon icon={Icon} /><span className="pp-disclosure-text"><strong>{mini.name}</strong><small>{info ? (info.enrolled ? "Face ID is set up" : info.required ? "Not set up yet" : "Optional for super admins") : "Loading…"}</small></span>
      {info && <span className={info.enrolled ? "pp-pill" : "pp-pill is-warn"}>{info.enrolled ? "Set up" : "Not set up"}</span>}</div>
    {error && <div className="portal-status error" role="alert">{error}</div>}
    {info && <>
      <div className="pp-face">
        {info.thumb ? <img className="pp-face-thumb" src={info.thumb} alt="Your reference face" /> : <span className="pp-face-thumb" aria-hidden="true"><ScanFace size={28} /></span>}
        <span className="pp-disclosure-text"><strong>Reference face</strong><small>{info.enrolled ? `Set ${withYear(info.enrolledAt)}. Later photo checks must match it.` : info.required ? `Your first photo check becomes it. You can set it up now so opening ${mini.name} is quicker.` : `Super admins don't have to set up Face ID. Once you do, ${mini.name} checks you like everyone else.`}</small></span>
      </div>
      <dl className="pp-facts pp-facts-3">
        <div><dt>How often</dt><dd>{FREQ[info.frequency] ?? info.frequency}</dd></div>
        <div><dt>Agreed to photo check</dt><dd>{info.consented ? "Yes" : "Not yet"}</dd></div>
        <div><dt>Current pass valid until</dt><dd>{info.frequency === "never" ? "No check needed" : withYear(info.validUntil)}</dd></div>
      </dl>
      <p className="pp-muted">A super admin sets how often you&rsquo;re checked.</p>
      {!info.enrolled && <Link className="button-primary pp-action" to={`/profile/face-id/${app}`}><ScanFace size={16} aria-hidden="true" /> Set up Face ID</Link>}
      {info.enrolled && pending && <p className="pp-muted pp-waiting"><Clock size={15} aria-hidden="true" /> Reset requested {withYear(info.request?.at)}. Waiting for a super admin.</p>}
      {info.enrolled && !pending && !asking && <button type="button" className="pp-action" onClick={() => setAsking(true)}><RotateCcw size={16} aria-hidden="true" /> Request reset</button>}
      {info.enrolled && !pending && asking && <div className="pp-form">
        <label>Why does it need a reset? (optional)<textarea value={reason} maxLength={300} rows={2} onChange={(event) => setReason(event.target.value)} placeholder="For example: new glasses, the photo was dark" /></label>
        <div className="portal-row"><button type="button" className="button-primary" disabled={busy} onClick={() => void ask()}>{busy ? <Spinner size={16} /> : <Send size={16} aria-hidden="true" />} {busy ? "Sending…" : "Send request"}</button><button type="button" disabled={busy} onClick={() => setAsking(false)}>Cancel</button></div>
        <p className="pp-muted">You can&rsquo;t reset your own Face ID. A super admin approves it.</p>
      </div>}
      {info.request?.status === "approved" && info.enrolled === false && <p className="pp-muted">Your last reset was approved {withYear(info.request.decidedAt)}{info.request.decidedBy ? ` by ${info.request.decidedBy}` : ""}.</p>}
      {notice && <div className="portal-status success" role="status">{notice}</div>}
    </>}
  </div>;
}
