import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BarChart3, ChevronRight, FileText, Layers, Lock, PenLine, Plus, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import ConfirmDialog from "../auth/ConfirmDialog";
import PageShell from "../auth/Shell";
import { SkelRows } from "../core/loaders";
import { deleteDraft, listDrafts } from "./draftsStore";
import { listTemplates } from "./templatesStore";
import { formatDateTimeWithYear, type RecapDraft, type RecapTemplate } from "./types";

export default function RecapDraftsPage() {
  const { user, type, profile } = useAuth();
  const uid = user?.uid || "";
  const isAdmin = type === "super_admin";
  const navigate = useNavigate();

  const [drafts, setDrafts] = useState<RecapDraft[]>([]);
  const [templates, setTemplates] = useState<RecapTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [pendingDelete, setPendingDelete] = useState<RecapDraft | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const actorName = profile ? `${profile.firstName} ${profile.lastName}`.trim() : user?.email || "Admin";
    Promise.all([
      listDrafts(uid),
      listTemplates({ seedIfAdmin: isAdmin, updatedBy: actorName }).catch(() => [] as RecapTemplate[]),
    ])
      .then(([draftList, tplList]) => {
        if (cancelled) return;
        setDrafts(draftList);
        setTemplates(tplList);
      })
      .catch(() => { if (!cancelled) setError("Could not load your saved drafts."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [uid, isAdmin, profile, user?.email]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return drafts;
    return drafts.filter((d) =>
      [d.title, d.templateName, d.docState.wellName, d.docState.reportTitle, d.docState.subtitle]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [drafts, query]);

  const confirmDelete = async () => {
    if (!pendingDelete || !uid) return;
    setDeleting(true);
    try {
      await deleteDraft(uid, pendingDelete.id);
      setDrafts((prev) => prev.filter((d) => d.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch {
      setError("Could not delete that draft.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PageShell title="My Recap Drafts" eyebrow="Recap" appId="recap" back backTo="/dashboard">
      <div className="rc-page-actions-row">
        {isAdmin && (
          <button type="button" className="rc-top-btn rc-admin-tpl-btn" onClick={() => navigate("/recap/templates")}>
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>Admin: Manage Templates</span>
            <span className="rc-admin-pill"><Lock size={10} aria-hidden="true" /> ADMIN-ONLY</span>
          </button>
        )}
        <button type="button" className="rc-top-btn is-primary rc-new-draft-btn" onClick={() => navigate("/recap/new")}>
          <Plus size={15} /> New Document
        </button>
      </div>
      <section className="rc-starter-panel" aria-label="Start a New Document">
        <div className="rc-starter-head">
          <h2>Start a New Document</h2>
          <p>Pick a document type, then a template. UniqBot follows the template&rsquo;s instructions and example documents.</p>
        </div>

        <div className="rc-doctype-row">
          <span className="rc-doctype-label">DOC TYPE</span>
          <button type="button" className="rc-doctype-pill is-active">
            <FileText size={14} aria-hidden="true" /> Recap
          </button>
          <button type="button" className="rc-doctype-pill is-disabled" disabled>
            Well Proposal <span className="rc-soon-tag">Coming soon</span>
          </button>
          <button type="button" className="rc-doctype-pill is-disabled" disabled>
            Pad Summary <span className="rc-soon-tag">Coming soon</span>
          </button>
        </div>

        <div className="rc-tpl-subhead">
          <span>RECAP TEMPLATES</span>
          <span className="rc-tpl-subnote">Company templates · managed by admins</span>
        </div>

        <div className="rc-tpl-grid">
          {templates.map((tpl, idx) => (
            <button
              key={tpl.id}
              type="button"
              className="rc-tpl-card"
              onClick={() => navigate(`/recap/new?template=${encodeURIComponent(tpl.id)}`)}
            >
              <span className="rc-tpl-card-icon" aria-hidden="true">
                {idx % 2 === 0 ? <Layers size={18} /> : <BarChart3 size={18} />}
              </span>
              <strong>{tpl.name}</strong>
              <p>{tpl.description || "Company recap template with custom instructions."}</p>
              <div className="rc-tpl-card-foot">
                <span className="rc-tpl-badge">
                  <FileText size={11} aria-hidden="true" />
                  {tpl.examples.length > 0
                    ? `${tpl.examples.length} example ${tpl.examples.length === 1 ? "PDF" : "PDFs"} · Instructions`
                    : "Instructions ready"}
                </span>
                <span className="rc-tpl-cta">Use template <ChevronRight size={13} aria-hidden="true" /></span>
              </div>
            </button>
          ))}

          <button
            type="button"
            className="rc-tpl-card is-blank"
            onClick={() => navigate("/recap/new")}
          >
            <span className="rc-tpl-card-icon" aria-hidden="true">
              <PenLine size={18} />
            </span>
            <strong>Blank Recap (No Template)</strong>
            <p>Start from scratch with UniqBot.</p>
            <div className="rc-tpl-card-foot">
              <span />
              <span className="rc-tpl-cta">Start blank <ChevronRight size={13} aria-hidden="true" /></span>
            </div>
          </button>
        </div>
      </section>

      <div className="rc-drafts-section-head">
        <h2>Your Drafts</h2>
        <div className="rc-drafts-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your drafts by title or well…"
            aria-label="Search drafts"
          />
        </div>
      </div>

      {error && <p className="portal-status error">{error}</p>}

      {loading ? (
        <SkelRows label="Loading saved drafts…" rows={4} />
      ) : filtered.length === 0 ? (
        <div className="portal-panel rc-drafts-empty">
          <p>{query ? "No drafts match your search." : "You don't have any saved recap drafts yet."}</p>
          <button type="button" className="rc-top-btn is-primary" onClick={() => navigate("/recap/new")}>
            <Plus size={15} /> Start a blank Recap
          </button>
        </div>
      ) : (
        <ul className="rc-drafts-list">
          {filtered.map((draft) => (
            <li key={draft.id} className="rc-draft-row">
              <div
                className="rc-draft-row-main"
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/recap/draft/${encodeURIComponent(draft.id)}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigate(`/recap/draft/${encodeURIComponent(draft.id)}`);
                  }
                }}
              >
                <span className="rc-draft-icon" aria-hidden="true">
                  <FileText size={18} />
                </span>
                <div className="rc-draft-info">
                  <strong>{draft.title || "Untitled Recap"}</strong>
                  <span className="rc-draft-meta">
                    {[
                      draft.docState.wellName,
                      draft.docState.dateRange,
                      `${draft.pageCount} ${draft.pageCount === 1 ? "page" : "pages"}`,
                      `${draft.messages.length} ${draft.messages.length === 1 ? "message" : "messages"}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
                <span className={`rc-draft-tpl-pill${draft.templateName ? "" : " is-blank"}`}>
                  {draft.templateName || "Blank Recap"}
                </span>
                {draft.updatedAt && (
                  <span className="rc-draft-updated">Updated {formatDateTimeWithYear(draft.updatedAt)}</span>
                )}
              </div>
              <button
                type="button"
                className="rc-draft-del"
                aria-label={`Delete ${draft.title || "draft"}`}
                title="Delete draft"
                onClick={(e) => {
                  e.stopPropagation();
                  setPendingDelete(draft);
                }}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this recap draft?"
        body={`"${pendingDelete?.title || "Untitled Recap"}" and its UniqBot chat history will be permanently removed.`}
        confirmLabel="Delete draft"
        busyLabel="Deleting…"
        tone="danger"
        icon="warn"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </PageShell>
  );
}
