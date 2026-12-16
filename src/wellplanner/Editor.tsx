import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, GripVertical, MessageSquare, Pencil, Plus, RotateCcw, Send, Trash2, X } from "lucide-react";
import { FIELDS, TEMPLATE_1, cleanLayout, columnLabel, pageTitleOf, visiblePages } from "../../functions/wellplanner.js";
import { renderProgram } from "../../functions/wellplanner-report.js";
import { act, type Program, type ProgramData, type Proposal } from "./api";
import { WpLoader } from "./ui";
import "./editor.css";

export type Field = { id: string; label: string; kind: "text" | "textarea" | "list" | "rows" | "object"; columns?: string[]; keys?: string[]; page: number };
export const FIELD = FIELDS as Record<string, Field>;
export type Run = (key: string, fn: () => Promise<Program>, after?: (p: Program) => void) => Promise<void>;
export type Block = { id: string; kind: "text" | "table" | "kv"; title: string; text?: string; cols?: string[]; rows?: { cells: string[] }[]; items?: { k: string; v: string }[] };
export type Layout = { order: string[]; hidden: string[]; custom: Record<string, { title: string; blocks: Block[] }> };
export const layoutOf = (p: Program): Layout => cleanLayout((p as Program & { layout?: unknown }).layout) as unknown as Layout;
export const visibleOf = (p: Program): string[] => visiblePages(layoutOf(p));
export const titleOf = (l: Layout, k: string): string => pageTitleOf(l, k);
export const isTpl = (k: string) => /^\d+$/.test(k) && Number(k) >= 1 && Number(k) <= TEMPLATE_1.pages.length;
export const pendingOn = (p: Program, k: string) => (isTpl(k) ? p.proposals.filter((x) => x.page === Number(k) && x.state === "pending") : []);
export const isApproved = (p: Program, k: string) => p.review.pages[k]?.state === "approved";
export const allApproved = (p: Program) => visibleOf(p).every((k) => isApproved(p, k));
const rid = (pre: string) => pre + (Math.random().toString(36).slice(2) + "00000000").slice(0, 8);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const asRows = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const asObj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const txt = (v: unknown) => (v == null ? "" : String(v));
const PW = 816, PH = 1056;

// ---------- value view / input (also used in the popover) ----------
export function ValueView({ f, value }: { f?: Field; value: unknown }) {
  if (!f) return <pre className="wp-pre">{JSON.stringify(value, null, 1)}</pre>;
  if (f.kind === "text" || f.kind === "textarea") return <p className="wpe-value">{txt(value) || "—"}</p>;
  if (f.kind === "list") return <ul className="wpe-value-list">{(Array.isArray(value) ? value : []).map((s, i) => <li key={i}>{txt(s)}</li>)}</ul>;
  if (f.kind === "object") return <dl className="wpe-value-kv">{(f.keys || []).map((k) => <div key={k}><dt>{columnLabel(k)}</dt><dd>{txt(asObj(value)[k]) || "—"}</dd></div>)}</dl>;
  const rows = asRows(value);
  return <div className="wpe-value-rows">{rows.length ? <table><thead><tr>{(f.columns || []).map((c) => <th key={c}>{columnLabel(c)}</th>)}</tr></thead>
    <tbody>{rows.slice(0, 8).map((r, i) => <tr key={i}>{(f.columns || []).map((c) => <td key={c}>{txt(r[c])}</td>)}</tr>)}</tbody></table> : <p className="wpe-value">No rows</p>}
    {rows.length > 8 && <small>+ {rows.length - 8} more rows</small>}</div>;
}
export function FieldInput({ f, value, onChange }: { f?: Field; value: unknown; onChange: (v: unknown) => void }) {
  if (!f) return null;
  if (f.kind === "text") return <div className="wp-edit"><input value={txt(value)} onChange={(e) => onChange(e.target.value)} /></div>;
  if (f.kind === "textarea") return <div className="wp-edit"><textarea rows={5} value={txt(value)} onChange={(e) => onChange(e.target.value)} /></div>;
  if (f.kind === "list") return <div className="wp-edit"><textarea rows={4} value={(Array.isArray(value) ? value : []).join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} /><small className="wp-muted">One per line</small></div>;
  if (f.kind === "object") return <div className="wpe-form">{(f.keys || []).map((k) => <label key={k}>{columnLabel(k)}<input value={txt(asObj(value)[k])} onChange={(e) => onChange({ ...asObj(value), [k]: e.target.value })} /></label>)}</div>;
  const rows = asRows(value), cols = f.columns || [];
  const set = (i: number, c: string, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [c]: v } : r)));
  return <div className="wpe-rows-edit"><table>
    <thead><tr>{cols.map((c) => <th key={c}>{columnLabel(c)}</th>)}<th /></tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}><input value={txt(r[c])} onChange={(e) => set(i, c, e.target.value)} /></td>)}
      <td><button type="button" className="wp-icon-btn" aria-label="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))}><X size={14} /></button></td></tr>)}</tbody>
  </table><button type="button" className="wp-btn is-small" onClick={() => onChange([...rows, Object.fromEntries(cols.map((c) => [c, ""]))])}><Plus size={13} />Row</button></div>;
}

