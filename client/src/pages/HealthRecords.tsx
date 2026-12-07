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
import { JellyRadio, type JellyRadioItem } from "../components/JellyRadio";
import { AnimatedContent, BlurText, ClickSpark, MagicBento } from "@/components/motion";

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
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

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
      setSuccessNotice(`Restored "${r.title}" to your vault.`);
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

  const activeFilterValue = viewTrash ? "trash" : starredOnly ? "starred" : category;
  const filterItems: JellyRadioItem[] = [
    ...categoryChips.map((chip) => ({
      value: chip.key,
      label: `${chip.label} ${chip.count}`,
      testId: `category-chip-${chip.key}`,
    })),
    {
      value: "starred",
      label: counts.starred > 0 ? `Starred ${counts.starred}` : "Starred",
      icon: (
        <Star
          size={13}
          className={starredOnly ? "fill-current" : "text-amber-500"}
          aria-hidden="true"
        />
      ),
      testId: "category-chip-starred",
    },
    ...(counts.deleted > 0
      ? [
          {
            value: "trash",
            label: `Trash (${counts.deleted})`,
            icon: <Trash2 size={13} aria-hidden="true" />,
            testId: "category-chip-trash",
          },
        ]
      : []),
  ];

  const viewItems: JellyRadioItem[] = [
    {
      value: "vault",
      label: "Vault",
      icon: <LayoutList size={14} aria-hidden="true" />,
      testId: "view-toggle-vault",
    },
    {
      value: "timeline",
      label: "Timeline",
      icon: <Clock size={14} aria-hidden="true" />,
      testId: "view-toggle-timeline",
    },
  ];

  return (
    <div className="space-y-4" data-testid="health-records-page">
      {/* Simplified Header Card wrapped in MagicBento */}
      <MagicBento
        columns={1}
        rowHeight={110}
        gap={14}
        radius={16}
        enableBorderGlow
        enableSpotlight
        spotlightRadius={300}
        clickEffect
        textAutoHide={false}
        items={[
          {
            id: "records-header",
            title: "Health records",
            content: (
              <div className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="nx-patient-eyebrow mb-1">06 · MEDICAL VAULT</div>
            <BlurText
              as="h2"
              text="Health records"
              className="nx-patient-serif text-2xl sm:text-3xl font-semibold text-[var(--nx-ink)] m-0"
            />
            <p className="text-xs text-[var(--nx-ink-muted)] mt-1 mb-0" data-testid="records-summary">
              {counts.all} {counts.all === 1 ? "document" : "documents"}
              {activeShareCount > 0 ? ` · ${activeShareCount} shared` : ""}
              {lastUploadAgo ? ` · last upload ${lastUploadAgo}` : ""}
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="jelly-btn"
              data-testid="scan-camera-button"
            >
              <Camera size={15} className="text-[var(--nx-accent)]" aria-hidden="true" />
              <span>Scan with camera</span>
            </button>

            <ClickSpark>
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className="jelly-btn jelly-btn--primary"
                data-testid="upload-record-button"
              >
                <Upload size={15} aria-hidden="true" />
                <span>Upload record</span>
              </button>
            </ClickSpark>
          </div>
        </div>

        {/* Utility Row: Search, Vault/Timeline JellyRadio & Filters */}
        <div className="pt-3 border-t border-[var(--nx-border)] flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[220px] md:max-w-md">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--nx-ink-muted)] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, doctor, tag"
              aria-label="Search health records"
              className="w-full h-[38px] pl-9 pr-8 rounded-[18px] border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-sm text-[var(--nx-ink)] placeholder:text-[var(--nx-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--nx-accent)]"
              data-testid="records-search-input"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--nx-ink-muted)] hover:text-[var(--nx-ink)]"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <JellyRadio
              items={viewItems}
              value={viewMode}
              onChange={(val) => setViewMode(val as "vault" | "timeline")}
              chipColor="var(--nx-surface-subtle)"
              activeColor="var(--nx-accent-fill)"
              textColor="var(--nx-ink-secondary)"
              activeTextColor="var(--nx-on-accent)"
              size="md"
              gap={6}
              radius={18}
              ariaLabel="Switch records view"
            />

            <button
              type="button"
              onClick={() => setFiltersExpanded((v) => !v)}
              aria-expanded={filtersExpanded}
              className={`jelly-btn ${filtersExpanded ? "jelly-btn--primary" : ""}`}
              data-testid="toggle-filters-button"
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>Filters &amp; sort</span>
            </button>
          </div>
        </div>
              </div>
            ),
          },
        ]}
      />

      {/* Category & Collection Selector (React Bits JellyRadio) */}
      <div className="space-y-2.5">
        <JellyRadio
          items={filterItems}
          value={activeFilterValue}
          onChange={(val) => {
            if (val === "starred") {
              setStarredOnly(true);
              setViewTrash(false);
            } else if (val === "trash") {
              setViewTrash(true);
              setStarredOnly(false);
            } else {
              setCategory(val as any);
              setStarredOnly(false);
              setViewTrash(false);
            }
            setPage(1);
          }}
          chipColor="var(--nx-surface)"
          activeColor="var(--nx-accent-fill)"
          textColor="var(--nx-ink-secondary)"
          activeTextColor="var(--nx-on-accent)"
          size="md"
          gap={8}
          radius={18}
          wrap
          ariaLabel="Filter by category"
        />

        {/* Date, Doctor & Sort Controls */}
        {filtersExpanded && (
          <div className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <label className="block text-xs font-semibold text-[var(--nx-ink-muted)]">
              Doctor
              <select
                value={doctorFilter}
                onChange={(e) => {
                  setDoctorFilter(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-xs text-[var(--nx-ink)]"
              >
                <option value="">All doctors</option>
                {doctors.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-ink-muted)]">
              From date
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-xs text-[var(--nx-ink)]"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-ink-muted)]">
              To date
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-xs text-[var(--nx-ink)]"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-ink-muted)]">
              Sort by
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as any);
                  setPage(1);
                }}
                className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-xs text-[var(--nx-ink)]"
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

      {successNotice && (
        <div
          className="nx-inline-feedback is-success !mb-0"
          role="status"
          data-testid="records-success-banner"
        >
          <span>{successNotice}</span>
          <button
            type="button"
            className="text-xs underline"
            onClick={() => setSuccessNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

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
              setSuccessNotice("Health record uploaded to your vault.");
              notify("Record uploaded");
              void fetchRecords(newId);
              if (refresh) refresh();
            }}
          />

          {/* Records Table / Mobile Cards */}
          <div className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl overflow-hidden shadow-xs">
            {loading && (
              <div
                className="p-6 space-y-3"
                role="status"
                data-testid="records-loading"
              >
                <span className="sr-only">Loading your health records…</span>
                <div className="nx-skeleton-block h-8 w-full" />
                <div className="nx-skeleton-block h-12 w-full" />
                <div className="nx-skeleton-block h-12 w-full" />
              </div>
            )}

            {!loading && error && (
              <div
                className="p-8 text-center space-y-3"
                role="alert"
                data-testid="records-error"
              >
                <AlertCircle size={26} className="text-[var(--nx-sos)] mx-auto" aria-hidden="true" />
                <p className="text-sm font-semibold text-[var(--nx-ink)] m-0">{error}</p>
                <button
                  type="button"
                  onClick={() => void fetchRecords()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] text-[var(--nx-on-accent)] text-xs font-semibold"
                >
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && records.length === 0 && !hasActiveFilters && (
              <AnimatedContent direction="vertical" distance={10} duration={0.25}>
                <div
                  className="p-10 text-center space-y-3"
                  data-testid="records-empty"
                >
                  <FileText size={34} className="text-[var(--nx-accent)]/50 mx-auto" aria-hidden="true" />
                  <div>
                    <h3 className="text-sm font-bold text-[var(--nx-ink)] m-0">
                      No health records yet
                    </h3>
                    <p className="text-xs text-[var(--nx-ink-muted)] mt-1 mb-0">
                      Upload lab reports, prescriptions, scans, or vaccine certificates to keep everything in one safe place.
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <ClickSpark>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] text-[var(--nx-on-accent)] text-xs font-semibold"
                      >
                        Upload your first record
                      </button>
                    </ClickSpark>
                  </div>
                </div>
              </AnimatedContent>
            )}

            {!loading && !error && records.length === 0 && hasActiveFilters && (
              <AnimatedContent direction="vertical" distance={10} duration={0.25}>
                <div
                  className="p-10 text-center space-y-3"
                  data-testid="records-no-results"
                >
                  <Search size={28} className="text-[var(--nx-ink-muted)] mx-auto" aria-hidden="true" />
                  <div>
                    <h3 className="text-sm font-bold text-[var(--nx-ink)] m-0">
                      No matching records found
                    </h3>
                    <p className="text-xs text-[var(--nx-ink-muted)] mt-1 mb-0">
                      Try adjusting your search or clearing active filters.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="min-h-[44px] px-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-ink)] text-xs font-semibold hover:bg-[var(--nx-surface-subtle)]"
                    data-testid="clear-filters-button"
                  >
                    Clear all filters
                  </button>
                </div>
              </AnimatedContent>
            )}

            {!loading && !error && records.length > 0 && (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full border-collapse text-left" data-testid="records-table">
                    <thead>
                      <tr className="border-b border-[var(--nx-border)] text-[11px] font-bold uppercase tracking-wider text-[var(--nx-ink-muted)]">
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
                            className={`border-b border-[var(--nx-border)] last:border-b-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--nx-accent)] ${
                              isSelected ? "bg-[var(--nx-accent-soft)]" : "hover:bg-[var(--nx-surface-subtle)]"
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
                            <td className="py-3.5 px-3 text-xs text-[var(--nx-ink-secondary)]">
                              {catMeta.label}
                            </td>
                            <td className="py-3.5 px-3 text-xs text-[var(--nx-ink-secondary)] whitespace-nowrap">
                              {formatRecordDate(r.recordDate)}
                            </td>
                            <td className="py-3.5 px-3 text-xs text-[var(--nx-ink-secondary)]">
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
                                      className="px-3 py-1.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-ink-secondary)] text-xs min-h-[44px]"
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
                                      className="p-2 rounded-lg text-[var(--nx-ink-muted)] hover:text-amber-500 hover:bg-[var(--nx-surface-subtle)] min-w-[44px] min-h-[44px] inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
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
                                      className="p-2 rounded-lg text-[var(--nx-ink-secondary)] hover:text-[var(--nx-accent)] hover:bg-[var(--nx-surface-subtle)] min-w-[44px] min-h-[44px] inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
                                    >
                                      <Download size={15} aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRowConfirmDeleteId(r.id)}
                                      aria-label={`Delete ${r.title}`}
                                      className="p-2 rounded-lg text-[var(--nx-ink-muted)] hover:text-[var(--nx-sos)] hover:bg-[var(--nx-surface-subtle)] min-w-[44px] min-h-[44px] inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)]"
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
                <div className="md:hidden divide-y divide-[var(--nx-border)]" data-testid="records-mobile-cards">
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
                          <div className="text-xs text-[var(--nx-ink-muted)] mt-1">
                            {catMeta.label} · {formatRecordDate(r.recordDate)}
                            {r.doctorName ? ` · ${r.doctorName}` : ""}
                          </div>
                        </button>
                        {!r.deletedAt ? (
                          <button
                            type="button"
                            onClick={() => void handleDownload(r)}
                            aria-label={`Download ${r.title}`}
                            className="min-w-[44px] min-h-[44px] rounded-xl border border-[var(--nx-border)] flex items-center justify-center text-[var(--nx-ink-secondary)] shrink-0"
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
                  <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--nx-border)] text-xs text-[var(--nx-ink-secondary)]">
                    <span>
                      Page {page} of {totalPages} ({total} total)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        aria-label="Previous page"
                        className="min-w-[44px] min-h-[44px] rounded-lg border border-[var(--nx-border)] flex items-center justify-center disabled:opacity-40"
                      >
                        <ChevronLeft size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        aria-label="Next page"
                        className="min-w-[44px] min-h-[44px] rounded-lg border border-[var(--nx-border)] flex items-center justify-center disabled:opacity-40"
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
          setSuccessNotice(`Saved "${record.title}" from camera scan.`);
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
          setSuccessNotice(`Uploaded "${record.title}" to your vault.`);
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
