import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  X,
  Flashlight,
  Image as ImageIcon,
  RotateCw,
  Check,
  Trash2,
  Sun,
  AlertCircle,
  Loader2,
  Sparkles,
  FileCheck2,
  RotateCcw,
} from "lucide-react";
import { api, getAccessToken } from "../../api";
import {
  CATEGORY_META,
  HEALTH_RECORD_CATEGORIES_LIST,
  type ExtractedKeyValue,
  type HealthRecordCategory,
  type HealthRecordItem,
} from "./types";
import {
  buildMultiPagePdfFromJpegs,
  renderCleanedScanPage,
  type NormalizedCorner,
  type ScanFilterMode,
} from "./pdfBuilder";
import { ExtractedValuesEditor } from "./ExtractedValuesEditor";

const API =
  import.meta.env.VITE_API_URL?.trim() ||
  (import.meta.env.DEV ? "http://localhost:4000/api" : "/api");

interface CapturedPage {
  id: string;
  originalDataUrl: string;
  corners: [NormalizedCorner, NormalizedCorner, NormalizedCorner, NormalizedCorner];
  rotation: number;
  filter: ScanFilterMode;
  cleanedDataUrl?: string;
  cleanedJpegBytes?: Uint8Array;
  cleanedWidth?: number;
  cleanedHeight?: number;
}

const DEFAULT_CORNERS: [
  NormalizedCorner,
  NormalizedCorner,
  NormalizedCorner,
  NormalizedCorner,
] = [
  { x: 0.06, y: 0.06 },
  { x: 0.94, y: 0.06 },
  { x: 0.94, y: 0.94 },
  { x: 0.06, y: 0.94 },
];

