import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FileText,
  Search,
  Camera,
  Upload,
  Star,
  Download,
  Trash2,
  ShieldCheck,
  Loader2,
  AlertCircle,
  RotateCcw,
  X,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  LayoutList,
  Clock,
} from "lucide-react";
import { api, apiBlob } from "../api";
import { DISCLAIMER } from "../constants";
import {
  CATEGORY_META,
  formatRecordDate,
  formatRelativeTime,
  type HealthRecordInsights,
  type HealthRecordItem,
  type HealthRecordListResponse,
} from "../components/healthRecords/types";
import { UploadDropzone } from "../components/healthRecords/UploadDropzone";
import { RecordDetailPanel } from "../components/healthRecords/RecordDetailPanel";
import { CameraCaptureModal } from "../components/healthRecords/CameraCaptureModal";
import { UploadRecordModal } from "../components/healthRecords/UploadRecordModal";
import { TimelineView } from "../components/healthRecords/TimelineView";
import { ShareRecordModal } from "../components/healthRecords/ShareRecordModal";

export function HealthRecords({
  refresh,
  notify,
}: {
  data?: any;
  refresh?: () => void;
  notify: (s: string) => void;
}) {
  const [records, setRecords] = useState<HealthRecordItem[]>([]);
  const [counts, setCounts] = useState<HealthRecordListResponse["counts"]>({
    all: 0,
    lab_report: 0,
    prescription: 0,
    imaging: 0,
    vaccine: 0,
    insurance: 0,
    other: 0,
    starred: 0,
    deleted: 0,
  });
  const [doctors, setDoctors] = useState<string[]>([]);
  const [activeShareCount, setActiveShareCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & search
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [starredOnly, setStarredOnly] = useState(false);
  const [viewTrash, setViewTrash] = useState(false);
  const [doctorFilter, setDoctorFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sort, setSort] = useState<"date_desc" | "date_asc" | "name_asc" | "created_desc">(
    "date_desc"
  );
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  // Selected record for right-hand panel / mobile sheet
  const [selectedRecord, setSelectedRecord] = useState<HealthRecordItem | null>(null);
  const [rowConfirmDeleteId, setRowConfirmDeleteId] = useState<number | null>(null);

  // Undo toast for 30-day soft delete
  const [undoRecord, setUndoRecord] = useState<HealthRecordItem | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Share modal record (Stage 5)
  const [shareRecord, setShareRecord] = useState<HealthRecordItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"vault" | "timeline">("vault");
  const [insights, setInsights] = useState<HealthRecordInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const fetchRecords = useCallback(
    async (selectIdAfter?: number) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
        if (category !== "all") params.set("category", category);
        if (starredOnly) params.set("starred", "true");
        if (viewTrash) params.set("deleted", "only");
        if (doctorFilter) params.set("doctor", doctorFilter);
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);
        params.set("sort", sort);
        params.set("page", String(page));
        params.set("limit", "15");

        const res = await api<HealthRecordListResponse>(
          `/patient/health-records?${params.toString()}`
        );
        setRecords(res.records || []);
        setCounts(res.counts);
        setDoctors(res.doctors || []);
        setActiveShareCount(res.activeShareCount || 0);
        setTotal(res.total || 0);
        setTotalPages(res.totalPages || 1);

        if (selectIdAfter) {
          const found = res.records.find((r) => r.id === selectIdAfter);
          if (found) setSelectedRecord(found);
        } else {
          const isDesktop =
            typeof window === "undefined" || window.innerWidth >= 1024;
          setSelectedRecord((prev) => {
            if (!prev) return isDesktop ? res.records[0] || null : null;
            return (
              res.records.find((r) => r.id === prev.id) ||
              (isDesktop ? res.records[0] || null : null)
            );
          });
        }
      } catch (err: any) {
        setError(err?.message || "Unable to load your health records.");
      } finally {
        setLoading(false);
      }
    },
    [debouncedSearch, category, starredOnly, viewTrash, doctorFilter, fromDate, toDate, sort, page]
  );

  useEffect(() => {
    void fetchRecords();
  }, [fetchRecords]);

  const fetchInsights = useCallback(async () => {
    setInsightsLoading(true);
    try {
      const res = await api<HealthRecordInsights>("/patient/health-records/insights");
      setInsights(res);
    } catch {
      // Keep non-blocking if insights call fails
    } finally {
      setInsightsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (viewMode === "timeline") {
      void fetchInsights();
    }
  }, [viewMode, fetchInsights]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const handleDownload = async (r: HealthRecordItem) => {
    try {
      const blob = await apiBlob(`/patient/health-records/${r.id}/download`);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.title || "health-record";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      notify("Download started");
    } catch (err: any) {
      notify(err?.message || "Unable to download record");
    }
  };

  const handleToggleStar = async (r: HealthRecordItem) => {
    try {
      const res = await api<{ record: HealthRecordItem }>(
        `/patient/health-records/${r.id}/star`,
        {
          method: "PATCH",
          body: JSON.stringify({ starred: !r.starred }),
        }
      );
      setRecords((prev) =>
        prev.map((item) => (item.id === r.id ? res.record : item))
      );
      setSelectedRecord((prev) => (prev?.id === r.id ? res.record : prev));
      setCounts((prev) => ({
        ...prev,
        starred: prev.starred + (res.record.starred ? 1 : -1),
      }));
    } catch (err: any) {
      notify(err?.message || "Could not update star");
    }
  };

  const handleSoftDelete = async (r: HealthRecordItem) => {
    try {
      await api(`/patient/health-records/${r.id}`, { method: "DELETE" });
      setRowConfirmDeleteId(null);
      setUndoRecord(r);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setUndoRecord(null), 10000);
      await fetchRecords();
      if (refresh) refresh();
    } catch (err: any) {
      notify(err?.message || "Could not delete record");
    }
  };

  const handleRestore = async (r: HealthRecordItem) => {
    try {
      await api(`/patient/health-records/${r.id}/restore`, { method: "POST" });
      setUndoRecord(null);
      notify("Record restored");
      await fetchRecords(r.id);
      if (refresh) refresh();
    } catch (err: any) {
      notify(err?.message || "Could not restore record");
    }
  };

  const handleOpenShareModal = (r: HealthRecordItem) => {
    setShareRecord(r);
  };

  const clearAllFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setCategory("all");
    setStarredOnly(false);
    setViewTrash(false);
    setDoctorFilter("");
    setFromDate("");
    setToDate("");
    setSort("date_desc");
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(debouncedSearch.trim()) ||
    category !== "all" ||
    starredOnly ||
    viewTrash ||
    Boolean(doctorFilter) ||
    Boolean(fromDate) ||
    Boolean(toDate);

  const lastUploadAgo =
    records.length > 0 ? formatRelativeTime(records[0].createdAt) : "";

  const categoryChips: Array<{
    key: string;
    label: string;
    count: number;
  }> = [
    { key: "all", label: "All", count: counts.all },
    { key: "lab_report", label: "Lab reports", count: counts.lab_report },
    { key: "prescription", label: "Prescriptions", count: counts.prescription },
    { key: "imaging", label: "Scans & imaging", count: counts.imaging },
    { key: "vaccine", label: "Vaccines", count: counts.vaccine },
    { key: "insurance", label: "Insurance", count: counts.insurance },
  ];

  if (counts.other > 0) {
    categoryChips.push({ key: "other", label: "Other", count: counts.other });
  }

  return (
    <div className="space-y-4" data-testid="health-records-page">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 shadow-xs">
        <div>
          <h2 className="text-xl font-bold text-[var(--nx-ink)] m-0">Health records</h2>
          <p className="text-xs text-slate-500 mt-1 mb-0" data-testid="records-summary">
            {counts.all} {counts.all === 1 ? "document" : "documents"}
            {activeShareCount > 0 ? ` · ${activeShareCount} shared` : ""}
            {lastUploadAgo ? ` · last upload ${lastUploadAgo}` : ""}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 lg:max-w-3xl lg:justify-end">
          {/* Search Input */}
          <div className="relative flex-1 sm:min-w-[260px] sm:max-w-sm">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, doctor, tag"
              aria-label="Search health records"
              className="w-full min-h-[44px] pl-9 pr-8 rounded-xl border border-slate-200 bg-[var(--nx-surface-subtle)] text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--nx-accent)]"
              data-testid="records-search-input"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Vault / Timeline Toggle */}
            <div
              className="inline-flex rounded-xl border border-slate-200 bg-[var(--nx-surface-subtle)] p-1"
              role="group"
              aria-label="Switch records view"
            >
              <button
                type="button"
                onClick={() => setViewMode("vault")}
                aria-pressed={viewMode === "vault"}
                className={`min-h-[44px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
                  viewMode === "vault"
                    ? "bg-[var(--nx-accent)] text-white"
                    : "text-slate-700 hover:text-[var(--nx-accent)]"
                }`}
                data-testid="view-toggle-vault"
              >
                <LayoutList size={14} aria-hidden="true" />
                Vault
              </button>
              <button
                type="button"
                onClick={() => setViewMode("timeline")}
                aria-pressed={viewMode === "timeline"}
                className={`min-h-[44px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
                  viewMode === "timeline"
                    ? "bg-[var(--nx-accent)] text-white"
                    : "text-slate-700 hover:text-[var(--nx-accent)]"
                }`}
                data-testid="view-toggle-timeline"
              >
                <Clock size={14} aria-hidden="true" />
                Timeline
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
              data-testid="scan-camera-button"
            >
              <Camera size={16} className="text-[var(--nx-accent)]" aria-hidden="true" />
              Scan with camera
            </button>

            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              data-testid="upload-record-button"
            >
              <Upload size={16} aria-hidden="true" />
              Upload record
            </button>
          </div>
        </div>
      </div>

      {/* Category Chips, Starred, Trash & Advanced Filters */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Filter by category">
            {categoryChips.map((chip) => {
              const active = !starredOnly && !viewTrash && category === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => {
                    setCategory(chip.key);
                    setStarredOnly(false);
                    setViewTrash(false);
                    setPage(1);
                  }}
                  aria-pressed={active}
                  className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
                    active
                      ? "bg-[var(--nx-accent)] text-white border-[var(--nx-accent)]"
                      : "bg-white text-slate-700 border-slate-200 hover:border-[var(--nx-accent-border)] hover:bg-[var(--nx-accent-soft)]/50"
                  }`}
                  data-testid={`category-chip-${chip.key}`}
                >
                  {chip.label} {chip.count}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setStarredOnly((v) => !v);
                setViewTrash(false);
                setPage(1);
              }}
              aria-pressed={starredOnly}
              className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold transition-colors border inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
                starredOnly
                  ? "bg-amber-100 text-amber-900 border-amber-300"
                  : "bg-white text-slate-700 border-slate-200 hover:border-amber-300"
              }`}
              data-testid="category-chip-starred"
            >
              <Star
                size={13}
                className={starredOnly ? "fill-amber-600 text-amber-600" : "text-amber-500"}
                aria-hidden="true"
              />
              Starred {counts.starred > 0 ? counts.starred : ""}
            </button>

            {counts.deleted > 0 && (
              <button
                type="button"
                onClick={() => {
                  setViewTrash((v) => !v);
                  setStarredOnly(false);
                  setPage(1);
                }}
                aria-pressed={viewTrash}
                className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
                  viewTrash
                    ? "bg-red-50 text-red-800 border-red-300"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
                data-testid="category-chip-trash"
              >
                Trash ({counts.deleted})
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            aria-expanded={filtersExpanded}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
            data-testid="toggle-filters-button"
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            Filters &amp; sort
          </button>
        </div>

        {/* Date, Doctor & Sort Controls */}
        {filtersExpanded && (
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <label className="block text-xs font-semibold text-slate-600">
              Doctor
              <select
                value={doctorFilter}
                onChange={(e) => {
                  setDoctorFilter(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
              >
                <option value="">All doctors</option>
                {doctors.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              From date
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-800"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              To date
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-800"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Sort by
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as any);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
              >
                <option value="date_desc">Date (newest first)</option>
                <option value="date_asc">Date (oldest first)</option>
                <option value="name_asc">Name (A–Z)</option>
                <option value="created_desc">Recently uploaded</option>
              </select>
            </label>
          </div>
        )}
      </div>

      {/* Main Workspace: Timeline View OR Vault Split Grid */}
      {viewMode === "timeline" ? (
        <TimelineView
          records={records}
          insights={insights}
          insightsLoading={insightsLoading}
          onOpenRecord={(r) => {
            setSelectedRecord(r);
            setViewMode("vault");
          }}
          notify={notify}
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_400px] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          {/* Drag, Drop & Paste Upload Zone */}
          <UploadDropzone
            fileInputRef={fileInputRef}
            onUploaded={(newId) => {
              notify("Record uploaded");
              void fetchRecords(newId);
              if (refresh) refresh();
            }}
          />

          {/* Records Table / Mobile Cards */}
          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
            {loading && (
              <div
                className="p-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500"
                role="status"
                data-testid="records-loading"
              >
                <Loader2 size={22} className="animate-spin text-[var(--nx-accent)]" aria-hidden="true" />
                <span>Loading your health records…</span>
              </div>
            )}

            {!loading && error && (
              <div
                className="p-8 text-center space-y-3"
                role="alert"
                data-testid="records-error"
              >
                <AlertCircle size={26} className="text-red-600 mx-auto" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-800 m-0">{error}</p>
                <button
                  type="button"
                  onClick={() => void fetchRecords()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] text-white text-xs font-semibold"
                >
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && records.length === 0 && !hasActiveFilters && (
              <div
                className="p-10 text-center space-y-3"
                data-testid="records-empty"
              >
                <FileText size={34} className="text-[var(--nx-accent)]/50 mx-auto" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-slate-800 m-0">
                    No health records yet
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 mb-0">
                    Upload lab reports, prescriptions, scans, or vaccine certificates to keep everything in one safe place.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] text-white text-xs font-semibold"
                  >
                    Upload your first record
                  </button>
                </div>
              </div>
            )}

            {!loading && !error && records.length === 0 && hasActiveFilters && (
              <div
                className="p-10 text-center space-y-3"
                data-testid="records-no-results"
              >
                <Search size={28} className="text-slate-400 mx-auto" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-slate-800 m-0">
                    No matching records found
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 mb-0">
                    Try adjusting your search or clearing active filters.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50"
                  data-testid="clear-filters-button"
                >
                  Clear all filters
                </button>
              </div>
            )}

            {!loading && !error && records.length > 0 && (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full border-collapse text-left" data-testid="records-table">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <th className="py-3 px-4">Name</th>
                        <th className="py-3 px-3">Category</th>
                        <th className="py-3 px-3">Date</th>
                        <th className="py-3 px-3">Doctor</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((r) => {
                        const isSelected = selectedRecord?.id === r.id;
                        const catMeta = CATEGORY_META[r.category] || CATEGORY_META.other;
                        return (
                          <tr
                            key={r.id}
                            onClick={() => setSelectedRecord(r)}
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedRecord(r);
                              }
                            }}
                            aria-selected={isSelected}
                            className={`border-b border-slate-100 last:border-b-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--nx-accent)] ${
                              isSelected ? "bg-[var(--nx-accent-soft)]" : "hover:bg-slate-50"
                            }`}
                            data-testid={`record-row-${r.id}`}
                          >
                            <td className="py-3.5 px-4 font-semibold text-sm text-[var(--nx-ink)]">
                              <div className="flex items-center gap-2">
                                <span className="truncate max-w-[200px]">{r.title}</span>
                                {r.starred && (
                                  <Star
                                    size={13}
                                    className="fill-amber-500 text-amber-500 shrink-0"
                                    aria-label="Starred"
                                  />
                                )}
                                {r.activeSharesCount > 0 && (
                                  <span className="px-2 py-0.5 rounded-full bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] text-[10px] font-semibold shrink-0">
                                    Shared
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-xs text-slate-600">
                              {catMeta.label}
                            </td>
                            <td className="py-3.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                              {formatRecordDate(r.recordDate)}
                            </td>
                            <td className="py-3.5 px-3 text-xs text-slate-600">
                              {r.doctorName || "—"}
                            </td>
                            <td
                              className="py-2 px-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!r.deletedAt ? (
                                rowConfirmDeleteId === r.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => void handleSoftDelete(r)}
                                      className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold min-h-[44px]"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRowConfirmDeleteId(null)}
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs min-h-[44px]"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => void handleToggleStar(r)}
                                      aria-label={r.starred ? `Unstar ${r.title}` : `Star ${r.title}`}
                                      className="p-2 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-white min-w-[44px] min-h-[44px] inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
                                    >
                                      <Star
                                        size={15}
                                        className={r.starred ? "fill-amber-500 text-amber-500" : ""}
                                        aria-hidden="true"
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDownload(r)}
                                      aria-label={`Download ${r.title}`}
                                      className="p-2 rounded-lg text-slate-500 hover:text-[var(--nx-accent)] hover:bg-white min-w-[44px] min-h-[44px] inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
                                    >
                                      <Download size={15} aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRowConfirmDeleteId(r.id)}
                                      aria-label={`Delete ${r.title}`}
                                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-white min-w-[44px] min-h-[44px] inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
                                    >
                                      <Trash2 size={15} aria-hidden="true" />
                                    </button>
                                  </div>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleRestore(r)}
                                  className="px-3 py-1.5 rounded-lg bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] text-xs font-semibold inline-flex items-center gap-1 min-h-[44px]"
                                >
                                  <RotateCcw size={13} aria-hidden="true" />
                                  Restore
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card List */}
                <div className="md:hidden divide-y divide-slate-100" data-testid="records-mobile-cards">
                  {records.map((r) => {
                    const catMeta = CATEGORY_META[r.category] || CATEGORY_META.other;
                    return (
                      <div key={r.id} className="p-4 flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(r)}
                          className="text-left flex-1 min-w-0 bg-transparent border-0 p-0 cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-sm text-[var(--nx-ink)] truncate">
                              {r.title}
                            </span>
                            {r.starred && (
                              <Star
                                size={13}
                                className="fill-amber-500 text-amber-500 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {catMeta.label} · {formatRecordDate(r.recordDate)}
                            {r.doctorName ? ` · ${r.doctorName}` : ""}
                          </div>
                        </button>
                        {!r.deletedAt ? (
                          <button
                            type="button"
                            onClick={() => void handleDownload(r)}
                            aria-label={`Download ${r.title}`}
                            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 shrink-0"
                          >
                            <Download size={16} aria-hidden="true" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRestore(r)}
                            className="min-h-[44px] px-3 rounded-xl bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] text-xs font-semibold shrink-0"
                          >
                            Restore
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-xs text-slate-600">
                    <span>
                      Page {page} of {totalPages} ({total} total)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        aria-label="Previous page"
                        className="min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 flex items-center justify-center disabled:opacity-40"
                      >
                        <ChevronLeft size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        aria-label="Next page"
                        className="min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 flex items-center justify-center disabled:opacity-40"
                      >
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right-Hand Detail Panel (Desktop Sticky, Mobile Full-Screen Sheet) */}
        <RecordDetailPanel
          record={selectedRecord}
          onClose={() => setSelectedRecord(null)}
          onUpdated={(updated) => {
            setRecords((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item))
            );
            setSelectedRecord(updated);
          }}
          onDownload={handleDownload}
          onRequestDelete={handleSoftDelete}
          onRestore={handleRestore}
          onOpenShare={handleOpenShareModal}
          onToggleStar={handleToggleStar}
          notify={notify}
        />
      </div>
      )}

      {/* Undo Toast for Soft Delete */}
      {undoRecord && (
        <div
          className="fixed bottom-5 right-5 z-50 bg-[var(--nx-anchor)] text-[var(--nx-anchor-ink)] border border-[var(--nx-border)] px-4 py-3 rounded-xl shadow-lg flex items-center gap-3 text-xs"
          role="status"
          data-testid="delete-undo-toast"
        >
          <span>Moved &ldquo;{undoRecord.title}&rdquo; to trash (30-day undo).</span>
          <button
            type="button"
            onClick={() => void handleRestore(undoRecord)}
            className="px-3.5 py-2 rounded-lg bg-[var(--nx-accent)] text-white font-bold hover:opacity-90 transition-opacity min-h-[44px]"
            data-testid="undo-delete-button"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss undo notice"
            onClick={() => setUndoRecord(null)}
            className="p-2 text-white/70 hover:text-white min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Stage 3 Modals: Camera Capture & Structured Upload */}
      <CameraCaptureModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onSaved={(record, openRecord) => {
          notify("Scanned PDF saved to records");
          void fetchRecords(record.id);
          if (refresh) refresh();
          if (openRecord) {
            setCameraOpen(false);
            setSelectedRecord(record);
          }
        }}
      />

      <UploadRecordModal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onUploaded={(record) => {
          setUploadModalOpen(false);
          notify("Record uploaded");
          void fetchRecords(record.id);
          if (refresh) refresh();
        }}
      />

      {/* Stage 5 Modal: Share Link Management & Access Logs */}
      <ShareRecordModal
        record={shareRecord}
        isOpen={Boolean(shareRecord)}
        onClose={() => setShareRecord(null)}
        onSharesChanged={() => {
          void fetchRecords(shareRecord?.id);
        }}
        notify={notify}
      />

      {/* Privacy Note & Existing Medical Disclaimer Footer */}
      <div className="pt-2 space-y-1 text-xs text-slate-500">
        <div className="flex items-center gap-1.5 text-[var(--nx-accent)] font-medium">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>
            Privacy: Your health records are private and stored securely. Only you and people you explicitly share a link with can access them.
          </span>
        </div>
        <p className="disclaimer m-0 text-slate-400">{DISCLAIMER}</p>
      </div>
    </div>
  );
}