// ---------- the document canvas ----------
const EDIT_CSS = "html,body{margin:0;background:#fff}" +
  ".fx{border-radius:3px;outline:1px solid transparent;outline-offset:3px;cursor:text}.fx:hover{outline:1px dashed #b9bec2}" +
  "[data-ce]{cursor:text;min-height:1em;border-radius:2px}[data-ce]:hover{outline:1px dashed #b9bec2;outline-offset:2px}[data-ce]:empty:before{content:attr(data-ph);color:#a3a8ab}" +
  "td[data-r]{cursor:text}td[data-r]:hover{background:#f3faf8}" +
  ".is-editing{outline:2px solid #0c9a78!important;outline-offset:3px;background:rgba(12,154,120,.04)!important;cursor:text}" +
  ".pp{cursor:pointer}.pp.is-sel{outline-style:solid!important;box-shadow:0 0 0 5px rgba(240,90,60,.14)}" +
  ".pp-n.is-ask:after{content:'';position:absolute;right:-3px;bottom:-3px;width:9px;height:9px;border-radius:50%;background:#0c9a78;border:1.5px solid #fff}";
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@300;400;500;600;700&display=swap">';

type Edit = { key: string; kind: "field" | "cell" | "custom"; el: HTMLElement; orig: string; field?: string; r?: number; col?: string; ce?: string; b?: string; i?: number; full: boolean; multi: boolean; label: string };
type Pop = { key: string; x: number; y: number; w: number; h: number; mode: "proposal" | "field"; id?: string; field?: string };
type Anchor = { x: number; y: number; w: number; h: number };

/** Mutates a layout for one typed value on a custom page (page title, block title, text, table cell or column, key-value). */
function applyCustom(l: Layout, key: string, e: { ce?: string; b?: string; r?: number; i?: number }, text: string): Layout {
  const out = clone(l);
  const pg = out.custom[key]; if (!pg) return out;
  if (e.ce === "pt") { pg.title = text.trim() || "New page"; return out; }
  const b = pg.blocks.find((x) => x.id === e.b); if (!b) return out;
  if (e.ce === "bt") b.title = text;
  else if (e.ce === "text") b.text = text;
  else if (e.ce === "col" && b.cols && e.i != null) b.cols[e.i] = text;
  else if (e.ce === "cell" && b.rows && e.r != null && e.i != null) b.rows[e.r].cells[e.i] = text;
  else if ((e.ce === "k" || e.ce === "v") && b.items && e.r != null) b.items[e.r][e.ce] = text;
  return out;
}
export function newBlock(kind: Block["kind"]): Block {
  if (kind === "table") return { id: rid("b"), kind, title: "", cols: ["Item", "Value"], rows: [{ cells: ["", ""] }, { cells: ["", ""] }, { cells: ["", ""] }] };
  if (kind === "kv") return { id: rid("b"), kind, title: "", items: [{ k: "", v: "" }, { k: "", v: "" }, { k: "", v: "" }] };
  return { id: rid("b"), kind: "text", title: "", text: "" };
}
/** The page body is a fixed-height flex column, so overflow shows up as content running past its bottom edge. */
const pageFull = (doc: Document) => {
  const b = doc.querySelector(".body") as HTMLElement | null; if (!b) return false;
  const lim = b.getBoundingClientRect().bottom + 2;
  for (const el of b.querySelectorAll("*:not(svg *)")) { const r = el.getBoundingClientRect(); if (r.height > 0 && r.bottom > lim) return true; }
  return false;
};

