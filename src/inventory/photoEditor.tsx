import { useEffect, useRef, useState } from "react";
import { Check, Image as ImageIcon, RotateCcw, X } from "lucide-react";
import { BrandLoader } from "../core/loaders";
import { KIND_LABEL, PALLETS, PICKER, pictureById, type PackKind, type Pick } from "./packaging";
import { savePhotoChoice, usePhotoChoices } from "./photoChoices";
import { fmtDateTime } from "./data";

type Kind = Exclude<PackKind, "icon">;
const KINDS = Object.keys(PALLETS) as Kind[];
const colourName = (id: string) => { const c0 = id.replace(/^[a-z]+-/, ""); const c = c0 === "kraft" && id.startsWith("sack-") ? "light brown" : c0 === "lightbrown" ? "light brown" : c0; return c.charAt(0).toUpperCase() + c.slice(1); };
const PREFIX: Record<string, string> = { pail: "Pail", drum: "Drum", tote: "Tote", sack: "Sack", polysack: "Poly sack", bulk: "Bulk bag", jugcase: "Jug case" };
const pictureName = (id: string) => (PREFIX[id.split("-")[0]] || id.split("-")[0]) + " · " + colourName(id);

/** Inline picture editor on the product page (Dec 16, 2026). Any user with Inventory can open it, pick a package and colour,
 *  and save. No overlay: it expands under the big picture. */
export function PhotoEditor({ photoKey, auto, current }: { photoKey: string; auto: Pick; current: Pick }) {
  const choices = usePhotoChoices();
  const saved = choices.get(photoKey);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>((current.kind === "icon" ? "pail" : current.kind) as Kind);
  const [sel, setSel] = useState<string | null>(current.id);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const start = () => {
    const k = (current.kind === "icon" ? "pail" : current.kind) as Kind;
    setKind(k); setSel(current.id); setMsg(null); setOpen(true);
  };
  useEffect(() => { if (open) panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [open]);

  const unchanged = sel === current.id || (sel === null && !saved);
  const run = async (picture: string | null, whole = false) => {
    setBusy(true); setMsg(null);
    try {
      await savePhotoChoice(photoKey, picture, whole);
      setMsg({ ok: true, text: picture ? "Saved. This picture now shows on every Inventory tab." : "Back to the automatic picture." });
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: "Could not save the picture. " + ((e as Error)?.message || "Try again.") });
    } finally { setBusy(false); }
  };

  if (auto.kind === "icon") return null;
  const preview = sel ? pictureById(sel) : auto;
  return <div className="pe">
    {!open && <button type="button" className="pe-open" onClick={start} aria-expanded={false}><ImageIcon size={16} aria-hidden="true" />Change picture</button>}
    {msg && !open && <p className={"pe-msg " + (msg.ok ? "ok" : "err")} role="status">{msg.ok && <Check size={14} aria-hidden="true" />}{msg.text}</p>}
    <div className={"pe-wrap" + (open ? " is-open" : "")} aria-hidden={!open}>
      <div className="pe-clip"><div className="pe-panel" ref={panel}>
        <div className="pe-head"><b>Change picture</b><span>{saved ? "Custom picture" : "Automatic picture"}</span>
          <button type="button" className="pe-x" onClick={() => setOpen(false)} aria-label="Close picture choices" disabled={busy}><X size={16} aria-hidden="true" /></button></div>

        <div className="pe-kinds" role="tablist" aria-label="Package">
          {KINDS.map((k) => <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)} disabled={busy} tabIndex={open ? 0 : -1}>
            <img src={"/images/inventory/pallets/thumbs/" + PICKER[k][0] + ".webp"} alt="" width={40} height={40} loading="lazy" />{KIND_LABEL[k]}</button>)}
        </div>

        <div className="pe-grid" role="radiogroup" aria-label={KIND_LABEL[kind] + " colours"}>
          {PICKER[kind].map((id) => <button key={id} type="button" role="radio" aria-checked={sel === id} className={"pe-opt" + (sel === id ? " on" : "") + (current.id === id ? " is-current" : "")} onClick={() => setSel(id)} disabled={busy} tabIndex={open ? 0 : -1}>
            <img src={"/images/inventory/pallets/thumbs/" + id + ".webp"} alt="" width={120} height={120} loading="lazy" />
            <span>{colourName(id)}</span>
            {sel === id && <i className="pe-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></i>}
          </button>)}
        </div>

        <p className="pe-pick">{preview ? <>Selected: <b>{pictureName(preview.id || "")}</b></> : null}{auto.id && <> · Automatic: {pictureName(auto.id)}</>}</p>
        {saved?.updatedAt && <p className="pe-by">Last changed {fmtDateTime(saved.updatedAt)}{saved.updatedBy?.name ? " by " + saved.updatedBy.name : ""}</p>}
        {msg && !msg.ok && <p className="pe-msg err" role="alert">{msg.text}</p>}

        <div className="pe-actions">
          {busy ? <BrandLoader small label="Saving picture…" /> : <>
            <button type="button" className="pe-save" onClick={() => run(sel, !!sel && pictureById(sel)?.kind !== auto.kind)} disabled={unchanged || !sel || !open} tabIndex={open ? 0 : -1}><Check size={16} aria-hidden="true" />Save picture</button>
            {saved && <button type="button" className="pe-reset" onClick={() => run(null)} disabled={!open} tabIndex={open ? 0 : -1}><RotateCcw size={15} aria-hidden="true" />Use automatic</button>}
            <button type="button" className="pe-cancel" onClick={() => setOpen(false)} disabled={!open} tabIndex={open ? 0 : -1}>Cancel</button>
          </>}
        </div>
      </div></div>
    </div>
  </div>;
}
