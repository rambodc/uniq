import { Spinner } from "../core/loaders";
import { useMemo, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { UserRecord } from "../core/api";
import ActivityList from "./ActivityList";
import { deviceText, type ActivityRow } from "./activity";
import { useActivityLog } from "./useActivityLog";
import { UsersFrame, type TabCounts } from "./UsersTabs";

type Filter = "all" | "signin" | "photocheck" | "issues";
const issues = (r: ActivityRow) => r.face?.result === "mismatch" || r.face?.result === "unsure";

/** `/users/access-log`: the whole company, every sign-in and photo check, newest first, 25 lines at a time. */
export default function CompanyLog({ users, counts }: { users: UserRecord[]; counts: TabCounts }) {
  const log = useActivityLog();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const people = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);
  const q = query.trim().toLowerCase();
  const rows = log.rows;
  const shown = rows.filter((r) => (filter === "all" || (filter === "issues" ? issues(r) : r.kind === filter)) && (!q || `${r.name} ${r.email} ${r.area} ${deviceText(r.device)}`.toLowerCase().includes(q)));
  const chips: [Filter, string, number][] = [["all", "Everything", rows.length], ["signin", "Sign-ins", rows.filter((r) => r.kind === "signin").length], ["photocheck", "Photo checks", rows.filter((r) => r.kind === "photocheck").length], ["issues", "Face issues", rows.filter(issues).length]];
  return <UsersFrame counts={counts} lead="Every sign-in and photo check across the company: who, when, on what device and where. Newest first.">
    <div className="users-toolbar">
      <label className="users-search"><Search size={18} aria-hidden="true" /><span className="users-sr">Search the log</span><input type="search" placeholder="Search person, place or device" value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={16} aria-hidden="true" /></button>}</label>
    </div>
    <div className="users-filters" role="group" aria-label="Filter the log">
      {chips.map(([id, label, n]) => <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? "users-filter is-active" : "users-filter"} onClick={() => setFilter(id)}>{label}<span>{n}</span></button>)}
    </div>
    {log.error && <div className="users-alert" role="alert">{log.error}</div>}
    {log.loading ? <div className="users-state" role="status"><span className="users-spinner" aria-hidden="true" /><p>Loading the access log…</p></div>
      : shown.length ? <ActivityList rows={shown} people={people} showPerson /> : <div className="users-state"><p>{rows.length ? "No loaded log lines match." : "No sign-ins or photo checks yet."}</p></div>}
    {log.hasMore && <div className="mail-more"><button type="button" className="mail-more-button" disabled={log.loadingMore} onClick={() => void log.loadMore()}>{log.loadingMore ? <Spinner size={16} /> : <ChevronDown size={18} aria-hidden="true" />}{log.loadingMore ? "Loading…" : "Load 25 more"}</button></div>}
    <p className="ua-note">Filters and search cover the {rows.length} lines loaded so far. Photo-check lines and photos are removed after 90 days. Sign-ins are logged from Dec 11, 2026.</p>
  </UsersFrame>;
}