export function DocCanvas({ data, layout, current, onCurrent, run, licence, busy, jump, readOnly, extra }: {
  data: ProgramData; layout: Layout; current: string; onCurrent: (k: string) => void; run: Run; licence: string; busy: string;
  jump: { id: string; t: number } | null; readOnly?: boolean; extra?: (k: string) => ReactNode;
}) {
  const p = data.program;
  const vis = useMemo(() => visiblePages(layout), [layout]);
  const scroller = useRef<HTMLDivElement>(null);
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const [scale, setScale] = useState(0.8);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [full, setFull] = useState<Record<string, boolean>>({});
  const pending = useMemo(() => p.proposals.filter((x) => x.state === "pending"), [p.proposals]);
  const layoutKey = JSON.stringify(layout);

  const docs = useMemo(() => {
    const marks: Record<string, number> = {};
    const values = { ...p.values };
    for (const k of vis) if (isTpl(k)) pendingOn(p, k).forEach((x, i) => { marks[x.field] = i + 1; values[x.field] = x.proposed; });
    const mud = data.mudSystems.find((m) => m.id === p.mudSystem?.id);
    const out = renderProgram({ values, licence: data.licence, nearby: data.nearby, mudName: p.mudSystem?.name, prices: data.showPricing ? p.prices || {} : null, example: !!mud?.example, rev: "Rev " + p.rev, date: p.updatedAt,
      logo: window.location.origin + "/wellplanner/uniqenergy-logo.png", images: data.images, marks, layout, only: vis, editable: !readOnly });
    return new Map<string, string>(out.pages.map((x: { n: string; html: string }) => [String(x.n), '<!doctype html><html><head><meta charset="utf-8">' + FONTS + "<style>" + out.css + (readOnly ? "html,body{margin:0;background:#fff}" : EDIT_CSS) + '</style></head><body class="wpr">' + x.html + "</body></html>"]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, p, layoutKey, readOnly]);

  // fit the page to the canvas width (never bigger than 100%)
  useLayoutEffect(() => {
    const el = scroller.current; if (!el) return;
    const fit = () => setScale(Math.max(0.35, Math.min(1, (el.clientWidth - 72) / PW)));
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, []);

  // scroll spy: the page across the middle of the canvas is the current page (replaces the URL, no history)
  const lastSpy = useRef(current);
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const on = () => {
      const mid = el.getBoundingClientRect().top + el.clientHeight * 0.4;
      let best = vis[0];
      for (const k of vis) { const s = el.querySelector('[data-sheet="' + k + '"]'); if (s && s.getBoundingClientRect().top <= mid) best = k; }
      if (best && best !== lastSpy.current) { lastSpy.current = best; onCurrent(best); }
      try { sessionStorage.setItem("wp.editor.scroll." + licence, String(el.scrollTop)); } catch { /* private mode */ }
    };
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, [vis, onCurrent, licence]);
  // restore the scroll position (Back lands exactly where he was) or go to the current page
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    const el = scroller.current; if (!el) return;
    restored.current = true;
    const saved = Number(sessionStorage.getItem("wp.editor.scroll." + licence) || 0);
    requestAnimationFrame(() => {
      if (saved) { el.scrollTop = saved; return; }
      const s = el.querySelector('[data-sheet="' + current + '"]') as HTMLElement | null;
      if (s) el.scrollTop = s.offsetTop - 56;
    });
  }, [current, licence]);
  // a page picked in the list scrolls into view
  useEffect(() => {
    const el = scroller.current; if (!el || lastSpy.current === current) return;
    lastSpy.current = current;
    const s = el.querySelector('[data-sheet="' + current + '"]') as HTMLElement | null;
    if (s) el.scrollTop = s.offsetTop - 56;
  }, [current]);

  const rectIn = useCallback((k: string, el: Element): Anchor => {
    const r = el.getBoundingClientRect();
    return { x: r.left * scale, y: r.top * scale, w: r.width * scale, h: r.height * scale };
  }, [scale]);

  const stopEdit = useCallback((restore: boolean) => {
    setEdit((e) => {
      if (e) { e.el.removeAttribute("contenteditable"); e.el.classList.remove("is-editing"); if (restore) e.el.innerHTML = e.orig; }
      return null;
    });
  }, []);

  const openProposal = useCallback((pr: Proposal) => {
    const k = String(pr.page);
    const fr = frames.current.get(k); const doc = fr?.contentDocument;
    const el = doc?.querySelector('.pp[data-pp="' + pr.field + '"]');
    const s = scroller.current?.querySelector('[data-sheet="' + k + '"]') as HTMLElement | null;
    if (!el || !s || !scroller.current) return;
    doc!.querySelectorAll(".pp.is-sel").forEach((x) => x.classList.remove("is-sel"));
    el.classList.add("is-sel");
    const a = rectIn(k, el);
    const top = s.offsetTop + a.y - scroller.current.clientHeight * 0.3;
    if (Math.abs(scroller.current.scrollTop - top) > scroller.current.clientHeight * 0.35) scroller.current.scrollTop = Math.max(0, top);
    setPop({ key: k, ...a, mode: "proposal", id: pr.id });
  }, [rectIn]);

  useEffect(() => {
    if (!jump) return;
    const pr = p.proposals.find((x) => x.id === jump.id && x.state === "pending");
    if (pr) setTimeout(() => openProposal(pr), 60);
  }, [jump, p.proposals, openProposal]);

  // saving what was typed
  const save = useCallback(async (e: Edit, text: string, tool?: (l: Layout) => Layout, note?: string) => {
    if (e.kind === "custom") {
      let next = applyCustom(layout, e.key, e, text);
      if (tool) next = tool(next);
      stopEdit(false);
      await run("layout", () => act(licence, "setLayout", { layout: next, note: note || "Edited " + titleOf(layout, e.key) }));
      return;
    }
    if (!e.field) return;
    const f = FIELD[e.field];
    let value: unknown;
    if (e.kind === "cell") {
      const rows = clone(asRows(p.values[e.field]));
      if (!rows[e.r!]) return stopEdit(true);
      rows[e.r!] = { ...rows[e.r!], [e.col!]: text };
      value = rows;
    } else {
      if (text === txt(p.values[e.field])) return stopEdit(true);
      value = f.kind === "list" ? text.split("\n") : text;
    }
    stopEdit(false);
    await run("edit" + e.field, () => act(licence, "editValue", { field: e.field, value }));
  }, [layout, licence, p.values, run, stopEdit]);

  const textOf = (el: HTMLElement) => (el.innerText || "").replace(/\u00a0/g, " ").replace(/\n+$/, "");
  const commit = useCallback(() => { if (edit && !edit.full) void save(edit, textOf(edit.el)); }, [edit, save]);

  const start = useCallback((k: string, el: HTMLElement, e: Omit<Edit, "el" | "orig" | "full" | "key">, raw?: string) => {
    if (readOnly) return;
    const doc = el.ownerDocument;
    const orig = el.innerHTML;
    if (raw != null) el.textContent = raw;
    else if (el.classList.contains("empty") || el.textContent?.trim() === "—") el.textContent = "";
    try { el.setAttribute("contenteditable", "plaintext-only"); } catch { el.setAttribute("contenteditable", "true"); }
    el.classList.add("is-editing");
    el.focus();
    const sel = doc.getSelection(); const range = doc.createRange(); range.selectNodeContents(el); range.collapse(false); sel?.removeAllRanges(); sel?.addRange(range);
    setPop(null);
    setEdit({ ...e, key: k, el, orig, full: pageFull(doc) });
  }, [readOnly]);

  // listeners inside each page (the iframes are same-origin, scripts stay off inside them)
  const handler = useRef<{ click: (k: string, ev: MouseEvent) => void; key: (ev: KeyboardEvent) => void; input: (k: string) => void }>(null as never);
  useLayoutEffect(() => {
    handler.current = {
    click: (k, ev) => {
      const t = ev.target as HTMLElement;
      if (edit) { if (edit.el.contains(t)) return; if (!edit.full) commit(); return; }
      if (readOnly) return;
      const pp = t.closest(".pp") as HTMLElement | null;
      if (pp && isTpl(k)) { const pr = pending.find((x) => x.field === pp.dataset.pp && x.page === Number(k)); if (pr) { openProposal(pr); return; } }
      const ce = t.closest("[data-ce]") as HTMLElement | null;
      if (ce) { const d = ce.dataset; start(k, ce, { kind: "custom", ce: d.ce, b: d.b, r: d.r != null ? Number(d.r) : undefined, i: d.i != null ? Number(d.i) : undefined, multi: d.ce === "text", label: d.ce === "pt" ? "Page title" : d.ce === "bt" ? "Block title" : d.ce === "text" ? "Text" : "Cell" }); return; }
      const td = t.closest("td[data-r]") as HTMLElement | null; const tbl = td?.closest("table[data-tf]") as HTMLElement | null;
      if (td && tbl) { const field = tbl.dataset.tf!, r = Number(td.dataset.r), col = td.dataset.k!; const f = FIELD[field]; if (f?.columns?.includes(col)) { start(k, td, { kind: "cell", field, r, col, multi: false, label: (f.label || field) + " · " + columnLabel(col) }, txt(asRows(p.values[field])[r]?.[col])); return; } }
      const fx = t.closest(".fx") as HTMLElement | null;
      if (fx?.dataset.f) {
        const f = FIELD[fx.dataset.f]; if (!f) return;
        const el = fx.querySelector("[data-tx]") as HTMLElement | null;
        if (el && (f.kind === "text" || f.kind === "textarea")) { start(k, el, { kind: "field", field: f.id, multi: f.kind === "textarea", label: f.label }); return; }
        setPop({ key: k, ...rectIn(k, fx), mode: "field", field: f.id });
      }
    },
    key: (ev) => {
      if (!edit) { if (ev.key === "Escape") setPop(null); return; }
      if (ev.key === "Escape") { ev.preventDefault(); stopEdit(true); return; }
      if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey || !edit.multi)) { ev.preventDefault(); commit(); }
    },
    input: (k) => {
      if (!edit) return;
      const isFull = pageFull(edit.el.ownerDocument);
      if (isFull !== edit.full) setEdit({ ...edit, full: isFull });
      setFull((f) => (f[k] === isFull ? f : { ...f, [k]: isFull }));
    },
  }
  });

  const onLoad = useCallback((k: string) => {
    const doc = frames.current.get(k)?.contentDocument; if (!doc) return;
    // mark the element that holds each one-line or paragraph value so a click types right into it
    doc.querySelectorAll<HTMLElement>(".fx[data-f]").forEach((fx) => {
      const f = FIELD[fx.dataset.f || ""]; if (!f || (f.kind !== "text" && f.kind !== "textarea")) return;
      const host = (fx.querySelector(":scope > .pp") as HTMLElement | null) || fx;
      const lead = host.querySelector("p.lead") as HTMLElement | null;
      if (lead) { lead.dataset.tx = "1"; return; }
      const texts = [...host.childNodes].filter((n) => n.nodeType === 3 && (n.textContent || "").trim());
      if (texts.length) { const span = doc.createElement("span"); host.insertBefore(span, texts[0]); texts.forEach((t) => span.appendChild(t)); span.dataset.tx = "1"; return; }
      const want = (txt(p.values[f.id]).trim() || "—");
      const leaf = [...host.querySelectorAll<HTMLElement>("*")].find((el) => !el.children.length && !el.classList.contains("pp-n") && (el.textContent || "").trim() === want);
      if (leaf) leaf.dataset.tx = "1";
    });
    doc.querySelectorAll<HTMLElement>(".pp").forEach((pp) => { const pr = pending.find((x) => x.field === pp.dataset.pp); if (pr?.source === "chat") pp.querySelector(".pp-n")?.classList.add("is-ask"); });
    doc.addEventListener("click", (ev) => handler.current.click(k, ev));
    doc.addEventListener("keydown", (ev) => handler.current.key(ev));
    doc.addEventListener("input", () => handler.current.input(k));
    const measure = () => { const f = pageFull(doc); setFull((s) => (s[k] === f ? s : { ...s, [k]: f })); };
    measure();
    // the page fonts can land after load and change how much fits
    void doc.fonts?.ready.then(measure);
  }, [p.values, pending]);

  // outside clicks (in the app, not in a page) close the popover
  useEffect(() => {
    if (!pop) return;
    const on = (ev: MouseEvent) => { if (!(ev.target as HTMLElement).closest(".wpe-pop")) setPop(null); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") setPop(null); };
    setTimeout(() => document.addEventListener("mousedown", on), 0);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", on); document.removeEventListener("keydown", esc); };
  }, [pop]);
  useEffect(() => { if (!pop) frames.current.forEach((fr) => fr.contentDocument?.querySelectorAll(".pp.is-sel").forEach((x) => x.classList.remove("is-sel"))); }, [pop]);

  const editTools = (): ReactNode => {
    if (!edit) return null;
    const tool = (fn: (l: Layout) => Layout, note: string) => () => { void save(edit, textOf(edit.el), fn, note); };
    const blk = (l: Layout) => l.custom[edit.key]?.blocks.find((b) => b.id === edit.b);
    const out: ReactNode[] = [];
    if (edit.kind === "cell" && edit.field) {
      const rows = asRows(p.values[edit.field]), cols = FIELD[edit.field].columns || [];
      const setRows = (next: Record<string, unknown>[]) => { stopEdit(true); void run("edit" + edit.field, () => act(licence, "editValue", { field: edit.field, value: next })); };
      out.push(<button key="ar" type="button" onClick={() => setRows([...rows.slice(0, edit.r! + 1), Object.fromEntries(cols.map((c) => [c, ""])), ...rows.slice(edit.r! + 1)])}><Plus size={13} />Row</button>);
      out.push(<button key="rr" type="button" onClick={() => setRows(rows.filter((_, i) => i !== edit.r))}><Trash2 size={13} />Row</button>);
    }
    if (edit.kind === "custom" && edit.b) {
      const move = (d: number) => (l: Layout) => { const bs = l.custom[edit.key].blocks; const i = bs.findIndex((b) => b.id === edit.b); const j = i + d; if (i < 0 || j < 0 || j >= bs.length) return l; [bs[i], bs[j]] = [bs[j], bs[i]]; return l; };
      const b0 = blk(layout);
      if (b0?.kind === "table") {
        out.push(<button key="tr" type="button" onClick={tool((l) => { const b = blk(l)!; b.rows!.push({ cells: b.cols!.map(() => "") }); return l; }, "Added a table row")}><Plus size={13} />Row</button>);
        out.push(<button key="tc" type="button" disabled={(b0.cols || []).length >= 6} onClick={tool((l) => { const b = blk(l)!; b.cols!.push("Column"); b.rows!.forEach((r) => r.cells.push("")); return l; }, "Added a table column")}><Plus size={13} />Column</button>);
        if (edit.ce === "cell") out.push(<button key="td" type="button" onClick={tool((l) => { const b = blk(l)!; b.rows!.splice(edit.r!, 1); return l; }, "Removed a table row")}><Trash2 size={13} />Row</button>);
      }
      if (b0?.kind === "kv") {
        out.push(<button key="kr" type="button" onClick={tool((l) => { const b = blk(l)!; b.items!.push({ k: "", v: "" }); return l; }, "Added a row")}><Plus size={13} />Row</button>);
        if (edit.r != null) out.push(<button key="kd" type="button" onClick={tool((l) => { const b = blk(l)!; b.items!.splice(edit.r!, 1); return l; }, "Removed a row")}><Trash2 size={13} />Row</button>);
      }
      out.push(<button key="up" type="button" aria-label="Move block up" onClick={tool(move(-1), "Moved a block")}><ArrowUp size={13} /></button>);
      out.push(<button key="dn" type="button" aria-label="Move block down" onClick={tool(move(1), "Moved a block")}><ArrowDown size={13} /></button>);
      out.push(<button key="del" type="button" aria-label="Delete block" onClick={tool((l) => { l.custom[edit.key].blocks = l.custom[edit.key].blocks.filter((b) => b.id !== edit.b); return l; }, "Deleted a block")}><Trash2 size={13} /></button>);
    }
    return out;
  };

  const pending1 = pending.length;
  return <main className="wpe-canvas">
    <div className="wpe-canvas-top">
      {!readOnly && pending1 > 0 && <JumpPill pending={pending} vis={vis} onJump={openProposal} />}
      {(busy.startsWith("edit") || busy === "layout" || busy.startsWith("res") || busy === "acceptPage") && <span className="wpe-saving"><WpLoader label="Saving…" /></span>}
    </div>
    <div className="wpe-scroll" ref={scroller}>
      {vis.map((k) => <div key={k} className="wpe-sheet-wrap" data-sheet={k}>
        <div className={"wpe-sheet" + (full[k] ? " is-full" : "") + (k === current ? " is-current" : "")} style={{ width: PW * scale, height: PH * scale }}>
          <iframe title={"Page " + (vis.indexOf(k) + 1)} srcDoc={docs.get(k)} sandbox="allow-same-origin" ref={(el) => { if (el) frames.current.set(k, el); else frames.current.delete(k); }} onLoad={() => onLoad(k)} style={{ width: PW, height: PH, transform: "scale(" + scale + ")" }} />
          {edit?.key === k && <div className={"wpe-tools" + (edit.full ? " is-full" : "")} style={{ left: Math.max(0, rectIn(k, edit.el).x), top: Math.max(-44, rectIn(k, edit.el).y - 42) }}>
            <span className="wpe-tools-label">{edit.label}</span>
            {editTools()}
            <span className="wpe-tools-sep" />
            {edit.full ? <span className="wpe-tools-full">Page full</span> : <button type="button" className="is-save" onClick={commit}><Check size={14} />Save</button>}
            <button type="button" aria-label="Cancel" onClick={() => stopEdit(true)}><X size={14} /></button>
          </div>}
          {pop?.key === k && <Popover pop={pop} program={p} sheetW={PW * scale} busy={busy} onClose={() => setPop(null)}
            onResolve={(id, decision, value) => { setPop(null); void run("res" + id, () => act(licence, "resolve", { id, decision, value })); }}
            onSave={(field, value) => { setPop(null); void run("edit" + field, () => act(licence, "editValue", { field, value })); }} />}
        </div>
        {full[k] && <p className="wpe-full-note" role="status"><b>Page full</b><span>Trim content to fit, or move it to the next page.</span></p>}
        {!isTpl(k) && !readOnly && <AddBlock full={!!full[k] || (layout.custom[k]?.blocks.length || 0) >= 10} onAdd={(kind) => { const l = clone(layout); l.custom[k]?.blocks.push(newBlock(kind)); void run("layout", () => act(licence, "setLayout", { layout: l, note: "Added a block to " + titleOf(layout, k) })); }} />}
        {extra?.(k)}
      </div>)}
    </div>
  </main>;
}

