export type ActivityCategory = "All" | "Accounts" | "Records" | "Config";

export interface AuditEventItem {
  id: number;
  actor_id?: string | null;
  actor_name?: string | null;
  action: string;
  entity_type?: string | null;
  entity_id?: string | null;
  details?: string | null;
  created_at: string;
}

const ACTION_TITLES: Record<string, { title: string; verb: string; category: Exclude<ActivityCategory, "All"> }> = {
  patient_dossier_read: {
    title: "Patient Dossier Read",
    verb: "patient dossier read",
    category: "Records",
  },
  assigned_patient_record_downloaded: {
    title: "Patient Record Downloaded",
    verb: "patient record downloaded",
    category: "Records",
  },
  ai_answer_verified: {
    title: "AI Answer Verified",
    verb: "AI answer verified",
    category: "Records",
  },
  ai_answer_rejected: {
    title: "AI Answer Rejected",
    verb: "AI answer rejected",
    category: "Records",
  },
  staff_provisioned: {
    title: "Staff Account Provisioned",
    verb: "staff account provisioned",
    category: "Accounts",
  },
  account_activation_changed: {
    title: "Account Activation Changed",
    verb: "account activation changed",
    category: "Accounts",
  },
  staff_google_id_updated: {
    title: "Staff Google ID Updated",
    verb: "Google sign-in linked",
    category: "Accounts",
  },
  assignments_updated: {
    title: "Care Team Updated",
    verb: "care team assignments updated",
    category: "Accounts",
  },
  account_deletion_requested: {
    title: "Account Deletion Requested",
    verb: "requested account deletion",
    category: "Accounts",
  },
  deletion_request_resolved: {
    title: "Deletion Request Resolved",
    verb: "deletion request resolved",
    category: "Accounts",
  },
  system_config_changed: {
    title: "System Configuration Updated",
    verb: "system settings updated",
    category: "Config",
  },
  demo_data_reset: {
    title: "Demo Data Restored",
    verb: "demo defaults restored",
    category: "Config",
  },
};

export function getInitials(name?: string | null): string {
  const clean = String(name || "")
    .replace(/^dr\.?\s+/i, "")
    .trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

export function formatAuditEvent(event: AuditEventItem) {
  const mapped = ACTION_TITLES[event.action];
  const fallbackTitle = event.action
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

  const actor = event.actor_name || "System";
  const target = [event.entity_type, event.entity_id].filter(Boolean).join(" ");

  let category: Exclude<ActivityCategory, "All"> = mapped?.category || "Config";
  if (!mapped) {
    if (event.entity_type === "user" || event.action.includes("account") || event.action.includes("assign")) {
      category = "Accounts";
    } else if (event.entity_type === "patient" || event.entity_type === "record" || event.entity_type === "answer") {
      category = "Records";
    }
  }

  return {
    title: mapped?.title || fallbackTitle,
    verb: mapped?.verb || event.action.replace(/_/g, " "),
    actor,
    target: target || "platform",
    category,
  };
}

export function parseUtcDate(value?: string | null): Date {
  if (!value) return new Date();
  const normalized = value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function formatRelativeTime(value?: string | null, now = new Date()): string {
  const dt = parseUtcDate(value);
  const diffSec = Math.max(0, Math.floor((now.getTime() - dt.getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
