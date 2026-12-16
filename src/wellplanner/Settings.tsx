import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, FlaskConical, LayoutTemplate, Plus } from "lucide-react";
import PageShell from "../auth/Shell";
import { errorText, loadMudSystems, loadSettings, loadTemplates, saveSettings, type MudListItem, type TemplateItem } from "./api";
import { BASE, DesktopNote, ExampleBadge, Head, money, useIsDesktop, useScrollMemory, WpLoader, useBack } from "./ui";

const TABS = [{ id: "mud", label: "Mud System Templates" }, { id: "templates", label: "Templates" }, { id: "review", label: "Review & approvals" }, { id: "map", label: "Map & licences" }] as const;
type TabId = (typeof TABS)[number]["id"];
let mudMemo: { list: MudListItem[]; showPricing: boolean } | null = null;
let tplMemo: TemplateItem[] | null = null;

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const back = useBack(BASE);
  const tab = (TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "mud") as TabId;
  return <PageShell title="Settings" appId="wellPlanner" back onBack={back} hideHead>
    <div className="wp">
      <Head eyebrow="Well Planner" title="Settings" />
      <div className="wp-tabs is-scroll" role="tablist">{TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setParams(t.id === "mud" ? {} : { tab: t.id }, { replace: true })}>{t.label}</button>)}</div>
      {tab === "mud" && <MudTab />}
      {tab === "templates" && <TemplatesTab />}
      {tab === "review" && <ReviewTab />}
      {tab === "map" && <MapTab />}
    </div>
  </PageShell>;
}

function MudTab() {
  const [data, setData] = useState(mudMemo);
  const [error, setError] = useState("");
  const desk = useIsDesktop();
  useScrollMemory("settings.mud", !!data);
  useEffect(() => { loadMudSystems().then((d) => { mudMemo = d; setData(d); }).catch((e) => setError(errorText(e))); }, []);
  if (error) return <p className="wp-error">{error}</p>;
  if (!data) return <WpLoader block label="Loading mud systems…" />;
  return <>
    <div className="wp-bar">{desk ? <Link className="wp-btn is-primary" to={BASE + "/settings/mud/new"}><Plus size={17} aria-hidden="true" />New mud system template</Link> : <DesktopNote what="edit or build mud systems" />}</div>
    <section className="wp-card is-list">
      {!data.list.length && <p className="wp-muted">No mud system templates yet.</p>}
      {data.list.map((m) => <Link key={m.id} className="wp-row is-tall" to={BASE + "/settings/mud/" + m.id}>
        <span className="wp-row-icon"><FlaskConical size={18} aria-hidden="true" /></span>
        <span className="wp-row-text"><b>{m.name} {m.example && <ExampleBadge />}</b><small>{m.type}</small></span>
        {data.showPricing && m.cost != null && <span className="wp-row-num"><b>{money(m.cost)}</b><small>per well</small></span>}
        <ChevronRight size={17} aria-hidden="true" />
      </Link>)}
    </section>
  </>;
}

function TemplatesTab() {
  const [list, setList] = useState(tplMemo);
  const [error, setError] = useState("");
  useEffect(() => { loadTemplates().then((d) => { tplMemo = d.list; setList(d.list); }).catch((e) => setError(errorText(e))); }, []);
  if (error) return <p className="wp-error">{error}</p>;
  if (!list) return <WpLoader block label="Loading templates…" />;
  return <section className="wp-card is-list">
    {list.map((t) => <Link key={t.id} className="wp-row is-tall" to={BASE + "/settings/templates/" + t.id}>
      <span className="wp-row-icon"><LayoutTemplate size={18} aria-hidden="true" /></span>
      <span className="wp-row-text"><b>{t.name} · {t.title}</b><small>{t.pages.length} pages · used by {t.used} {t.used === 1 ? "program" : "programs"}</small></span>
      <ChevronRight size={17} aria-hidden="true" />
    </Link>)}
  </section>;
}

function ReviewTab() {
  return <section className="wp-card wp-facts"><dl>
    <div className="wp-fact"><dt>Mud system</dt><dd>Staff approve with Yes or No</dd></div>
    <div className="wp-fact"><dt>Pages</dt><dd>Approved one by one, by anyone signed in</dd></div>
    <div className="wp-fact"><dt>Proposals</dt><dd>Each one accepted, edited or rejected before the next page</dd></div>
    <div className="wp-fact"><dt>Ready</dt><dd>After all 12 pages are approved</dd></div>
  </dl></section>;
}

function MapTab() {
  const [days, setDays] = useState<number | null>(null);
  const [state, setState] = useState<"" | "saving" | "saved" | string>("");
  useEffect(() => { loadSettings().then((d) => setDays(d.settings.licenceDays)).catch((e) => setState(errorText(e))); }, []);
  const pick = async (n: number) => {
    setDays(n); setState("saving");
    try { await saveSettings(n); setState("saved"); } catch (e) { setState(errorText(e)); }
  };
  if (days == null && !state) return <WpLoader block label="Loading…" />;
  return <section className="wp-card wp-facts"><dl>
    <div className="wp-fact"><dt>Licences shown</dt><dd><div className="wp-seg">{[45, 50, 60, 90, 100].map((n) => <button key={n} type="button" className={days === n ? "is-on" : ""} onClick={() => pick(n)}>{n} days</button>)}</div></dd></div>
    <div className="wp-fact"><dt>Map opens</dt><dd>Around UniqEnergy wells</dd></div>
  </dl>{state && <p className={state === "saving" || state === "saved" ? "wp-muted" : "wp-error"}>{state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state}</p>}</section>;
}