function JumpPill({ pending, vis, onJump }: { pending: Proposal[]; vis: string[]; onJump: (p: Proposal) => void }) {
  const list = useMemo(() => [...pending].sort((a, b) => vis.indexOf(String(a.page)) - vis.indexOf(String(b.page))), [pending, vis]);
  const [i, setI] = useState(-1);
  const go = (d: number) => { const n = (i + d + list.length) % list.length; setI(n); onJump(list[n]); };
  return <span className="wpe-pill"><i aria-hidden="true" />{list.length} change{list.length === 1 ? "" : "s"} to review
    <button type="button" aria-label="Previous change" onClick={() => go(-1)}><ChevronUp size={14} /></button>
    <button type="button" aria-label="Next change" onClick={() => go(1)}><ChevronDown size={14} /></button></span>;
}

function Popover({ pop, program, sheetW, busy, onClose, onResolve, onSave }: { pop: Pop; program: Program; sheetW: number; busy: string; onClose: () => void;
  onResolve: (id: string, d: "accept" | "edit" | "reject", value?: unknown) => void; onSave: (field: string, value: unknown) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // keep the whole popover in view inside the canvas
  useLayoutEffect(() => { ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [pop.id, pop.field]);
  const pr = pop.mode === "proposal" ? program.proposals.find((x) => x.id === pop.id) : undefined;
  const fieldId = pr?.field || pop.field || "";
  const f = FIELD[fieldId];
  const [editing, setEditing] = useState(pop.mode === "field");
  const [draft, setDraft] = useState<unknown>(pr ? pr.proposed : program.values[fieldId]);
  const W = f && (f.kind === "rows" || f.kind === "object") && editing ? 460 : 300;
  // beside the item when there is room, otherwise just under it; always inside the canvas
  const right = pop.x + pop.w + 18 + W <= sheetW + 28;
  const leftSide = !right && pop.x - W - 18 >= -28;
  const side = right ? "is-right" : leftSide ? "is-left" : "is-below";
  const left = right ? pop.x + pop.w + 18 : leftSide ? pop.x - W - 18 : Math.max(-20, Math.min(pop.x, sheetW - W + 20));
  const top = side === "is-below" ? pop.y + pop.h + 12 : Math.max(0, pop.y - 8);
  const n = pr ? pendingOn(program, String(pr.page)).findIndex((x) => x.id === pr.id) + 1 : 0;
  if (!f || (pop.mode === "proposal" && !pr)) return null;
  const cur = program.values[fieldId];
  return <div ref={ref} className={"wpe-pop " + side} style={{ left, top, width: W }} role="dialog" aria-label={f.label}>
    <div className="wpe-pop-head">{pr ? <span className="wpe-num">{n}</span> : <Pencil size={14} />}<b>{f.label}</b><span className="wpe-pop-src">{pr ? (pr.source === "chat" ? "From Ask" : "Suggested") : "Edit"}</span>
      <button type="button" className="wp-icon-btn" aria-label="Close" onClick={onClose}><X size={14} /></button></div>
    {editing ? <FieldInput f={f} value={draft} onChange={setDraft} /> : <>
      {pr && (f.kind === "text" || f.kind === "textarea") && txt(cur) && txt(cur) !== txt(pr.proposed) && <p className="wpe-was">{txt(cur)}</p>}
      <div className="wpe-proposed"><ValueView f={f} value={pr ? pr.proposed : cur} /></div>
    </>}
    {pr?.reason && !editing && <p className="wpe-why">{pr.reason}</p>}
    <div className="wpe-pop-actions">
      {pr && !editing && <>
        <button type="button" className="wp-btn is-small is-green" disabled={!!busy} onClick={() => onResolve(pr.id, "accept")}><Check size={14} />Accept</button>
        <button type="button" className="wp-btn is-small" disabled={!!busy} onClick={() => setEditing(true)}><Pencil size={13} />Edit</button>
        <button type="button" className="wp-btn is-small is-ghost-danger" disabled={!!busy} onClick={() => onResolve(pr.id, "reject")}><X size={14} />Reject</button>
      </>}
      {editing && <>
        <button type="button" className="wp-btn is-small is-primary" disabled={!!busy} onClick={() => (pr ? onResolve(pr.id, "edit", draft) : onSave(fieldId, draft))}>Save</button>
        <button type="button" className="wp-btn is-small" onClick={() => (pr ? setEditing(false) : onClose())}>Cancel</button>
      </>}
    </div>
  </div>;
}

// ---------- left: page list (drag to reorder, add, remove) ----------
export function PageRail({ program, layout, current, mudApproved, busy, onPick, onLayout }: {
  program: Program; layout: Layout; current: string; mudApproved: boolean; busy: string; onPick: (k: string, prepare: boolean) => void; onLayout: (l: Layout, note: string, select?: string) => void;
}) {
  const vis = visiblePages(layout);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ k: string; after: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const finish = () => {
    if (drag && drop && drag !== drop.k) {
      const order = layout.order.filter((k) => k !== drag);
      const at = order.indexOf(drop.k) + (drop.after ? 1 : 0);
      order.splice(at, 0, drag);
      onLayout({ ...layout, order }, "Moved " + titleOf(layout, drag));
    }
    setDrag(null); setDrop(null);
  };
  const add = (kind: "text" | "table" | "kv" | "blank") => {
    const id = rid("c");
    const l = clone(layout);
    l.custom[id] = { title: kind === "table" ? "New table page" : kind === "kv" ? "New details page" : "New page", blocks: kind === "blank" ? [] : [newBlock(kind)] };
    const at = l.order.indexOf(current);
    l.order.splice(at >= 0 ? at + 1 : l.order.length, 0, id);
    setAdding(false);
    onLayout(l, "Added a page", id);
  };
  const remove = (k: string) => {
    const l = clone(layout);
    if (isTpl(k)) l.hidden = [...new Set([...l.hidden, k])];
    else { delete l.custom[k]; l.order = l.order.filter((x) => x !== k); }
    setRemoving(null);
    onLayout(l, "Removed " + titleOf(layout, k));
  };
  const hidden = layout.order.filter((k) => layout.hidden.includes(k));
  return <nav className="wpe-rail-pages" aria-label="Pages">
    <div className="wpe-rail-head"><span>Pages · {vis.length}</span>
      <button type="button" disabled={!mudApproved || !!busy} aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={14} />Add page</button></div>
    {adding && <div className="wpe-add">
      <button type="button" onClick={() => add("text")}><Plus size={13} />Text page</button>
      <button type="button" onClick={() => add("table")}><Plus size={13} />Table page</button>
      <button type="button" onClick={() => add("kv")}><Plus size={13} />Key-value page</button>
      <button type="button" onClick={() => add("blank")}><Plus size={13} />Blank page</button>
    </div>}
    <div className="wpe-list" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); finish(); }}>
      <button type="button" className={"wpe-pg" + (current === "0" ? " is-on" : "")} onClick={() => onPick("0", false)}>
        <span className="wpe-grip is-off" /><span className="wpe-n">00</span><span className="wpe-t">Mud system</span>
        {program.mudSystem?.state === "approved" ? <Check size={15} className="wpe-ok" aria-label="Approved" /> : <span className="wpe-todo" aria-label="To do" />}
      </button>
      {vis.map((k, i) => {
        const pend = pendingOn(program, k).length;
        if (removing === k) return <div key={k} className="wpe-pg is-confirm"><span>Remove {titleOf(layout, k)}?</span>
          <button type="button" className="is-danger" onClick={() => remove(k)}>Remove</button><button type="button" onClick={() => setRemoving(null)}>Cancel</button></div>;
        return <div key={k} role="button" tabIndex={0} draggable={mudApproved && !busy}
          className={"wpe-pg" + (current === k ? " is-on" : "") + (drag === k ? " is-dragging" : "") + (drop?.k === k && drag !== k ? (drop.after ? " drop-after" : " drop-before") : "") + (!mudApproved ? " is-disabled" : "")}
          onClick={() => mudApproved && onPick(k, true)} onKeyDown={(e) => { if (e.key === "Enter" && mudApproved) onPick(k, true); }}
          onDragStart={(e) => { setDrag(k); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", k); }}
          onDragOver={(e) => { e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); const after = e.clientY > r.top + r.height / 2; if (drop?.k !== k || drop.after !== after) setDrop({ k, after }); }}
          onDragEnd={() => { setDrag(null); setDrop(null); }}>
          <span className="wpe-grip" aria-hidden="true"><GripVertical size={14} /></span>
          <span className="wpe-n">{String(i + 1).padStart(2, "0")}</span><span className="wpe-t">{titleOf(layout, k)}</span>
          {isApproved(program, k) ? <Check size={15} className="wpe-ok" aria-label="Approved" /> : pend ? <span className="wpe-count">{pend}</span> : null}
          {mudApproved && <button type="button" className="wpe-rm" aria-label={"Remove " + titleOf(layout, k)} onClick={(e) => { e.stopPropagation(); setRemoving(k); }}><X size={13} /></button>}
        </div>;
      })}
      {hidden.length > 0 && <div className="wpe-hidden"><span>Removed pages</span>{hidden.map((k) => <button key={k} type="button" disabled={!!busy} onClick={() => onLayout({ ...layout, hidden: layout.hidden.filter((x) => x !== k) }, "Restored " + titleOf(layout, k))}><RotateCcw size={12} />{titleOf(layout, k)}</button>)}</div>}
    </div>
  </nav>;
}

