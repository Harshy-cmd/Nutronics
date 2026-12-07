import React, { useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { UploadCloud, X, RotateCcw, CheckCircle2, AlertCircle } from "lucide-react";
import { getAccessToken } from "../../api";

const API =
  import.meta.env.VITE_API_URL?.trim() ||
  (import.meta.env.DEV ? "http://localhost:4000/api" : "/api");

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXT_REGEX = /\.(pdf|jpe?g|png|heic|heif|txt)$/i;

export interface UploadTask {
  id: string;
  file: File;
  progress: number;
  status: "uploading" | "done" | "error" | "canceled";
  error?: string;
  xhr?: XMLHttpRequest;
}

export function validateRecordFileClient(file: File): string | null {
  if (!ALLOWED_EXT_REGEX.test(file.name)) {
    return "Wrong file type. Please choose a PDF, JPG, PNG, HEIC, or TXT file.";
  }
  if (file.size === 0) {
    return "This file is empty and cannot be uploaded.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return "File is too large (over 20 MB). Please compress or split it first.";
  }
  return null;
}

export function UploadDropzone({
  onUploaded,
  fileInputRef,
}: {
  onUploaded: (recordId?: number) => void;
  fileInputRef?: React.RefObject<HTMLInputElement>;
}) {
  const internalInputRef = useRef<HTMLInputElement>(null);
  const inputRef = fileInputRef || internalInputRef;
  const prefersReduced = useReducedMotion();
  const [dragging, setDragging] = useState(false);
  const [tasks, setTasks] = useState<UploadTask[]>([]);

  const updateTask = (id: string, patch: Partial<UploadTask>) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const startUpload = (file: File, existingId?: string) => {
    const id = existingId || `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const validationErr = validateRecordFileClient(file);
    if (validationErr) {
      const errTask: UploadTask = {
        id,
        file,
        progress: 0,
        status: "error",
        error: validationErr,
      };
      setTasks((prev) =>
        existingId ? prev.map((t) => (t.id === id ? errTask : t)) : [errTask, ...prev]
      );
      return;
    }

    const xhr = new XMLHttpRequest();
    const task: UploadTask = {
      id,
      file,
      progress: 0,
      status: "uploading",
      xhr,
    };

    setTasks((prev) =>
      existingId ? prev.map((t) => (t.id === id ? task : t)) : [task, ...prev]
    );

    const fd = new FormData();
    fd.append("file", file);
    fd.append("title", file.name.replace(/\.[^.]+$/, "") || "Health record");
    fd.append("category", "other");
    fd.append("recordDate", new Date().toISOString().slice(0, 10));

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        updateTask(id, { progress: pct });
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        let createdId: number | undefined;
        try {
          const parsed = JSON.parse(xhr.responseText);
          createdId = parsed?.record?.id;
        } catch {}
        updateTask(id, { progress: 100, status: "done", xhr: undefined });
        onUploaded(createdId);
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.error) msg = parsed.error;
        } catch {}
        updateTask(id, { status: "error", error: msg, xhr: undefined });
      }
    };

    xhr.onerror = () => {
      updateTask(id, {
        status: "error",
        error: "Network error during upload. Check your connection and retry.",
        xhr: undefined,
      });
    };

    xhr.onabort = () => {
      updateTask(id, { status: "canceled", error: "Upload canceled.", xhr: undefined });
    };

    xhr.open("POST", `${API}/patient/health-records`);
    const token = getAccessToken();
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    }
    xhr.send(fd);
  };

  const handleFiles = (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const files = Array.from(fileList);
    for (const f of files) {
      startUpload(f);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      handleFiles(items);
    }
  };

  return (
    <div className="space-y-3">
      <motion.div
        role="region"
        aria-label="Upload health record dropzone"
        tabIndex={0}
        animate={prefersReduced ? undefined : { scale: dragging ? 1.015 : 1 }}
        transition={{ duration: 0.18 }}
        onPaste={handlePaste}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`relative rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
          dragging
            ? "border-[var(--nx-accent)] bg-[var(--nx-accent-soft)]"
            : "border-[var(--nx-border-strong)] bg-[var(--nx-surface)] hover:border-[var(--nx-accent-border)] hover:bg-[var(--nx-surface-subtle)]"
        }`}
        data-testid="records-dropzone"
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.heic,.heif,.txt"
          aria-label="Choose files to upload"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
          className="sr-only"
          data-testid="records-file-input"
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full flex flex-col sm:flex-row items-center justify-center gap-2 text-sm text-[var(--nx-ink)] bg-transparent border-0 cursor-pointer min-h-[44px]"
        >
          <UploadCloud size={18} className="text-[var(--nx-accent)] shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-[var(--nx-accent)]">Drag files here</strong>{" "}
            <span className="text-[var(--nx-ink-muted)]">
              or paste from clipboard · PDF, JPG, PNG, HEIC, TXT · up to 20 MB each
            </span>
          </span>
        </button>
      </motion.div>

      {tasks.length > 0 && (
        <ul className="space-y-2 m-0 p-0 list-none" aria-label="Upload progress list">
          {tasks.map((t) => (
            <li
              key={t.id}
              className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-xl p-3 flex flex-col gap-2 text-xs"
              data-testid={`upload-task-${t.status}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--nx-ink)] truncate">{t.file.name}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {t.status === "uploading" && (
                    <button
                      type="button"
                      onClick={() => t.xhr?.abort()}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 min-h-[44px]"
                    >
                      Cancel
                    </button>
                  )}
                  {(t.status === "error" || t.status === "canceled") && (
                    <button
                      type="button"
                      onClick={() => startUpload(t.file, t.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] font-semibold hover:bg-[var(--nx-accent-soft)] min-h-[44px]"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Dismiss ${t.file.name}`}
                    onClick={() => setTasks((prev) => prev.filter((item) => item.id !== t.id))}
                    className="p-2 text-slate-400 hover:text-slate-700 rounded-lg min-w-[44px] min-h-[44px] flex items-center justify-center"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {t.status === "uploading" && (
                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-[var(--nx-accent)] h-2 transition-all"
                    style={{ width: `${t.progress}%` }}
                  />
                </div>
              )}

              {t.status === "done" && (
                <div className="flex items-center gap-1.5 text-[var(--nx-accent)] font-medium">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  Uploaded successfully
                </div>
              )}

              {(t.status === "error" || t.status === "canceled") && t.error && (
                <div className="flex items-center gap-1.5 text-red-700 font-medium" role="alert">
                  <AlertCircle size={14} aria-hidden="true" />
                  <span>{t.error}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
