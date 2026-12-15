import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import PageShell from "../auth/Shell";
import { BrandLoader } from "../core/loaders";
import { TEMPLATE_1 } from "../../functions/wellplanner.js";
import { errorText, loadTemplates, type TemplateItem } from "./api";
import { BASE, Head, useBack } from "./ui";

export default function TemplatePage() {
  const { id = "" } = useParams();
  const back = useBack(BASE + "/settings?tab=templates");
  const [t, setT] = useState<TemplateItem | null>(null), [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { loadTemplates().then((d) => { const hit = d.list.find((x) => x.id === id); if (hit) setT(hit); else setError("That template was not found."); }).catch((e) => setError(errorText(e))); }, [id]);
  return <PageShell title={t ? t.name : "Template"} appId="wellPlanner" back onBack={back} hideHead>
    <div className="wp">
      {error && <p className="wp-error">{error}</p>}
      {!t && !error && <BrandLoader label="Loading…" />}
      {t && <>
        <Head eyebrow="Well Planner · Settings · Templates" title={t.name + " · " + t.title} chip={<span className="wp-tag">Version {t.version}</span>} />
        <section className="wp-card is-list">
          {TEMPLATE_1.pages.map((p) => <div key={p.n}>
            <button type="button" className="wp-row" aria-expanded={open === p.n} onClick={() => setOpen(open === p.n ? null : p.n)}>
              <span className="wp-page-n">{String(p.n).padStart(2, "0")}</span><span className="wp-row-text"><b>{p.title}</b></span><ChevronDown size={16} aria-hidden="true" />
            </button>
            {open === p.n && <ul className="wp-fieldlist">{p.fields.map((f) => <li key={f.id}>{f.label}</li>)}</ul>}
          </div>)}
        </section>
      </>}
    </div>
  </PageShell>;
}
