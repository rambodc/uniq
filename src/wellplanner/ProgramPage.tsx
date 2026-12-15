import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Check, ChevronDown, CircleDot, MessageSquare, Pencil, RefreshCw, Send, X } from "lucide-react";
import PageShell from "../auth/Shell";
import { BrandLoader } from "../core/loaders";
import { FIELDS, TEMPLATE_1, columnLabel, productKey } from "../../functions/wellplanner.js";
import { renderProgram } from "../../functions/wellplanner-report.js";
import { act, errorText, exportPdf, grok, loadProgram, makeChanges, markReady, type MudSystem, type Program, type ProgramData, type Proposal } from "./api";
import { BASE, DesktopNote, ExampleBadge, Head, InlineConfirm, StatusChip, fmtDate, money, qty, useBack, useIsDesktop } from "./ui";

type Field = { id: string; label: string; kind: "text" | "textarea" | "list" | "rows" | "object"; columns?: string[]; keys?: string[]; page: number };
const FIELD = FIELDS as Record<string, Field>;
const PAGES = TEMPLATE_1.pages as unknown as { n: number; title: string; fields: { id: string }[] }[];
const memo = new Map<string, ProgramData>();
const pendingOn = (p: Program, n: number) => p.proposals.filter((x) => x.page === n && x.state === "pending");
const approved = (p: Program, n: number) => p.review.pages[n]?.state === "approved";
const allApproved = (p: Program) => PAGES.every((pg) => approved(p, pg.n));

