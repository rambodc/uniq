import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "./AuthContext";
import DashTileIcon from "./DashTileIcon";
import { MINI_APPS } from "./miniApps";
import Shell from "./Shell";

const greeting = (hour: number) => hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

export default function Dashboard() {
  const { can, profile } = useAuth();
  // Profile opens from the avatar in the top bar, so it has no tile here.
  const apps = MINI_APPS.filter((app) => app.id !== "profile" && can(app.id));
  return <Shell title={profile ? `${greeting(new Date().getHours())}, ${profile.firstName}` : "Dashboard"} eyebrow="Workspace" watermark>
    <section className="portal-tiles" data-count={apps.length <= 2 ? "few" : "grid"} data-n={apps.length} aria-label="Mini apps">
      {apps.map(({ id, route, name, accent }, index) => {
        return <Link key={id} className="portal-tile" style={{ "--accent": accent, "--i": index } as CSSProperties} to={route}>
          <span className="portal-app-icon portal-tile-icon is-launcher dash-tile-wrap"><DashTileIcon id={id} /></span>
          <span className="portal-tile-name">{id === "wells" ? "Uniq Wells" : name}</span>
        </Link>;
      })}
    </section>
  </Shell>;
}
