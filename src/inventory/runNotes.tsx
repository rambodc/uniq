import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, History, XCircle } from "lucide-react";
import { useLoad } from "./pages";
import { loadRunNotes, type RunNote, type RunState } from "./data";

/** Run notes: what each daily collection did, written by the routine after each run (inventoryBot/v2/views/runNotes, newest first).
 *  Closed by default: one row with the newest note's date and status. Opening it shows that note and the earlier days. No modal. */
const STATE: Record<RunState, { label: string; Icon: typeof CheckCircle2 }> = { ok: { label: "All good", Icon: CheckCircle2 }, warn: { label: "Needs a look", Icon: AlertTriangle }, error: { label: "Failed", Icon: XCircle } };
const TZ = "America/Edmonton";
/** "Tue, Dec 15, 2026, 7:55 AM MT" (the year is always shown). */
export const stamp = (iso: string) => {
  const d = new Date(iso); if (isNaN(+d)) return "";
  const date = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: TZ });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  return date + ", " + time + " MT";
};
const dayOnly = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: TZ });
const Pill = ({ state }: { state: RunState }) => { const { label, Icon } = STATE[state] || STATE.ok; return <span className={"rn-pill " + state}><Icon size={14} aria-hidden="true" />{label}</span>; };

function Body({ n }: { n: RunNote }) {
  return <div className="rn-body">
    {n.text && <p className="rn-text">{n.text}</p>}
    {n.items.length > 0 && <ul className="rn-items">{n.items.map((it, i) => { const { Icon } = STATE[it.state] || STATE.ok; return <li key={i} className={it.state}><Icon size={16} aria-hidden="true" /><b>{it.source}</b><span>{it.text}</span></li>; })}</ul>}
  </div>;
}

export function RunNotes() {
  const { data } = useLoad(loadRunNotes);
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const notes = data?.notes || [];
  if (!notes.length) return null;
  const [latest, ...older] = notes;
  return <section className={"rn-card " + latest.state + (open ? " is-open" : "")} aria-label="Run notes">
    <button type="button" className="rn-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
      <span className="rn-eyebrow"><History size={14} aria-hidden="true" />Run notes</span>
      <span className="rn-when">{stamp(latest.at)}</span><Pill state={latest.state} /><span className="rn-title">{latest.title}</span>
    </button>
    <div className={"rn-expand" + (open ? " is-open" : "")} aria-hidden={!open}><div className="rn-clip"><div className="rn-inner">
      <Body n={latest} />
      {older.length > 0 && <div className="rn-more">
        <p className="rn-morehead">Earlier days</p>
        <ul className="rn-list">{older.map((n) => { const isOpen = openId === n.id; return <li key={n.id} className={n.state + (isOpen ? " open" : "")}>
          <button type="button" className="rn-row" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? null : n.id)}>
            {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}<span className="rn-day">{dayOnly(n.at)}</span><Pill state={n.state} /><span className="rn-title">{n.title}</span></button>
          <div className={"rn-expand" + (isOpen ? " is-open" : "")} aria-hidden={!isOpen}><div className="rn-clip"><div className="rn-inner"><p className="rn-at">Finished {stamp(n.at)}</p><Body n={n} /></div></div></div>
        </li>; })}</ul>
      </div>}
    </div></div></div>
  </section>;
}
