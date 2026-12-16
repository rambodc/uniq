import { useParams, useSearchParams } from "react-router-dom";
import PageShell from "../../auth/Shell";
import { ThemeToggle } from "../../auth/Theme";
import TempPage from "../../portal/TempPage";
import { licenceCache } from "../api";
import { BASE, homeHref, useBack, usePhone, useScrollMemory } from "../ui";
import LicenceView, { RADII } from "./LicenceView";
import "./licence.css";

/** /well-planner/licence/:licence — the licence page on its own (desktop full page, or the phone page with Close).
 *  ?r = map radius in km (2, 5, 10, 25; 5 when absent), ?x=1 = the map fills the page. Both replace the URL, never push. */
export default function LicencePage() {
  const { licence = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const r = RADII.includes(Number(params.get("r"))) ? Number(params.get("r")) : 5;
  const x = params.get("x") === "1";
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(params); if (v == null) n.delete(k); else n.set(k, v); n.delete("print"); setParams(n, { replace: true }); };
  const phone = usePhone();
  const back = useBack(BASE);
  useScrollMemory("licence." + licence + (phone ? ".m" : ""), true);
  const view = <LicenceView key={licence} licence={licence} mode={phone ? "phone" : "full"} r={r} onRadius={(v) => set("r", v === 5 ? null : String(v))} expanded={x} onExpand={(on) => set("x", on ? "1" : null)} />;
  const name = licenceCache.get(licence)?.licence.name || "Licence " + licence;
  if (phone) return <TempPage fallbackTo={homeHref()} fallbackLabel="Well Planner map" title={name} onClose={back} actions={<ThemeToggle />}><div className="wp wpl-page">{view}</div></TempPage>;
  return <PageShell title={name} appId="wellPlanner" back onBack={back} hideHead><div className="wp wpl-page">{view}</div></PageShell>;
}
