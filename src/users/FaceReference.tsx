import { Skel, Spinner } from "../core/loaders";
import { useState } from "react";
import { CalendarClock, Repeat, RotateCcw, ScanFace, ShieldOff, Timer, TriangleAlert } from "lucide-react";
import type { MiniAppId } from "../auth/miniApps";
import { getPhotoCheckFace, messageOf, resetPhotoCheckFace, type PhotoCheckFrequency, type UserPhotoCheck } from "../core/api";
import "../photocheck/photocheck.css";

export const OPTIONS: { id: PhotoCheckFrequency; label: string; note: string; Icon: typeof Repeat }[] = [
  { id: "always", label: "Every time", note: "Each time they open it", Icon: Repeat },
  { id: "15m", label: "Every 15 min", note: "After 15 minutes away", Icon: Timer },
  { id: "daily", label: "Once a day", note: "First open of the day", Icon: CalendarClock },
  { id: "never", label: "Never", note: "No photo needed", Icon: ShieldOff },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Edmonton" }) : null);

/** The person's reference face for one mini app: the photo it came from, and Reset (confirmed inline, no popup). */
export function FaceReference({ uid, app, info }: { uid: string; app: MiniAppId; info: UserPhotoCheck | undefined }) {
  const [face, setFace] = useState(info?.face ?? null);
  const [big, setBig] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [note, setNote] = useState("");
  const view = async () => {
    setBusy(true); setViewing(true); setNote("");
    try { const result = await getPhotoCheckFace({ uid, app }); setBig(result.photo); if (!result.photo) setNote("The reference photo file is missing. Reset it so the next check enrolls again."); }
    catch (error) { setNote(messageOf(error, "The reference photo could not be loaded.")); }
    finally { setBusy(false); setViewing(false); }
  };
  const reset = async () => {
    setBusy(true); setNote("");
    try { await resetPhotoCheckFace({ uid, app }); setFace(null); setBig(null); setConfirming(false); setNote("Reset. Their next photo check becomes the new reference face."); }
    catch (error) { setNote(messageOf(error, "The reference face could not be reset.")); }
    finally { setBusy(false); }
  };
  return <div className="pc-faceref">
    <div className="pc-faceref-row">
      {viewing ? <Skel w={92} h={92} r={14} className="pc-faceref-thumb" /> : face?.thumb ? <img className={`pc-faceref-thumb${big ? " is-big" : ""}`} src={big || face.thumb} alt="Reference face" /> : <span className="pc-faceref-thumb is-empty" aria-hidden="true"><ScanFace size={22} /></span>}
      <div className="pc-faceref-text">
        <strong>Reference face</strong>
        <span>{face ? `Enrolled ${when(face.enrolledAt) ?? ""}; later checks must match it.` : "None yet. Their next photo check becomes the reference."}</span>
        {info?.lastMismatchAt && <span className="pc-faceref-warn"><TriangleAlert size={13} aria-hidden="true" />Last face mismatch {when(info.lastMismatchAt)}</span>}
      </div>
    </div>
    {face && !confirming && <div className="pc-faceref-actions">
      {!big && face.thumb && <button type="button" className="users-btn is-small" disabled={busy} onClick={() => void view()}>{viewing ? <><Spinner size={14} />Opening photo…</> : "View full photo"}</button>}
      <button type="button" className="users-btn is-small" disabled={busy} onClick={() => setConfirming(true)}><RotateCcw size={15} aria-hidden="true" />Reset reference face</button>
    </div>}
    {confirming && <div className="pc-faceref-confirm" role="group" aria-label="Confirm reset">
      <p>Reset the reference face? Their next photo check is asked right away and becomes the new reference.</p>
      <div className="pc-faceref-actions"><button type="button" className="users-btn is-small is-danger" disabled={busy} onClick={() => void reset()}>{busy ? <><Spinner size={14} />Resetting…</> : "Reset"}</button><button type="button" className="users-btn is-small" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button></div>
    </div>}
    {note && <p className="users-field-hint" role="status">{note}</p>}
  </div>;
}
