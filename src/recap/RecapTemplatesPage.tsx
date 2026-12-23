import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { Check, FileText, Lock, Plus, Trash2, Upload } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import ConfirmDialog from "../auth/ConfirmDialog";
import PageShell from "../auth/Shell";
import { BrandLoader, SkelRows } from "../core/loaders";
import {
  deleteTemplate,
  deleteTemplateExamplePdf,
  listTemplates,
  newTemplateId,
  saveTemplate,
  uploadTemplateExamplePdf,
} from "./templatesStore";
import { formatBytes, formatDateTimeWithYear, formatDateWithYear, type RecapTemplate, type RecapTemplateExample } from "./types";

export default function RecapTemplatesPage() {
  const { user, type, profile, accessLoading } = useAuth();
  const isAdmin = type === "super_admin";
  const actorName = profile ? `${profile.firstName} ${profile.lastName}`.trim() : user?.email || "Admin";

  const [templates, setTemplates] = useState<RecapTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [examples, setExamples] = useState<RecapTemplateExample[]>([]);
  const [createdAt, setCreatedAt] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");
  const [updatedBy, setUpdatedBy] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectTemplate = (tpl: RecapTemplate) => {
    setSelectedId(tpl.id);
    setName(tpl.name);
    setDescription(tpl.description);
    setInstructions(tpl.instructions);
    setExamples(tpl.examples || []);
    setCreatedAt(tpl.createdAt || "");
    setUpdatedAt(tpl.updatedAt || "");
    setUpdatedBy(tpl.updatedBy || "");
    setStatus(null);
  };

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    listTemplates({ seedIfAdmin: true, updatedBy: actorName })
      .then((list) => {
        if (cancelled) return;
        setTemplates(list);
        if (list.length) selectTemplate(list[0]);
      })
      .catch(() => { if (!cancelled) setStatus({ tone: "err", text: "Could not load templates." }); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [isAdmin, actorName]);

  if (!accessLoading && !isAdmin) {
    return <Navigate to="/recap" replace />;
  }

  const handleNewTemplate = () => {
    const id = newTemplateId();
    const blank: RecapTemplate = {
      id,
      docType: "recap",
      name: "New Recap Template",
      description: "",
      instructions: "",
      examples: [],
      createdAt: "",
      updatedAt: "",
      updatedBy: actorName,
    };
    setTemplates((prev) => [...prev, blank]);
    selectTemplate(blank);
  };

  const handleSave = async () => {
    if (!selectedId) return;
    setSaving(true);
    setStatus(null);
    try {
      const saved = await saveTemplate(
        { id: selectedId, docType: "recap", name, description, instructions, examples, createdAt: createdAt || undefined },
        actorName
      );
      setTemplates((prev) => {
        const exists = prev.some((t) => t.id === saved.id);
        return exists ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved];
      });
      setCreatedAt(saved.createdAt);
      setUpdatedAt(saved.updatedAt);
      setUpdatedBy(saved.updatedBy);
      setStatus({ tone: "ok", text: "Template saved. Changes apply to new documents." });
    } catch {
      setStatus({ tone: "err", text: "Could not save template. Please try again." });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async () => {
    const current = templates.find((t) => t.id === selectedId);
    if (!current) return;
    setDeleting(true);
    setStatus(null);
    try {
      await deleteTemplate(current);
      const remaining = templates.filter((t) => t.id !== current.id);
      setTemplates(remaining);
      setConfirmDeleteOpen(false);
      if (remaining.length) {
        selectTemplate(remaining[0]);
      } else {
        setSelectedId("");
        setName("");
        setDescription("");
        setInstructions("");
        setExamples([]);
      }
      setStatus({ tone: "ok", text: "Template deleted." });
    } catch {
      setStatus({ tone: "err", text: "Could not delete template." });
    } finally {
      setDeleting(false);
    }
  };

  const handleUploadPdfs = async (files: FileList | File[]) => {
    if (!selectedId) return;
    const pdfs = Array.from(files).filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) {
      setStatus({ tone: "err", text: "Please choose a PDF file (.pdf)." });
      return;
    }
    setUploading(true);
    setStatus(null);
    try {
      const added: RecapTemplateExample[] = [];
      for (const file of pdfs.slice(0, 3)) {
        const ex = await uploadTemplateExamplePdf(selectedId, file);
        added.push(ex);
      }
      const nextExamples = [...examples, ...added];
      setExamples(nextExamples);
      const saved = await saveTemplate(
        { id: selectedId, docType: "recap", name, description, instructions, examples: nextExamples, createdAt: createdAt || undefined },
        actorName
      );
      setTemplates((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
      setUpdatedAt(saved.updatedAt);
      setUpdatedBy(saved.updatedBy);
      setStatus({ tone: "ok", text: `Uploaded and indexed ${added.length} example PDF${added.length === 1 ? "" : "s"}.` });
    } catch (err) {
      setStatus({ tone: "err", text: err instanceof Error ? err.message : "Could not upload example PDF." });
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveExample = async (ex: RecapTemplateExample) => {
    const nextExamples = examples.filter((item) => item.id !== ex.id);
    setExamples(nextExamples);
    await deleteTemplateExamplePdf(ex.storagePath);
    if (selectedId) {
      try {
        const saved = await saveTemplate(
          { id: selectedId, docType: "recap", name, description, instructions, examples: nextExamples, createdAt: createdAt || undefined },
          actorName
        );
        setTemplates((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
        setUpdatedAt(saved.updatedAt);
      } catch { /* non-fatal; user can click Save */ }
    }
  };

  const currentTpl = templates.find((t) => t.id === selectedId);

  return (
    <PageShell title="Manage Templates" eyebrow="Recap · Admin" appId="recap" back backTo="/recap">
      <div className="rc-tpl-subbar">
        <p>Company document templates, their instructions, and the example PDFs UniqBot learns the style from.</p>
        <span className="rc-admin-pill is-lg"><Lock size={12} aria-hidden="true" /> ADMIN-ONLY</span>
      </div>
      {status && (
        <p className={`portal-status ${status.tone === "err" ? "error" : "success"}`}>{status.text}</p>
      )}

      {loading ? (
        <SkelRows label="Loading company templates…" rows={5} />
      ) : (
        <div className="rc-tpl-mgr">
          <aside className="rc-tpl-sidebar">
            <div className="rc-tpl-side-head">
              <span className="rc-tpl-side-icon" aria-hidden="true"><FileText size={14} /></span>
              <span>RECAP</span>
            </div>
            <ul className="rc-tpl-side-list">
              {templates.map((tpl) => (
                <li key={tpl.id}>
                  <button
                    type="button"
                    className={`rc-tpl-side-item${tpl.id === selectedId ? " is-active" : ""}`}
                    onClick={() => selectTemplate(tpl)}
                  >
                    <span className="rc-tpl-side-dot" aria-hidden="true" />
                    <span className="rc-tpl-side-text">
                      <strong>{tpl.name}</strong>
                      <small>
                        {tpl.examples.length > 0
                          ? `${tpl.examples.length} example ${tpl.examples.length === 1 ? "PDF" : "PDFs"} · Instructions`
                          : "Instructions only"}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="rc-tpl-new-btn" onClick={handleNewTemplate}>
              <Plus size={14} /> New Template
            </button>

            <div className="rc-tpl-side-divider" />
            <div className="rc-tpl-side-subhead">OTHER DOC TYPES</div>
            <div className="rc-tpl-side-future">
              <span>Well Proposal</span>
              <span className="rc-soon-tag">Coming soon</span>
            </div>
            <div className="rc-tpl-side-future">
              <span>Pad Summary</span>
              <span className="rc-soon-tag">Coming soon</span>
            </div>
          </aside>

          <section className="rc-tpl-editor" aria-label="Template editor">
            {!selectedId ? (
              <div className="rc-tpl-empty">
                <p>Select a template on the left or create a new one.</p>
                <button type="button" className="rc-top-btn is-primary" onClick={handleNewTemplate}>
                  <Plus size={15} /> New Template
                </button>
              </div>
            ) : (
              <>
                <div className="rc-tpl-editor-head">
                  <h2>{name || "Untitled Template"}</h2>
                  {updatedAt && (
                    <span className="rc-tpl-saved-meta">
                      <Check size={13} aria-hidden="true" /> Saved {formatDateTimeWithYear(updatedAt)}
                      {updatedBy ? ` by ${updatedBy}` : ""}
                    </span>
                  )}
                </div>

                <div className="rc-tpl-fields-row">
                  <label className="rc-tpl-field is-sm">
                    <span>Doc Type</span>
                    <select value="recap" disabled>
                      <option value="recap">Recap</option>
                    </select>
                  </label>
                  <label className="rc-tpl-field">
                    <span>Template Name</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Post-Well Drilling Fluid Recap"
                    />
                  </label>
                  <label className="rc-tpl-field is-wide">
                    <span>Short Description</span>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Brief summary shown on the template card"
                    />
                  </label>
                </div>

                <div className="rc-tpl-label-row">
                  <label htmlFor="rc-tpl-instructions">Template Instructions for UniqBot</label>
                  <span>Plain English · used for every new doc</span>
                </div>
                <textarea
                  id="rc-tpl-instructions"
                  className="rc-tpl-textarea"
                  rows={9}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Describe the required sections, tone, calculations, and rules UniqBot should follow…"
                />

                <div className="rc-tpl-label-row">
                  <span>Reference Example PDFs · {examples.length} uploaded</span>
                  <span>Text + layout indexed for style</span>
                </div>

                {examples.length > 0 && (
                  <div className="rc-tpl-examples">
                    {examples.map((ex) => (
                      <div key={ex.id} className="rc-tpl-ex-card">
                        <span className="rc-tpl-ex-icon" aria-hidden="true"><FileText size={20} /></span>
                        <div className="rc-tpl-ex-info">
                          <strong>{ex.name}</strong>
                          <small>
                            {[
                              ex.pageCount ? `${ex.pageCount} ${ex.pageCount === 1 ? "page" : "pages"}` : "",
                              formatBytes(ex.sizeBytes),
                              ex.uploadedAt ? `Uploaded ${formatDateWithYear(ex.uploadedAt)}` : "",
                            ].filter(Boolean).join(" · ")}
                          </small>
                          <span className="rc-tpl-ex-indexed">
                            <Check size={11} aria-hidden="true" />
                            {ex.extractedText ? " Text + layout indexed" : " Uploaded (scanned PDF)"}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="rc-draft-del"
                          title="Remove example PDF"
                          aria-label={`Remove ${ex.name}`}
                          onClick={() => void handleRemoveExample(ex)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  className="rc-sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) void handleUploadPdfs(e.target.files);
                    e.target.value = "";
                  }}
                />
                <div
                  className={`rc-tpl-dropzone${dragOver ? " is-over" : ""}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => !uploading && fileInputRef.current?.click()}
                  onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !uploading) { e.preventDefault(); fileInputRef.current?.click(); } }}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    if (e.dataTransfer.files?.length) void handleUploadPdfs(e.dataTransfer.files);
                  }}
                >
                  {uploading ? (
                    <BrandLoader small label="Uploading and indexing PDF…" />
                  ) : (
                    <>
                      <Upload size={15} aria-hidden="true" />
                      <strong>+ Upload Example PDF</strong>
                      <span>or drag &amp; drop a PDF here</span>
                    </>
                  )}
                </div>

                <div className="rc-tpl-footer">
                  <button
                    type="button"
                    className="rc-tpl-del-btn"
                    onClick={() => setConfirmDeleteOpen(true)}
                    disabled={saving || deleting}
                  >
                    <Trash2 size={14} /> Delete Template
                  </button>
                  <div className="rc-tpl-footer-right">
                    <span className="rc-tpl-note">Changes apply to new documents only</span>
                    <button
                      type="button"
                      className="rc-top-btn"
                      onClick={() => currentTpl && selectTemplate(currentTpl)}
                      disabled={saving}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="rc-top-btn is-primary"
                      onClick={() => void handleSave()}
                      disabled={saving || uploading}
                    >
                      {saving ? "Saving…" : <><Check size={14} /> Save Template</>}
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete this company template?"
        body={`"${name || "Untitled Template"}" and its reference example PDFs will be removed. Existing drafts are not affected.`}
        confirmLabel="Delete template"
        busyLabel="Deleting…"
        tone="danger"
        icon="warn"
        busy={deleting}
        onConfirm={handleDeleteTemplate}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </PageShell>
  );
}
