import React, { useEffect, useState } from "react";
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
  Share2,
  Download,
  Trash2,
  Star,
  Pencil,
  Check,
  X,
  FileText,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { api, apiBlob } from "../../api";
import {
  CATEGORY_META,
  HEALTH_RECORD_CATEGORIES_LIST,
  formatBytes,
  formatRecordDate,
  type HealthRecordCategory,
  type HealthRecordItem,
} from "./types";

export function RecordDetailPanel({
  record,
  onClose,
  onUpdated,
  onDownload,
  onRequestDelete,
  onRestore,
  onOpenShare,
  onToggleStar,
  notify,
}: {
  record: HealthRecordItem | null;
  onClose: () => void;
  onUpdated: (updated: HealthRecordItem) => void;
  onDownload: (record: HealthRecordItem) => void;
  onRequestDelete: (record: HealthRecordItem) => void;
  onRestore: (record: HealthRecordItem) => void;
  onOpenShare: (record: HealthRecordItem) => void;
  onToggleStar: (record: HealthRecordItem) => void;
  notify: (msg: string) => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState<HealthRecordCategory>("other");
  const [editDate, setEditDate] = useState("");
  const [editDoctor, setEditDoctor] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editNotes, setEditNotes] = useState("");

  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setEditing(false);
    setConfirmDelete(false);
    if (!record) return;

    setEditTitle(record.title);
    setEditCategory(record.category);
    setEditDate(record.recordDate);
    setEditDoctor(record.doctorName);
    setEditTags(record.tags.join(", "));
    setEditNotes(record.notes);

    if (record.deletedAt || !record.hasPreview) {
      setPreviewUrl(null);
      setTextPreview(null);
      setPreviewError(null);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    setPreviewLoading(true);
    setPreviewError(null);
    setTextPreview(null);
    setPreviewUrl(null);

    apiBlob(`/patient/health-records/${record.id}/preview`)
      .then(async (blob) => {
        if (cancelled) return;
        if (record.mimeType === "text/plain") {
          const text = await blob.text();
          if (!cancelled) setTextPreview(text);
        } else {
          createdObjectUrl = URL.createObjectURL(blob);
          if (!cancelled) setPreviewUrl(createdObjectUrl);
        }
      })
      .catch(() => {
        if (!cancelled) setPreviewError("Preview unavailable for this file.");
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [record?.id, record?.deletedAt, record?.updatedAt]);

  if (!record) {
    return (
      <aside
        className="hidden lg:flex flex-col items-center justify-center bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-6 text-center min-h-[420px] text-[var(--nx-ink-muted)]"
        data-testid="record-detail-empty"
      >
        <FileText size={34} className="text-[var(--nx-accent)]/40 mb-3" aria-hidden="true" />
        <p className="text-sm font-semibold text-slate-700 m-0">Select a health record</p>
        <p className="text-xs text-slate-500 mt-1 mb-0 max-w-[240px]">
          Choose any document from your vault to preview, edit tags, download, or share with your doctor.
        </p>
      </aside>
    );
  }

  const catMeta = CATEGORY_META[record.category] || CATEGORY_META.other;
  const isImage =
    record.mimeType === "image/jpeg" ||
    record.mimeType === "image/png" ||
    record.mimeType === "image/heic";
  const isPdf = record.mimeType === "application/pdf";

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim()) return;
    setSaving(true);
    try {
      const tagsArray = editTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await api<{ record: HealthRecordItem }>(
        `/patient/health-records/${record.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            title: editTitle.trim(),
            category: editCategory,
            recordDate: editDate,
            doctorName: editDoctor.trim(),
            tags: tagsArray,
            notes: editNotes.trim(),
          }),
        }
      );
      onUpdated(res.record);
      setEditing(false);
      notify("Record details updated");
    } catch (err: any) {
      notify(err?.message || "Could not save changes");
    } finally {
      setSaving(false);
    }
  };

  const panelInner = (
    <div className="flex flex-col gap-4">
      {/* Mobile Sheet Close + Star */}
      <div className="flex items-center justify-between gap-2">
        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${catMeta.colorClass}`}>
          {catMeta.label}
        </span>
        <div className="flex items-center gap-1">
          {!record.deletedAt && (
            <button
              type="button"
              onClick={() => onToggleStar(record)}
              aria-label={record.starred ? "Remove star" : "Star record"}
              className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center border transition-colors ${
                record.starred
                  ? "bg-amber-50 border-amber-200 text-amber-600"
                  : "bg-white border-slate-200 text-slate-500 hover:text-amber-600"
              }`}
              data-testid="detail-star-button"
            >
              <Star
                size={16}
                className={record.starred ? "fill-amber-500" : ""}
                aria-hidden="true"
              />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail panel"
            className="lg:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Document Preview Box with Zoom & Rotate */}
      <div className="bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] rounded-xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-3 py-2 bg-[var(--nx-surface)] border-b border-[var(--nx-border)] text-xs text-[var(--nx-ink-secondary)]">
          <span className="font-medium">Document preview</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700 min-w-[44px] min-h-[44px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
            >
              <ZoomOut size={15} aria-hidden="true" />
            </button>
            <span className="text-[11px] tabular-nums w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700 min-w-[44px] min-h-[44px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
            >
              <ZoomIn size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Rotate 90 degrees"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700 min-w-[44px] min-h-[44px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
            >
              <RotateCw size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="h-56 overflow-auto flex items-center justify-center p-3 bg-[var(--nx-surface-sunken)]">
          {previewLoading && (
            <div className="flex items-center gap-2 text-xs text-slate-600" role="status">
              <Loader2 size={16} className="animate-spin text-[var(--nx-accent)]" aria-hidden="true" />
              Loading preview…
            </div>
          )}

          {!previewLoading && previewError && (
            <div className="text-xs text-slate-500 text-center px-4">{previewError}</div>
          )}

          {!previewLoading && !previewError && record.deletedAt && (
            <div className="text-xs text-slate-600 text-center px-4">
              Record is in the 30-day trash. Restore it to preview or download.
            </div>
          )}

          {!previewLoading && !previewError && isImage && previewUrl && (
            <img
              src={previewUrl}
              alt={record.title}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: "center center",
              }}
              className="max-h-full max-w-full object-contain transition-transform rounded"
            />
          )}

          {!previewLoading && !previewError && isPdf && previewUrl && (
            <iframe
              src={previewUrl}
              title={`Preview of ${record.title}`}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: "center center",
              }}
              className="w-full h-full border-0 rounded bg-white"
            />
          )}

          {!previewLoading && !previewError && textPreview !== null && (
            <pre
              style={{ fontSize: `${Math.round(12 * zoom)}px` }}
              className="w-full h-full m-0 p-3 bg-white rounded border border-slate-200 text-slate-800 whitespace-pre-wrap overflow-auto font-mono text-left"
            >
              {textPreview}
            </pre>
          )}
        </div>
      </div>

      {/* Title & Metadata (View or Edit Mode) */}
      {!editing ? (
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[var(--nx-ink)] m-0 leading-snug">
                {record.title}
              </h3>
              <p className="text-xs text-slate-500 mt-1 mb-0">
                {formatRecordDate(record.recordDate)}
                {record.doctorName ? ` · ${record.doctorName}` : ""}
                {` · ${formatBytes(record.sizeBytes)}`}
                {record.pageCount > 1 ? ` · ${record.pageCount} pages` : ""}
              </p>
            </div>
            {!record.deletedAt && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--nx-accent)] hover:underline px-2.5 py-1.5 rounded-lg min-h-[44px] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
                data-testid="edit-record-button"
              >
                <Pencil size={12} aria-hidden="true" />
                Edit
              </button>
            )}
          </div>

          {/* Extracted Key Values */}
          {record.extractedValues && record.extractedValues.length > 0 && (
            <div
              className="bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] rounded-xl p-3 space-y-1.5"
              data-testid="detail-extracted-values"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Key values found
                </span>
                {record.extractedValues.some((v) => v.verified === false) && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    Extracted, please verify
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-800 leading-relaxed">
                {record.extractedValues
                  .map((v) => `${v.name} ${v.value}${v.unit ? ` ${v.unit}` : ""}`)
                  .join(", ")}
              </div>
            </div>
          )}

          {/* Tags */}
          <div className="flex items-center flex-wrap gap-1.5 text-xs">
            <span className="text-slate-500 font-medium">Tags:</span>
            {record.tags.length > 0 ? (
              record.tags.map((tag) => (
                <span
                  key={tag}
                  className="px-2 py-0.5 rounded-full bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] font-medium text-[11px]"
                >
                  {tag}
                </span>
              ))
            ) : (
              <span className="text-slate-400">None</span>
            )}
          </div>

          {/* Notes */}
          {record.notes && (
            <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
              {record.notes}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleSaveEdit} className="space-y-3" data-testid="edit-record-form">
          <label className="block text-xs font-semibold text-slate-700">
            Title
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              required
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-800"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-semibold text-slate-700">
              Category
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value as HealthRecordCategory)}
                className="mt-1 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs text-slate-800 bg-white"
              >
                {HEALTH_RECORD_CATEGORIES_LIST.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_META[c].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Date
              <input
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                required
                className="mt-1 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs text-slate-800"
              />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-700">
            Doctor
            <input
              type="text"
              value={editDoctor}
              onChange={(e) => setEditDoctor(e.target.value)}
              placeholder="e.g. Dr. A. Rao"
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Tags (comma-separated)
            <input
              type="text"
              value={editTags}
              onChange={(e) => setEditTags(e.target.value)}
              placeholder="routine, annual"
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Notes
            <textarea
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Add personal notes or follow-up questions..."
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800 resize-none"
            />
          </label>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Check size={14} aria-hidden="true" />
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Action Buttons */}
      {!record.deletedAt ? (
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => onOpenShare(record)}
            className="w-full min-h-[44px] rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            data-testid="detail-share-button"
          >
            <Share2 size={16} aria-hidden="true" />
            Share with doctor
          </button>
          <button
            type="button"
            onClick={() => onDownload(record)}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            data-testid="detail-download-button"
          >
            <Download size={16} aria-hidden="true" />
            Download
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="w-full min-h-[44px] rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              data-testid="detail-delete-button"
            >
              <Trash2 size={16} aria-hidden="true" />
              Delete (30-day undo)
            </button>
          ) : (
            <div
              className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-2"
              role="alert"
            >
              <p className="text-xs text-red-900 font-medium m-0">
                Move &ldquo;{record.title}&rdquo; to trash? You can restore it for 30 days.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(false);
                    onRequestDelete(record);
                  }}
                  className="flex-1 min-h-[40px] rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                  data-testid="confirm-delete-button"
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[40px] px-3 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onRestore(record)}
          className="w-full min-h-[44px] rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          data-testid="detail-restore-button"
        >
          <RotateCcw size={16} aria-hidden="true" />
          Restore record
        </button>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Right-Hand Detail Panel */}
      <aside
        className="hidden lg:block bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-5 shadow-xs sticky top-24 self-start"
        data-testid="record-detail-panel"
      >
        {panelInner}
      </aside>

      {/* Mobile Full-Screen Sheet */}
      <div
        className="lg:hidden fixed inset-0 z-50 bg-white overflow-y-auto p-4 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={`Details for ${record.title}`}
        data-testid="record-detail-mobile-sheet"
      >
        {panelInner}
      </div>
    </>
  );
}
