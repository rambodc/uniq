import { Link } from "react-router-dom";

export type NavItem = { path: string; label: string; on: boolean; count?: number };

/** One row of tab links. On the full page they are router links (the URL is the tab); in the map's panel they call onPick. */
export default function SectionNav({ items, label, sub, id, panel, to }: { items: NavItem[]; label: string; sub?: boolean; id: string; panel?: (path: string) => void; to: (path: string) => string }) {
  return <nav className={`wx-tabs wt-tabs${sub ? " wt-subtabs" : ""}`} aria-label={label}>
    {items.map((item) => panel
      ? <a key={item.path} className={item.on ? "on" : ""} href={`/wells/${encodeURIComponent(id)}/${item.path}`} onClick={(e) => { e.preventDefault(); panel(item.path); }}>{item.label}{item.count ? <b>{item.count}</b> : null}</a>
      : <Link key={item.path} className={item.on ? "on" : ""} replace to={to(item.path)}>{item.label}{item.count ? <b>{item.count}</b> : null}</Link>)}
  </nav>;
}
