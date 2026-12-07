import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  UploadCloud,
  Grid,
  User,
  SwitchCamera,
  RotateCcw,
  Trash2,
  X,
  Check,
  Loader2,
  AlertCircle,
  MoreVertical,
  Image as ImageIcon,
  SlidersHorizontal,
  ShieldCheck,
} from "lucide-react";
import { api, apiBlob, getAccessToken } from "../../api";
import type { ProgressPhoto, ProgressPhotoCategory } from "./types";
import { preparePhotoForUpload, validateProgressPhotoClient } from "./photoUtils";

const API =
  import.meta.env.VITE_API_URL?.trim() ||
  (import.meta.env.DEV ? "http://localhost:4000/api" : "/api");

const PHOTO_CATEGORIES: Array<{ key: ProgressPhotoCategory; label: string }> = [
  { key: "front", label: "Front" },
  { key: "side", label: "Side" },
  { key: "back", label: "Back" },
  { key: "meal", label: "Meal" },
  { key: "report", label: "Report" },
];

interface QueuedPhotoUpload {
  id: string;
  file: File;
  uploadBlob: Blob;
  uploadFilename: string;
  previewUrl: string | null;
  category: ProgressPhotoCategory;
  photoDate: string;
  note: string;
  status: "ready" | "uploading" | "done" | "error";
  progress: number;
  error?: string;
  xhr?: XMLHttpRequest;
}

