import React, { useRef, useState } from "react";
import {
  X,
  UploadCloud,
  Sparkles,
  Loader2,
  AlertCircle,
  RotateCcw,
  FileCheck2,
} from "lucide-react";
import { api, getAccessToken } from "../../api";
import {
  CATEGORY_META,
  HEALTH_RECORD_CATEGORIES_LIST,
  formatBytes,
  type ExtractedKeyValue,
  type HealthRecordCategory,
  type HealthRecordItem,
} from "./types";
import { validateRecordFileClient } from "./UploadDropzone";
import { ExtractedValuesEditor } from "./ExtractedValuesEditor";

const API =
  import.meta.env.VITE_API_URL?.trim() ||
  (import.meta.env.DEV ? "http://localhost:4000/api" : "/api");

export function UploadRecordModal({
  isOpen,
  onClose,
  onUploaded,
}: {
  isOpen: boolean;
  onClose: () => void;
  onUploaded: (record: HealthRecordItem) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<HealthRecordCategory>("lab_report");
  const [recordDate, setRecordDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [doctorName, setDoctorName] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [notes, setNotes] = useState("");

  const [extractedValues, setExtractedValues] = useState<ExtractedKeyValue[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractNotice, setExtractNotice] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  if (!isOpen) return null;

  const handleSelectFile = (chosen: File | null) => {
    setUploadError(null);
    if (!chosen) return;
    const err = validateRecordFileClient(chosen);
    if (err) {
      setFile(null);
      setFileError(err);
      return;
    }
    setFile(chosen);
    setFileError(null);
    if (!title.trim()) {
      setTitle(chosen.name.replace(/\.[^.]+$/, ""));
    }
  };

  const handleExtract = async () => {
    if (!file) return;
    setExtracting(true);
    setExtractNotice(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("title", title || file.name);
      const res = await api<{ candidates: ExtractedKeyValue[]; notice: string }>(
        "/patient/health-records/extract",
        { method: "POST", body: fd }
      );
      setExtractedValues(res.candidates || []);
      setExtractNotice(res.notice || "Extracted, please verify");
    } catch {
      setExtractNotice("Extraction unavailable — you can add values manually or save without them.");
    } finally {
      setExtracting(false);
    }
  };

  const handleUpload = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!file) {
      setFileError("Please choose a file first.");
      return;
    }
    setUploading(true);
    setProgress(0);
    setUploadError(null);

    const fd = new FormData();
    fd.append("file", file);
    fd.append("title", title.trim() || file.name.replace(/\.[^.]+$/, ""));
    fd.append("category", category);
    fd.append("recordDate", recordDate);
    fd.append("doctorName", doctorName.trim());
    fd.append("tags", tagsText);
    fd.append("notes", notes.trim());
    if (extractedValues.length > 0) {
      fd.append(
        "extractedValues",
        JSON.stringify(extractedValues.filter((v) => v.name.trim() && v.value.trim()))
      );
    }

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        setProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      setUploading(false);
      xhrRef.current = null;
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText);
          setFile(null);
          setTitle("");
          setDoctorName("");
          setTagsText("");
          setNotes("");
          setExtractedValues([]);
          setExtractNotice(null);
          onUploaded(parsed.record);
        } catch {
          setUploadError("Unexpected server response.");
        }
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.error) msg = parsed.error;
        } catch {}
        setUploadError(msg);
      }
    };

    xhr.onerror = () => {
      setUploading(false);
      xhrRef.current = null;
      setUploadError("Network failure during upload. Click Retry to try again.");
    };

    xhr.onabort = () => {
      setUploading(false);
      xhrRef.current = null;
      setUploadError("Upload canceled.");
    };

    xhr.open("POST", `${API}/patient/health-records`);
    const token = getAccessToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.send(fd);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Upload health record"
      data-testid="upload-record-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[var(--nx-ink)] m-0">Upload health record</h2>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              PDF, JPG, PNG, HEIC, or TXT up to 20 MB.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close upload modal"
            onClick={() => {
              xhrRef.current?.abort();
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleUpload} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* File Selector */}
          <div>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.heic,.heif,.txt"
              className="sr-only"
              onChange={(e) => {
                handleSelectFile(e.target.files?.[0] || null);
                e.target.value = "";
              }}
              data-testid="modal-file-input"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="w-full min-h-[72px] rounded-xl border-2 border-dashed border-slate-300 hover:border-[var(--nx-accent)] bg-[var(--nx-surface-subtle)] px-4 py-3 flex items-center justify-center gap-2.5 text-sm text-slate-700"
            >
              <UploadCloud size={18} className="text-[var(--nx-accent)] shrink-0" aria-hidden="true" />
              {file ? (
                <span className="font-semibold text-[var(--nx-accent)]">
                  {file.name} ({formatBytes(file.size)})
                </span>
              ) : (
                <span>Choose a PDF, image, HEIC, or text file</span>
              )}
            </button>
            {fileError && (
              <p className="text-xs text-red-700 font-medium mt-1.5 mb-0 flex items-center gap-1" role="alert">
                <AlertCircle size={13} aria-hidden="true" />
                {fileError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
              Title
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Complete Blood Count"
                className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm text-slate-800"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as HealthRecordCategory)}
                className="mt-1 w-full h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
              >
                {HEALTH_RECORD_CATEGORIES_LIST.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_META[c].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Record date
              <input
                type="date"
                required
                value={recordDate}
                onChange={(e) => setRecordDate(e.target.value)}
                className="mt-1 w-full h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Doctor (optional)
              <input
                type="text"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder="e.g. Dr. A. Rao"
                className="mt-1 w-full h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Tags (comma-separated)
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="routine, annual"
                className="mt-1 w-full h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
              Notes (optional)
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any notes or context for your next doctor visit..."
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 resize-none"
              />
            </label>
          </div>

          {/* Assistive Key-Value Extraction for Lab Reports */}
          {file && category === "lab_report" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-600">
                  Assistive lab reading (confirm before saving)
                </span>
                <button
                  type="button"
                  disabled={extracting}
                  onClick={() => void handleExtract()}
                  className="min-h-[36px] px-3 rounded-xl bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] text-xs font-semibold inline-flex items-center gap-1.5"
                  data-testid="modal-extract-button"
                >
                  <Sparkles size={13} aria-hidden="true" />
                  {extracting ? "Extracting…" : "Extract lab values"}
                </button>
              </div>
              {(extractedValues.length > 0 || extractNotice || extracting) && (
                <ExtractedValuesEditor
                  values={extractedValues}
                  onChange={setExtractedValues}
                  notice={extractNotice}
                  loading={extracting}
                />
              )}
            </div>
          )}

          {uploading && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Uploading ({progress}%)…</span>
                <button
                  type="button"
                  onClick={() => xhrRef.current?.abort()}
                  className="text-red-700 font-semibold hover:underline"
                >
                  Cancel
                </button>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-2 bg-[var(--nx-accent)] transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {uploadError && (
            <div
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2"
              role="alert"
            >
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => handleUpload()}
                className="px-3 py-1.5 rounded-lg bg-white border border-red-200 font-semibold text-red-700 inline-flex items-center gap-1 shrink-0"
              >
                <RotateCcw size={12} aria-hidden="true" />
                Retry
              </button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                xhrRef.current?.abort();
                onClose();
              }}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !file}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              data-testid="modal-upload-submit"
            >
              {uploading ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <FileCheck2 size={16} aria-hidden="true" />
              )}
              Save record
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
