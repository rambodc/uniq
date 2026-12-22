import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, Plus, Search, Trash2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import ConfirmDialog from "../auth/ConfirmDialog";
import PageShell from "../auth/Shell";
import { SkelRows } from "../core/loaders";
import { deleteDraft, listDrafts } from "./draftsStore";
import { formatDateWithYear, type RecapDraft } from "./types";

export default function RecapDraftsPage() {
  const { user } = useAuth();
  const uid = user?.uid || "";
  const navigate = useNavigate();

  const [drafts, setDrafts] = useState<RecapDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [pendingDelete, setPendingDelete] = useState<RecapDraft | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listDrafts(uid)
      .then((list) => { if (!cancelled) setDrafts(list); })
      .catch(() => { if (!cancelled) setError("Could not load your saved drafts."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [uid]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return drafts;
    return drafts.filter((d) =>
      [d.title, d.docState.wellName, d.docState.reportTitle, d.docState.subtitle]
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
      <div className="rc-drafts-bar">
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
        <button type="button" className="rc-top-btn is-primary rc-new-draft-btn" onClick={() => navigate("/recap/new")}>
          <Plus size={15} /> New Recap
        </button>
      </div>

      {error && <p className="portal-status error">{error}</p>}

      {loading ? (
        <SkelRows label="Loading saved drafts…" rows={5} />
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
                      `${draft.pageCount} ${draft.pageCount === 1 ? "page" : "pages"}`,
                      `${draft.messages.length} ${draft.messages.length === 1 ? "message" : "messages"}`,
                      draft.updatedAt ? `Updated ${formatDateWithYear(draft.updatedAt)}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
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
        body={`"${pendingDelete?.title || "Untitled Recap"}" and its Grok chat history will be permanently removed.`}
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
