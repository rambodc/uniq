import { Spinner } from "../core/loaders";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, CircleCheck, Inbox, ScanFace } from "lucide-react";
import { ICONS, findMiniApp } from "../auth/miniApps";
import { approveFaceRequest, messageOf } from "../core/api";
import Avatar from "../auth/Avatar";
import { dateOnly, whenFull, type FaceRequest } from "./activity";
import { UsersFrame, type TabCounts } from "./UsersTabs";

export type RequestsState = { rows: FaceRequest[]; loading: boolean; error: string; reload: () => Promise<void> };

/** `/users/requests`: people asking for their Face ID to be reset. Approve resets the reference face (inline confirm, no popup). */
export default function Requests({ counts, requests, toast }: { counts: TabCounts; requests: RequestsState; toast: (tone: "success" | "error", text: string) => void }) {
  const { rows } = requests;
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending");
  const approve = async (r: FaceRequest) => {
    setBusy(true);
    try { await approveFaceRequest({ app: r.app, uid: r.uid }); setConfirming(null); toast("success", `Face ID reset for ${r.name || r.email}. Their next photo check becomes the new one.`); await requests.reload(); }
    catch (cause) { toast("error", messageOf(cause, "The request could not be approved.")); }
    finally { setBusy(false); }
  };
  return <UsersFrame counts={counts} lead="People who asked for a new Face ID. Approving resets their reference face, so their next photo check becomes the new one.">
    {requests.error && <div className="users-alert" role="alert">{requests.error}</div>}
    <h2 className="ua-h2">Waiting for you <span>{pending.length}</span></h2>
    {requests.loading ? <div className="users-state" role="status"><span className="users-spinner" aria-hidden="true" /><p>Loading requests…</p></div> : pending.length === 0 ? <div className="users-state"><Inbox size={22} aria-hidden="true" /><p>No requests waiting.</p></div> : <ul className="ua-reqs">{pending.map((r) => {
      const app = findMiniApp(r.app); if (!app) return null; const I = ICONS[app.icon];
      return <li key={r.id} className="ua-req">
        <div className="ua-req-head">
          <Avatar src={r.photo} firstName="" lastName="" size={48} />
          <span className="ua-req-who"><Link to={`/users/${r.uid}/face`}><strong>{r.name}</strong></Link><span>{r.email}</span></span>
          <span className="ua-evchip is-check" style={{ "--accent": app.accent } as React.CSSProperties}><I size={13} aria-hidden="true" />{app.name}</span>
        </div>
        {r.reason && <p className="ua-req-reason">“{r.reason}”</p>}
        <div className="ua-req-foot">
          <span className="ua-req-when">Asked {whenFull(r.at)}</span>
          {confirming === r.id
            ? <span className="ua-req-confirm" role="group" aria-label="Confirm approval"><span>Reset {r.name.split(" ")[0]}&rsquo;s Face ID?</span><button type="button" className="users-btn is-small is-primary" disabled={busy} onClick={() => void approve(r)}>{busy ? <><Spinner size={14} />Approving…</> : "Yes, approve"}</button><button type="button" className="users-btn is-small" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button></span>
            : <button type="button" className="users-btn is-small is-primary" onClick={() => setConfirming(r.id)}><Check size={15} aria-hidden="true" />Approve</button>}
        </div>
      </li>;
    })}</ul>}
    {done.length > 0 && <><h2 className="ua-h2">Earlier <span>{done.length}</span></h2><ul className="ua-reqs is-done">{done.map((r) => <li key={r.id} className="ua-req">
      <div className="ua-req-head"><Avatar src={r.photo} firstName="" lastName="" size={40} /><span className="ua-req-who"><Link to={`/users/${r.uid}/face`}><strong>{r.name}</strong></Link><span>{r.email}</span></span><span className="ua-evchip is-ok"><CircleCheck size={13} aria-hidden="true" />Approved</span></div>
      {r.reason && <p className="ua-req-reason">“{r.reason}”</p>}
      <div className="ua-req-foot"><span className="ua-req-when"><ScanFace size={13} aria-hidden="true" /> Asked {dateOnly(r.at)} · approved {dateOnly(r.decidedAt)}{r.decidedBy ? ` by ${r.decidedBy}` : ""}</span></div>
    </li>)}</ul></>}
    <p className="ua-note">People ask from their own Profile settings. They can&rsquo;t reset their own Face ID, so every reset goes through a super admin.</p>
  </UsersFrame>;
}
