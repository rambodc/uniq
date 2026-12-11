import { Skel, Spinner } from "../core/loaders";
import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown, Mail, Search, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { listContactInquiries, messageOf, searchContactInquiries, type Inquiry } from "../core/api";
import { previewInquiries } from "../auth/preview";
import { AppIcon } from "../auth/AppIcon";
import { PageShell } from "../auth/Shell";
import { cacheInbox, cachedInbox, formatInquiryDate, inboxKey, inboxRows, inquiryLabel, messagePath, previewText, rememberInboxScroll, restoreInboxScroll, type InboxPage } from "./inbox";

/** The server sends this many messages per page (functions/contact-list.js PAGE). */
export const PAGE_SIZE = 5;
const fetchPage = (archived: boolean, query: string, cursor: string | null) => (query ? searchContactInquiries({ archived, query, cursor }) : listContactInquiries({ archived, cursor }));

export default function ContactInbox() {
  const [params, setParams] = useSearchParams();
  const archived = params.get("archived") === "1";
  const query = params.get("q") ?? "";
  const key = inboxKey(archived, query);
  const [queryInput, setQueryInput] = useState(query);
  const fixtures = previewInquiries();
  const [state, setState] = useState<{ key: string; page: InboxPage | null; error: string }>(() => ({ key, page: cachedInbox(key), error: "" }));
  const [loadingMore, setLoadingMore] = useState(false);
  const current = state.key === key ? state : { key, page: cachedInbox(key), error: "" };
  const page: InboxPage | null = fixtures ? { items: inboxRows(fixtures, archived, query), cursor: null } : current.page;
  const items: Inquiry[] = page?.items ?? [];
  const loading = !page && !current.error;

  useEffect(() => { restoreInboxScroll(); }, []);

  useEffect(() => {
    if (previewInquiries() || cachedInbox(key)) return;
    let active = true;
    fetchPage(archived, query, null).then((result) => {
      if (!active) return;
      const next = { items: result.inquiries, cursor: result.nextCursor };
      cacheInbox(key, next);
      setState({ key, page: next, error: "" });
    }, (cause: unknown) => {
      if (active) setState({ key, page: null, error: messageOf(cause, "The inbox could not be loaded. Try again.") });
    });
    return () => { active = false; };
  }, [archived, query, key]);

  async function loadMore() {
    if (!page?.cursor) return;
    setLoadingMore(true);
    try {
      const result = await fetchPage(archived, query, page.cursor);
      const next = { items: [...page.items, ...result.inquiries], cursor: result.nextCursor };
      cacheInbox(key, next);
      setState({ key, page: next, error: "" });
    } catch (cause) {
      setState({ key, page, error: messageOf(cause, "More messages could not be loaded. Try again.") });
    } finally { setLoadingMore(false); }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams(params);
    const text = queryInput.trim();
    if (text) next.set("q", text); else next.delete("q");
    setParams(next);
  }
  function clearSearch() {
    setQueryInput("");
    const next = new URLSearchParams(params);
    next.delete("q");
    setParams(next);
  }
  function show(nextArchived: boolean) {
    const next = new URLSearchParams(params);
    if (nextArchived) next.set("archived", "1"); else next.delete("archived");
    setParams(next);
  }

  const folder = archived ? "archived" : "active";
  const more = !!page?.cursor;
  const countText = query
    ? `${items.length === 1 ? "1 result" : `${items.length} results`}${more ? " so far" : ""} for “${query}” in ${folder}`
    : `Showing ${items.length} ${folder} ${items.length === 1 ? "message" : "messages"}${more ? "" : " (all)"}`;

  return <PageShell title="Contact Form" eyebrow="Inbox" appId="contact" back>
    <p className="portal-lead">Messages from the public contact form, newest first.</p>
    <div className="portal-toolbar">
      <div className="portal-segment" role="tablist" aria-label="Message folder">
        <button type="button" role="tab" aria-selected={!archived} className={!archived ? "active" : ""} onClick={() => show(false)}>Active</button>
        <button type="button" role="tab" aria-selected={archived} className={archived ? "active" : ""} onClick={() => show(true)}>Archived</button>
      </div>
      <form onSubmit={search} role="search" className="mail-search">
        <span className="mail-search-box">
          <Search size={18} aria-hidden="true" />
          <input type="search" value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder="Search messages" aria-label="Search messages" />
          {(queryInput || query) && <button type="button" className="mail-search-clear" aria-label="Clear search" onClick={clearSearch}><X size={16} aria-hidden="true" /></button>}
        </span>
        <button type="submit">Search</button>
      </form>
    </div>
    {current.error && <div className="portal-status error" role="alert">{current.error}</div>}
    {loading ? <ul className="mail-list" aria-busy="true" aria-label={query ? "Searching messages" : "Loading messages"}>{[0, 1, 2, 3, 4].map((i) => <li key={i}><div className="mail-row">
        <Skel w={44} h={44} r={12} />
        <span className="mail-row-body"><Skel w="45%" h={14} /><Skel w="65%" h={11} className="ld-gap" /><Skel w="90%" h={12} className="ld-gap" /></span>
      </div></li>)}</ul> : <>
      <p className="mail-count" aria-live="polite">{countText}</p>
      {items.length === 0 ? <div className="mail-empty">
        <p className="portal-empty">{query ? `No ${folder} messages match “${query}”.` : "No messages found."}</p>
        {query && <button type="button" className="portal-text-button" onClick={clearSearch}>Clear search</button>}
      </div> : <ul className="mail-list">
        {items.map((item) => <li key={item.id}>
          <Link className="mail-row" to={messagePath(item.id, archived, query)} onClick={rememberInboxScroll}>
            <AppIcon icon={Mail} />
            <span className="mail-row-body">
              <span className="mail-row-top"><strong>{item.name}</strong><time dateTime={item.createdAt ?? undefined}>{formatInquiryDate(item.createdAt)}</time></span>
              <span className="mail-meta">{[item.email || item.phone, item.company].filter(Boolean).join(" · ")}</span>
              <span className="mail-badge">{inquiryLabel(item.inquiryType)}{item.productName ? ` · ${item.productName}` : ""}</span>
              <span className="mail-preview">{previewText(item.message)}</span>
            </span>
          </Link>
        </li>)}
      </ul>}
      {items.length > 0 && <div className="mail-more">
        {more
          ? <button type="button" className="mail-more-button" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? <Spinner size={16} /> : <ChevronDown size={18} aria-hidden="true" />}{loadingMore ? "Loading…" : `Load ${PAGE_SIZE} more`}
            </button>
          : items.length > PAGE_SIZE && <p className="mail-end">That’s all {items.length} {query ? "results" : "messages"}.</p>}
      </div>}
    </>}
  </PageShell>;
}
