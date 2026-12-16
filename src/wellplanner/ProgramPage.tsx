import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import PageShell from "../auth/Shell";
import { productKey } from "../../functions/wellplanner.js";
import { act, errorText, exportPdf, grok, loadProgram, makeChanges, markReady, type MudSystem, type Program, type ProgramData } from "./api";
import { BASE, DesktopNote, ExampleBadge, Head, InlineConfirm, StatusChip, fmtDate, money, qty, useBack, useIsDesktop, WpLoader } from "./ui";
import { AskBox, DocCanvas, PageRail, ReviewStrip, allApproved, isApproved, isTpl, layoutOf, visibleOf, type Layout, type Run } from "./Editor";

const memo = new Map<string, ProgramData>();
const txt = (v: unknown) => (v == null ? "" : String(v));

/** /well-planner/p/:licence?page=N — the program editor. page 0 is the mud system step; pages are template numbers or custom page ids. */
export default function ProgramPage() {
  const { licence = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const back = useBack(BASE + "/licence/" + licence);
  const desk = useIsDesktop();
  const [data, setData] = useState<ProgramData | null>(() => memo.get(licence) || null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(""), [actError, setActError] = useState("");
  const [jump, setJump] = useState<{ id: string; t: number } | null>(null);
  const [collapsed, setCollapsed] = useState(() => { try { return sessionStorage.getItem("wp.review.collapsed") === "1"; } catch { return false; } });
  const program = data?.program || null;
  const layout = useMemo<Layout | null>(() => (program ? layoutOf(program) : null), [program]);
  const mudApproved = program?.mudSystem?.state === "approved";
  const pageParam = params.get("page");
  const vis = program ? visibleOf(program) : [];
  let page = program ? (pageParam != null ? pageParam : mudApproved ? String(program.review.step || 1) : "0") : "0";
  if (page !== "0" && program && !vis.includes(page)) page = vis[0] || "0";

  const setProgram = (p: Program) => setData((d) => { if (!d) return d; const next = { ...d, program: p }; memo.set(licence, next); return next; });
  const prepare = async (p: Program, k: string, again = false) => {
    if (!isTpl(k) || p.mudSystem?.state !== "approved") return;
    if (!again && (p.review.pages[k]?.prepared || isApproved(p, k))) return;
    setBusy("prepare"); setActError("");
    try { setProgram(await grok(licence, "preparePage", { page: Number(k), again })); } catch (e) { setActError(errorText(e)); } finally { setBusy(""); }
  };
  useEffect(() => {
    let live = true;
    loadProgram(licence).then((d) => {
      if (!live) return;
      memo.set(licence, d); setData(d);
      const k = pageParam != null ? pageParam : d.program.mudSystem?.state === "approved" ? String(d.program.review.step || 1) : "0";
      if (desk) void prepare(d.program, k);
    }).catch((e) => live && setError(errorText(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [licence]);

  // page changes replace the URL entry, so Back leaves the editor in one step
  const setPage = useCallback((k: string) => setParams({ page: k }, { replace: true }), [setParams]);
  const goTo = (k: string, doPrepare = true) => { setPage(k); if (doPrepare && program) void prepare(program, k); };
  const run: Run = async (key, fn, after) => {
    setBusy(key); setActError("");
    try { const p = await fn(); setProgram(p); after?.(p); } catch (e) { setActError(errorText(e)); } finally { setBusy(""); }
  };
  const onLayout = (l: Layout, note: string, select?: string) => run("layout", () => act(licence, "setLayout", { layout: l, note }), () => { if (select) setPage(select); });

  // the editor fills the window below the page head
  const wrap = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(720);
  useLayoutEffect(() => {
    const fit = () => { const el = wrap.current; if (el) setHeight(Math.max(560, window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - 18)); };
    fit(); window.addEventListener("resize", fit); return () => window.removeEventListener("resize", fit);
  }, [data, desk, actError]);

  const l = data?.licence;
  const mud = program?.mudSystem ? data?.mudSystems.find((m) => m.id === program.mudSystem!.id) || null : null;
  const docView = page !== "0" && mudApproved;
  return <PageShell title={l?.name || "Program"} appId="wellPlanner" back onBack={back} hideHead>
    <div className="wp">
      {error && <p className="wp-error">{error}</p>}
      {!data && !error && <WpLoader block label="Loading the program…" />}
      {data && program && l && layout && <>
        <Head eyebrow={"Well Planner · Licence " + l.licence} title={l.name} chip={<StatusChip status={program.status} />}
          actions={<><Link className="wp-btn" to={BASE + "/licence/" + l.licence}>Licence</Link><Link className="wp-btn" to={BASE + "/p/" + l.licence + "/history"}>History</Link></>} />
        <p className="wp-muted">{[l.operator, l.field, l.zone, "Rev " + program.rev, "Updated " + fmtDate(program.updatedAt) + (program.updatedBy ? " by " + program.updatedBy.name : "")].filter(Boolean).join(" · ")}</p>
        {actError && <p className="wp-error">{actError}</p>}
        <ReadyBar program={program} licence={licence} busy={busy} run={run} desk={desk} />
        {!desk ? <>
          <MobileSummary program={program} mud={mud} />
          <DesktopNote what="edit the pages and finish the review" />
          {mudApproved && <div className="wpe-mobile"><DocCanvas data={data} layout={layout} current={page} onCurrent={setPage} run={run} licence={licence} busy={busy} jump={null} readOnly /></div>}
        </> :
          <div ref={wrap} className={"wpe" + (docView ? "" : " is-step") + (collapsed ? " is-collapsed" : "")} style={{ height }}>
            <aside className="wpe-rail">
              <MudPanel program={program} mud={mud} onOpen={() => goTo("0", false)} />
              <PageRail program={program} layout={layout} current={page} mudApproved={!!mudApproved} busy={busy} onPick={goTo} onLayout={onLayout} />
              <AskBox program={program} page={page} busy={busy === "chat"} onSend={(text) => run("chat", () => grok(licence, "chat", { text, page: isTpl(page) ? Number(page) : null }), (p) => {
                const last = [...p.chat].reverse().find((c) => c.role === "assistant"); const id = last?.proposals?.[0]; if (id) setJump({ id, t: Date.now() });
              })} />
            </aside>
            {docView
              ? <DocCanvas data={data} layout={layout} current={page} onCurrent={setPage} run={run} licence={licence} busy={busy} jump={jump}
                extra={(k) => (k === "9" && data.showPricing && mud ? <div className="wpe-below"><ProgramPrices p={program} rows={(program.values.products as Record<string, unknown>[] | undefined) || []} busy={busy} run={run} licence={licence} example={mud.example} /></div> : null)} />
              : <main className="wpe-canvas is-step"><div className="wpe-step-scroll"><MudStep data={data} busy={busy} run={run} licence={licence} onApproved={(p) => goTo(String(p.review.step || 1))} /></div></main>}
            {docView && <ReviewStrip program={program} layout={layout} page={page} busy={busy} collapsed={collapsed}
              onCollapse={(c) => { setCollapsed(c); try { sessionStorage.setItem("wp.review.collapsed", c ? "1" : "0"); } catch { /* private mode */ } }}
              onJump={(id) => setJump({ id, t: Date.now() })}
              onAcceptAll={() => run("acceptPage", () => act(licence, "acceptPage", { page: Number(page) }))}
              onApprove={() => run("approve", () => act(licence, "approvePage", { page }), (p) => goTo(String(p.review.step || page)))}
              onPrepare={() => void prepare(program, page)} />}
          </div>}
      </>}
    </div>
  </PageShell>;
}

function MobileSummary({ program, mud }: { program: Program; mud: MudSystem | null }) {
  const vis = visibleOf(program);
  const done = vis.filter((k) => isApproved(program, k)).length;
  return <section className="wp-card">
    <h2 className="wp-card-title">Mud system</h2>
    <p className="wp-muted">{mud ? mud.name + (program.mudSystem?.state === "approved" ? "" : " · waiting for Yes/No") : "Not picked yet"}</p>
    <h2 className="wp-card-title">Pages</h2>
    <p className="wp-muted">{done} of {vis.length} approved</p>
  </section>;
}

function MudPanel({ program, mud, onOpen }: { program: Program; mud: MudSystem | null; onOpen: () => void }) {
  const m = program.mudSystem;
  return <section className="wpe-mud">
    <h3>Mud system</h3>
    {m ? <div className="wpe-mud-name"><b>{m.name}</b>{mud?.example && <ExampleBadge />}<small>{m.state === "approved" ? "Approved" + (m.approvedBy ? " by " + m.approvedBy.name : "") : "Waiting for Yes or No"}</small></div> : <p className="wp-muted">Not picked yet</p>}
    <div className="wp-actions">
      <button type="button" className="wp-btn is-small" onClick={onOpen}>Compare</button>
      <button type="button" className="wp-btn is-small" onClick={onOpen}>{m ? "Switch" : "Pick"}</button>
    </div>
  </section>;
}

function MudStep({ data, busy, run, licence, onApproved }: { data: ProgramData; busy: string; run: Run; licence: string; onApproved: (p: Program) => void }) {
  const p = data.program;
  const current = p.mudSystem?.state === "approved" ? p.mudSystem.id : null;
  const [sel, setSel] = useState<string>(p.mudSystem?.id || p.mudProposal?.id || data.mudSystems[0]?.id || "");
  const pick = data.mudSystems.find((m) => m.id === sel) || null;
  const cur = current ? data.mudSystems.find((m) => m.id === current) || null : null;
  const pending = p.mudSystem?.state === "pending" ? p.mudSystem : null;
  return <div className="wp-col">
    <div className="wp-step-head"><div><p className="portal-eyebrow">Step 1</p><h2>Mud system</h2></div>
      {!pending && <button type="button" className="wp-btn" disabled={!!busy} onClick={() => run("propose", () => grok(licence, "proposeMud"))}>{busy === "propose" ? "Thinking…" : "Propose one"}</button>}
    </div>
    {busy === "propose" && <WpLoader block label="Looking at the well and the nearby UniqEnergy wells…" />}
    {pending && <section className="wp-card wp-follow-card">
      <p className="portal-eyebrow">{pending.by === "proposal" ? "Proposed" : "Picked"}</p>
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
    return <section className="wp-card wp-ready-card"><div className="wp-actions"><span className="wp-grow"><b>All {visibleOf(program).length} pages approved.</b> Mark the program Ready to export the PDF.</span>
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
    {making && <WpLoader block label="Making the PDF…" />}
    {pdf && !making && <p className="wp-muted">PDF ready: <a href={pdf} target="_blank" rel="noopener noreferrer">open Rev {program.rev} PDF</a></p>}
    {pdfError && <p className="wp-error">{pdfError}</p>}
    {ask && <InlineConfirm question={"This goes back to Draft as Rev " + (program.rev + 1) + ". Rev " + program.rev + " stays in History."} yes="Make changes" busy={busy === "changes"} onYes={() => run("changes", () => makeChanges(licence), () => setAsk(false))} onNo={() => setAsk(false)} />}
  </section>;
}
