import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { AppIcon } from "./AppIcon";
import { ICONS, MINI_APPS } from "./miniApps";
import Shell from "./Shell";
import DashIconMock from "./DashIconMock";

/* MOCKUP ONLY: preview.html?icons=a or ?icons=b shows a new icon direction. */
const iconDir = new URLSearchParams(location.search).get("icons");
const LIKELY_REMOVED = new Set(["aer", "uniqGroupLogo"]);

const greeting = (hour: number) => hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

export default function Dashboard() {
  const { can, profile } = useAuth();
  // Profile opens from the avatar in the top bar, so it has no tile here.
  const apps = MINI_APPS.filter((app) => app.id !== "profile" && can(app.id));
  return <Shell title={profile ? `${greeting(new Date().getHours())}, ${profile.firstName}` : "Dashboard"} eyebrow="Workspace" watermark>
    <section className="portal-tiles" data-count={apps.length <= 2 ? "few" : "grid"} data-n={apps.length} aria-label="Mini apps">
      {apps.map(({ id, route, name, icon, accent }, index) => {
        const Icon = ICONS[icon];
        return <Link key={id} className="portal-tile" style={{ "--accent": accent, "--i": index } as CSSProperties} to={route}>
          {iconDir === "a" || iconDir === "b" ? <span className={`portal-app-icon portal-tile-icon is-launcher dim-wrap dim-wrap-${iconDir}`}><DashIconMock id={id} dir={iconDir} /></span> : <AppIcon icon={Icon} launcher />}
          <span className="portal-tile-name">{id === "wells" && iconDir ? "Uniq Wells" : name}</span>{iconDir && LIKELY_REMOVED.has(id) && <span className="dim-note">likely removed</span>}
        </Link>;
      })}
    </section>
  </Shell>;
}
