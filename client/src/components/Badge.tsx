import { ShieldCheck } from "lucide-react";

export function Badge({ status = "VERIFIED" }: { status?: string }) {
  const label =
    status === "VERIFIED"
      ? "Clinician reviewed"
      : status === "RULE_MATCHED"
        ? "Rule match · not reviewed"
        : status === "REJECTED"
          ? "Not approved"
          : "Needs review";
  const tone =
    status === "VERIFIED"
      ? "verified"
      : status === "REJECTED"
        ? "rejected"
        : "pending";

  return (
    <span className={`badge ${tone}`}>
      <ShieldCheck size={14} aria-hidden="true" />
      {label}
    </span>
  );
}
