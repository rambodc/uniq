import { SkelCard } from "../../core/loaders";
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ChangeEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PageShell } from "../../auth/Shell";
import { usePortalTheme } from "../../auth/Theme";
import ChatList from "../ChatList";
import { TalkBar, VoiceButton } from "../voice/TalkBar";
import { useVoice } from "../voice/VoiceContext";
import { loadInsights } from "./load";
import type { AerMap } from "./map";
import { DEFAULT_UI, TABS, drilling, formations, hero, leadsTab, licences, mapTab, operators, overview, pinCard, tabsNav, type MapUi, type TabId, type Ui } from "./render";
import type { Insights, Point } from "./types";
import "./insights.css";

const TAB_IDS = TABS.map((t) => t[0]);
const DEFAULT_MAP: MapUi = { win: 56, spuds: true, our: true, towers: true, pins: true, three: true, base: "voy" };

/** AER Insights: tabs of weekly summaries from public AER/Petrinex data, plus the Ask AI chats as one tab. */
export default function InsightsPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const theme = usePortalTheme();
  const raw = params.get("tab") as TabId | null;
  const tab: TabId = raw && TAB_IDS.includes(raw) ? raw : "overview";
  const [D, setD] = useState<Insights | null>(null);
  const [failed, setFailed] = useState(false);
  const [ui, setUi] = useState<Ui>(DEFAULT_UI);
  const body = useRef<HTMLDivElement>(null);
  const maps = useRef<AerMap[]>([]);
  const mapUi = useRef<MapUi>({ ...DEFAULT_MAP });
  const query = useRef("");
  const lic = params.get("lic") || "";
  const q0 = params.get("q") || "";

  useEffect(() => { loadInsights().then(setD, () => setFailed(true)); }, []);
  useEffect(() => { window.scrollTo?.({ top: 0 }); }, [tab]);

  const pinFor = useMemo(() => (D: Insights) => (lic && D.pts.find((p) => p.lic === lic)) || D.pts.find((p) => p.lat != null), [lic]);
  const html = useMemo(() => {
    if (!D || tab === "ask") return "";
    switch (tab) {
      case "licences": return licences(D, ui);
      case "map": return mapTab(D, pinFor(D), q0, { ...DEFAULT_MAP });
      case "drilling": return drilling(D);
      case "operators": return operators(D, ui);
      case "leads": return leadsTab(D);
      case "formations": return formations(D);
      default: return overview(D);
    }
  }, [D, tab, ui, pinFor, q0]);

  // Maps (MapLibre is loaded only when a tab with a map opens).
  useEffect(() => {
    if (!D || !body.current || !["overview", "map", "drilling"].includes(tab)) return;
    let cancelled = false;
    const root = body.current;
    const mobile = window.innerWidth < 760;
    const tiles = theme === "dark" ? "dark" : "voy";
    mapUi.current = { ...DEFAULT_MAP };
    query.current = q0;
    void import("./map").then(async ({ makeMap }) => {
      if (cancelled) return;
      const el = (id: string) => root.querySelector<HTMLElement>(`#${id}`);
      if (tab === "overview" && el("aeri-m1")) maps.current.push(await makeMap(el("aeri-m1")!, D, mobile ? { tiles, zoom: 3.85, center: [-114.8, 55], pitch: 45, H: 6000 } : { tiles, zoom: 5.05, center: [-114.4, 54.5], H: 7000 }));
      if (tab === "drilling" && el("aeri-m3")) maps.current.push(await makeMap(el("aeri-m3")!, D, { tiles, extrude: false, pins: false, spuds: true, our: true, pitch: 30, zoom: mobile ? 4 : 5.4, center: [-114.8, 54.4], interactive: true, cooperative: true }));
      if (tab === "map" && el("aeri-m2")) {
        const m = await makeMap(el("aeri-m2")!, D, { tiles: "voy", zoom: mobile ? 4.2 : 5.55, center: [-114.6, 54.6], padRight: mobile ? 0 : 330, H: 6000, pitch: 45, bearing: -8, our: true, spuds: true, interactive: true, cooperative: mobile, onPin: (id) => showPin(D.pts.find((p) => p.lic === id)) });
        maps.current.push(m);
        if (q0) applyFilter(D);
        else if (lic) { const p = D.pts.find((x) => x.lic === lic); if (p) m.focus(p); }
      }
      if (cancelled) destroyMaps();
    });
    return () => { cancelled = true; destroyMaps(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [D, tab, theme, html === ""]);

  function destroyMaps() { maps.current.forEach((m) => m.destroy()); maps.current = []; }
  function showPin(p: Point | undefined) {
    const slot = body.current?.querySelector("#aeri-pin");
    if (slot && D) slot.innerHTML = pinCard(D, p);
  }
  function filtered(D: Insights) {
    const from = new Date(new Date(D.meta.asof + "T12:00:00").getTime() - (mapUi.current.win - 1) * 864e5).toISOString().slice(0, 10);
    const needle = query.current.trim().toLowerCase().replace(/^#/, "");
    return D.pts.filter((p) => p.d >= from && (!needle || `${p.op} ${p.z} ${p.dls} ${p.lic} ${p.fc} ${p.sub}`.toLowerCase().includes(needle)));
  }
  function applyFilter(D: Insights) {
    const list = filtered(D), m = maps.current[0];
    m?.setPins(list);
    const first = list.find((p) => p.lat != null);
    showPin(first);
    if (query.current.trim() && first) m?.focus(first);
  }
  function syncControls() {
    const root = body.current; if (!root) return;
    const mu = mapUi.current;
    root.querySelectorAll<HTMLButtonElement>("[data-act=win]").forEach((b) => b.classList.toggle("on", Number(b.dataset.v) === mu.win));
    root.querySelectorAll<HTMLButtonElement>("[data-act=base]").forEach((b) => b.classList.toggle("dim", b.dataset.v !== mu.base));
    root.querySelector("[data-act=three]")?.classList.toggle("on", mu.three);
    for (const k of ["pins", "spuds", "our", "towers"] as const) {
      const b = root.querySelector<HTMLButtonElement>(`[data-act=${k}]`);
      if (b) { b.setAttribute("aria-pressed", String(mu[k])); b.querySelector(".sw")?.classList.toggle("off", !mu[k]); }
    }
  }

  function onClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const act = target.closest<HTMLElement>("[data-act]");
    if (act && act.tagName === "BUTTON") {
      const v = act.dataset.v || "";
      const m = maps.current[0], mu = mapUi.current;
      switch (act.dataset.act) {
        case "licHz": setUi((u) => ({ ...u, licHz: !u.licHz, licMore: 0 })); break;
        case "licLeads": setUi((u) => ({ ...u, licLeads: !u.licLeads, licMore: 0 })); break;
        case "licMore": setUi((u) => ({ ...u, licMore: u.licMore + 20 })); break;
        case "op": setUi((u) => ({ ...u, opFilter: v as Ui["opFilter"] })); break;
        case "win": mu.win = Number(v) as MapUi["win"]; if (D) applyFilter(D); break;
        case "base": mu.base = v as MapUi["base"]; m?.setBase(mu.base); break;
        case "three": mu.three = !mu.three; m?.set3d(mu.three); m?.setVisible("towers", mu.three && mu.towers); break;
        case "pins": case "spuds": case "our": case "towers": { const k = act.dataset.act; mu[k] = !mu[k]; m?.setVisible(k, mu[k]); break; }
      }
      syncControls();
      return;
    }
    const a = target.closest<HTMLAnchorElement>("a[href]");
    const href = a?.getAttribute("href") || "";
    if (a && href.startsWith("/") && !a.target && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      navigate(href);
    }
  }
  function onChange(event: ChangeEvent<HTMLDivElement>) {
    const t = event.target as unknown as HTMLSelectElement;
    if (t.dataset?.act === "licZone") setUi((u) => ({ ...u, licZone: t.value, licMore: 0 }));
  }
  function onSubmit(event: FormEvent<HTMLDivElement>) {
    const form = event.target as HTMLFormElement;
    if (form.dataset?.act !== "search" || !D) return;
    event.preventDefault();
    query.current = String(new FormData(form).get("q") || "");
    applyFilter(D);
  }

  const top = hero(D) + tabsNav(D, tab);
  return <PageShell title="AER Insights" appId="aer" back hideHead>
    <div className="aeri">
      {/* Built from our own escaped strings (render.ts); links are handled by the router below. */}
      <div onClick={onClick} role="presentation" dangerouslySetInnerHTML={{ __html: top }} />
      {tab === "ask" ? <AskTab /> : failed ? <p className="aeri-state" role="alert">The AER summaries could not be loaded. Refresh the page to try again.</p>
        : !D ? <SkelCard label="Loading AER insights…" cards={3} lines={4} />
          : <div ref={body} onClick={onClick} onChange={onChange} onSubmit={onSubmit} role="presentation" dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  </PageShell>;
}

function AskTab() {
  const voice = useVoice();
  const setChat = voice?.setChatId;
  useEffect(() => { setChat?.(undefined); }, [setChat]);
  return <div className="aeri-ask">
    <TalkBar />
    {!voice?.active && <div className="aeri-ask-head"><span className="wave" aria-hidden="true">{[8, 14, 20, 12, 18, 9, 16, 22, 11, 6, 15, 19, 10].map((h, i) => <i key={i} style={{ height: h }} />)}</span><span className="grow">Talk to AER <small>· tap the round button to ask by voice</small></span><VoiceButton /></div>}
    <ChatList />
  </div>;
}