/** /well-planner/p/:licence?page=N — the program review. page 0 is the mud system step. */
export default function ProgramPage() {
  const { licence = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const back = useBack(BASE);
  const desk = useIsDesktop();
  const [data, setData] = useState<ProgramData | null>(() => memo.get(licence) || null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(""), [actError, setActError] = useState("");
  const program = data?.program || null;
  const pageParam = params.get("page");
  const pageN = program ? (pageParam != null ? Number(pageParam) : program.mudSystem?.state === "approved" ? program.review.step || 1 : 0) : 0;

  const setProgram = (p: Program) => setData((d) => { if (!d) return d; const next = { ...d, program: p }; memo.set(licence, next); return next; });
  const prepare = async (p: Program, n: number, again = false) => {
    if (!n || p.mudSystem?.state !== "approved") return;
    if (!again && (p.review.pages[n]?.prepared || approved(p, n))) return;
    setBusy("prepare"); setActError("");
    try { setProgram(await grok(licence, "preparePage", { page: n, again })); } catch (e) { setActError(errorText(e)); } finally { setBusy(""); }
  };
  useEffect(() => {
    let live = true;
    loadProgram(licence).then((d) => {
      if (!live) return;
      memo.set(licence, d); setData(d);
      const n = pageParam != null ? Number(pageParam) : d.program.mudSystem?.state === "approved" ? d.program.review.step || 1 : 0;
      if (desk) void prepare(d.program, n);
    }).catch((e) => live && setError(errorText(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [licence]);

  const goTo = (n: number) => {
    setParams(n ? { page: String(n) } : { page: "0" });
    window.scrollTo(0, 0);
    if (program) void prepare(program, n);
  };
  const run = async (key: string, fn: () => Promise<Program>, after?: (p: Program) => void) => {
    setBusy(key); setActError("");
    try { const p = await fn(); setProgram(p); after?.(p); } catch (e) { setActError(errorText(e)); } finally { setBusy(""); }
  };

  const l = data?.licence;
  const mud = program?.mudSystem ? data?.mudSystems.find((m) => m.id === program.mudSystem!.id) || null : null;
  return <PageShell title={l?.name || "Program"} appId="wellPlanner" back onBack={back} hideHead>
    <div className="wp">
      {error && <p className="wp-error">{error}</p>}
      {!data && !error && <BrandLoader label="Loading the program…" />}
      {data && program && l && <>
        <Head eyebrow={"Well Planner · Licence " + l.licence} title={l.name} chip={<StatusChip status={program.status} />}
          actions={<><Link className="wp-btn" to={BASE + "/licence/" + l.licence}>Licence</Link><Link className="wp-btn" to={BASE + "/p/" + l.licence + "/history"}>History</Link></>} />
        <p className="wp-muted">{[l.operator, l.field, l.zone, "Rev " + program.rev, "Updated " + fmtDate(program.updatedAt) + (program.updatedBy ? " by " + program.updatedBy.name : "")].filter(Boolean).join(" · ")}</p>
        {actError && <p className="wp-error">{actError}</p>}
        <ReadyBar program={program} licence={licence} busy={busy} run={run} desk={desk} />
        {!desk ? <MobileSummary program={program} mud={mud} /> :
          <div className="wp-review">
            <aside className="wp-side">
              <MudPanel program={program} mud={mud} onOpen={() => goTo(0)} />
              <PageList program={program} current={pageN} onPick={goTo} />
              <Chat program={program} page={pageN || null} busy={busy === "chat"} onSend={(text) => run("chat", () => grok(licence, "chat", { text, page: pageN || null }))} />
            </aside>
            <main className="wp-main">
              {pageN === 0
                ? <MudStep data={data} busy={busy} run={run} licence={licence} onApproved={(p) => goTo(p.review.step || 1)} />
                : <PageReview key={pageN} data={data} n={pageN} busy={busy} run={run} licence={licence} prepare={(again) => prepare(program, pageN, again)} onNext={(p) => goTo(p.review.step)} />}
            </main>
          </div>}
      </>}
    </div>
  </PageShell>;
}

function MobileSummary({ program, mud }: { program: Program; mud: MudSystem | null }) {
  const done = PAGES.filter((p) => approved(program, p.n)).length;
  return <>
    <section className="wp-card">
      <h2 className="wp-card-title">Mud system</h2>
      <p className="wp-muted">{mud ? mud.name + (program.mudSystem?.state === "approved" ? "" : " · waiting for Yes/No") : "Not picked yet"}</p>
      <h2 className="wp-card-title">Pages</h2>
      <p className="wp-muted">{done} of {PAGES.length} approved</p>
    </section>
    <DesktopNote />
  </>;
}

function MudPanel({ program, mud, onOpen }: { program: Program; mud: MudSystem | null; onOpen: () => void }) {
  const m = program.mudSystem;
  return <section className="wp-card wp-side-card">
    <h2 className="wp-card-title">Mud system</h2>
    {m ? <div className="wp-side-mud"><b>{m.name}</b>{mud?.example && <ExampleBadge />}<small>{m.state === "approved" ? "Approved" + (m.approvedBy ? " by " + m.approvedBy.name : "") : "Waiting for Yes or No"}</small></div> : <p className="wp-muted">Not picked yet</p>}
    <div className="wp-actions">
      <button type="button" className="wp-btn is-small" onClick={onOpen}>Compare</button>
      <button type="button" className="wp-btn is-small" onClick={onOpen}>{m ? "Switch" : "Pick"}</button>
    </div>
  </section>;
}

function PageList({ program, current, onPick }: { program: Program; current: number; onPick: (n: number) => void }) {
  return <nav className="wp-card is-list wp-pages" aria-label="Pages">
    <button type="button" className={"wp-row" + (current === 0 ? " is-on" : "")} onClick={() => onPick(0)}>
      <span className="wp-page-n">00</span><span className="wp-row-text"><b>Mud system</b></span>
      {program.mudSystem?.state === "approved" ? <Check size={16} className="wp-ok" aria-label="Approved" /> : <CircleDot size={16} className="wp-todo" aria-label="To do" />}
    </button>
    {PAGES.map((p) => { const pend = pendingOn(program, p.n).length; return <button key={p.n} type="button" className={"wp-row" + (current === p.n ? " is-on" : "")} disabled={program.mudSystem?.state !== "approved"} onClick={() => onPick(p.n)}>
      <span className="wp-page-n">{String(p.n).padStart(2, "0")}</span><span className="wp-row-text"><b>{p.title}</b></span>
      {approved(program, p.n) ? <Check size={16} className="wp-ok" aria-label="Approved" /> : pend ? <span className="wp-count">{pend}</span> : null}
    </button>; })}
  </nav>;
}

function Chat({ program, page, busy, onSend }: { program: Program; page: number | null; busy: boolean; onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [program.chat.length]);
  const send = () => { const t = text.trim(); if (!t || busy) return; onSend(t); setText(""); };
  return <section className="wp-card wp-side-card wp-chatbox">
    <h2 className="wp-card-title"><MessageSquare size={13} aria-hidden="true" /> Ask Grok</h2>
    <div className="wp-chat" ref={box}>
      {!program.chat.length && <p className="wp-muted">Ask a question or ask for a change{page ? " on this page" : ""}. Changes come back as proposals to accept or reject.</p>}
      {program.chat.map((c, i) => <div key={i} className={"wp-msg is-" + c.role}><p>{c.text}</p>{c.proposals?.length ? <small>{c.proposals.length} proposal{c.proposals.length > 1 ? "s" : ""} added</small> : null}</div>)}
      {busy && <div className="wp-msg is-assistant"><BrandLoader label="Thinking…" /></div>}
    </div>
    <textarea rows={3} value={text} placeholder={page ? "e.g. Make the lateral density 1,080–1,120" : "Ask about this program"} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
    <button type="button" className="wp-btn is-small is-primary" disabled={busy || !text.trim()} onClick={send}><Send size={14} aria-hidden="true" />Send</button>
  </section>;
}

type Run = (key: string, fn: () => Promise<Program>, after?: (p: Program) => void) => Promise<void>;

function MudStep({ data, busy, run, licence, onApproved }: { data: ProgramData; busy: string; run: Run; licence: string; onApproved: (p: Program) => void }) {
  const p = data.program;
  const current = p.mudSystem?.state === "approved" ? p.mudSystem.id : null;
  const [sel, setSel] = useState<string>(p.mudSystem?.id || p.mudProposal?.id || data.mudSystems[0]?.id || "");
  const pick = data.mudSystems.find((m) => m.id === sel) || null;
  const cur = current ? data.mudSystems.find((m) => m.id === current) || null : null;
  const pending = p.mudSystem?.state === "pending" ? p.mudSystem : null;
  return <div className="wp-col">
    <div className="wp-step-head"><div><p className="portal-eyebrow">Step 1</p><h2>Mud system</h2></div>
      {!pending && <button type="button" className="wp-btn" disabled={!!busy} onClick={() => run("propose", () => grok(licence, "proposeMud"))}>{busy === "propose" ? "Thinking…" : "Ask Grok to propose"}</button>}
    </div>
    {busy === "propose" && <BrandLoader label="Looking at the well and the nearby UniqEnergy wells…" />}
    {pending && <section className="wp-card wp-follow-card">
      <p className="portal-eyebrow">{pending.by === "proposal" ? "Grok proposes" : "Picked"}</p>
      <h3 className="wp-big">{pending.name}</h3>
      {pending.reason && <p className="wp-desc">{pending.reason}</p>}
      <p className="wp-muted">{cur ? "Switch from " + cur.name + " to this system? Pages 1 and 6–11 go back to review." : "Use this mud system for the program?"}</p>
      <div className="wp-actions">
        <button type="button" className="wp-btn is-green" disabled={!!busy} onClick={() => run("yes", () => act(licence, "answerMud", { answer: "yes" }), onApproved)}>{busy === "yes" ? "Saving…" : "Yes"}</button>
        <button type="button" className="wp-btn" disabled={!!busy} onClick={() => run("no", () => act(licence, "answerMud", { answer: "no" }))}>No</button>
      </div>
    </section>}
    {!pending && <section className="wp-card is-list">
      <h2 className="wp-card-title">Pick one{cur ? " · current: " + cur.name : ""}</h2>
      {data.mudSystems.map((m) => <button key={m.id} type="button" className={"wp-row" + (sel === m.id ? " is-on" : "")} onClick={() => setSel(m.id)}>
        <span className={"wp-radio" + (sel === m.id ? " is-on" : "")} aria-hidden="true" />
        <span className="wp-row-text"><b>{m.name} {m.example && <ExampleBadge />}</b><small>{m.type} · {m.products.length} products · {m.intervals.map((i) => i.name).join(" · ")}</small></span>
        {m.id === current && <span className="wp-tag">Current</span>}
        {p.declined.includes(m.id) && <span className="wp-tag">Said No</span>}
        {p.mudProposal?.id === m.id && <span className="wp-tag">Proposed</span>}
      </button>)}
    </section>}
    {!pending && pick && <Compare a={cur} b={pick} showPricing={data.showPricing} />}
    {!pending && pick && pick.id !== current && <div className="wp-bar"><button type="button" className="wp-btn is-primary" disabled={!!busy} onClick={() => run("pick", () => act(licence, "pickMud", { id: pick.id, reason: p.mudProposal?.id === pick.id ? p.mudProposal.reason : "" }))}>{busy === "pick" ? "Saving…" : cur ? "Switch to " + pick.name : "Use " + pick.name}</button></div>}
    {p.mudProposal && !pending && sel === p.mudProposal.id && <p className="wp-muted">Why: {p.mudProposal.reason}</p>}
  </div>;
}

function Compare({ a, b, showPricing }: { a: MudSystem | null; b: MudSystem; showPricing: boolean }) {
  const tot = (m: MudSystem | null, name: string, unit: string) => { const pr = m?.products.find((x) => productKey(x) === productKey({ name, unit })); return pr ? Object.values(pr.qty || {}).reduce((s, v) => s + (Number(v) || 0), 0) : null; };
  const cost = (m: MudSystem | null) => (m ? m.products.reduce((s, x) => s + (x.price != null ? x.price * Object.values(x.qty || {}).reduce((t, v) => t + (Number(v) || 0), 0) : 0), 0) : 0);
  const keys = new Map<string, { name: string; unit: string }>();
  for (const m of [b, a]) for (const x of m?.products || []) keys.set(productKey(x), { name: x.name, unit: x.unit });
  const showA = a && a.id !== b.id;
  return <section className="wp-card is-table">
    <h2 className="wp-card-title">{showA ? "Compare · per well" : b.name + " · per well"}</h2>
    {b.description && <p className="wp-muted wp-desc">{b.description}</p>}
    <div className="wp-scroll-x"><table className="wp-table">
      <thead><tr><th>Product</th><th>Unit</th>{showA && <th className="is-num">{a!.name}</th>}<th className="is-num">{b.name}</th></tr></thead>
      <tbody>{[...keys.values()].map((k) => <tr key={k.name + k.unit}><td>{k.name}</td><td className="is-dim">{k.unit}</td>{showA && <td className="is-num">{qty(tot(a, k.name, k.unit))}</td>}<td className="is-num">{qty(tot(b, k.name, k.unit))}</td></tr>)}</tbody>
      {showPricing && <tfoot><tr><td colSpan={2}>Cost per well{b.example ? " (example)" : ""}</td>{showA && <td className="is-num">{money(cost(a))}</td>}<td className="is-num">{money(cost(b))}</td></tr></tfoot>}
    </table></div>
  </section>;
}

// ---------- one page ----------
function PageReview({ data, n, busy, run, licence, prepare, onNext }: { data: ProgramData; n: number; busy: string; run: Run; licence: string; prepare: (again?: boolean) => void; onNext: (p: Program) => void }) {
  const p = data.program;
  const pg = PAGES[n - 1];
  const pend = pendingOn(p, n);
  const recent = p.proposals.filter((x) => x.page === n && x.state !== "pending" && x.state !== "replaced").slice(-8);
  const [editing, setEditing] = useState(false);
  const isApproved = approved(p, n);
  const mud = data.mudSystems.find((m) => m.id === p.mudSystem?.id);
  return <div className="wp-col">
    <div className="wp-step-head"><div><p className="portal-eyebrow">Page {n} of {PAGES.length}</p><h2>{pg.title}</h2></div>
      <div className="wp-actions">
        {isApproved && <span className="wp-tag wp-ok-tag"><Check size={14} aria-hidden="true" />Approved</span>}
        <button type="button" className="wp-btn is-small" disabled={!!busy} onClick={() => prepare(true)}><RefreshCw size={14} aria-hidden="true" />Redo proposals</button>
        <button type="button" className="wp-btn is-small" aria-pressed={editing} onClick={() => setEditing(!editing)}><Pencil size={14} aria-hidden="true" />{editing ? "Done editing" : "Edit page"}</button>
      </div>
    </div>
    {busy === "prepare" && <BrandLoader label={"Writing proposals for " + pg.title.toLowerCase() + "…"} />}
    <div className="wp-page-grid">
      <Preview data={data} n={n} />
      <div className="wp-col">
        {pend.map((x, i) => <ProposalCard key={x.id} x={x} i={i + 1} busy={busy} onResolve={(decision, value) => run("res" + x.id, () => act(licence, "resolve", { id: x.id, decision, value }))} />)}
        {!pend.length && busy !== "prepare" && <p className="wp-muted">{p.review.pages[n]?.prepared ? "No proposals waiting on this page." : "No proposals yet."}</p>}
        {recent.length > 0 && <details className="wp-done"><summary>Resolved on this page ({recent.length})</summary>{recent.map((x) => <p key={x.id}><b>{FIELD[x.field]?.label}</b> · {x.state}{x.by ? " by " + x.by : ""}</p>)}</details>}
      </div>
    </div>
    {editing && <section className="wp-card"><h2 className="wp-card-title">Edit this page</h2>{pg.fields.map((f) => <DirectEdit key={f.id} f={FIELD[f.id]} value={p.values[f.id]} busy={busy} onSave={(value) => run("edit" + f.id, () => act(licence, "editValue", { field: f.id, value }))} />)}</section>}
    {n === 9 && data.showPricing && mud && <ProgramPrices p={p} rows={(p.values.products as Record<string, unknown>[] | undefined) || []} busy={busy} run={run} licence={licence} example={mud.example} />}
    <div className="wp-bar">
      {pend.length > 0 && <span className="wp-muted">Resolve {pend.length} proposal{pend.length > 1 ? "s" : ""} first</span>}
      {allApproved(p) && isApproved ? (p.status === "draft" ? <button type="button" className="wp-btn is-green" disabled={!!busy} onClick={() => run("ready", () => markReady(licence))}>{busy === "ready" ? "Saving…" : "Mark Ready"}</button> : <span className="wp-saved">Ready</span>) :
        <button type="button" className="wp-btn is-primary" disabled={!!busy || pend.length > 0} onClick={() => run("approve", () => act(licence, "approvePage", { page: n }), onNext)}>{busy === "approve" ? "Saving…" : isApproved ? "Next page" : "Approve and next"}</button>}
    </div>
  </div>;
}

function Preview({ data, n }: { data: ProgramData; n: number }) {
  const p = data.program;
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 816));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const html = useMemo(() => {
    const marks: Record<string, number> = {};
    pendingOn(p, n).forEach((x, i) => { marks[x.field] = i + 1; });
    const values = { ...p.values };
    for (const x of pendingOn(p, n)) values[x.field] = x.proposed;
    const mud = data.mudSystems.find((m) => m.id === p.mudSystem?.id);
    const out = renderProgram({ values, licence: data.licence, nearby: data.nearby, mudName: p.mudSystem?.name, prices: data.showPricing ? p.prices || {} : null, example: !!mud?.example, rev: "Rev " + p.rev, date: p.updatedAt, logo: window.location.origin + "/wellplanner/uniqenergy-logo.png", images: data.images, marks, only: [n] });
    return '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@300;400;500;600;700&display=swap"><style>html,body{margin:0;background:#f4f2ee}' + out.css + "</style></head><body class=\"wpr\">" + out.pages.map((x: { html: string }) => x.html).join("") + "</body></html>";
  }, [data, p, n]);
  return <div className="wp-preview" ref={wrap} style={{ height: 1056 * scale }}>
    <iframe title={"Page " + n + " preview"} srcDoc={html} sandbox="" style={{ width: 816, height: 1056, transform: "scale(" + scale + ")" }} />
  </div>;
}

function ProposalCard({ x, i, busy, onResolve }: { x: Proposal; i: number; busy: string; onResolve: (d: "accept" | "edit" | "reject", value?: unknown) => void }) {
  const f = FIELD[x.field];
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<unknown>(x.proposed);
  const mine = busy === "res" + x.id;
  return <section className="wp-card wp-proposal">
    <div className="wp-proposal-head"><span className="wp-pnum">{i}</span><b>{f?.label || x.field}</b>{x.source === "chat" && <span className="wp-tag">From chat</span>}</div>
    {x.reason && <p className="wp-muted wp-desc">{x.reason}</p>}
    {edit ? <FieldInput f={f} value={draft} onChange={setDraft} /> : <ValueView f={f} value={x.proposed} />}
    <div className="wp-actions">
      {edit ? <>
        <button type="button" className="wp-btn is-small is-primary" disabled={!!busy} onClick={() => onResolve("edit", draft)}>{mine ? "Saving…" : "Save edit"}</button>
        <button type="button" className="wp-btn is-small" onClick={() => { setEdit(false); setDraft(x.proposed); }}>Cancel</button>
      </> : <>
        <button type="button" className="wp-btn is-small is-green" disabled={!!busy} onClick={() => onResolve("accept")}><Check size={14} aria-hidden="true" />{mine ? "Saving…" : "Accept"}</button>
        <button type="button" className="wp-btn is-small" disabled={!!busy} onClick={() => setEdit(true)}><Pencil size={14} aria-hidden="true" />Edit</button>
        <button type="button" className="wp-btn is-small is-ghost-danger" disabled={!!busy} onClick={() => onResolve("reject")}><X size={14} aria-hidden="true" />Reject</button>
      </>}
    </div>
  </section>;
}

function DirectEdit({ f, value, busy, onSave }: { f: Field; value: unknown; busy: string; onSave: (v: unknown) => void }) {
  const [draft, setDraft] = useState<unknown>(value);
  const [open, setOpen] = useState(false);
  return <div className="wp-direct">
    <button type="button" className="wp-expand is-row" aria-expanded={open} onClick={() => { setOpen(!open); setDraft(value); }}><span>{f.label}</span><ChevronDown size={16} aria-hidden="true" /></button>
    {open && <div className="wp-col"><FieldInput f={f} value={draft} onChange={setDraft} /><div className="wp-actions"><button type="button" className="wp-btn is-small is-primary" disabled={!!busy} onClick={() => onSave(draft)}>{busy === "edit" + f.id ? "Saving…" : "Save"}</button></div></div>}
  </div>;
}

const asRows = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const asObj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const txt = (v: unknown) => (v == null ? "" : String(v));

function ValueView({ f, value }: { f?: Field; value: unknown }) {
  if (!f) return <pre className="wp-pre">{JSON.stringify(value, null, 1)}</pre>;
  if (f.kind === "text" || f.kind === "textarea") return <p className="wp-value">{txt(value) || "—"}</p>;
  if (f.kind === "list") return <ul className="wp-value-list">{(Array.isArray(value) ? value : []).map((s, i) => <li key={i}>{txt(s)}</li>)}</ul>;
  if (f.kind === "object") return <dl className="wp-value-kv">{(f.keys || []).map((k) => <div key={k}><dt>{columnLabel(k)}</dt><dd>{txt(asObj(value)[k]) || "—"}</dd></div>)}</dl>;
  return <div className="wp-scroll-x"><table className="wp-table is-compact"><thead><tr>{(f.columns || []).map((c) => <th key={c}>{columnLabel(c)}</th>)}</tr></thead>
    <tbody>{asRows(value).map((r, i) => <tr key={i}>{(f.columns || []).map((c) => <td key={c}>{txt(r[c])}</td>)}</tr>)}</tbody></table></div>;
}

function FieldInput({ f, value, onChange }: { f?: Field; value: unknown; onChange: (v: unknown) => void }) {
  if (!f) return null;
  if (f.kind === "text") return <div className="wp-edit"><input value={txt(value)} onChange={(e) => onChange(e.target.value)} /></div>;
  if (f.kind === "textarea") return <div className="wp-edit"><textarea rows={5} value={txt(value)} onChange={(e) => onChange(e.target.value)} /></div>;
  if (f.kind === "list") return <div className="wp-edit"><textarea rows={4} value={(Array.isArray(value) ? value : []).join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} /><small className="wp-muted">One per line</small></div>;
  if (f.kind === "object") return <div className="wp-form">{(f.keys || []).map((k) => <label key={k}>{columnLabel(k)}<input value={txt(asObj(value)[k])} onChange={(e) => onChange({ ...asObj(value), [k]: e.target.value })} /></label>)}</div>;
  const rows = asRows(value), cols = f.columns || [];
  const set = (i: number, c: string, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [c]: v } : r)));
  return <div className="wp-col"><div className="wp-scroll-x"><table className="wp-table">
    <thead><tr>{cols.map((c) => <th key={c}>{columnLabel(c)}</th>)}<th /></tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}><input value={txt(r[c])} onChange={(e) => set(i, c, e.target.value)} /></td>)}
      <td><button type="button" className="wp-icon-btn" aria-label="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))}><X size={14} /></button></td></tr>)}</tbody>
  </table></div><button type="button" className="wp-btn is-small" onClick={() => onChange([...rows, Object.fromEntries(cols.map((c) => [c, ""]))])}>Add row</button></div>;
}