// ---------- left bottom: Ask ----------
export function AskBox({ program, page, busy, onSend }: { program: Program; page: string; busy: boolean; onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [program.chat.length, busy]);
  const send = () => { const t = text.trim(); if (!t || busy) return; onSend(t); setText(""); };
  const msgs = program.chat.slice(-6);
  return <section className="wpe-ask">
    <h3><MessageSquare size={13} aria-hidden="true" />Ask</h3>
    <div className="wpe-ask-log" ref={box}>
      {!msgs.length && <p className="wpe-ask-hint">Ask a question, or ask for a change. Changes show on the page as suggestions to accept.</p>}
      {msgs.map((c, i) => <div key={i} className={"wpe-msg is-" + c.role}><p>{c.text}</p>{c.proposals?.length ? <small>{c.proposals.length} suggestion{c.proposals.length > 1 ? "s" : ""} on the page</small> : null}</div>)}
      {busy && <div className="wpe-msg is-assistant"><WpLoader label="Working on it…" /></div>}
    </div>
    <div className="wpe-ask-in">
      <textarea rows={2} value={text} placeholder={isTpl(page) ? "e.g. Set days on well to 14" : "Ask about this program"} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
      <button type="button" aria-label="Send" disabled={busy || !text.trim()} onClick={send}><Send size={14} /></button>
    </div>
  </section>;
}

