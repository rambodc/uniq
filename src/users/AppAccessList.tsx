import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Info, ScanFace, ShieldCheck } from "lucide-react";
import { ASSIGNABLE_MINI_APP_IDS, ICONS, PHOTO_CHECK_APP_IDS, miniAppById, type MiniAppId } from "../auth/miniApps";
import { AppIcon } from "../auth/AppIcon";
import type { PhotoCheckFrequency, UserPhotoCheck } from "../core/api";
import { dateOnly } from "./activity";
import { OPTIONS } from "./FaceReference";

export type AppAccessValue = { apps: MiniAppId[]; checks: Record<MiniAppId, PhotoCheckFrequency>; /** Wells: show prices next to quantities on the Inventory tab. */ pricing: boolean };
/** Real per-app features only (functions/miniApps.js MINI_APP_FEATURES). Today that is photo check on Wells; every other mini app has none. */
const hasOptions = (id: MiniAppId) => (PHOTO_CHECK_APP_IDS as readonly MiniAppId[]).includes(id);

/** One compact list: icon, name and a switch per mini app. Switching an app on opens its options right under the row; rows without options stay one line. */
export default function AppAccessList({ admin, value, onChange, photoCheck, faceHref, disabled = false }: { admin: boolean; value: AppAccessValue; onChange: (next: AppAccessValue) => void; photoCheck?: Partial<Record<MiniAppId, UserPhotoCheck>>; faceHref?: string; disabled?: boolean }) {
  const [open, setOpen] = useState<Set<MiniAppId>>(() => new Set((PHOTO_CHECK_APP_IDS as readonly MiniAppId[]).filter((id) => admin || value.apps.includes(id))));
  const toggleOpen = (id: MiniAppId) => setOpen((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  function flip(id: MiniAppId) {
    const on = value.apps.includes(id);
    onChange({ ...value, apps: on ? value.apps.filter((x) => x !== id) : [...value.apps, id] });
    if (!on && hasOptions(id)) setOpen((cur) => new Set(cur).add(id));
  }
  return <ul className="ua-apps" aria-label="Mini apps">
    {ASSIGNABLE_MINI_APP_IDS.map((id) => {
      const app = miniAppById(id); const I = ICONS[app.icon];
      const on = admin || value.apps.includes(id);
      const options = hasOptions(id);
      const expanded = on && options && open.has(id);
      const info = photoCheck?.[id];
      const freq = value.checks[id] ?? "daily";
      return <li key={id} className={`ua-app${on ? " is-on" : ""}${expanded ? " is-open" : ""}`} style={{ "--accent": app.accent } as CSSProperties}>
        <div className="ua-app-row">
          <button type="button" className="ua-app-main" aria-expanded={on && options ? expanded : undefined} disabled={!(on && options)} onClick={() => toggleOpen(id)}>
            <AppIcon icon={I} />
            <span className="ua-app-name">{app.name}</span>
            {on && !options && <span className="ua-app-none">No extra options</span>}
            {on && options && <span className="ua-app-sum">Photo check · {OPTIONS.find((o) => o.id === freq)?.label}{id === "wells" && value.pricing ? " · Pricing on" : ""}<ChevronDown size={16} className="ua-app-chev" aria-hidden="true" /></span>}
          </button>
          <button type="button" role="switch" aria-checked={on} aria-label={`${app.name} access`} className="ua-switch" disabled={admin || disabled} onClick={() => flip(id)}><span /></button>
        </div>
        {expanded && <div className="ua-app-opts">
          <p className="ua-opt-title" id={`opt-${id}`}>How often should photo check run?</p>
          <div className="ua-segs" role="radiogroup" aria-labelledby={`opt-${id}`}>
            {OPTIONS.map(({ id: option, label, Icon }) => <button key={option} type="button" role="radio" aria-checked={freq === option} className={freq === option ? "is-on" : ""} disabled={disabled} onClick={() => onChange({ ...value, checks: { ...value.checks, [id]: option } })}><Icon size={15} aria-hidden="true" />{label}{option === "daily" && <em>Default</em>}</button>)}
          </div>
          <p className="ua-opt-hint"><Info size={14} aria-hidden="true" />{OPTIONS.find((o) => o.id === freq)?.note}. {info?.face ? <>Face ID set {dateOnly(info.face.enrolledAt)}.</> : <>Face ID not set up yet; their first check creates it.</>}{" "}
            {faceHref && <Link to={faceHref}><ScanFace size={13} aria-hidden="true" />Face ID tab</Link>}</p>
          {id === "wells" && <div className="ua-opt-row">
            <div><p className="ua-opt-title" id="opt-pricing">Show pricing</p><p className="ua-opt-hint"><Info size={14} aria-hidden="true" />On: this person sees list prices next to quantities on a well&apos;s Inventory tab. Off: quantities only.</p></div>
            <button type="button" role="switch" aria-checked={value.pricing} aria-labelledby="opt-pricing" className="ua-switch" disabled={disabled} onClick={() => onChange({ ...value, pricing: !value.pricing })}><span /></button>
          </div>}
        </div>}
      </li>;
    })}
    <li className="ua-apps-foot"><ShieldCheck size={14} aria-hidden="true" />{admin ? "Super admins can open every mini app, including ones added later. Change their type to Staff to limit them." : "Profile is always available. New options appear here when a mini app gets them."}</li>
  </ul>;
}
