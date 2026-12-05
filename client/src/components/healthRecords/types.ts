export type HealthRecordCategory =
  | "lab_report"
  | "prescription"
  | "imaging"
  | "vaccine"
  | "insurance"
  | "other";

export const HEALTH_RECORD_CATEGORIES_LIST: readonly HealthRecordCategory[] = [
  "lab_report",
  "prescription",
  "imaging",
  "vaccine",
  "insurance",
  "other",
];

export interface ExtractedKeyValue {
  name: string;
  value: string;
  unit?: string;
  status?: "normal" | "high" | "low" | "unknown";
  verified?: boolean;
}

export interface HealthRecordItem {
  id: number;
  title: string;
  category: HealthRecordCategory;
  recordDate: string;
  doctorName: string;
  tags: string[];
  notes: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  starred: boolean;
  extractedValues: ExtractedKeyValue[] | null;
  hasPreview: boolean;
  isLegacy: boolean;
  deletedAt: string | null;
  restoreExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  activeSharesCount: number;
}

export interface HealthRecordListResponse {
  records: HealthRecordItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: {
    all: number;
    lab_report: number;
    prescription: number;
    imaging: number;
    vaccine: number;
    insurance: number;
    other: number;
    starred: number;
    deleted: number;
  };
  doctors: string[];
  activeShareCount: number;
}

export interface LabTrendSeries {
  metric: string;
  unit: string;
  points: Array<{
    recordId: number;
    date: string;
    value: number;
    unit: string;
    title: string;
  }>;
}

export interface NeedsAttentionItem {
  id: string;
  title: string;
  message: string;
  daysAgo: number;
}

export interface EmergencySummaryData {
  patientName: string;
  age: number | null;
  bloodGroup: string;
  allergies: string[];
  conditions: string[];
  medicines: string[];
  emergencyContact: { name: string; phone: string; relationship: string } | null;
}

export interface HealthRecordInsights {
  trends: LabTrendSeries[];
  needsAttention: NeedsAttentionItem[];
  emergencySummary: EmergencySummaryData;
}

export const CATEGORY_META: Record<
  HealthRecordCategory,
  { label: string; pluralLabel: string; colorClass: string; barHex: string }
> = {
  lab_report: {
    label: "Lab report",
    pluralLabel: "Lab reports",
    colorClass: "bg-[var(--nx-accent-soft)] text-[var(--nx-accent)]",
    barHex: "var(--nx-accent)",
  },
  prescription: {
    label: "Prescription",
    pluralLabel: "Prescriptions",
    colorClass: "bg-amber-50 text-amber-800",
    barHex: "#D97706",
  },
  imaging: {
    label: "Imaging",
    pluralLabel: "Scans & imaging",
    colorClass: "bg-sky-50 text-sky-800",
    barHex: "#0284C7",
  },
  vaccine: {
    label: "Vaccine",
    pluralLabel: "Vaccines",
    colorClass: "bg-violet-50 text-violet-800",
    barHex: "#7C3AED",
  },
  insurance: {
    label: "Insurance",
    pluralLabel: "Insurance",
    colorClass: "bg-slate-100 text-slate-700",
    barHex: "#475569",
  },
  other: {
    label: "Other",
    pluralLabel: "Other",
    colorClass: "bg-stone-100 text-stone-700",
    barHex: "#78716C",
  },
};

export function formatRecordDate(isoDate: string): string {
  if (!isoDate) return "—";
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return "";
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return "";
  const diffDays = Math.floor((Date.now() - dt.getTime()) / 86400_000);
  if (diffDays <= 0) return "today";
  if (diffDays === 1) return "1 day ago";
  if (diffDays < 30) return `${diffDays} days ago`;
  const months = Math.floor(diffDays / 30);
  return months === 1 ? "1 month ago" : `${months} months ago`;
}
