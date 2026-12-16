import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Globe, KeyRound, MapPin, Monitor, ScanFace, ShieldCheck, Smartphone, TriangleAlert } from "lucide-react";
import { ICONS, findMiniApp } from "../auth/miniApps";
import type { UserRecord } from "../core/api";
import Avatar from "../auth/Avatar";
import { dayLabel, deviceText, whenFull, type ActivityRow } from "./activity";

const FACE: Record<string, string> = { match: "Face matched", enrolled: "Reference enrolled", unsure: "Unsure match", mismatch: "Face doesn't match" };

/** Log lines grouped by day, newest first. `showPerson` is on for the company log and off on a single user's page. */
export default function ActivityList({ rows, people, showPerson }: { rows: ActivityRow[]; people: Map<string, UserRecord>; showPerson: boolean }) {
  const days = Array.from(new Set(rows.map((r) => dayLabel(r.at))));
  return <>{days.map((day) => <section key={day} className="ua-day"><h2>{day}</h2>
    <ul className="ua-log">{rows.filter((r) => dayLabel(r.at) === day).map((r) => {
      const person = people.get(r.uid);
      const app = r.app ? findMiniApp(r.app) ?? null : null; const AppIcon = app ? ICONS[app.icon] : null;
      const bad = r.face?.result === "mismatch"; const unsure = r.face?.result === "unsure";
      const body = <>
        {showPerson ? <Avatar src={person?.photo ?? null} firstName={person?.firstName ?? ""} lastName={person?.lastName ?? ""} size={40} />
          : <span className={r.kind === "signin" ? "ua-ev-icon is-signin" : "ua-ev-icon is-check"} aria-hidden="true">{r.kind === "signin" ? <KeyRound size={18} /> : <ScanFace size={18} />}</span>}
        <span className="ua-log-main">
          {showPerson ? <strong>{r.name}<small>{r.email}</small></strong> : <strong>{r.kind === "signin" ? "Signed in" : `Photo check · ${app?.name ?? "Wells"}`}</strong>}
          <span className="ua-log-when">{whenFull(r.at)}</span>
        </span>
        <span className="ua-log-event">
          {r.kind === "signin" ? <span className="ua-evchip is-signin"><KeyRound size={13} aria-hidden="true" />Signed in</span>
            : <span className="ua-evchip is-check" style={{ "--accent": app?.accent } as CSSProperties}>{AppIcon ? <AppIcon size={13} aria-hidden="true" /> : <ShieldCheck size={13} aria-hidden="true" />}Photo check{showPerson ? ` · ${app?.name}` : ""}</span>}
          {r.face && <span className={`ua-evchip ${bad ? "is-bad" : unsure ? "is-unsure" : "is-ok"}`}>{bad || unsure ? <TriangleAlert size={13} aria-hidden="true" /> : <ScanFace size={13} aria-hidden="true" />}{FACE[r.face.result]}</span>}
        </span>
        <span className="ua-log-meta">
          <span className="ua-log-dev">{r.device?.mobile ? <Smartphone size={14} aria-hidden="true" /> : <Monitor size={14} aria-hidden="true" />}{deviceText(r.device)}</span>
          <span className={r.locSource === "ip" ? "ua-log-area is-ip" : "ua-log-area"}>{r.locSource === "ip" ? <Globe size={14} aria-hidden="true" /> : <MapPin size={14} aria-hidden="true" />}{r.area}{r.locSource === "ip" && <em>IP area</em>}</span>
        </span>
      </>;
      // Photo checks open the existing entry page (with its map); sign-ins have no detail page.
      return <li key={r.id}>{r.kind === "photocheck" && r.app
        ? <Link className={`ua-logrow${bad ? " is-blocked" : unsure ? " is-unsure" : ""}`} to={`/users/access-log/${r.app}/${encodeURIComponent(r.id)}`}>{body}<ChevronRight size={18} className="ua-go" aria-hidden="true" /></Link>
        : <div className="ua-logrow is-plain">{body}<span className="ua-go-gap" aria-hidden="true" /></div>}</li>;
    })}</ul></section>)}</>;
}
