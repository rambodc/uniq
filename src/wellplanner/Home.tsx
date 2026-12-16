import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { ArrowLeft, Monitor, Search, Settings } from "lucide-react";
import PageShell from "../auth/Shell";
import { ThemeToggle } from "../auth/Theme";
import BarAvatar from "../auth/BarAvatar";


import { AppIcon } from "../auth/AppIcon";
import { ICONS, miniAppById } from "../auth/miniApps";
import { errorText, loadHome, loadList, type ListPage, type HomeData, type LicenceRow, type Status } from "./api";
import { BASE, Head, StatusChip, useIsDesktop, WpLoader } from "./ui";


import HomeMap, { type Pick } from "./HomeMap";
import { RightPanel } from "./RightPanel";

type Tab = "all" | Status;
const TABS: { id: Tab; label: string }[] = [{ id: "all", label: "All" }, { id: "new", label: "New" }, { id: "draft", label: "Draft" }, { id: "ready", label: "Ready" }];
const SCROLL_KEY = "wp.home.scroll", LIST_KEY = "wp.home.list", BOUNDS_KEY = "wp.home.bounds", PAGE = 10;
let memo: HomeData | null = null;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayHead = (s: string | null) => { if (!s) return "Older"; const d = new Date(s + "T12:00:00"); return DAY[d.getDay()] + ", " + MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear(); };
type Bounds = [number, number, number, number];

