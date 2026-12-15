import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { FileDown, History } from "lucide-react";
import PageShell from "../auth/Shell";
import { BrandLoader } from "../core/loaders";
import { errorText, loadHistory, restoreRev, type HistoryData } from "./api";
import { BASE, Head, InlineConfirm, StatusChip, fmtDate, useBack, useScrollMemory } from "./ui";

const when = (iso: string) => { const d = new Date(iso); return fmtDate(iso) + " · " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };

/** /well-planner/p/:licence/history — Ready revisions (PDFs, restore as a new Draft revision) and the change log. */
export default function HistoryPage() {
  const { licence = "" } = useParams();
  const back = useBack(BASE + "/p/" + licence);
  const [data, setData] = useState<HistoryData | null>(null), [error, setError] = useState("");
  const [ask, setAsk] = useState<number | null>(null), [busy, setBusy] = useState(false), [done, setDone] = useState("");
  useEffect(() => { loadHistory(licence).then(setData).catch((e) => setError(errorText(e))); }, [licence]);
  useScrollMemory("hist." + licence, !!data);
  const restore = async (rev: number) => {
    setBusy(true); setError("");
    try { const p = await restoreRev(licence, rev); setDone("Rev " + rev + " restored as Rev " + p.rev + " (Draft)."); setAsk(null); setData(await loadHistory(licence)); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <PageShell title="History" appId="wellPlanner" back onBack={back} hideHead>
    <div className="wp">
      <Head eyebrow={"Well Planner · Licence " + licence} title="Version history" chip={data ? <StatusChip status={data.status} /> : undefined} />
      {error && <p className="wp-error">{error}</p>}
      {done && <p className="wp-saved">{done}</p>}
      {!data && !error && <BrandLoader label="Loading…" />}
      {data && <>
        <section className="wp-card is-list">
          <h2 className="wp-card-title">Ready revisions</h2>
          {!data.revisions.length && <p className="wp-empty">No revision has been marked Ready yet.</p>}
          {data.revisions.map((r) => <div key={r.rev}>
            <div className="wp-row wp-hist-row">
              <span className="wp-row-icon"><History size={18} aria-hidden="true" /></span>
              <span className="wp-row-text"><b>Rev {r.rev}</b><small>Ready {fmtDate(r.at)} by {r.by}</small></span>
              {r.pdf && <a className="wp-btn is-small" href={r.pdf} target="_blank" rel="noopener noreferrer"><FileDown size={14} aria-hidden="true" />PDF</a>}
              <button type="button" className="wp-btn is-small" disabled={busy} onClick={() => setAsk(r.rev)}>Restore</button>
            </div>
            {ask === r.rev && <div style={{ padding: "0 18px 12px" }}><InlineConfirm question={"Restore Rev " + r.rev + "? The program goes back to Draft with Rev " + r.rev + "'s pages; the current version stays in this history."} yes="Restore" busy={busy} onYes={() => restore(r.rev)} onNo={() => setAsk(null)} /></div>}
          </div>)}
        </section>
        <section className="wp-card is-list">
          <h2 className="wp-card-title">Change log</h2>
          {data.changeLog.map((c, i) => <div key={i} className="wp-log"><small>{when(c.at)}</small><span>{c.note}<small> · {c.name}</small></span></div>)}
        </section>
      </>}
    </div>
  </PageShell>;
}