// ---------- right: narrow review strip ----------
export function ReviewStrip({ program, layout, page, busy, collapsed, onCollapse, onJump, onAcceptAll, onApprove, onPrepare }: {
  program: Program; layout: Layout; page: string; busy: string; collapsed: boolean; onCollapse: (c: boolean) => void; onJump: (id: string) => void;
  onAcceptAll: () => void; onApprove: () => void; onPrepare: () => void;
}) {
  const pend = pendingOn(program, page);
  const vis = visiblePages(layout);
  const n = vis.indexOf(page) + 1;
  const prepared = !isTpl(page) || !!program.review.pages[page]?.prepared;
  if (collapsed) return <aside className="wpe-review is-collapsed"><button type="button" className="wpe-collapse" aria-label="Open review" onClick={() => onCollapse(false)}><ChevronLeft size={16} /></button>
    {pend.length > 0 && <span className="wpe-count">{pend.length}</span>}</aside>;
  return <aside className="wpe-review">
    <div className="wpe-review-head"><b>Review</b>{pend.length > 0 && <span className="wpe-count is-wide">{pend.length} to review</span>}
      <button type="button" className="wpe-collapse" aria-label="Collapse review" onClick={() => onCollapse(true)}><ChevronRight size={16} /></button></div>
    <p className="wpe-review-sub">{n ? "Page " + String(n).padStart(2, "0") + " · " + titleOf(layout, page) : ""}</p>
    <div className="wpe-review-list">
      {busy === "prepare" && <WpLoader block label="Writing suggestions…" />}
      {pend.map((x, i) => <button key={x.id} type="button" className="wpe-rv" onClick={() => onJump(x.id)}>
        <span className="wpe-num">{i + 1}</span><span><b>{FIELD[x.field]?.label || x.field}</b><small>{x.source === "chat" ? "From Ask" : "Suggested"}{x.reason ? " · " + x.reason : ""}</small></span></button>)}
      {!pend.length && busy !== "prepare" && <p className="wpe-review-empty">{isApproved(program, page) ? "Approved" + (program.review.pages[page]?.by ? " by " + program.review.pages[page]?.by : "") + "." : prepared ? "Nothing waiting on this page." : "No suggestions yet."}</p>}
      {!prepared && busy !== "prepare" && <button type="button" className="wp-btn is-small" disabled={!!busy} onClick={onPrepare}>Write suggestions</button>}
    </div>
    <div className="wpe-review-foot">
      {pend.length > 1 && <button type="button" className="wp-btn is-small is-green" disabled={!!busy} onClick={onAcceptAll}><Check size={14} />Accept all on this page</button>}
      {!isApproved(program, page) && <button type="button" className="wp-btn is-small is-primary" disabled={!!busy || pend.length > 0} onClick={onApprove}>{busy === "approve" ? "Saving…" : "Approve and next"}</button>}
      {pend.length > 0 && <small className="wpe-review-note">Accept, edit or reject each change first.</small>}
    </div>
  </aside>;
}

/** Under a custom page: add a block. */
export function AddBlock({ full, onAdd }: { full: boolean; onAdd: (k: Block["kind"]) => void }) {
  return <div className="wpe-addblock"><span>Add block</span>
    <button type="button" disabled={full} onClick={() => onAdd("text")}><Plus size={13} />Text</button>
    <button type="button" disabled={full} onClick={() => onAdd("table")}><Plus size={13} />Table</button>
    <button type="button" disabled={full} onClick={() => onAdd("kv")}><Plus size={13} />Key-value</button>
  </div>;
}