export function CameraCaptureModal({
  isOpen,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (record: HealthRecordItem, openRecord: boolean) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pages, setPages] = useState<CapturedPage[]>([]);
  const [activePageIdx, setActivePageIdx] = useState(0);

  // Camera state
  const [cameraStatus, setCameraStatus] = useState<
    "initializing" | "active" | "denied" | "unsupported"
  >("initializing");
  const [cameraErrorMsg, setCameraErrorMsg] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [lowLight, setLowLight] = useState(false);

  // Step 2 dragging state
  const [draggingCornerIdx, setDraggingCornerIdx] = useState<number | null>(null);
  const [processingPages, setProcessingPages] = useState(false);

  // Step 3 metadata + upload state
  const [title, setTitle] = useState("Scanned health document");
  const [category, setCategory] = useState<HealthRecordCategory>("lab_report");
  const [recordDate, setRecordDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [doctorName, setDoctorName] = useState("");
  const [tagsText, setTagsText] = useState("scanned");
  const [notes, setNotes] = useState("");
  const [extractedValues, setExtractedValues] = useState<ExtractedKeyValue[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractNotice, setExtractNotice] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [savedRecord, setSavedRecord] = useState<HealthRecordItem | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cropBoxRef = useRef<HTMLDivElement>(null);
  const uploadXhrRef = useRef<XMLHttpRequest | null>(null);
  const fallbackCaptureRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  };

  const resetAll = () => {
    stopCamera();
    uploadXhrRef.current?.abort();
    setStep(1);
    setPages([]);
    setActivePageIdx(0);
    setLowLight(false);
    setTitle("Scanned health document");
    setCategory("lab_report");
    setRecordDate(new Date().toISOString().slice(0, 10));
    setDoctorName("");
    setTagsText("scanned");
    setNotes("");
    setExtractedValues([]);
    setExtractNotice(null);
    setUploading(false);
    setUploadProgress(0);
    setUploadError(null);
    setSavedRecord(null);
  };

  useEffect(() => {
    if (!isOpen) {
      resetAll();
      return;
    }
    if (step !== 1) {
      stopCamera();
      return;
    }

    let cancelled = false;

    async function initCamera() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraStatus("unsupported");
        setCameraErrorMsg(
          "Live camera preview is not supported in this browser or requires HTTPS / localhost. Use the camera file picker or gallery below."
        );
        return;
      }

      setCameraStatus("initializing");
      setCameraErrorMsg(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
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
        const track = stream.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() || {}) as any;
        setTorchSupported(Boolean(caps?.torch));
        setCameraStatus("active");
      } catch (err: any) {
        if (cancelled) return;
        const name = err?.name || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setCameraStatus("denied");
          setCameraErrorMsg(
            "Camera permission was denied. You can allow camera access in browser settings or take a photo using the fallback button below."
          );
        } else {
          setCameraStatus("unsupported");
          setCameraErrorMsg(
            "No rear camera or webcam was found. Pick a photo from your device or gallery below."
          );
        }
      }
    }

    void initCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, step]);

  // Periodic low-light check while camera stream is active
  useEffect(() => {
    if (!isOpen || step !== 1 || cameraStatus !== "active") return;
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;
      try {
        const sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = 48;
        sampleCanvas.height = 48;
        const ctx = sampleCanvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, 48, 48);
        const { data } = ctx.getImageData(0, 0, 48, 48);
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) {
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        const avg = sum / (data.length / 4);
        setLowLight(avg < 55);
      } catch {
        // Ignore sampling errors
      }
    }, 1500);
    return () => window.clearInterval(interval);
  }, [isOpen, step, cameraStatus]);

  if (!isOpen) return null;

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] } as any);
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const addImageDataUrlPage = (dataUrl: string) => {
    const page: CapturedPage = {
      id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      originalDataUrl: dataUrl,
      corners: DEFAULT_CORNERS.map((c) => ({ ...c })) as any,
      rotation: 0,
      filter: "contrast",
    };
    setPages((prev) => [...prev, page]);
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    addImageDataUrlPage(canvas.toDataURL("image/jpeg", 0.92));
  };

  const handleImageFilesPicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) continue;
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.readAsDataURL(file);
      });
      if (dataUrl) addImageDataUrlPage(dataUrl);
    }
  };

  const activePage = pages[activePageIdx] || null;

  const updateActivePage = (patch: Partial<CapturedPage>) => {
    setPages((prev) =>
      prev.map((p, idx) => (idx === activePageIdx ? { ...p, ...patch } : p))
    );
  };

  const handleCornerPointerMove = (clientX: number, clientY: number) => {
    if (draggingCornerIdx === null || !cropBoxRef.current || !activePage) return;
    const rect = cropBoxRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.02, Math.min(0.98, (clientY - rect.top) / rect.height));
    const nextCorners = activePage.corners.map((c, i) =>
      i === draggingCornerIdx ? { x: nx, y: ny } : c
    ) as CapturedPage["corners"];
    updateActivePage({ corners: nextCorners });
  };

  const handleFinishCropAndClean = async () => {
    if (pages.length === 0) return;
    setProcessingPages(true);
    try {
      const processed = await Promise.all(
        pages.map(async (pg) => {
          const out = await renderCleanedScanPage({
            imageSrc: pg.originalDataUrl,
            corners: pg.corners,
            rotation: pg.rotation,
            filter: pg.filter,
          });
          return {
            ...pg,
            cleanedDataUrl: out.dataUrl,
            cleanedJpegBytes: out.jpegBytes,
            cleanedWidth: out.width,
            cleanedHeight: out.height,
          };
        })
      );
      setPages(processed);
      setStep(3);
    } catch {
      setUploadError("Could not process one of the captured pages. Try again.");
    } finally {
      setProcessingPages(false);
    }
  };

  const handleRunExtraction = async () => {
    const first = pages[0];
    if (!first?.cleanedJpegBytes) return;
    setExtracting(true);
    setExtractNotice(null);
    try {
      const fd = new FormData();
      fd.append(
        "file",
        new Blob([new Uint8Array(first.cleanedJpegBytes)], { type: "image/jpeg" }),
        "scan-page-1.jpg"
      );
      fd.append("title", title);
      const res = await api<{
        candidates: ExtractedKeyValue[];
        notice: string;
      }>("/patient/health-records/extract", { method: "POST", body: fd });
      setExtractedValues(res.candidates || []);
      setExtractNotice(res.notice || "Extracted, please verify");
    } catch {
      setExtractNotice("Extraction unavailable — you can add values manually or save as-is.");
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveCombinedPdf = () => {
    if (pages.length === 0) return;
    setUploading(true);
    setUploadProgress(0);
    setUploadError(null);

    try {
      const pdfBlob = buildMultiPagePdfFromJpegs(
        pages.map((p) => ({
          jpegBytes: p.cleanedJpegBytes || new Uint8Array(),
          width: p.cleanedWidth || 800,
          height: p.cleanedHeight || 1100,
        }))
      );

      const safeTitle = title.trim() || "Scanned health document";
      const fileName = `${safeTitle.replace(/[^a-zA-Z0-9_-]+/g, "_")}.pdf`;
      const fd = new FormData();
      fd.append("file", pdfBlob, fileName);
      fd.append("title", safeTitle);
      fd.append("category", category);
      fd.append("recordDate", recordDate);
      fd.append("doctorName", doctorName.trim());
      fd.append("tags", tagsText);
      fd.append("notes", notes.trim());
      fd.append("pageCount", String(pages.length));
      if (extractedValues.length > 0) {
        fd.append(
          "extractedValues",
          JSON.stringify(extractedValues.filter((v) => v.name.trim() && v.value.trim()))
        );
      }

      const xhr = new XMLHttpRequest();
      uploadXhrRef.current = xhr;

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          setUploadProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
        }
      };

      xhr.onload = () => {
        setUploading(false);
        uploadXhrRef.current = null;
        if (xhr.status >= 200 && xhr.status < 300) {
          setUploadProgress(100);
          try {
            const parsed = JSON.parse(xhr.responseText);
            setSavedRecord(parsed.record);
            onSaved(parsed.record, false);
          } catch {
            setUploadError("Saved, but received an unexpected response.");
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
        uploadXhrRef.current = null;
        setUploadError("Upload interrupted by a network issue. Click Retry to send again.");
      };

      xhr.onabort = () => {
        setUploading(false);
        uploadXhrRef.current = null;
        setUploadError("Upload canceled.");
      };

      xhr.open("POST", `${API}/patient/health-records`);
      const token = getAccessToken();
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.send(fd);
    } catch (err: any) {
      setUploading(false);
      setUploadError(err?.message || "Failed to assemble PDF.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Scan health record with camera"
      data-testid="camera-capture-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-3xl overflow-hidden my-auto">
        {/* Stepper Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--nx-ink)] m-0">
              {step === 1 && "1. Capture"}
              {step === 2 && "2. Crop and clean"}
              {step === 3 && "3. Details and save"}
            </h2>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              {step === 1 && "Align your page inside the frame. Add multiple pages if needed."}
              {step === 2 && "Drag corner handles, rotate, or apply black-and-white scan mode."}
              {step === 3 && "Confirm details and save all pages as a single PDF."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close scanner"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Hidden file pickers for camera fallback & gallery */}
          <input
            ref={fallbackCaptureRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            aria-label="Fallback camera file input"
            data-testid="camera-fallback-input"
            onChange={(e) => {
              void handleImageFilesPicked(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            aria-label="Pick photos from gallery"
            data-testid="camera-gallery-input"
            onChange={(e) => {
              void handleImageFilesPicked(e.target.files);
              e.target.value = "";
            }}
          />

          {/* STEP 1: CAPTURE */}
          {step === 1 && (
            <div className="space-y-4" data-testid="camera-step-1">
              <div className="relative rounded-2xl overflow-hidden bg-[var(--nx-anchor)] aspect-[4/3] sm:aspect-video flex items-center justify-center">
                {cameraStatus === "active" && (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    {/* Document Framing Guide */}
                    <div
                      className="pointer-events-none absolute inset-6 sm:inset-10 rounded-xl border-2 border-[var(--nx-accent-border)] shadow-[0_0_0_9999px_rgba(15,47,39,0.28)]"
                      aria-hidden="true"
                    />
                  </>
                )}

                {cameraStatus === "initializing" && (
                  <div className="text-white text-xs flex items-center gap-2">
                    <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                    Starting camera…
                  </div>
                )}

                {(cameraStatus === "denied" || cameraStatus === "unsupported") && (
                  <div
                    className="p-6 text-center max-w-md space-y-3 text-white"
                    data-testid="camera-fallback-notice"
                  >
                    <AlertCircle size={30} className="text-[var(--nx-accent-border)] mx-auto" aria-hidden="true" />
                    <p className="text-xs sm:text-sm text-emerald-50 m-0 leading-relaxed">
                      {cameraErrorMsg}
                    </p>
                    <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                      <button
                        type="button"
                        onClick={() => fallbackCaptureRef.current?.click()}
                        className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] border border-[var(--nx-accent-border)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Camera size={15} aria-hidden="true" />
                        Take photo (device camera)
                      </button>
                      <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        className="min-h-[44px] px-4 rounded-xl bg-white/10 border border-white/30 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <ImageIcon size={15} aria-hidden="true" />
                        Choose from gallery
                      </button>
                    </div>
                  </div>
                )}

                {/* Low-light banner */}
                {cameraStatus === "active" && lowLight && (
                  <div
                    className="absolute top-3 left-3 right-3 bg-amber-950/90 border border-amber-400/50 text-amber-100 rounded-xl px-3 py-2 text-xs flex items-center gap-2"
                    role="status"
                  >
                    <Sun size={14} className="text-amber-300 shrink-0" aria-hidden="true" />
                    <span>Low light detected — turn on flash or move closer to a light source.</span>
                  </div>
                )}
              </div>

              {/* Camera Controls */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={() => void toggleTorch()}
                      aria-pressed={torchOn}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                        torchOn
                          ? "bg-amber-50 border-amber-300 text-amber-900"
                          : "bg-white border-slate-200 text-slate-700"
                      }`}
                    >
                      <Flashlight size={15} aria-hidden="true" />
                      {torchOn ? "Flash on" : "Flash"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
                  >
                    <ImageIcon size={15} aria-hidden="true" />
                    Gallery
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {cameraStatus === "active" && (
                    <button
                      type="button"
                      onClick={handleCaptureFrame}
                      className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
                      data-testid="take-photo-button"
                    >
                      <Camera size={16} aria-hidden="true" />
                      Take photo {pages.length > 0 ? `(Page ${pages.length + 1})` : ""}
                    </button>
                  )}

                  {pages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActivePageIdx(0);
                        setStep(2);
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent-soft)] border border-[var(--nx-accent-border)] text-[var(--nx-accent)] text-xs sm:text-sm font-bold"
                      data-testid="next-to-crop-button"
                    >
                      Next: Crop &amp; clean ({pages.length})
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-page Thumbnail Tray */}
              {pages.length > 0 && (
                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {pages.map((pg, idx) => (
                    <div
                      key={pg.id}
                      className="relative w-16 h-20 rounded-lg border border-slate-200 overflow-hidden shrink-0 bg-slate-100"
                    >
                      <img
                        src={pg.originalDataUrl}
                        alt={`Captured page ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 left-1 bg-slate-900/75 text-white text-[10px] px-1.5 rounded">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove page ${idx + 1}`}
                        onClick={() =>
                          setPages((prev) => prev.filter((item) => item.id !== pg.id))
                        }
                        className="absolute top-1 right-1 bg-white/90 text-red-600 rounded-full p-0.5 shadow-xs"
                      >
                        <Trash2 size={11} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: CROP AND CLEAN */}
          {step === 2 && activePage && (
            <div className="space-y-4" data-testid="camera-step-2">
              {pages.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto">
                  {pages.map((pg, idx) => (
                    <button
                      key={pg.id}
                      type="button"
                      onClick={() => setActivePageIdx(idx)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                        idx === activePageIdx
                          ? "bg-[var(--nx-accent)] text-white border-[var(--nx-accent)]"
                          : "bg-white text-slate-700 border-slate-200"
                      }`}
                    >
                      Page {idx + 1}
                    </button>
                  ))}
                </div>
              )}

              {/* Interactive Crop Box with Draggable Corner Handles */}
              <div className="bg-[var(--nx-anchor)] rounded-2xl p-4 flex items-center justify-center">
                <div
                  ref={cropBoxRef}
                  className="relative inline-block max-h-[380px] select-none touch-none"
                  onPointerMove={(e) => handleCornerPointerMove(e.clientX, e.clientY)}
                  onPointerUp={() => setDraggingCornerIdx(null)}
                  onPointerLeave={() => setDraggingCornerIdx(null)}
                >
                  <img
                    src={activePage.originalDataUrl}
                    alt={`Page ${activePageIdx + 1} preview`}
                    style={{
                      transform: `rotate(${activePage.rotation}deg)`,
                      filter:
                        activePage.filter === "bw"
                          ? "grayscale(100%) contrast(175%) brightness(108%)"
                          : activePage.filter === "contrast"
                            ? "contrast(128%) brightness(105%)"
                            : "none",
                    }}
                    className="max-h-[350px] max-w-full object-contain rounded-lg transition-all"
                  />

                  {/* SVG Polygon connecting the 4 corners */}
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    <polygon
                      points={activePage.corners
                        .map((c) => `${c.x * 100},${c.y * 100}`)
                        .join(" ")}
                      fill="rgba(139, 197, 178, 0.14)"
                      stroke="var(--nx-accent-border)"
                      strokeWidth="1.2"
                    />
                  </svg>

                  {/* 4 Draggable Corner Handles */}
                  {activePage.corners.map((corner, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Drag corner ${idx + 1}`}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        setDraggingCornerIdx(idx);
                      }}
                      style={{
                        left: `${corner.x * 100}%`,
                        top: `${corner.y * 100}%`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-white border-2 border-[var(--nx-accent)] shadow-md cursor-grab active:cursor-grabbing"
                    />
                  ))}
                </div>
              </div>

              {/* Clean & Rotate Controls */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      ["original", "Original"],
                      ["contrast", "Auto-contrast"],
                      ["bw", "B&W scan"],
                    ] as Array<[ScanFilterMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateActivePage({ filter: mode })}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border ${
                        activePage.filter === mode
                          ? "bg-[var(--nx-accent-soft)] border-[var(--nx-accent)] text-[var(--nx-accent)]"
                          : "bg-white border-slate-200 text-slate-700"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      updateActivePage({ rotation: (activePage.rotation + 90) % 360 })
                    }
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                  >
                    <RotateCw size={14} aria-hidden="true" />
                    Rotate
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateActivePage({
                        corners: DEFAULT_CORNERS.map((c) => ({ ...c })) as any,
                      })
                    }
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600"
                  >
                    Reset corners
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={processingPages}
                    onClick={() => void handleFinishCropAndClean()}
                    className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
                    data-testid="looks-good-button"
                  >
                    {processingPages ? (
                      <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Check size={15} aria-hidden="true" />
                    )}
                    Looks good
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: DETAILS AND SAVE */}
          {step === 3 && !savedRecord && (
            <div className="space-y-4" data-testid="camera-step-3">
              <div className="flex items-center gap-3 bg-[var(--nx-accent-soft)] border border-[var(--nx-accent-border)]/50 rounded-xl p-3">
                {pages[0]?.cleanedDataUrl && (
                  <img
                    src={pages[0].cleanedDataUrl}
                    alt="Scanned page 1 preview"
                    className="w-12 h-16 object-cover rounded border border-slate-200 bg-white shrink-0"
                  />
                )}
                <div className="text-xs text-[var(--nx-accent)]">
                  <strong className="block text-sm">
                    {pages.length} {pages.length === 1 ? "page" : "pages"} ready
                  </strong>
                  <span>Will be combined and saved as one PDF document.</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                  Document title
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm text-slate-800"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Category
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as HealthRecordCategory)}
                    className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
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
                    value={recordDate}
                    onChange={(e) => setRecordDate(e.target.value)}
                    required
                    className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Doctor name (optional)
                  <input
                    type="text"
                    value={doctorName}
                    onChange={(e) => setDoctorName(e.target.value)}
                    placeholder="e.g. Dr. A. Rao"
                    className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Tags (comma-separated)
                  <input
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="routine, lab"
                    className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                  />
                </label>
              </div>

              {/* Assistive Extraction Button & Editor */}
              {category === "lab_report" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">
                      Optional: scan for candidate lab measurements to review
                    </span>
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => void handleRunExtraction()}
                      className="min-h-[36px] px-3 rounded-xl bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] text-xs font-semibold inline-flex items-center gap-1.5"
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
                    <span>Uploading PDF ({uploadProgress}%)…</span>
                    <button
                      type="button"
                      onClick={() => uploadXhrRef.current?.abort()}
                      className="text-red-700 font-semibold hover:underline"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-2 bg-[var(--nx-accent)] transition-all"
                      style={{ width: `${uploadProgress}%` }}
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
                    onClick={handleSaveCombinedPdf}
                    className="px-3 py-1.5 rounded-lg bg-white border border-red-200 font-semibold text-red-700 inline-flex items-center gap-1 shrink-0"
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Retry
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setStep(2)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={uploading || !title.trim()}
                  onClick={handleSaveCombinedPdf}
                  className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                  data-testid="save-to-records-button"
                >
                  {uploading ? (
                    <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <FileCheck2 size={16} aria-hidden="true" />
                  )}
                  Save to records
                </button>
              </div>
            </div>
          )}

          {/* STEP 3 SUCCESS STATE */}
          {step === 3 && savedRecord && (
            <div
              className="py-8 text-center space-y-4"
              data-testid="camera-save-success"
            >
              <div className="w-14 h-14 rounded-full bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] flex items-center justify-center mx-auto">
                <Check size={28} aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[var(--nx-ink)] m-0">
                  Saved to your health records
                </h3>
                <p className="text-xs text-slate-500 mt-1 mb-0">
                  {savedRecord.title} ({pages.length}{" "}
                  {pages.length === 1 ? "page PDF" : "pages combined PDF"})
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onSaved(savedRecord, true)}
                  className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-sm font-semibold"
                  data-testid="camera-open-record-button"
                >
                  Open record
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAll();
                  }}
                  className="min-h-[44px] px-5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold"
                  data-testid="camera-scan-another-button"
                >
                  Scan another
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
