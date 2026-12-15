import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import PageShell from "../auth/Shell";
import { useAuth } from "../auth/AuthContext";
import { BrandLoader } from "../core/loaders";
import { MUD_TYPES, mudTotals, productQty } from "../../functions/wellplanner.js";
import { applyPriceChange, deleteMudSystem, errorText, loadMudSystem, saveMudSystem, type MudProduct, type MudSystem } from "./api";
import { BASE, DesktopNote, ExampleBadge, Head, InlineConfirm, money, qty, useBack, useIsDesktop } from "./ui";

type Draft = Omit<MudSystem, "id">;
const blank: Draft = { name: "", type: "Water-based", description: "", example: false, intervals: [{ id: "well", name: "Per well" }], products: [{ name: "", unit: "", use: "", qty: {}, price: null }] };

export default function MudSystemPage() {
  const { id = "new" } = useParams();
  const isNew = id === "new";
  const back = useBack(BASE + "/settings");
  const navigate = useNavigate();
  const desk = useIsDesktop();
  const [ms, setMs] = useState<MudSystem | null>(null);
  const { showPricing: mine } = useAuth();
  const [showPricing, setShowPricing] = useState(mine);
  const [usedBy, setUsedBy] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(isNew ? structuredClone(blank) : null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [follow, setFollow] = useState<{ drafts: number; changes: number } | null>(null), [saved, setSaved] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (isNew) return;
    loadMudSystem(id).then((d) => { setMs(d.mudSystem); setShowPricing(d.showPricing); setUsedBy(d.usedBy); }).catch((e) => setError(errorText(e)));
  }, [id, isNew]);

  const view = draft || ms;
  const totals = useMemo(() => (view ? mudTotals(view) : null), [view]);

  const save = async () => {
    if (!draft) return;
    setBusy(true); setError(""); setSaved("");
    try {
      const res = await saveMudSystem(isNew ? null : id, draft);
      const fresh = await loadMudSystem(res.id);
      setMs(fresh.mudSystem); setUsedBy(fresh.usedBy); setDraft(null);
      if (res.priceChanges.length && res.openDrafts > 0) setFollow({ drafts: res.openDrafts, changes: res.priceChanges.length }); else setSaved("Saved");
      if (isNew) navigate(BASE + "/settings/mud/" + res.id, { replace: true });
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  const followUp = async (mode: "open" | "future") => {
    setBusy(true);
    try { const r = await applyPriceChange(id, mode); setSaved(mode === "open" ? (r.updated ? "Saved. " + r.updated + (r.updated === 1 ? " open draft" : " open drafts") + " updated" : "Saved") : "Saved for future drafts"); setFollow(null); }
    catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    try { await deleteMudSystem(id); navigate(BASE + "/settings", { replace: true }); } catch (e) { setError(errorText(e)); setBusy(false); setConfirmDelete(false); }
  };

  const edit = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const setProduct = (i: number, p: Partial<MudProduct>) => setDraft((d) => (d ? { ...d, products: d.products.map((x, j) => (j === i ? { ...x, ...p } : x)) } : d));
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s));

  if (error && !view) return <PageShell title="Mud system" appId="wellPlanner" back onBack={back} hideHead><div className="wp"><p className="wp-error">{error}</p></div></PageShell>;
  if (!view) return <PageShell title="Mud system" appId="wellPlanner" back onBack={back} hideHead><div className="wp"><BrandLoader label="Loading…" /></div></PageShell>;
  const editing = !!draft;
  return <PageShell title={view.name || "New mud system template"} appId="wellPlanner" back onBack={back} hideHead>
    <div className="wp">
      <Head eyebrow="Well Planner · Settings · Mud System Templates" title={editing ? (isNew ? "New mud system template" : "Edit " + (ms?.name || "")) : view.name}
        chip={<>{view.example && <ExampleBadge />}<span className="wp-tag">{view.type}</span></>}
        actions={!editing && desk ? <button type="button" className="wp-btn" onClick={() => { setDraft(structuredClone({ ...ms! })); setSaved(""); }}><Pencil size={16} aria-hidden="true" />Edit</button> : undefined} />
      {!desk && <DesktopNote what="edit or build mud systems" />}
      {follow && <div className="wp-follow">
        <span>Price changed. {follow.drafts === 1 ? "1 open draft uses" : follow.drafts + " open drafts use"} this system.</span>
        <div className="wp-confirm-actions"><button type="button" className="wp-btn is-primary" disabled={busy} onClick={() => followUp("open")}>Also update open drafts ({follow.drafts})</button><button type="button" className="wp-btn" disabled={busy} onClick={() => followUp("future")}>Future drafts only</button></div>
      </div>}
      {saved && <p className="wp-saved">{saved}</p>}
      {error && <p className="wp-error">{error}</p>}
      <div className="wp-two is-wide-left">
        <section className="wp-card is-table">
          {editing && <div className="wp-form">
            <label>Name<input value={draft.name} onChange={(e) => edit("name", e.target.value)} /></label>
            <label>Type<select value={draft.type} onChange={(e) => edit("type", e.target.value)}>{MUD_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label className="is-full">Description<input value={draft.description} onChange={(e) => edit("description", e.target.value)} /></label>
            <div className="is-full wp-intervals"><span>Intervals</span>{draft.intervals.map((iv, i) => <span key={i} className="wp-chip-edit"><input aria-label={"Interval " + (i + 1)} value={iv.name} onChange={(e) => edit("intervals", draft.intervals.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />{draft.intervals.length > 1 && <button type="button" aria-label="Remove interval" onClick={() => edit("intervals", draft.intervals.filter((_, j) => j !== i))}><X size={14} /></button>}</span>)}
              {draft.intervals.length < 6 && <button type="button" className="wp-btn is-small" onClick={() => edit("intervals", [...draft.intervals, { id: "i" + Date.now().toString(36), name: "Interval " + (draft.intervals.length + 1) }])}><Plus size={14} aria-hidden="true" />Interval</button>}
            </div>
            <label className="wp-check is-full"><input type="checkbox" checked={draft.example} onChange={(e) => edit("example", e.target.checked)} />Example data</label>
          </div>}
          {!editing && view.description && <p className="wp-muted wp-desc">{view.description}</p>}
          <div className="wp-scroll-x"><table className="wp-table is-products">
            <thead><tr><th>Product</th><th>Unit</th><th>Use</th>{view.intervals.map((iv) => <th key={iv.id} className="is-num">{iv.name}</th>)}{showPricing && <th className="is-num">{view.example ? "Example $/unit" : "$/unit"}</th>}{showPricing && <th className="is-num">Per well</th>}{editing && <th aria-label="Remove" />}</tr></thead>
            <tbody>{view.products.map((p, i) => <tr key={i}>
              {editing ? <>
                <td><input value={p.name} aria-label="Product" onChange={(e) => setProduct(i, { name: e.target.value })} /></td>
                <td><input className="is-short" value={p.unit} aria-label="Unit" onChange={(e) => setProduct(i, { unit: e.target.value })} /></td>
                <td><input value={p.use} aria-label="Use" onChange={(e) => setProduct(i, { use: e.target.value })} /></td>
                {view.intervals.map((iv) => <td key={iv.id} className="is-num"><input className="is-num" inputMode="decimal" aria-label={iv.name} value={p.qty[iv.id] ?? ""} onChange={(e) => { const q = { ...p.qty }; const v = num(e.target.value); if (v == null || !Number.isFinite(v)) delete q[iv.id]; else q[iv.id] = v; setProduct(i, { qty: q }); }} /></td>)}
                {showPricing && <td className="is-num"><input className="is-num" inputMode="decimal" aria-label="Price" value={p.price ?? ""} onChange={(e) => { const v = num(e.target.value); setProduct(i, { price: v == null || !Number.isFinite(v) ? null : v }); }} /></td>}
                {showPricing && <td className="is-num">{p.price != null ? money(productQty(p) * p.price) : "—"}</td>}
                <td><button type="button" className="wp-icon-btn" aria-label={"Remove " + (p.name || "product")} onClick={() => edit("products", draft.products.filter((_, j) => j !== i))}><Trash2 size={15} /></button></td>
              </> : <>
                <td><b>{p.name}</b></td><td className="is-dim">{p.unit}</td><td className="is-dim">{p.use}</td>
                {view.intervals.map((iv) => <td key={iv.id} className="is-num">{p.qty[iv.id] != null ? qty(p.qty[iv.id]) : "—"}</td>)}
                {showPricing && <td className="is-num">{money(p.price, !!p.price && p.price % 1 !== 0)}</td>}
                {showPricing && <td className="is-num">{p.price != null ? money(productQty(p) * p.price) : "—"}</td>}
              </>}
            </tr>)}</tbody>
            {showPricing && <tfoot><tr><td colSpan={3 + view.intervals.length + 1}>{view.example ? "Example total per well" : "Total per well"}</td><td className="is-num"><b>{money(totals?.cost)}</b></td>{editing && <td />}</tr></tfoot>}
          </table></div>
          {editing && <div className="wp-actions">
            <button type="button" className="wp-btn is-small" onClick={() => edit("products", [...draft.products, { name: "", unit: "", use: "", qty: {}, price: null }])}><Plus size={14} aria-hidden="true" />Product</button>
            <span className="wp-grow" />
            {!isNew && <button type="button" className="wp-btn" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>}
            <button type="button" className="wp-btn is-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          </div>}
          {editing && !isNew && <div className="wp-actions">
            {confirmDelete ? <InlineConfirm question={"Delete " + (ms?.name || "this template") + "?"} yes="Delete" danger busy={busy} onYes={remove} onNo={() => setConfirmDelete(false)} />
              : <button type="button" className="wp-btn is-ghost-danger" onClick={() => setConfirmDelete(true)}><Trash2 size={15} aria-hidden="true" />Delete template</button>}
          </div>}
        </section>
        <aside className="wp-col">
          <section className="wp-card wp-kpis">
            {showPricing && <div><b>{money(totals?.cost)}</b><small>{view.example ? "Example per well" : "Per well"}</small></div>}
            <div><b>{totals?.products ?? 0}</b><small>Products</small></div>
            {!isNew && <div><b>{usedBy}</b><small>{usedBy === 1 ? "Program" : "Programs"}</small></div>}
          </section>
        </aside>
      </div>
    </div>
  </PageShell>;
}
