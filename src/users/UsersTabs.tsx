import type { CSSProperties, ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { ScanFace, ScrollText, UserX, Users, type LucideIcon } from "lucide-react";
import { PageShell } from "../auth/Shell";

export type TabCounts = { users: number; disabled: number; requests: number };
const TABS: { to: string; end?: boolean; label: string; short: string; Icon: LucideIcon; color: string; count?: keyof TabCounts; alert?: boolean }[] = [
  { to: "/users", end: true, label: "Users", short: "Users", Icon: Users, color: "#2f8cff", count: "users" },
  { to: "/users/disabled", label: "Disabled accounts", short: "Disabled", Icon: UserX, color: "#e5484d", count: "disabled" },
  { to: "/users/access-log", label: "Access log", short: "Access log", Icon: ScrollText, color: "#f5a524" },
  { to: "/users/requests", label: "Requests", short: "Requests", Icon: ScanFace, color: "#9b6bff", count: "requests", alert: true },
];

/** The four top-level pages of User Access. Each tab is its own route (and its own page), not a switch inside one page. */
export function UsersTabs({ counts }: { counts: TabCounts }) {
  return <nav className="ua-tabs" aria-label="User Access sections">
    {TABS.map(({ to, end, label, short, Icon, color, count, alert }) => <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? "ua-tab is-active" : "ua-tab")} style={{ "--tab": color } as CSSProperties}>
      <span className="ua-tab-icon" aria-hidden="true"><Icon size={17} /></span>
      <span className="ua-tab-label"><span className="ua-long">{label}</span><span className="ua-short">{short}</span></span>
      {count && counts[count] > 0 && <span className={alert ? "ua-tab-count is-alert" : "ua-tab-count"}>{counts[count]}</span>}
    </NavLink>)}
  </nav>;
}

/** Shared frame for the four tabs: same top bar, logo and Back below the logo as every other mini app. */
export function UsersFrame({ counts, lead, children }: { counts: TabCounts; lead?: string; children: ReactNode }) {
  return <PageShell title="User Access" eyebrow="Super admin" appId="users" back>
    {lead && <p className="portal-lead users-lead">{lead}</p>}
    <UsersTabs counts={counts} />
    {children}
  </PageShell>;
}
