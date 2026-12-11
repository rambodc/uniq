import { Skel } from "../core/loaders";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Search, UserPlus, X } from "lucide-react";
import { USER_TYPE_LABELS } from "../auth/miniApps";
import type { UserRecord } from "../core/api";
import Avatar from "../auth/Avatar";
import { UsersFrame, type TabCounts } from "./UsersTabs";
import { fullName, matchesSearch } from "./userHelpers";

/** One row of the main list: photo, first and last name, email, type. Nothing else; the whole row opens the user's page. */
export function UserRow({ user }: { user: UserRecord }) {
  const name = fullName(user);
  return <li>
    <Link className={user.disabled ? "ua-row is-disabled" : "ua-row"} to={`/users/${encodeURIComponent(user.uid)}`} aria-label={`Open ${name}`}>
      <Avatar src={user.photo} firstName={user.firstName} lastName={user.lastName} size={48} />
      <span className="ua-row-id"><strong>{name}</strong><span>{user.email}</span></span>
      <span className={user.type === "super_admin" ? "ua-type is-admin" : "ua-type"}>{USER_TYPE_LABELS[user.type]}</span>
      <ChevronRight size={18} className="ua-go" aria-hidden="true" />
    </Link>
  </li>;
}

/** `/users` (active people) and `/users/disabled` (disabled people never show on the main list). */
export default function UserRows({ users, disabled, counts, loading }: { users: UserRecord[]; disabled: boolean; counts: TabCounts; loading: boolean }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => users.filter((u) => u.disabled === disabled && matchesSearch(u, query)), [users, disabled, query]);
  const total = disabled ? counts.disabled : counts.users;
  return <UsersFrame counts={counts} lead={disabled ? "People who can no longer sign in. Open one to enable the account again." : "Open a person to see their sign-ins, mini apps and Face ID, or to edit them."}>
    <div className="users-toolbar">
      <label className="users-search">
        <Search size={18} aria-hidden="true" />
        <span className="users-sr">Search users</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or email" autoComplete="off" />
        {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={16} aria-hidden="true" /></button>}
      </label>
      {!disabled && <Link className="users-btn is-primary users-new" to="/users/new"><UserPlus size={18} aria-hidden="true" />Invite user</Link>}
    </div>
    {loading && !users.length ? <ul className="ua-list" aria-busy="true" aria-label="Loading users">{[0, 1, 2, 3, 4, 5].map((i) => <li key={i}><div className="ua-row"><Skel w={48} h={48} circle /><span className="ua-row-id"><Skel w="40%" h={14} /><Skel w="60%" h={11} className="ld-gap" /></span><Skel w={74} h={22} r={11} /></div></li>)}</ul>
      : shown.length ? <>
        <p className="users-count" aria-live="polite">{query ? `${shown.length} of ${total}` : total} {disabled ? (total === 1 ? "disabled account" : "disabled accounts") : (total === 1 ? "user" : "users")}</p>
        <ul className="ua-list">{shown.map((u) => <UserRow key={u.uid} user={u} />)}</ul>
      </> : <div className="users-state"><p>{query ? `No ${disabled ? "disabled accounts" : "users"} match “${query.trim()}”.` : disabled ? "No disabled accounts." : "No users yet."}</p>{query && <button type="button" className="users-btn" onClick={() => setQuery("")}>Clear search</button>}</div>}
  </UsersFrame>;
}
