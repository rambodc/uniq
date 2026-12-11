import type { CSSProperties } from "react";
import { CalendarClock, Camera, Info, Repeat, ShieldOff, Timer } from "lucide-react";
import { ICONS, miniAppById, type MiniAppId } from "../auth/miniApps";
import type { PhotoCheckFrequency, UserRecord } from "../core/api";
import { AppIcon } from "../auth/AppIcon";
import "../photocheck/photocheck.css";

const OPTIONS: { id: PhotoCheckFrequency; label: string; note: string; Icon: typeof Repeat }[] = [
  { id: "always", label: "Every time", note: "Each time they open it", Icon: Repeat },
  { id: "15m", label: "Every 15 min", note: "After 15 minutes away", Icon: Timer },
  { id: "daily", label: "Once a day", note: "First open of the day", Icon: CalendarClock },
  { id: "never", label: "Never", note: "No photo needed", Icon: ShieldOff },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Edmonton" }) : null);

/** User Access: how often this person is photo-checked, per mini app that uses photo check (Wells for now). */
export default function PhotoCheckSection({ record, apps, value, onChange, disabled }: { record: UserRecord; apps: MiniAppId[]; value: Record<MiniAppId, PhotoCheckFrequency>; onChange: (app: MiniAppId, frequency: PhotoCheckFrequency) => void; disabled: boolean }) {
  return <section className="users-section pc-feature" aria-labelledby="users-sec-photo">
    <h2 id="users-sec-photo"><span className="pc-sec-icon" aria-hidden="true"><Camera size={15} /></span>Photo check</h2>
    <p className="users-field-hint pc-sec-lead">Ask for a camera photo and location before this person can open a mini app. Photos are kept 90 days and shown only in the Access log.</p>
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
      </div>;
    })}
    <p className="users-field-hint pc-more"><Info size={14} aria-hidden="true" />More mini apps will appear here when photo check is turned on for them.</p>
  </section>;
}
