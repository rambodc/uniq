import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { AppIcon } from "./AppIcon";
import { ICONS, MINI_APPS, USER_TYPE_LABELS } from "./miniApps";
import Avatar from "./Avatar";
import Shell from "./Shell";
import VoiceChat from "../voice/VoiceChat";
import { watchProfile } from "../aer/data";
import "../aer/aer.css";

const greeting = (hour: number) => hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

export default function Dashboard() {
  const { can, profile, type, user } = useAuth();
  const apps = MINI_APPS.filter((app) => can(app.id));
  const aerUnread = useAerUnread(user?.uid, can("aer"));
  return <><Shell title={profile ? `${greeting(new Date().getHours())}, ${profile.firstName}` : "Dashboard"} eyebrow="Workspace" watermark>
    {profile && <div className="portal-welcome">
      <Avatar src={profile.photo} firstName={profile.firstName} lastName={profile.lastName} size={56} />
      <p className="portal-lead">{type ? USER_TYPE_LABELS[type] : ""} · {profile.email}</p>
    </div>}
    <section className="portal-tiles" aria-label="Mini apps">
      {apps.map(({ id, route, name, icon, accent }) => {
        const Icon = ICONS[icon];
        return <Link key={id} className="portal-tile" style={{ "--accent": accent } as CSSProperties} to={route}>
          <AppIcon icon={Icon} launcher />
          {id === "aer" && aerUnread > 0 && <span className="aer-tile-badge" aria-label={`${aerUnread} new AER ${aerUnread === 1 ? "answer" : "answers"}`}>{aerUnread > 9 ? "9+" : aerUnread}</span>}
          <span className="portal-tile-name">{name}</span>
        </Link>;
      })}
    </section>
  </Shell>
  {type && <VoiceChat />}
  </>;
}

/** New AER answers for the dashboard tile badge (aer/{uid}.unreadCount, kept by the AER bot and aerMarkRead). */
function useAerUnread(uid: string | undefined, enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!uid || !enabled) return;
    return watchProfile(uid, (profile) => setCount(Number(profile.unreadCount) || 0));
  }, [uid, enabled]);
  return enabled ? count : 0;
}
