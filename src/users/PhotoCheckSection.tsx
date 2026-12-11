import { useState, type CSSProperties } from "react";
import { CalendarClock, Camera, Info, Repeat, RotateCcw, ScanFace, ShieldOff, Timer, TriangleAlert } from "lucide-react";
import { ICONS, miniAppById, type MiniAppId } from "../auth/miniApps";
import { getPhotoCheckFace, messageOf, resetPhotoCheckFace, type PhotoCheckFrequency, type UserPhotoCheck, type UserRecord } from "../core/api";
import { AppIcon } from "../auth/AppIcon";
import "../photocheck/photocheck.css";

const OPTIONS: { id: PhotoCheckFrequency; label: string; note: string; Icon: typeof Repeat }[] = [
  { id: "always", label: "Every time", note: "Each time they open it", Icon: Repeat },
  { id: "15m", label: "Every 15 min", note: "After 15 minutes away", Icon: Timer },
  { id: "daily", label: "Once a day", note: "First open of the day", Icon: CalendarClock },
  { id: "never", label: "Never", note: "No photo needed", Icon: ShieldOff },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Edmonton" }) : null);

/** The person's reference face for one mini app: the photo it came from, and Reset (confirmed inline, no popup). */
function FaceReference({ uid, app, info }: { uid: string; app: MiniAppId; info: UserPhotoCheck | undefined }) {
  const [face, setFace] = useState(info?.face ?? null);
  const [big, setBig] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const view = async () => {
    setBusy(true); setNote("");
    try { const result = await getPhotoCheckFace({ uid, app }); setBig(result.photo); if (!result.photo) setNote("The reference photo file is missing. Reset it so the next check enrolls again."); }
    catch (error) { setNote(messageOf(error, "The reference photo could not be loaded.")); }
    finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true); setNote("");
    try { await resetPhotoCheckFace({ uid, app }); setFace(null); setBig(null); setConfirming(false); setNote("Reset. Their next photo check becomes the new reference face."); }
    catch (error) { setNote(messageOf(error, "The reference face could not be reset.")); }
    finally { setBusy(false); }
  };
  return <div className="pc-faceref">
    <div className="pc-faceref-row">
      {face?.thumb ? <img className={`pc-faceref-thumb${big ? " is-big" : ""}`} src={big || face.thumb} alt="Reference face" /> : <span className="pc-faceref-thumb is-empty" aria-hidden="true"><ScanFace size={22} /></span>}
      <div className="pc-faceref-text">
        <strong>Reference face</strong>
        <span>{face ? `Enrolled ${when(face.enrolledAt) ?? ""}; later checks must match it.` : "None yet. Their next photo check becomes the reference."}</span>
        {info?.lastMismatchAt && <span className="pc-faceref-warn"><TriangleAlert size={13} aria-hidden="true" />Last face mismatch {when(info.lastMismatchAt)}</span>}
      </div>
    </div>
    {face && !confirming && <div className="pc-faceref-actions">
      {!big && face.thumb && <button type="button" className="users-btn is-small" disabled={busy} onClick={() => void view()}>View full photo</button>}
      <button type="button" className="users-btn is-small" disabled={busy} onClick={() => setConfirming(true)}><RotateCcw size={15} aria-hidden="true" />Reset reference face</button>
    </div>}
    {confirming && <div className="pc-faceref-confirm" role="group" aria-label="Confirm reset">
      <p>Reset the reference face? Their next photo check is asked right away and becomes the new reference.</p>
      <div className="pc-faceref-actions"><button type="button" className="users-btn is-small is-danger" disabled={busy} onClick={() => void reset()}>Reset</button><button type="button" className="users-btn is-small" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button></div>
    </div>}
    {note && <p className="users-field-hint" role="status">{note}</p>}
  </div>;
}

/** User Access: how often this person is photo-checked, per mini app that uses photo check (Wells for now). */
export default function PhotoCheckSection({ record, apps, value, onChange, disabled }: { record: UserRecord; apps: MiniAppId[]; value: Record<MiniAppId, PhotoCheckFrequency>; onChange: (app: MiniAppId, frequency: PhotoCheckFrequency) => void; disabled: boolean }) {
  return <section className="users-section pc-feature" aria-labelledby="users-sec-photo">
    <h2 id="users-sec-photo"><span className="pc-sec-icon" aria-hidden="true"><Camera size={15} /></span>Photo check</h2>
    <p className="users-field-hint pc-sec-lead">Ask for a camera photo and location before this person can open a mini app. Their face must match the reference face from their first check. Photos are kept 90 days and shown only in the Access log.</p>
    {apps.length === 0 && <p className="users-field-hint">Give them a mini app that uses photo check (Wells) to set it.</p>}
    {apps.map((id) => {
      const app = miniAppById(id); const Icon = ICONS[app.icon];
      const info = record.photoCheck?.[id];
      const meta = [info?.consentAt ? `Agreed ${when(info.consentAt)}` : "Not agreed yet", info?.lastCheckAt ? `last check ${when(info.lastCheckAt)}` : null].filter(Boolean).join(" · ");
      const pick = value[id] ?? "daily";
      return <div key={id} className="pc-app" style={{ "--accent": app.accent } as CSSProperties}>
        <div className="pc-app-head"><AppIcon icon={Icon} /><div><strong>{app.name}</strong><span>{meta}</span></div>{pick === "daily" ? <span className="user-badge">Default</span> : <span className="user-badge is-warn">Changed</span>}</div>
        <div className="pc-seg" role="radiogroup" aria-label={`${app.name} photo check`} style={{ "--i": OPTIONS.findIndex((o) => o.id === pick) } as CSSProperties}>
          <span className="pc-seg-thumb" aria-hidden="true" />
          {OPTIONS.map(({ id: option, label, note, Icon: OptionIcon }) => <button key={option} type="button" role="radio" aria-checked={pick === option} className={pick === option ? "is-on" : ""} disabled={disabled} onClick={() => onChange(id, option)}>
            <OptionIcon size={18} aria-hidden="true" /><strong>{label}</strong><small>{note}</small>{option === "daily" && <em>Default</em>}
          </button>)}
        </div>
        <FaceReference uid={record.uid} app={id} info={info} />
      </div>;
    })}
    <p className="users-field-hint pc-more"><Info size={14} aria-hidden="true" />More mini apps will appear here when photo check is turned on for them.</p>
  </section>;
}