export function PhotosSection({
  onPhotosChanged,
  notify,
}: {
  onPhotosChanged: (photos?: ProgressPhoto[]) => void;
  notify: (msg: string) => void;
}) {
  const [photos, setPhotos] = useState<ProgressPhoto[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [filterCategory, setFilterCategory] = useState<"all" | ProgressPhotoCategory>("all");

  // Upload queue & drag state
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<QueuedPhotoUpload[]>([]);
  const [queueErrors, setQueueErrors] = useState<string[]>([]);

  // Section menu (Delete all photos)
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  // Full-screen viewer & delete confirmation
  const [viewerPhoto, setViewerPhoto] = useState<ProgressPhoto | null>(null);
  const [confirmDeleteOne, setConfirmDeleteOne] = useState(false);

  // Compare slider modal
  const [compareOpen, setCompareOpen] = useState(false);
  const [beforeId, setBeforeId] = useState<number | null>(null);
  const [afterId, setAfterId] = useState<number | null>(null);
  const [compareSplit, setCompareSplit] = useState(50);

  // Camera capture modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [showSilhouette, setShowSilhouette] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<"init" | "active" | "denied" | "unsupported">("init");
  const [cameraMsg, setCameraMsg] = useState<string | null>(null);
  const [capturedSnap, setCapturedSnap] = useState<{ blob: Blob; url: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fallbackCaptureRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoUrlsRef = useRef<Record<number, string>>({});

  const loadPhotos = useCallback(async () => {
    setLoading(true);
    try {
      const qs = filterCategory !== "all" ? `?category=${filterCategory}` : "";
      const res = await api<{ photos: ProgressPhoto[] }>(
        `/patient/progress/photos${qs}`
      );
      const list = Array.isArray(res?.photos) ? res.photos : [];
      setPhotos(list);
      onPhotosChanged(list);
    } catch {
      // Keep non-blocking
    } finally {
      setLoading(false);
    }
  }, [filterCategory]);

  useEffect(() => {
    void loadPhotos();
  }, [loadPhotos]);

  // Fetch authenticated blobs for visible photos
  useEffect(() => {
    let cancelled = false;
    async function hydrateUrls() {
      for (const p of photos) {
        if (photoUrlsRef.current[p.id]) continue;
        try {
          const blob = await apiBlob(`/patient/progress/photos/${p.id}/file`);
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          photoUrlsRef.current[p.id] = url;
          setPhotoUrls((prev) => ({ ...prev, [p.id]: url }));
        } catch {
          // Ignore individual fetch errors
        }
      }
    }
    void hydrateUrls();
    return () => {
      cancelled = true;
    };
  }, [photos]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const u of Object.values(photoUrlsRef.current)) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  // Camera lifecycle
  useEffect(() => {
    if (!cameraOpen || capturedSnap) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      return;
    }

    let cancelled = false;
    async function startCam() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraStatus("unsupported");
        setCameraMsg(
          "Live camera is unavailable in this browser or requires HTTPS / localhost. Use the camera button or gallery below."
        );
        return;
      }
      setCameraStatus("init");
      setCameraMsg(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1600 }, height: { ideal: 1200 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraStatus("active");
      } catch (err: any) {
        if (cancelled) return;
        if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
          setCameraStatus("denied");
          setCameraMsg(
            "Camera permission was denied. You can allow camera access in browser settings or take a photo using your device camera below."
          );
        } else {
          setCameraStatus("unsupported");
          setCameraMsg("No camera was found on this device. Choose a photo from your device below.");
        }
      }
    }

    void startCam();
    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [cameraOpen, facingMode, capturedSnap]);

  const enqueueFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const errors: string[] = [];
    const today = new Date().toISOString().slice(0, 10);

    for (const file of Array.from(files)) {
      const err = validateProgressPhotoClient(file);
      if (err) {
        errors.push(`${file.name}: ${err}`);
        continue;
      }
      const prepared = await preparePhotoForUpload(file);
      const item: QueuedPhotoUpload = {
        id: `pq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        uploadBlob: prepared.uploadBlob,
        uploadFilename: prepared.uploadFilename,
        previewUrl: prepared.previewUrl,
        category: "front",
        photoDate: today,
        note: "",
        status: "ready",
        progress: 0,
      };
      setQueue((prev) => [...prev, item]);
    }
    setQueueErrors(errors);
  };

  const uploadQueuedItem = (item: QueuedPhotoUpload) => {
    const xhr = new XMLHttpRequest();
    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: "uploading", progress: 0, error: undefined, xhr } : q))
    );

    const fd = new FormData();
    fd.append("file", item.uploadBlob, item.uploadFilename);
    fd.append("category", item.category);
    fd.append("photoDate", item.photoDate);
    fd.append("note", item.note.trim());

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        setQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        setQueue((prev) => prev.filter((q) => q.id !== item.id));
        notify("Progress photo saved");
        void loadPhotos();
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.error) msg = parsed.error;
        } catch {}
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: "error", error: msg, xhr: undefined } : q))
        );
      }
    };

    xhr.onerror = () => {
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: "error", error: "Network failure. Click Retry.", xhr: undefined }
            : q
        )
      );
    };

    xhr.open("POST", `${API}/patient/progress/photos`);
    const token = getAccessToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.send(fd);
  };

  const handleSnapCamera = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (b) => {
        if (b) {
          setCapturedSnap({ blob: b, url: URL.createObjectURL(b) });
        }
      },
      "image/jpeg",
      0.86
    );
  };

  const handleUseSnappedPhoto = () => {
    if (!capturedSnap) return;
    const f = new File([capturedSnap.blob], `progress-${Date.now()}.jpg`, {
      type: "image/jpeg",
    });
    const item: QueuedPhotoUpload = {
      id: `pq-${Date.now()}`,
      file: f,
      uploadBlob: capturedSnap.blob,
      uploadFilename: f.name,
      previewUrl: capturedSnap.url,
      category: "front",
      photoDate: new Date().toISOString().slice(0, 10),
      note: "",
      status: "ready",
      progress: 0,
    };
    setQueue((prev) => [...prev, item]);
    setCapturedSnap(null);
    setCameraOpen(false);
  };

  const handleDeletePhoto = async (photoId: number) => {
    try {
      await api(`/patient/progress/photos/${photoId}`, { method: "DELETE" });
      if (photoUrlsRef.current[photoId]) {
        URL.revokeObjectURL(photoUrlsRef.current[photoId]);
        delete photoUrlsRef.current[photoId];
      }
      setViewerPhoto(null);
      setConfirmDeleteOne(false);
      notify("Photo deleted");
      await loadPhotos();
    } catch (err: any) {
      notify(err?.message || "Could not delete photo");
    }
  };

  const handleDeleteAllPhotos = async () => {
    try {
      await api("/patient/progress/photos", { method: "DELETE" });
      for (const u of Object.values(photoUrlsRef.current)) {
        URL.revokeObjectURL(u);
      }
      photoUrlsRef.current = {};
      setPhotoUrls({});
      setConfirmDeleteAll(false);
      setMenuOpen(false);
      notify("All progress photos deleted");
      await loadPhotos();
    } catch (err: any) {
      notify(err?.message || "Could not delete photos");
    }
  };

  const openCompareModal = () => {
    if (photos.length >= 2) {
      setBeforeId(photos[photos.length - 1].id);
      setAfterId(photos[0].id);
      setCompareSplit(50);
      setCompareOpen(true);
    }
  };

  const beforeUrl = beforeId ? photoUrls[beforeId] : null;
  const afterUrl = afterId ? photoUrls[afterId] : null;

  return (
    <section
      className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 sm:p-6 space-y-5 shadow-xs"
      data-testid="photos-section"
    >
      {/* Header + Actions + Privacy Menu */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--nx-ink)] m-0 flex items-center gap-2">
            <Camera size={18} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Progress photos
          </h2>
          <p className="text-xs text-slate-500 m-0 mt-0.5 flex items-center gap-1">
            <ShieldCheck size={13} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Private to your account — EXIF location data is stripped automatically.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {photos.length >= 2 && (
            <button
              type="button"
              onClick={openCompareModal}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] text-xs font-semibold text-[var(--nx-accent)] inline-flex items-center gap-1.5"
              data-testid="open-compare-button"
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              Compare
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setCapturedSnap(null);
              setCameraOpen(true);
            }}
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
            data-testid="take-progress-photo-button"
          >
            <Camera size={15} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Take photo
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            data-testid="upload-progress-photo-button"
          >
            <UploadCloud size={15} aria-hidden="true" />
            Upload from device
          </button>

          {/* Section Menu */}
          <div className="relative">
            <button
              type="button"
              aria-label="Photo section menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600"
              data-testid="photos-menu-button"
            >
              <MoreVertical size={16} aria-hidden="true" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-1 w-52 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-30">
                {!confirmDeleteAll ? (
                  <button
                    type="button"
                    disabled={photos.length === 0}
                    onClick={() => setConfirmDeleteAll(true)}
                    className="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40 inline-flex items-center gap-2 min-h-[40px]"
                    data-testid="delete-all-photos-button"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    Delete all photos
                  </button>
                ) : (
                  <div className="p-2 space-y-2 text-xs">
                    <p className="m-0 font-semibold text-red-900">
                      Permanently delete all {photos.length} photos?
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleDeleteAllPhotos()}
                        className="flex-1 py-1.5 rounded-lg bg-red-600 text-white font-bold"
                        data-testid="confirm-delete-all-photos"
                      >
                        Delete all
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAll(false)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hidden Multi-Select Picker & Camera Fallback */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.heic,.heif,image/*"
        className="sr-only"
        aria-label="Upload progress photos from device"
        onChange={(e) => {
          void enqueueFiles(e.target.files);
          e.target.value = "";
        }}
        data-testid="progress-photo-file-input"
      />

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void enqueueFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed px-4 py-4 text-center text-xs transition-colors ${
          dragging
            ? "border-[var(--nx-accent)] bg-[var(--nx-accent-soft)]"
            : "border-slate-200 bg-[var(--nx-surface-subtle)] text-slate-500"
        }`}
      >
        Drag and drop JPG, PNG, or HEIC photos here (up to 15 MB each), or use the buttons above.
      </div>

      {queueErrors.length > 0 && (
        <div
          className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-800 space-y-1"
          role="alert"
          data-testid="photo-validation-error"
        >
          {queueErrors.map((err) => (
            <div key={err} className="flex items-center gap-1.5">
              <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
              <span>{err}</span>
            </div>
          ))}
        </div>
      )}

      {/* Pre-Save Preview Queue (Category, Date, Note + Upload Progress & Retry) */}
      {queue.length > 0 && (
        <div className="space-y-3" data-testid="photo-upload-queue">
          <div className="text-xs font-bold text-[var(--nx-ink)]">
            Ready to save ({queue.length})
          </div>
          {queue.map((item) => (
            <div
              key={item.id}
              className="border border-slate-200 rounded-xl p-3 bg-[var(--nx-surface-subtle)] flex flex-col sm:flex-row gap-3 items-start"
            >
              {item.previewUrl ? (
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  className="w-20 h-20 object-cover rounded-lg border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-20 h-20 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-[11px] text-slate-500 shrink-0 text-center p-1">
                  HEIC ready
                </div>
              )}

              <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-3 gap-2 w-full text-xs">
                <label className="font-semibold text-slate-700">
                  Category
                  <select
                    value={item.category}
                    onChange={(e) =>
                      setQueue((prev) =>
                        prev.map((q) =>
                          q.id === item.id
                            ? { ...q, category: e.target.value as ProgressPhotoCategory }
                            : q
                        )
                      )
                    }
                    className="mt-1 w-full min-h-[38px] px-2 rounded-lg border border-slate-200 bg-white"
                  >
                    {PHOTO_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="font-semibold text-slate-700">
                  Date
                  <input
                    type="date"
                    value={item.photoDate}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) =>
                      setQueue((prev) =>
                        prev.map((q) =>
                          q.id === item.id ? { ...q, photoDate: e.target.value } : q
                        )
                      )
                    }
                    className="mt-1 w-full min-h-[38px] px-2 rounded-lg border border-slate-200 bg-white"
                  />
                </label>
                <label className="font-semibold text-slate-700">
                  Note (optional)
                  <input
                    type="text"
                    value={item.note}
                    placeholder="e.g. Morning check"
                    onChange={(e) =>
                      setQueue((prev) =>
                        prev.map((q) =>
                          q.id === item.id ? { ...q, note: e.target.value } : q
                        )
                      )
                    }
                    className="mt-1 w-full min-h-[38px] px-2 rounded-lg border border-slate-200 bg-white"
                  />
                </label>

                {item.status === "uploading" && (
                  <div className="sm:col-span-3 w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-2 bg-[var(--nx-accent)] transition-all"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                )}

                {item.status === "error" && item.error && (
                  <div className="sm:col-span-3 text-red-700 font-medium" role="alert">
                    {item.error}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {item.status === "ready" || item.status === "error" ? (
                  <button
                    type="button"
                    onClick={() => uploadQueuedItem(item)}
                    className="min-h-[40px] px-3 rounded-xl bg-[var(--nx-accent)] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    {item.status === "error" ? (
                      <>
                        <RotateCcw size={13} aria-hidden="true" /> Retry
                      </>
                    ) : (
                      <>
                        <Check size={13} aria-hidden="true" /> Save
                      </>
                    )}
                  </button>
                ) : (
                  <span className="text-xs text-[var(--nx-accent)] font-semibold flex items-center gap-1">
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    {item.progress}%
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Remove queued photo"
                  onClick={() => {
                    item.xhr?.abort();
                    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
                    setQueue((prev) => prev.filter((q) => q.id !== item.id));
                  }}
                  className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-red-600 flex items-center justify-center"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Category Filter Chips */}
      <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Filter photos by category">
        <button
          type="button"
          aria-pressed={filterCategory === "all"}
          onClick={() => setFilterCategory("all")}
          className={`min-h-[38px] px-3 rounded-full text-xs font-semibold border ${
            filterCategory === "all"
              ? "bg-[var(--nx-accent)] text-white border-[var(--nx-accent)]"
              : "bg-white text-slate-700 border-slate-200"
          }`}
        >
          All
        </button>
        {PHOTO_CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={filterCategory === c.key}
            onClick={() => setFilterCategory(c.key)}
            className={`min-h-[38px] px-3 rounded-full text-xs font-semibold border ${
              filterCategory === c.key
                ? "bg-[var(--nx-accent)] text-white border-[var(--nx-accent)]"
                : "bg-white text-slate-700 border-slate-200"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Timeline Grid */}
      {loading && photos.length === 0 ? (
        <p className="text-xs text-slate-500 m-0">Loading photos…</p>
      ) : photos.length === 0 ? (
        <p className="text-xs text-slate-500 m-0 py-3 text-center" data-testid="photos-empty">
          No progress photos yet. Take or upload a photo to build your private visual timeline.
        </p>
      ) : (
        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"
          data-testid="photos-timeline-grid"
        >
          {photos.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setConfirmDeleteOne(false);
                setViewerPhoto(p);
              }}
              className="group text-left border border-slate-200 rounded-xl overflow-hidden bg-[var(--nx-surface-subtle)] hover:border-[var(--nx-accent)] transition-all cursor-pointer p-0"
              data-testid={`photo-card-${p.id}`}
            >
              <div className="aspect-square bg-slate-100 overflow-hidden flex items-center justify-center">
                {photoUrls[p.id] ? (
                  <img
                    src={photoUrls[p.id]}
                    alt={`${p.category} progress photo on ${p.photoDate}`}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                ) : (
                  <Loader2 size={18} className="animate-spin text-slate-400" aria-hidden="true" />
                )}
              </div>
              <div className="p-2.5 space-y-0.5">
                <div className="text-xs font-bold text-[var(--nx-ink)] capitalize">
                  {p.category} · {p.photoDate}
                </div>
                {p.note && (
                  <div className="text-[11px] text-slate-500 truncate">{p.note}</div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Camera Modal (Silhouette, Grid, Flip, Retake, Gallery, Fallback) */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Progress camera"
          data-testid="progress-camera-modal"
        >
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl overflow-hidden my-auto">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--nx-ink)] m-0">Take progress photo</h3>
              <button
                type="button"
                aria-label="Close camera"
                onClick={() => {
                  if (capturedSnap) URL.revokeObjectURL(capturedSnap.url);
                  setCapturedSnap(null);
                  setCameraOpen(false);
                }}
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <input
              ref={fallbackCaptureRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              aria-label="Device camera fallback"
              data-testid="progress-camera-fallback-input"
              onChange={(e) => {
                void enqueueFiles(e.target.files);
                setCameraOpen(false);
                e.target.value = "";
              }}
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Gallery shortcut"
              onChange={(e) => {
                void enqueueFiles(e.target.files);
                setCameraOpen(false);
                e.target.value = "";
              }}
            />

            <div className="p-4 space-y-3">
              <div className="relative rounded-2xl overflow-hidden bg-[var(--nx-anchor)] aspect-[4/3] flex items-center justify-center">
                {capturedSnap ? (
                  <img
                    src={capturedSnap.url}
                    alt="Captured preview"
                    className="w-full h-full object-contain"
                  />
                ) : cameraStatus === "active" ? (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    {showSilhouette && (
                      <svg
                        viewBox="0 0 200 200"
                        className="absolute inset-0 w-full h-full pointer-events-none opacity-45"
                        aria-hidden="true"
                      >
                        <ellipse cx="100" cy="48" rx="22" ry="26" fill="none" stroke="var(--nx-accent-border)" strokeWidth="2" strokeDasharray="4 4" />
                        <path d="M55 190 C55 120 70 92 100 92 C130 92 145 120 145 190" fill="none" stroke="var(--nx-accent-border)" strokeWidth="2" strokeDasharray="4 4" />
                      </svg>
                    )}
                    {showGrid && (
                      <div
                        className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3"
                        aria-hidden="true"
                      >
                        {Array.from({ length: 9 }).map((_, idx) => (
                          <div key={idx} className="border border-white/25" />
                        ))}
                      </div>
                    )}
                  </>
                ) : cameraStatus === "init" ? (
                  <div className="text-white text-xs flex items-center gap-2">
                    <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                    Starting camera…
                  </div>
                ) : (
                  <div className="p-5 text-center text-white space-y-3 max-w-sm" data-testid="progress-camera-fallback-notice">
                    <AlertCircle size={28} className="text-[var(--nx-accent-border)] mx-auto" aria-hidden="true" />
                    <p className="text-xs text-emerald-50 m-0">{cameraMsg}</p>
                    <button
                      type="button"
                      onClick={() => fallbackCaptureRef.current?.click()}
                      className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] border border-[var(--nx-accent-border)] text-white text-xs font-semibold"
                    >
                      Open device camera
                    </button>
                  </div>
                )}
              </div>

              {!capturedSnap ? (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={showSilhouette}
                      onClick={() => setShowSilhouette((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 ${
                        showSilhouette ? "bg-[var(--nx-accent-soft)] border-[var(--nx-accent)] text-[var(--nx-accent)]" : "bg-white border-slate-200 text-slate-700"
                      }`}
                    >
                      <User size={14} aria-hidden="true" />
                      Guide
                    </button>
                    <button
                      type="button"
                      aria-pressed={showGrid}
                      onClick={() => setShowGrid((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 ${
                        showGrid ? "bg-[var(--nx-accent-soft)] border-[var(--nx-accent)] text-[var(--nx-accent)]" : "bg-white border-slate-200 text-slate-700"
                      }`}
                    >
                      <Grid size={14} aria-hidden="true" />
                      Grid
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((m) => (m === "environment" ? "user" : "environment"))
                      }
                      aria-label="Flip camera"
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                    >
                      <SwitchCamera size={14} aria-hidden="true" />
                      Flip
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                    >
                      <ImageIcon size={14} aria-hidden="true" />
                      Gallery
                    </button>
                  </div>

                  {cameraStatus === "active" && (
                    <button
                      type="button"
                      onClick={handleSnapCamera}
                      className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] text-white text-xs font-semibold"
                    >
                      Capture
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(capturedSnap.url);
                      setCapturedSnap(null);
                    }}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Retake
                  </button>
                  <button
                    type="button"
                    onClick={handleUseSnappedPhoto}
                    className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Check size={14} aria-hidden="true" />
                    Use photo
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Photo Viewer */}
      {viewerPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex flex-col p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          data-testid="photo-fullscreen-viewer"
        >
          <div className="flex items-center justify-between text-white pb-3">
            <div>
              <strong className="text-sm capitalize">
                {viewerPhoto.category} · {viewerPhoto.photoDate}
              </strong>
              {viewerPhoto.note && (
                <p className="text-xs text-slate-300 m-0">{viewerPhoto.note}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {!confirmDeleteOne ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOne(true)}
                  className="min-h-[40px] px-3 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                  data-testid="viewer-delete-photo-button"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Delete
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleDeletePhoto(viewerPhoto.id)}
                  className="min-h-[40px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                  data-testid="viewer-confirm-delete-button"
                >
                  Confirm delete
                </button>
              )}
              <button
                type="button"
                aria-label="Close photo viewer"
                onClick={() => setViewerPhoto(null)}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 text-white flex items-center justify-center"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center overflow-hidden">
            {photoUrls[viewerPhoto.id] && (
              <img
                src={photoUrls[viewerPhoto.id]}
                alt={`${viewerPhoto.category} progress photo`}
                className="max-h-full max-w-full object-contain rounded-xl"
              />
            )}
          </div>
        </div>
      )}

      {/* Before / After Compare Slider Modal */}
      {compareOpen && photos.length >= 2 && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Compare progress photos"
          data-testid="photo-compare-modal"
        >
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl p-5 space-y-4 my-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--nx-ink)] m-0">
                Before &amp; after comparison
              </h3>
              <button
                type="button"
                aria-label="Close comparison"
                onClick={() => setCompareOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="font-semibold text-slate-700">
                Before
                <select
                  value={beforeId ?? ""}
                  onChange={(e) => setBeforeId(Number(e.target.value))}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white"
                >
                  {photos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.photoDate} ({p.category})
                    </option>
                  ))}
                </select>
              </label>
              <label className="font-semibold text-slate-700">
                After
                <select
                  value={afterId ?? ""}
                  onChange={(e) => setAfterId(Number(e.target.value))}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white"
                >
                  {photos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.photoDate} ({p.category})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="relative h-72 sm:h-80 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 select-none">
              {afterUrl && (
                <img
                  src={afterUrl}
                  alt="After progress"
                  className="absolute inset-0 w-full h-full object-contain"
                />
              )}
              {beforeUrl && (
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                >
                  <img
                    src={beforeUrl}
                    alt="Before progress"
                    className="w-full h-full object-contain"
                  />
                </div>
              )}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--nx-accent)] pointer-events-none"
                style={{ left: `${compareSplit}%` }}
                aria-hidden="true"
              />
            </div>

            <label className="block text-xs font-semibold text-slate-600">
              Compare slider ({compareSplit}%)
              <input
                type="range"
                min={0}
                max={100}
                value={compareSplit}
                onChange={(e) => setCompareSplit(Number(e.target.value))}
                className="w-full mt-1 accent-[var(--nx-accent)]"
                data-testid="compare-range-slider"
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
