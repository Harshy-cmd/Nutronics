import React, { useState } from "react";
import { FileDown, X, Loader2 } from "lucide-react";
import { apiBlob } from "../../api";
import { DISCLAIMER } from "../../constants";
import {
  buildProgressDoctorPdf,
  extractJpegDimensions,
  type SelectedPhotoForPdf,
} from "./doctorPdfExport";
import type {
  GlucoseUnit,
  ProgressEntry,
  ProgressGoals,
  ProgressPhoto,
  ProgressSummary,
  WeightUnit,
} from "./types";

export function ExportDoctorModal({
  isOpen,
  onClose,
  patientName,
  defaultFrom,
  defaultTo,
  entries,
  summary,
  goals,
  photos,
  weightUnit,
  glucoseUnit,
  notify,
}: {
  isOpen: boolean;
  onClose: () => void;
  patientName?: string;
  defaultFrom: string;
  defaultTo: string;
  entries: ProgressEntry[];
  summary: ProgressSummary | null;
  goals: ProgressGoals;
  photos: ProgressPhoto[];
  weightUnit: WeightUnit;
  glucoseUnit: GlucoseUnit;
  notify: (msg: string) => void;
}) {
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<number[]>([]);
  const [exporting, setExporting] = useState(false);

  if (!isOpen) return null;

  const togglePhoto = (id: number) => {
    setSelectedPhotoIds((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const selectedPhotos: SelectedPhotoForPdf[] = [];
      for (const pid of selectedPhotoIds) {
        const meta = photos.find((p) => p.id === pid);
        if (!meta) continue;
        try {
          const blob = await apiBlob(`/patient/progress/photos/${pid}/file`);
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const dims = extractJpegDimensions(bytes);
          selectedPhotos.push({
            photoDate: meta.photoDate,
            category: meta.category,
            note: meta.note,
            jpegBytes: bytes,
            width: dims.width,
            height: dims.height,
          });
        } catch {
          // Skip unavailable photo rather than failing entire export
        }
      }

      const pdfBlob = buildProgressDoctorPdf({
        patientName,
        from,
        to,
        entries,
        summary,
        goals,
        weightUnit,
        glucoseUnit,
        includeNotes,
        photos: selectedPhotos,
        disclaimer: DISCLAIMER,
      });

      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nutronics-progress-summary-${to}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify("Doctor summary PDF downloaded");
      onClose();
    } catch (err: any) {
      notify(err?.message || "Could not generate PDF summary");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Export progress summary for doctor"
      data-testid="export-doctor-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4 my-auto">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[var(--nx-ink)] m-0">
              Export for doctor
            </h3>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              Download a PDF with trends, averages, flagged readings, and notes.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close export dialog"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="font-semibold text-slate-700">
            From date
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
            />
          </label>
          <label className="font-semibold text-slate-700">
            To date
            <input
              type="date"
              value={to}
              min={from}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer min-h-[36px]">
          <input
            type="checkbox"
            checked={includeNotes}
            onChange={(e) => setIncludeNotes(e.target.checked)}
            className="w-4 h-4 accent-[var(--nx-accent)]"
          />
          Include symptom chips and personal notes
        </label>

        {photos.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700">
              Optionally attach progress photos ({selectedPhotoIds.length} selected)
            </div>
            <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1 bg-[var(--nx-surface-subtle)]">
              {photos.map((p) => (
                <label
                  key={p.id}
                  className="flex items-center gap-2 text-xs text-slate-700 py-1 px-1.5 rounded hover:bg-white cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedPhotoIds.includes(p.id)}
                    onChange={() => togglePhoto(p.id)}
                    className="w-4 h-4 accent-[var(--nx-accent)]"
                  />
                  <span className="capitalize">
                    {p.category} · {p.photoDate}
                    {p.note ? ` (${p.note})` : ""}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            data-testid="confirm-export-pdf-button"
          >
            {exporting ? (
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <FileDown size={15} aria-hidden="true" />
            )}
            {exporting ? "Building PDF…" : "Download PDF"}
          </button>
        </div>
      </div>
    </div>
  );
}