function ProgramPrices({ p, rows, busy, run, licence, example }: { p: Program; rows: Record<string, unknown>[]; busy: string; run: Run; licence: string; example: boolean }) {
  const [edit, setEdit] = useState<{ key: string; value: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const prices = p.prices || {}, over = p.priceOverrides || {};
  if (!rows.length) return null;
  return <section className="wp-card is-table">
    <h2 className="wp-card-title">Program prices {example && <ExampleBadge label="Example pricing" />}</h2>
    <p className="wp-muted">Prices come from the mud system template. A program price here changes only this program.</p>
    <div className="wp-scroll-x"><table className="wp-table">
      <thead><tr><th>Product</th><th>Unit</th><th className="is-num">$/unit</th><th /></tr></thead>
      <tbody>{rows.map((r) => { const key = productKey(r); return <tr key={key}><td>{txt(r.name)}</td><td className="is-dim">{txt(r.unit)}</td>
        <td className="is-num">{edit?.key === key ? <input className="is-num" value={edit.value} onChange={(e) => setEdit({ key, value: e.target.value })} /> : money(prices[key] ?? null, true)}{over[key] && <small className="is-dim"> program</small>}</td>
        <td>{edit?.key === key
          ? <><button type="button" className="wp-btn is-small is-primary" disabled={!!busy} onClick={() => run("price", () => act(licence, "setPrice", { key, price: edit.value }), () => setEdit(null))}>Save</button> <button type="button" className="wp-btn is-small" onClick={() => setEdit(null)}>Cancel</button></>
          : confirm === key ? <InlineConfirm question="Go back to the template price?" yes="Yes" busy={!!busy} onYes={() => run("price", () => act(licence, "setPrice", { key, price: null }), () => setConfirm(null))} onNo={() => setConfirm(null)} />
          : <><button type="button" className="wp-btn is-small" onClick={() => setEdit({ key, value: prices[key] != null ? String(prices[key]) : "" })}>Change</button>{over[key] && <> <button type="button" className="wp-btn is-small" onClick={() => setConfirm(key)}>Reset</button></>}</>}</td></tr>; })}</tbody>
    </table></div>
  </section>;
}

/** Draft with every page approved: Mark Ready. Ready: Export PDF and Make changes (back to Draft as the next revision). */
function ReadyBar({ program, licence, busy, run, desk }: { program: Program; licence: string; busy: string; run: Run; desk: boolean }) {
  const [pdf, setPdf] = useState<string | null>(null), [pdfError, setPdfError] = useState(""), [making, setMaking] = useState(false), [ask, setAsk] = useState(false);
  if (program.status === "draft") {
    if (!allApproved(program) || program.mudSystem?.state !== "approved") return null;
    return <section className="wp-card wp-ready-card"><div className="wp-actions"><span className="wp-grow"><b>All {PAGES.length} pages approved.</b> Mark the program Ready to export the PDF.</span>
      <button type="button" className="wp-btn is-green" disabled={!!busy} onClick={() => run("ready", () => markReady(licence))}>{busy === "ready" ? "Saving…" : "Mark Ready"}</button></div></section>;
  }
  const exp = async () => {
    setMaking(true); setPdfError("");
    try { const r = await exportPdf(licence); setPdf(r.url); window.open(r.url, "_blank", "noopener"); } catch (e) { setPdfError(errorText(e)); } finally { setMaking(false); }
  };
  return <section className="wp-card wp-ready-card is-ready">
    <div className="wp-actions"><span className="wp-grow"><b>Ready · Rev {program.rev}</b>{program.readyAt ? " · " + fmtDate(program.readyAt) + (program.readyBy ? " by " + program.readyBy.name : "") : ""}</span>
      <button type="button" className="wp-btn is-primary" disabled={making} onClick={exp}>{making ? "Making the PDF…" : "Export PDF"}</button>
      {desk && !ask && <button type="button" className="wp-btn" disabled={!!busy} onClick={() => setAsk(true)}>Make changes</button>}
    </div>
    {making && <BrandLoader label="Making the PDF…" />}
    {pdf && !making && <p className="wp-muted">PDF ready: <a href={pdf} target="_blank" rel="noopener noreferrer">open Rev {program.rev} PDF</a></p>}
    {pdfError && <p className="wp-error">{pdfError}</p>}
    {ask && <InlineConfirm question={"This goes back to Draft as Rev " + (program.rev + 1) + ". Rev " + program.rev + " stays in History."} yes="Make changes" busy={busy === "changes"} onYes={() => run("changes", () => makeChanges(licence), () => setAsk(false))} onNo={() => setAsk(false)} />}
  </section>;
}