export default function Home() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "all") as Tab;
  const q = params.get("q") || "";
  const sel = params.get("sel") || "";
  const wellId = params.get("well") || "", aerId = params.get("aer") || "";
  const picked = !!(sel || wellId || aerId);
  const [data, setData] = useState<HomeData | null>(memo);
  const [error, setError] = useState("");
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [note, setNote] = useState("");
  const desk = useIsDesktop();
  const listRef = useRef<HTMLDivElement>(null);
  const lastB = useRef<Bounds | null>(null);
  useEffect(() => { if (lastB.current && !picked) { try { sessionStorage.setItem(BOUNDS_KEY, JSON.stringify(lastB.current)); } catch { /* private */ } } }, [bounds, picked]);
  const restoreViewRef = useRef(false);
  const [restoreTo, setRestoreTo] = useState<Bounds | null>(null);
  const selRef = useRef(picked);
  useEffect(() => { selRef.current = picked; }, [picked]);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadHome().then((d) => { memo = d; if (live) setData(d); }).catch((e) => live && !memo && setError(errorText(e, "The licences could not be loaded. Try again.")));
    return () => { live = false; };
  }, []);

  const statusOf = (l: string): Status => data?.status[l]?.status || "new";
  // Search runs on the server, about 300 ms after he stops typing.
  const [term, setTerm] = useState(q.trim());
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const searching = term.length > 0;
  // Desktop list follows the map area (once the map has reported it); a search ignores the map area. Phones list everything.
  const areaKey = desk && !searching ? (bounds ? bounds.map((v) => v.toFixed(3)).join(",") : null) : "";
  const key = [tab, term.toLowerCase(), areaKey, desk ? "d" : "m"].join("|");
  const [list, setList] = useState<{ key: string; rows: LicenceRow[]; next: number | null; total: number; counts: ListPage["counts"]; matches: string[] | null } | null>(null);
  const [listErr, setListErr] = useState(""), [more, setMore] = useState(false);
  const seq = useRef(0);
  // Coming back via Back: ask for everything that was loaded before, in one page, so the scroll position can be restored.
  const [want] = useState(() => { try { const saved = JSON.parse(sessionStorage.getItem(LIST_KEY) || "null"); return saved && saved.n > PAGE ? Number(saved.n) : 0; } catch { return 0; } });
  const wantUsed = useRef(false);
  useEffect(() => {
    if (!data || areaKey === null) return;
    const id = ++seq.current;
    const n = wantUsed.current ? 0 : want; wantUsed.current = true;
    loadList({ tab, q: term, bounds: areaKey ? bounds : null, offset: 0, limit: n > PAGE ? n : PAGE, desk }).then((p) => {
      if (id !== seq.current) return;
      setListErr(""); setList({ key, rows: p.rows, next: p.next, total: p.total, counts: p.counts, matches: term ? p.matches || [] : null });
    }).catch((e) => id === seq.current && setListErr(errorText(e, "The list could not be loaded. Try again.")));
  }, [key, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = async () => {
    if (!list || list.key !== key || list.next == null || more) return;
    const id = seq.current;
    setMore(true);
    try {
      const p = await loadList({ tab, q: term, bounds: areaKey ? bounds : null, offset: list.next, limit: PAGE, desk });
      if (id !== seq.current) return;
      setList((cur) => cur && cur.key === key ? { ...cur, rows: [...cur.rows, ...p.rows.filter((r) => !cur.rows.some((x) => x.licence === r.licence))], next: p.next, total: p.total, counts: p.counts } : cur);
    } catch (e) { if (id === seq.current) setListErr(errorText(e, "More licences could not be loaded.")); }
    finally { setMore(false); }
  };
  const rows = list?.key === key ? list.rows : [];
  const counts = list?.key === key ? list.counts : { all: 0, new: 0, draft: 0, ready: 0 };
  const waiting = !list || list.key !== key;
  const hasNext = list?.key === key && list.next != null;
  const moreRef = useRef(loadMore);
  useEffect(() => { moreRef.current = loadMore; });
  // Infinite scroll: fetch the next 10 when the end of the list comes near.
  useEffect(() => {
    const s = sentinel.current;
    if (!s || !hasNext) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) void moreRef.current(); }, { root: desk ? listRef.current : null, rootMargin: "80px" });
    io.observe(s);
    return () => io.disconnect();
  }, [hasNext, desk, rows.length, sel]);

  // Restore the list's scroll once the rows are back (desktop list, or the page on a phone).
  const restored = useRef(false), restoring = useRef(true);
  useEffect(() => {
    if (restored.current || waiting || (desk && !listRef.current)) return;
    restored.current = true;
    const y = Number(sessionStorage.getItem(SCROLL_KEY) || 0);
    if (desk && listRef.current) listRef.current.scrollTop = y; else if (!desk) window.scrollTo(0, y);
    requestAnimationFrame(() => requestAnimationFrame(() => { restoring.current = false; }));
  }, [waiting, desk, sel]);
  // The selected-licence panel replaces the list; put the list's scroll back when it returns.
  const wasSel = useRef(picked);
  useEffect(() => {
    const back = !!wasSel.current && !picked; wasSel.current = picked;
    if (!back || !desk) return;
    const y = Number(sessionStorage.getItem(SCROLL_KEY) || 0);
    if (lastB.current) { setBounds(lastB.current); setRestoreTo(lastB.current); }
    restoring.current = true;
    requestAnimationFrame(() => { if (listRef.current) listRef.current.scrollTop = y; requestAnimationFrame(() => { restoring.current = false; }); });
  }, [picked, desk]);
  useEffect(() => {
    if (waiting || !restored.current || picked) return;
    try { sessionStorage.setItem(LIST_KEY, JSON.stringify({ key, n: rows.length })); } catch { /* private */ }
  }, [key, rows.length, waiting, picked]);
  useEffect(() => {
    const el = listRef.current;
    const save = () => { try { if (restored.current && !restoring.current) sessionStorage.setItem(SCROLL_KEY, String(desk ? el?.scrollTop || 0 : window.scrollY)); } catch { /* private */ } };
    el?.addEventListener("scroll", save, { passive: true }); window.addEventListener("scroll", save, { passive: true });
    return () => { el?.removeEventListener("scroll", save); window.removeEventListener("scroll", save); };
  }, [desk, data, picked]);

  const setParam = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };
  const setPick = (p: Pick) => { const n = new URLSearchParams(params); n.delete("sel"); n.delete("well"); n.delete("aer"); if (p) n.set(p.kind === "lic" ? "sel" : p.kind === "well" ? "well" : "aer", p.id); if (p?.kind === "lic") n.set("around", p.id); if (!p) n.delete("around"); setParams(n, { replace: true }); };
  const pick: Pick = sel ? { kind: "lic", id: sel } : wellId ? { kind: "well", id: wellId } : aerId ? { kind: "aer", id: aerId } : null;
  // Nearby AER wells stay on the map while a well picked around the selected licence is open.
  const aroundFor = sel || params.get("around") || "";
  const matchSet = useMemo(() => (list?.key === key && list.matches ? new Set(list.matches) : null), [list, key]);

  const listBox = <>
    <div className="wp-home-tools">
      <label className="wp-search"><Search size={17} aria-hidden="true" /><input value={q} onChange={(e) => setParam("q", e.target.value)} placeholder="Search licence, well name or area" aria-label="Search licences" /></label>
      <div className="wp-tabs" role="tablist">{TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setParam("tab", t.id === "all" ? "" : t.id)}>{t.label} <span>{counts[t.id]}</span></button>)}</div>
    </div>
    <div className="wp-rows" ref={listRef}>
      {listErr && <p className="wp-error">{listErr}</p>}
      {waiting && !rows.length && <div className="wp-more"><WpLoader label={searching ? "Searching…" : "Loading licences…"} /></div>}
      {!waiting && !rows.length && <p className="wp-empty">{searching ? "No licences match this search." : tab === "all" || tab === "new" ? "No new licences here. Move the map or change the tab." : "None yet."}</p>}
      {rows.map((r, i) => {
        const head = dayHead(r.issued), show = i === 0 || dayHead(rows[i - 1].issued) !== head;
        const inner = <><span className="wp-row-text"><b>{r.name}</b><small>{r.operator}{r.approx && <span className="wp-approx"> approx.</span>}</small></span><StatusChip status={statusOf(r.licence)} /></>;
        return <div key={r.licence}>
          {show && <p className="wp-day">{head}</p>}
          {desk
            ? <button type="button" className={"wp-row" + (sel === r.licence ? " is-on" : "")} onClick={() => setPick({ kind: "lic", id: r.licence })}>{inner}</button>
            : <button type="button" className={"wp-row" + (note === r.licence ? " is-on" : "")} aria-expanded={note === r.licence} onClick={() => setNote(note === r.licence ? "" : r.licence)}>{inner}</button>}
          {!desk && note === r.licence && <p className="wp-desktop-note wp-note-inline"><Monitor size={16} aria-hidden="true" />Well Planner needs a desktop. Open uniqenergy.com/well-planner on your computer to plan this well.</p>}
        </div>;
      })}
      {hasNext && <div ref={sentinel} className="wp-more" aria-hidden={!more}>{more || waiting ? <WpLoader label="Loading more…" /> : <span className="wp-more-gap" />}</div>}
      {!hasNext && !waiting && rows.length > 0 && list && <p className="wp-more is-end">{list.total} licence{list.total === 1 ? "" : "s"}</p>}
    </div>
  </>;

  const selRow = sel && data ? data.licences.find((r) => r.licence === sel) : undefined;
  const closePick = () => setPick(null);
  const onTopBack = (e: { preventDefault: () => void }) => { if (picked) { e.preventDefault(); closePick(); } };
  if (data && desk) return <div className={"wp wp-split" + (pick ? " has-right" : "")}>
    <aside className="wp-side" aria-label="Well Planner licences">
      <div className="wp-side-top">
        <Link className="wp-side-back" to="/dashboard" onClick={onTopBack}><ArrowLeft size={18} aria-hidden="true" /><span>Back</span></Link>
        <Link className="wp-side-brand" to="/dashboard" aria-label="UniqEnergy home"><img src="/brand/uniqenergy-mark-64.png" alt="" width={22} height={22} /><span>UniqEnergy</span></Link>
        <ThemeToggle />
        <BarAvatar />
      </div>
      <div className="wp-home-title"><AppIcon icon={ICONS[miniAppById("wellPlanner").icon]} /><h1>Well Planner</h1><Link className="wp-btn is-small" to={BASE + "/settings"}><Settings size={15} aria-hidden="true" />Settings</Link></div>
      {listBox}
    </aside>
    <section className="wp-mapwrap">
      <HomeMap data={data} statusOf={statusOf} pick={pick} onBounds={(b) => { if (!selRef.current) { lastB.current = b; setBounds(b); } else if (!lastB.current) { try { const sb = JSON.parse(sessionStorage.getItem(BOUNDS_KEY) || "null"); if (Array.isArray(sb) && sb.length === 4) lastB.current = sb as Bounds; } catch { /* private */ } } }} onPick={setPick} matches={matchSet} aroundFor={aroundFor} restoreViewRef={restoreViewRef} restoreTo={restoreTo} />
      {!data.wells.length && <div className="wp-map-load"><WpLoader label="Loading wells…" /></div>}
    </section>
    {pick && <aside className="wp-right" aria-label="Details">
      <RightPanel pick={pick} data={data} statusOf={statusOf} licenceRow={selRow} onClose={closePick} onPick={setPick} />
    </aside>}
  </div>;

  return <PageShell title="Well Planner" appId="wellPlanner" back hideHead>
    <div className="wp">
      {error && <p className="wp-error">{error}</p>}
      {!data && !error && <div className="wp-home-wait"><WpLoader block label="Loading licences…" /></div>}
      {data && <>
        <Head eyebrow="Mini app" title="Well Planner" />
        <section className="wp-card is-list wp-mlist">{listBox}</section>
      </>}
    </div>
  </PageShell>;
}

